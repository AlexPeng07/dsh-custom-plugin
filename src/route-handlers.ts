/**
 * Handler implementations for every Host route, separated from the route
 * registration table (`routes.ts`) and the HTTP plumbing (`route-kit.ts`).
 * Each handler delegates to the host service; validation and response shapes
 * are unchanged from the original single-file routes.
 * @module @alexpeng/dsh-custom-plugin/route-handlers
 */

import type { CustomPluginHost } from './host-service.ts'
import { isStateReadOnlyError } from './host-errors.ts'
import { BACKUP_BODY_LIMIT } from './backup.ts'
import { STATE_BODY_LIMIT, type RouteHandler } from './route-kit.ts'

export const TIMELINE_LIMIT = 64 * 1024
// The request envelope contains JSON keys around the document. Keep a small
// reserve so a document at the documented 5 MiB limit is not rejected solely
// because of that envelope; the document itself is checked below as well.
export const BACKUP_REQUEST_LIMIT = BACKUP_BODY_LIMIT + 64 * 1024
export const DIAG_BODY_LIMIT = 4 * 1024

export function stateHandler(host: CustomPluginHost): RouteHandler {
  return async ({ req, readBody: readJson, json: send }) => {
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
  }
}

export function timelineHandler(host: CustomPluginHost): RouteHandler {
  return async ({ req, json: send }) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const sessionId = url.searchParams.get('sessionId') ?? ''
    if (sessionId === '') {
      send(400, { ok: false, error: 'no sessionId' })
      return
    }
    const result = await host.timelineGet(sessionId)
    send(result.ok ? 200 : 500, result)
  }
}

export function backupHandler(host: CustomPluginHost): RouteHandler {
  return async ({ req, readBody: readJson, json: send }) => {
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
  }
}

export function searchHandler(host: CustomPluginHost): RouteHandler {
  return async ({ readBody: readJson, json: send }) => {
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
  }
}

export function exportHandler(host: CustomPluginHost): RouteHandler {
  return async ({ readBody: readJson, json: send }) => {
    const body = (await readJson(TIMELINE_LIMIT)) as { sessionId?: string; format?: string }
    if (typeof body.sessionId !== 'string' || body.sessionId === '') {
      send(400, { ok: false, error: 'no sessionId' })
      return
    }
    const result = await host.exportRun(body.sessionId, body.format ?? 'json')
    send(result.ok ? 200 : 500, result)
  }
}

export function balanceHandler(host: CustomPluginHost): RouteHandler {
  return async ({ json: send }) => {
    try {
      const result = await host.balanceGet()
      // 200 either way: the { ok, error } envelope carries the failure detail
      // (e.g. "key not configured") the panel renders.
      send(200, result)
    } catch (error) {
      send(500, { ok: false, keyConfigured: false, error: String((error as Error)?.message ?? error) })
    }
  }
}

export function usageScanHandler(host: CustomPluginHost): RouteHandler {
  return async ({ json: send }) => {
    try {
      const result = await host.usageScan()
      send(result.ok ? 200 : 500, result)
    } catch (error) {
      send(500, { ok: false, error: String((error as Error)?.message ?? error) })
    }
  }
}

export function mermaidFetchHandler(host: CustomPluginHost): RouteHandler {
  return async ({ json: send }) => {
    try {
      const result = await host.mermaidFetch()
      send(result.ok ? 200 : 502, result)
    } catch (error) {
      send(502, { ok: false, error: String((error as Error)?.message ?? error) })
    }
  }
}

export function mermaidScriptHandler(host: CustomPluginHost): RouteHandler {
  return ({ req, res }) => {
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
  }
}

export function diagHandler(host: CustomPluginHost): RouteHandler {
  return async ({ readBody: readJson, json: send }) => {
    try {
      const body = (await readJson(DIAG_BODY_LIMIT)) as { msg?: string }
      if (typeof body.msg === 'string') host.pushDiag(body.msg)
    } catch {
      // diagnostics are best-effort
    }
    send(200, { ok: true })
  }
}

export function debugHandler(host: CustomPluginHost): RouteHandler {
  return async ({ json: send }) => {
    try {
      const info = await host.debugInfo()
      send(200, { ok: true, ...info })
    } catch {
      send(200, { ok: false, error: '调试信息不可用' })
    }
  }
}
