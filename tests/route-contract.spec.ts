/**
 * Route contract snapshot for every route the Host registers.
 *
 * The Host refactor (host subsystems) must not change any route response: the
 * same request against the same deterministic Host stub yields the same
 * status, headers and body. The fixture is generated from the pre-refactor
 * implementation and checked on every run.
 */
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { CustomPluginHost } from '../src/host-service.ts'
import { makeCustomPluginRoutes } from '../src/routes.ts'
import { CUSTOM_PLUGIN_API_PREFIX, MERMAID_SCRIPT_PATH } from '../src/protocol.ts'

const FIXTURE = new URL('./fixtures/route-contract.snapshot.json', import.meta.url)

const WEB_HEADERS: Record<string, string | undefined> = { host: '127.0.0.1:3000', 'sec-fetch-site': 'same-origin' }

function makeRequest(options: {
  method: string
  path: string
  body?: unknown
  rawBody?: string
  headers?: Record<string, string | undefined>
}): IncomingMessage {
  const clean: Record<string, string> = {}
  for (const [key, value] of Object.entries(options.headers ?? WEB_HEADERS)) {
    if (typeof value === 'string') clean[key] = value
  }
  const payload = options.rawBody !== undefined ? options.rawBody : options.body === undefined ? '' : JSON.stringify(options.body)
  return Object.assign(Readable.from(payload === '' ? [] : [Buffer.from(payload)]), {
    method: options.method,
    url: routeUrl(options.path),
    headers: clean,
    socket: { remoteAddress: '127.0.0.1' },
  }) as unknown as IncomingMessage
}

function routeUrl(path: string): string {
  return path.startsWith('/custom-plugin/') ? path : `${CUSTOM_PLUGIN_API_PREFIX}${path}`
}

function captureResponse(): { res: ServerResponse; result: { status: number; headers: Record<string, string>; body: unknown } } {
  const result = { status: 0, headers: {} as Record<string, string>, body: undefined as unknown }
  const res = {
    statusCode: 0,
    writeHead(status: number, headers?: Record<string, string>) {
      result.status = status
      if (headers !== undefined) for (const [key, value] of Object.entries(headers)) result.headers[key.toLowerCase()] = String(value)
    },
    setHeader(name: string, value: unknown) { result.headers[name.toLowerCase()] = String(value) },
    end(value?: unknown) {
      if (result.status === 0) result.status = res.statusCode
      if (value === undefined) return
      const text = String(value)
      try { result.body = JSON.parse(text) } catch { result.body = text }
    },
  }
  return { res: res as unknown as ServerResponse, result }
}

function makeHost(): CustomPluginHost {
  const script = '/* mermaid engine stub */'
  return {
    stateView: async () => ({
      cfg: { bg: '天青灰', bgFx: 'ascii', antiScroll: false },
      folders: [],
      prompts: [],
      stars: {},
      usage: { '2026-12-19': { 'deepseek-v4-flash': { in: 10, out: 5, cacheIn: 2, cacheW: 0, reason: 0, calls: 1 } } },
      readOnly: false,
      apiKeyConfigured: true,
      credentialStorage: 'system',
    }),
    applyEdit: async () => {},
    persistWhenIdle: async () => {},
    credentialStatus: async () => ({ apiKeyConfigured: true, credentialStorage: 'system' }),
    timelineGet: async (sessionId: string) => ({
      ok: true,
      sessionId,
      items: [{ seq: 1, time: 1700000000000, turn: 1, text: '你好', imageCount: 0, hasLatex: false, hasMathml: false, hasMermaid: false }],
    }),
    backupExport: () => ({
      format: 'dsh-custom-plugin-backup',
      version: 1,
      exportedAt: '2026-12-19T00:00:00.000Z',
      data: { cfg: { bg: '天青灰' }, folders: [], prompts: [], stars: {}, usage: {} },
    }),
    backupImport: async () => ({
      ok: true,
      preview: { folders: 0, prompts: 0, starredSessions: 0, usageDays: 0, conflicts: { folders: 0, prompts: 0, usageDays: 0 } },
    }),
    conversationSearch: async () => ({
      ok: true,
      items: [{ sessionId: 's1', seq: 1, anchorSeq: 1, kind: 'user', time: 1700000000000, snippet: '你好' }],
      hasMore: false,
      source: 'scan',
    }),
    exportRun: async () => ({ ok: true, content: '# 会话导出', fileName: 'custom-conversation-2026-12-19-0.md', mime: 'text/markdown' }),
    balanceGet: async () => ({
      ok: true,
      source: 'account',
      balance: { currency: 'CNY', total: '12.50', granted: '2.50', toppedUp: '10.00' },
      error: null,
      usageToday: {},
    }),
    usageScan: async () => ({ ok: true, day: '2026-12-19', usageToday: {}, scannedSessions: 2 }),
    mermaidFetch: async () => ({ ok: true, bytes: script.length }),
    mermaidScript: () => script,
    mermaidEtag: () => 'engine-hash',
    pushDiag: () => {},
    debugInfo: async () => ({
      statePath: '/tmp/state.json',
      today: '2026-12-19',
      usageToday: {},
      mermaidBytes: script.length,
      mermaidSource: 'local',
      apiKeySet: true,
      diagReports: [],
    }),
  } as unknown as CustomPluginHost
}

