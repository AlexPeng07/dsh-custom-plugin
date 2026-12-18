/**
 * Host loader entry for dsh-custom-plugin.
 *
 * The Host owns the state document, the daily token-usage ledger (folded
 * from `session/event`), the `/api/custom-plugin` routes (state, timeline,
 * export, backup, search, balance, usage scan, Mermaid fetch, diagnostics), and the
 * `custom_plugin_status` agent tool. The browser is a same-origin view over
 * those routes; this half has no UI of its own.
 * @module @alexpeng/dsh-custom-plugin
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dshHome } from './dsh-home.ts'
import { mountOnce } from './mount-once.ts'
import { defaultState } from './state-model.ts'
import { loadStateFile, saveStateFile, STATE_FILE, takeBootSaveNeeded } from './state-file.ts'
import { CustomPluginHost, StateReadOnlyError, type AccountBalanceLike, type AccountBalanceOutcome } from './host-service.ts'
import { makeCustomPluginRoutes } from './routes.ts'
import { dayKey } from './usage.ts'

export const inject = ['webServer', 'tools', 'sessionQuery']

/** Minimal face of the host's DeepSeek account service (Settings → 账号与余额).
 *  Declared locally so the plugin does not hard-depend on the account bundle;
 *  the service is looked up lazily and may be absent on the web profile. */
interface DeepSeekAccountLike {
  getState(): Promise<{ status: 'signed-out' | 'credential-stored'; links?: { usageUrl: string; topUpUrl: string } }>
  getBalance(client: { version: string; locale: string; timezoneOffsetSeconds: number }): Promise<AccountBalanceLike | null>
}

let cachedPackageVersion: string | null = null

/** Read this package's own version at runtime; `src/index.ts` and the built
 *  `lib/index.js` are both one directory below the package root. */
export function packageVersion(): string {
  if (cachedPackageVersion !== null) return cachedPackageVersion
  try {
    const parsed = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: unknown }
    cachedPackageVersion = typeof parsed.version === 'string' && parsed.version !== '' ? parsed.version : '0.0.0'
  } catch {
    cachedPackageVersion = '0.0.0'
  }
  return cachedPackageVersion
}

/** Platform client version header. The desktop forwards its build version in
 *  `DSH_CLIENT_VERSION`; the plugin version is a truthful fallback. */
export function accountClientVersion(): string {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  return env?.DSH_CLIENT_VERSION || packageVersion()
}

/** Ceiling for usage buffered while the state document is still loading. */
export const PENDING_USAGE_LIMIT = 4096

/** Buffer one pre-load usage event; overflow drops the oldest entries so a
 *  slow or stuck load cannot grow memory without bound. */
export function enqueuePendingUsage<T>(
  queue: T[],
  item: T,
  onOverflow?: (dropped: number) => void,
  limit: number = PENDING_USAGE_LIMIT,
): void {
  queue.push(item)
  if (queue.length <= limit) return
  const dropped = queue.length - limit
  queue.splice(0, dropped)
  onOverflow?.(dropped)
}

export const apply = mountOnce('@alexpeng/dsh-custom-plugin', applyImpl)

