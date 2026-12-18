/**
 * HTTP plumbing shared by every Host route: the plugin's loopback fence,
 * bounded JSON body reader, method gate and error response mapping. Handlers
 * and route registration live in `route-handlers.ts` / `routes.ts`.
 * @module @alexpeng/dsh-custom-plugin/route-kit
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { isLoopbackRequest } from './loopback.ts'

export const STATE_BODY_LIMIT = 1024 * 1024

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

export type RouteHandler = (ctx: RouteContext) => void | Promise<void>

export interface DefineRouteOptions {
  readonly path: string
  readonly methods: readonly string[]
  readonly ready?: Promise<void>
  readonly bodyLimit?: number
  readonly handler: RouteHandler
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
