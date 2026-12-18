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
import { join } from 'node:path'
import { dshHome } from './dsh-home.ts'
import { mountOnce } from './mount-once.ts'
import { defaultState } from './state-model.ts'
import { loadStateFile, saveStateFile, STATE_FILE, takeBootSaveNeeded } from './state-file.ts'
import { CustomPluginHost } from './host-service.ts'
import { StateReadOnlyError } from './host-errors.ts'
import { makeCustomPluginRoutes } from './routes.ts'
import { readAccountBalance, type DeepSeekAccountLike } from './account-balance.ts'
import { accountClientVersion } from './package-version.ts'
import { enqueuePendingUsage } from './pending-usage.ts'
import { createStatusTool } from './status-tool.ts'

export { accountClientVersion, packageVersion } from './package-version.ts'
export { enqueuePendingUsage, PENDING_USAGE_LIMIT } from './pending-usage.ts'

export const inject = ['webServer', 'tools', 'sessionQuery']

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
    accountBalance: async () => readAccountBalance(ctx.get('deepseekAccount') as DeepSeekAccountLike | undefined, accountClientVersion),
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
  const disposeTool = ctx.tools.register(createStatusTool({
    host,
    state,
    statePath: () => statePath,
    diagReports,
    stateReady,
    getAgents: () => ctx.get('agents') as { currentInitiator?(): { id: unknown } } | undefined,
  }))

  ctx.effect(() => {
    const dispose = routeDisposers.splice(0)
    return () => { for (const item of dispose) item() }
  }, 'custom-plugin: host routes')

  ctx.effect(() => () => { disposeTool() }, 'custom-plugin: status tool')
}