function applyImpl(ctx: Context): void {
  const state = defaultState()
  const home = dshHome()
  // Keep diagnostics truthful even before the asynchronous load resolves.
  // `dshHome()` is a directory; the state path is its sibling file.
  let statePath = join(home, STATE_FILE)
  let stateLoaded = false
  // Flipped only when the state file could be neither read nor quarantined
  // aside: every save path funnels through `saveNow`/`saveSoon`, so gating
  // here keeps the host from persisting never-loaded defaults over a
  // document that may still be intact on disk.
  let stateWritable = true
  const sessionModels = new Map<string, string | null>()
  const pendingUsage: Array<{ sessionId: string; usage: NonNullable<Extract<SessionEvent, { type: 'assistant/message' }>['data']['usage']>; time: number; model: string | null }> = []

  const diagReports: string[] = []
  const reportDiag = (message: string): void => {
    diagReports.push(String(message ?? '').slice(0, 400))
    if (diagReports.length > 20) diagReports.splice(0, diagReports.length - 20)
  }

  const saveSoon = (() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    return (): void => {
      if (!stateWritable) return
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        void host.persistWhenIdle().catch((error) => {
          reportDiag(`state save failed: ${String((error as Error)?.message ?? error)}`)
        })
      }, 500)
    }
  })()

  const host = new CustomPluginHost({
    sessionQuery: ctx.sessionQuery,
    state,
    statePath: () => statePath,
    saveNow: () => {
      if (!stateWritable) return Promise.reject(new StateReadOnlyError())
      return saveStateFile(state, home, { onDiag: reportDiag })
    },
    isReadOnly: () => !stateWritable,
    reportDiag,
    diagReports,
    attachments: ctx.get('attachments'),
    // Reuse the host account service the Settings 「账号与余额」 page renders:
    // recharge + bonus wallets, no sk- API key needed for a signed-in desktop.
    accountBalance: async (): Promise<AccountBalanceOutcome | undefined> => {
      const account = ctx.get('deepseekAccount') as DeepSeekAccountLike | undefined
      if (account === undefined || typeof account.getBalance !== 'function') return undefined
      let links: { usageUrl: string; topUpUrl: string } | undefined
      try {
        if (typeof account.getState === 'function') {
          const state = await account.getState()
          links = state.links
          if (state.status === 'signed-out') return { status: 'signed-out', links }
        }
      } catch {
        return { status: 'failed' }
      }
      const client = {
        version: accountClientVersion(),
        locale: 'zh-CN',
        timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
      }
      let balance = await account.getBalance(client)
      if (balance === null) {
        // The grant can still be settling right after launch; one short retry
        // closes that race without showing a false "not signed in" state.
        await new Promise((resolve) => setTimeout(resolve, 800))
        balance = await account.getBalance(client)
      }
      return balance === null ? { status: 'pending', links } : { ...balance, links }
    },
  })

  const stateReady = loadStateFile(state, home).then(async (path) => {
    statePath = path
    const migrated = await host.migrateLegacyApiKey()
    if (migrated) reportDiag('legacy API key migrated to system credentials')
    stateLoaded = true
    const hadPending = pendingUsage.length > 0
    for (const item of pendingUsage.splice(0)) host.foldUsage(item.sessionId, item.usage, item.time, item.model ?? undefined)
    // Only normalize when the loaded document actually changed (or a fresh
    // install has buffered events/migrations). An unconditional boot save on
    // an empty home can overwrite another host that wrote first.
    if (!takeBootSaveNeeded(state) && !hadPending && !migrated) return
    try {
      await saveStateFile(state, home, { onDiag: reportDiag })
    } catch (error) {
      // The load itself succeeded; a failed normalization save (full disk,
      // read-only home) must not flip the host read-only — later saves retry.
      reportDiag(`state save failed: ${String((error as Error)?.message ?? error)}`)
    }
  }).catch((error) => {
    // The document could be neither read nor preserved aside. Keep the host
    // usable but read-only: events still fold in memory, while saves are
    // suppressed — persisting the never-loaded defaults would destroy the
    // very file the plugin could not read.
    reportDiag(`state file unreadable, running read-only: ${String((error as Error)?.message ?? error)}`)
    stateWritable = false
    stateLoaded = true
    for (const item of pendingUsage.splice(0)) host.foldUsage(item.sessionId, item.usage, item.time, item.model ?? undefined)
  })

  // Daily token usage: fold request/context (model) + assistant/message (usage).
  ctx.on('session/event', (session: Session, event: SessionEvent) => {
    try {
      if (event === undefined || event === null) return
      const sessionId = String(session.id)
      if (event.type === 'request/context') {
        const model = event.data.model ?? null
        sessionModels.set(sessionId, model)
        host.rememberModel(sessionId, model)
      } else if (event.type === 'assistant/message' && event.data.usage !== undefined) {
        if (!stateLoaded) {
          enqueuePendingUsage(
            pendingUsage,
            { sessionId, usage: event.data.usage, time: event.time, model: sessionModels.get(sessionId) ?? null },
            (dropped) => reportDiag(`pending usage queue overflow: dropped ${dropped} oldest event(s)`),
          )
        } else {
          host.foldUsage(sessionId, event.data.usage, event.time)
          saveSoon()
        }
      }
    } catch (error) {
      reportDiag(`usage fold failed: ${String((error as Error)?.message ?? error)}`)
    }
  })
  ctx.on('session/disposed', (session: Session) => {
    const sessionId = String(session.id)
    sessionModels.delete(sessionId)
    host.forgetSession(sessionId)
  })

  // Routes: state document, timeline, export, backup, search, balance, usage scan, Mermaid.
  const routeDisposers: Array<() => void> = []
  for (const route of makeCustomPluginRoutes(host, stateReady)) {
    routeDisposers.push(ctx.webServer.register(route))
  }

  // Preheat the Mermaid engine (local dependency first, CDN fallback) so the
  // first diagram render in the browser does not pay the load latency.
  void host.mermaidFetch().then((result) => {
    reportDiag(result.ok ? `mermaid engine ready (${result.bytes} bytes, ${host.mermaidLoadedSource()})` : `mermaid engine failed: ${result.error}`)
  }).catch((error) => {
    reportDiag(`mermaid preheat failed: ${String((error as Error)?.message ?? error)}`)
  })

  // The status tool: appearance config, today's usage, balance, timeline sample.
  const disposeTool = ctx.tools.register(defineTool({
    name: 'custom_plugin_status',
    description: '查看 Custom 便利套件（dsh-custom-plugin）运行状态：外观配置、今日 token 用量（按模型）、DeepSeek 余额（DSH 账号余额）、当前会话时间线样本、Mermaid 引擎加载情况、客户端注入诊断。',
    parameters: {},
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => {
        const v = (value ?? {}) as Record<string, unknown>
        const lines: string[] = []
        lines.push(`Custom 便利套件状态 (今日 ${String(v.today ?? '?')})`)
        lines.push(`外观配置: ${JSON.stringify(v.cfg ?? {})}`)
        lines.push(`今日用量: ${JSON.stringify(v.usageToday ?? {})}`)
        if (v.balance !== undefined && v.balance !== null) {
          const balance = v.balance as { currency?: string; total?: string }
          lines.push(`余额: ${String(balance.currency ?? '')} ${String(balance.total ?? '')}`)
        }
        if (typeof v.balanceError === 'string' && v.balanceError !== '') lines.push(`余额错误: ${v.balanceError}`)
        if (Array.isArray(v.timelineSample)) lines.push(`时间线样本: ${JSON.stringify(v.timelineSample)}`)
        lines.push(`Mermaid 引擎: ${String(v.mermaidBytes ?? 0)} bytes; 状态文件: ${String(v.statePath ?? '')}`)
        if (Array.isArray(v.diagReports) && v.diagReports.length > 0) lines.push(`客户端诊断: ${v.diagReports.join(' | ')}`)
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async execute(): Promise<Record<string, any>> {
      await stateReady
      const out: Record<string, unknown> = {
        today: dayKey(),
        cfg: state.cfg,
        usageToday: state.usage[dayKey()] ?? {},
        mermaidBytes: host.mermaidBytes(),
        statePath,
        apiKeyConfigured: await host.hasApiKey(),
        diagReports: [...diagReports],
      }
      const agents = ctx.get('agents') as { currentInitiator?(): { id: unknown } } | undefined
      const agent = agents !== undefined && typeof agents.currentInitiator === 'function' ? agents.currentInitiator() : null
      const sessionId = agent !== null && agent !== undefined ? String(agent.id) : null
      if (sessionId !== null) {
        const timeline = await host.timelineGet(sessionId)
        out.timelineSample = timeline.ok
          ? (timeline.items ?? []).slice(0, 2).map((item) => ({ seq: item.seq, time: item.time, text: item.text.slice(0, 120) }))
          : timeline.error
      }
      const balance = await host.balanceGet()
      out.balance = balance.ok ? balance.balance : null
      out.balanceError = balance.ok ? null : balance.error
      return out
    },
  }))

  ctx.effect(() => {
    const dispose = routeDisposers.splice(0)
    return () => { for (const item of dispose) item() }
  }, 'custom-plugin: host routes')

  ctx.effect(() => () => { disposeTool() }, 'custom-plugin: status tool')
}
