/**
 * HTTP routes for dsh-custom-plugin.
 *
 * Every route sits behind the plugin's own loopback trust fence (shared
 * `loopback.ts`, narrower than the platform fence); the browser talks to these
 * handlers with plain fetch. The mermaid engine script is served at its own
 * non-API path because the browser loads it as a `<script src>`.
 * @module @alexpeng/dsh-custom-plugin/routes
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { isStateReadOnlyError, type CustomPluginHost } from './host-service.ts'
import { isLoopbackRequest } from './loopback.ts'
import { CUSTOM_PLUGIN_API_PREFIX, MERMAID_SCRIPT_PATH } from './protocol.ts'
import { BACKUP_BODY_LIMIT } from './backup.ts'

export const STATE_BODY_LIMIT = 1024 * 1024
const TIMELINE_LIMIT = 64 * 1024
// The request envelope contains JSON keys around the document. Keep a small
// reserve so a document at the documented 5 MiB limit is not rejected solely
// because of that envelope; the document itself is checked below as well.
const BACKUP_REQUEST_LIMIT = BACKUP_BODY_LIMIT + 64 * 1024

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

/**
 * The request fence. Trust is decided by `isLoopbackRequest` alone: a loopback
 * socket with a loopback Host, a non-`cross-site` fetch marker, and an Origin
 * that is absent or matches the Host authority. Absent markers are *accepted*
 * — that is the exact header shape dsh Desktop's shell produces when it
 * forwards renderer requests to its own Host (it deletes `host`, `origin`,
 * `sec-fetch-site` and `cookie` first). A foreign origin, a cross-site marker,
 * or a non-loopback peer is rejected. This is the plugin's own local-only
 * fence, narrower than the platform's (which also accepts bindHost /
 * trustedHosts).
 */
function guard(req: IncomingMessage, res: ServerResponse): boolean {
  if (isLoopbackRequest(req)) return true
  json(res, 403, { ok: false, error: 'forbidden' })
  return false
}

async function readBody(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > limit) throw new Error('body-too-large')
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}

interface RouteErrorResponse {
  readonly status: number
  readonly body: unknown
}

/** Shared error mapping for parse/validation failures and oversized bodies. */
function routeErrorResponse(error: unknown): RouteErrorResponse {
  const message = error instanceof Error ? error.message : String(error)
  return { status: message === 'body-too-large' ? 413 : 400, body: { ok: false, error: message } }
}

export interface RouteContext {
  readonly req: IncomingMessage
  readonly res: ServerResponse
  readBody(limit?: number): Promise<unknown>
  json(status: number, body: unknown): void
}

export interface DefineRouteOptions {
  readonly path: string
  readonly methods: readonly string[]
  readonly ready?: Promise<void>
  readonly bodyLimit?: number
  readonly handler: (ctx: RouteContext) => void | Promise<void>
  readonly mapError?: (error: unknown) => RouteErrorResponse | null
}

/** Wrap the repeated route boilerplate: loopback fence, optional host readiness,
 *  method gate, bounded JSON body reader and error response mapping. Routes
 *  still control their own validation and success responses. */