const CASES: Array<{
  name: string
  method: string
  path: string
  body?: unknown
  rawBody?: string
  headers?: Record<string, string | undefined>
}> = [
  { name: 'state get', method: 'GET', path: '/state' },
  { name: 'state post ok', method: 'POST', path: '/state', body: { cfg: { antiScroll: true }, folders: [] } },
  { name: 'state post invalid folders', method: 'POST', path: '/state', body: { folders: {} } },
  { name: 'timeline ok', method: 'GET', path: '/timeline?sessionId=s1' },
  { name: 'timeline missing id', method: 'GET', path: '/timeline' },
  { name: 'backup get', method: 'GET', path: '/backup' },
  { name: 'backup post dry run', method: 'POST', path: '/backup', body: { mode: 'merge', dryRun: true, document: {} } },
  { name: 'backup post invalid mode', method: 'POST', path: '/backup', body: { mode: 'append', document: {} } },
  { name: 'search ok', method: 'POST', path: '/search', body: { sessionId: 's1', query: '你好' } },
  { name: 'search invalid kinds', method: 'POST', path: '/search', body: { sessionId: 's1', query: 'x', kinds: ['bogus'] } },
  { name: 'export ok', method: 'POST', path: '/export', body: { sessionId: 's1', format: 'markdown' } },
  { name: 'export missing id', method: 'POST', path: '/export', body: { format: 'json' } },
  { name: 'balance ok', method: 'GET', path: '/balance' },
  { name: 'usage-scan ok', method: 'POST', path: '/usage-scan' },
  { name: 'mermaid post ok', method: 'POST', path: '/mermaid' },
  { name: 'mermaid script ok', method: 'GET', path: MERMAID_SCRIPT_PATH },
  {
    name: 'mermaid script not modified',
    method: 'GET',
    path: MERMAID_SCRIPT_PATH,
    headers: { ...WEB_HEADERS, 'if-none-match': '"engine-hash"' },
  },
  { name: 'diag ok', method: 'POST', path: '/diag', body: { msg: 'hello' } },
  { name: 'debug ok', method: 'GET', path: '/debug' },
  { name: 'guard foreign origin', method: 'GET', path: '/state', headers: { ...WEB_HEADERS, origin: 'http://evil.example' } },
  { name: 'method not allowed', method: 'GET', path: '/usage-scan' },
]

describe('host route contract', () => {
  it('keeps every registered route response identical to the pre-refactor snapshot', async () => {
    const routes = makeCustomPluginRoutes(makeHost())
    const snapshot: Record<string, { status: number; headers: Record<string, string>; body: unknown }> = {}
    for (const item of CASES) {
      const route = routes.find((candidate) => candidate.path === routeUrl(item.path.split('?')[0]))
      if (route === undefined) throw new Error(`route missing for ${item.name}`)
      const request = makeRequest(item)
      const { res, result } = captureResponse()
      await route.handler(request, res)
      snapshot[item.name] = result
    }
    if (process.env.UPDATE_ROUTE_SNAPSHOT === '1' || !existsSync(FIXTURE)) {
      writeFileSync(FIXTURE, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')
    }
    const expected = JSON.parse(readFileSync(FIXTURE, 'utf8')) as typeof snapshot
    expect(snapshot).toEqual(expected)
  })
})