export function defineRoute(options: DefineRouteOptions): WebRoute {
  return {
    kind: 'exact',
    // dsh 0.3 defaults WebRoute.auth to 'required' and would reject the
    // unmarked loopback requests dsh Desktop's shell forwards before our
    // handler runs. 'anonymous' opts out of host auth only; authorization is
    // still enforced by the local guard above (isLoopbackRequest).
    auth: 'anonymous',
    path: options.path,
    handler: async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
      if (!guard(req, res)) return
      if (options.ready !== undefined) await options.ready
      if (!options.methods.includes(req.method ?? '')) {
        json(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      const ctx: RouteContext = {
        req,
        res,
        readBody: (limit = options.bodyLimit ?? STATE_BODY_LIMIT) => readBody(req, limit),
        json: (status, body) => json(res, status, body),
      }
      try {
        await options.handler(ctx)
      } catch (error) {
        const mapped = options.mapError !== undefined ? options.mapError(error) : routeErrorResponse(error)
        if (mapped !== null) json(res, mapped.status, mapped.body)
      }
    },
  }
}

/** Build the plugin's route set. */
export function makeCustomPluginRoutes(host: CustomPluginHost, ready: Promise<void> = Promise.resolve()): WebRoute[] {
  const stateRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/state`,
    methods: ['GET', 'POST'],
    bodyLimit: STATE_BODY_LIMIT,
    ready,
    handler: async ({ req, readBody: readJson, json: send }) => {
      if (req.method === 'GET') {
        send(200, { ok: true, data: await host.stateView() })
        return
      }
      let stage: 'edit' | 'persist' = 'edit'
      try {
        const rawBody = await readJson(STATE_BODY_LIMIT)
        if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
          send(400, { ok: false, error: '状态请求结构无效' })
          return
        }
        const body = rawBody as Record<string, unknown>
        const has = (key: string): boolean => Object.prototype.hasOwnProperty.call(body, key)
        if (has('cfg') && (body.cfg === null || typeof body.cfg !== 'object' || Array.isArray(body.cfg))) {
          send(400, { ok: false, error: '配置数据无效' })
          return
        }
        if (has('folders') && !Array.isArray(body.folders)) {
          send(400, { ok: false, error: '文件夹数据无效' })
          return
        }
        if (has('prompts') && !Array.isArray(body.prompts)) {
          send(400, { ok: false, error: '提示词数据无效' })
          return
        }
        if (has('stars') && (body.stars === null || typeof body.stars !== 'object' || Array.isArray(body.stars))) {
          send(400, { ok: false, error: '星标数据无效' })
          return
        }
        await host.applyEdit({
          cfg: body.cfg as never,
          folders: Array.isArray(body.folders) ? (body.folders as never) : undefined,
          prompts: Array.isArray(body.prompts) ? (body.prompts as never) : undefined,
          stars: body.stars as never,
          apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
        })
        stage = 'persist'
        await host.persistWhenIdle()
        send(200, { ok: true, ...(await host.credentialStatus()) })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (isStateReadOnlyError(error)) {
          send(409, { ok: false, readOnly: true, error: message })
          return
        }
        if (stage === 'persist') {
          send(500, { ok: false, error: message.includes('未保存') ? message : `保存失败，本次修改未保存：${message}` })
          return
        }
        send(message === 'body-too-large' ? 413 : 400, { ok: false, error: message })
      }
    },
  })

  const timelineRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/timeline`,
    methods: ['GET'],
    handler: async ({ req, json: send }) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const sessionId = url.searchParams.get('sessionId') ?? ''
      if (sessionId === '') {
        send(400, { ok: false, error: 'no sessionId' })
        return
      }
      const result = await host.timelineGet(sessionId)
      send(result.ok ? 200 : 500, result)
    },
  })

  const backupRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/backup`,
    methods: ['GET', 'POST'],
    bodyLimit: BACKUP_REQUEST_LIMIT,
    ready,
    handler: async ({ req, readBody: readJson, json: send }) => {
      if (req.method === 'GET') {
        send(200, { ok: true, data: host.backupExport() })
        return
      }
      const rawBody = await readJson(BACKUP_REQUEST_LIMIT)
      if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        send(400, { ok: false, error: '备份请求结构无效' })
        return
      }
      const body = rawBody as Record<string, unknown>
      if (body.mode !== 'merge' && body.mode !== 'replace') {
        send(400, { ok: false, error: '导入模式无效' })
        return
      }
      if (!Object.prototype.hasOwnProperty.call(body, 'document')) {
        send(400, { ok: false, error: '备份文档缺失' })
        return
      }
      if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
        send(400, { ok: false, error: 'dryRun 字段无效' })
        return
      }
      const encodedDocument = JSON.stringify(body.document)
      if (encodedDocument === undefined) {
        send(400, { ok: false, error: '备份文档无效' })
        return
      }
      if (Buffer.byteLength(encodedDocument, 'utf8') > BACKUP_BODY_LIMIT) {
        send(413, { ok: false, error: '备份文档不能超过 5 MB' })
        return
      }
      const result = await host.backupImport(body.document, body.mode, body.dryRun === true)
      send(result.ok ? 200 : 400, result)
    },
  })

  const searchRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/search`,
    methods: ['POST'],
    bodyLimit: TIMELINE_LIMIT,
    handler: async ({ readBody: readJson, json: send }) => {
      const body = (await readJson(TIMELINE_LIMIT)) as { sessionId?: string; query?: string; kinds?: unknown }
      if (typeof body.sessionId !== 'string' || body.sessionId === '' || typeof body.query !== 'string' || body.query.trim() === '') {
        send(400, { ok: false, error: '会话或搜索词为空' })
        return
      }
      const allowed = new Set(['user', 'assistant', 'tool'])
      if (body.kinds !== undefined && !Array.isArray(body.kinds)) {
        send(400, { ok: false, error: '角色筛选无效' })
        return
      }
      if (Array.isArray(body.kinds) && body.kinds.some((kind) => typeof kind !== 'string' || !allowed.has(kind))) {
        send(400, { ok: false, error: '角色筛选无效' })
        return
      }
      const kinds = Array.isArray(body.kinds) ? body.kinds as Array<'user' | 'assistant' | 'tool'> : []
      const result = await host.conversationSearch(body.sessionId, body.query.trim(), kinds)
      send(result.ok ? 200 : 500, result)
    },
  })

  const exportRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/export`,
    methods: ['POST'],
    bodyLimit: TIMELINE_LIMIT,
    handler: async ({ readBody: readJson, json: send }) => {
      const body = (await readJson(TIMELINE_LIMIT)) as { sessionId?: string; format?: string }
      if (typeof body.sessionId !== 'string' || body.sessionId === '') {
        send(400, { ok: false, error: 'no sessionId' })
        return
      }
      const result = await host.exportRun(body.sessionId, body.format ?? 'json')
      send(result.ok ? 200 : 500, result)
    },
  })

  const balanceRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/balance`,
    methods: ['GET'],
    ready,
    handler: async ({ json: send }) => {
      try {
        const result = await host.balanceGet()
        // 200 either way: the { ok, error } envelope carries the failure detail
        // (e.g. "key not configured") the panel renders.
        send(200, result)
      } catch (error) {
        send(500, { ok: false, keyConfigured: false, error: String((error as Error)?.message ?? error) })
      }
    },
  })

  const usageScanRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/usage-scan`,
    methods: ['POST'],
    ready,
    handler: async ({ json: send }) => {
      try {
        const result = await host.usageScan()
        send(result.ok ? 200 : 500, result)
      } catch (error) {
        send(500, { ok: false, error: String((error as Error)?.message ?? error) })
      }
    },
  })

  const mermaidFetchRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/mermaid`,
    methods: ['POST'],
    handler: async ({ json: send }) => {
      try {
        const result = await host.mermaidFetch()
        send(result.ok ? 200 : 502, result)
      } catch (error) {
        send(502, { ok: false, error: String((error as Error)?.message ?? error) })
      }
    },
  })

  const mermaidScriptRoute = defineRoute({
    path: MERMAID_SCRIPT_PATH,
    methods: ['GET'],
    handler: ({ req, res }) => {
      // Same fence as the API routes: a same-origin or unmarked loopback load
      // passes (web pages send sec-fetch-site: same-origin; dsh Desktop's
      // shell forwards the load without markers), a cross-site page does not.
      const script = host.mermaidScript()
      if (script === '') {
        res.statusCode = 503
        res.end('mermaid bundle not ready')
        return
      }
      const etag = `"${host.mermaidEtag()}"`
      res.setHeader('ETag', etag)
      res.setHeader('Cache-Control', 'no-cache')
      const ifNoneMatch = req.headers['if-none-match']
      if (typeof ifNoneMatch === 'string' && ifNoneMatch.split(',').some((value) => value.trim() === etag)) {
        // Reloads revalidate instead of re-transferring the 3.5 MB engine;
        // the hash changes only when the engine content does.
        res.statusCode = 304
        res.end()
        return
      }
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
      res.setHeader('Content-Length', String(Buffer.byteLength(script, 'utf8')))
      res.end(script)
    },
  })

  const diagRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/diag`,
    methods: ['POST'],
    bodyLimit: 4 * 1024,
    handler: async ({ readBody: readJson, json: send }) => {
      try {
        const body = (await readJson(4 * 1024)) as { msg?: string }
        if (typeof body.msg === 'string') host.pushDiag(body.msg)
      } catch {
        // diagnostics are best-effort
      }
      send(200, { ok: true })
    },
  })

  const debugRoute = defineRoute({
    path: `${CUSTOM_PLUGIN_API_PREFIX}/debug`,
    methods: ['GET'],
    ready,
    handler: async ({ json: send }) => {
      try {
        const info = await host.debugInfo()
        send(200, { ok: true, ...info })
      } catch {
        send(200, { ok: false, error: '调试信息不可用' })
      }
    },
  })

  return [
    stateRoute,
    timelineRoute,
    backupRoute,
    searchRoute,
    exportRoute,
    balanceRoute,
    usageScanRoute,
    mermaidFetchRoute,
    mermaidScriptRoute,
    diagRoute,
    debugRoute,
  ]
}
