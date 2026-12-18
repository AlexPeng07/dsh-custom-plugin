/**
 * Host route registration for dsh-custom-plugin.
 *
 * Paths, methods, limits and readiness are registered here; the handler
 * implementations live in `route-handlers.ts`, the HTTP plumbing/fence in
 * `route-kit.ts`, and the business logic in the host service.
 * @module @alexpeng/dsh-custom-plugin/routes
 */

import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { CustomPluginHost } from './host-service.ts'
import { CUSTOM_PLUGIN_API_PREFIX, MERMAID_SCRIPT_PATH } from './protocol.ts'
import { defineRoute, STATE_BODY_LIMIT } from './route-kit.ts'
import {
  BACKUP_REQUEST_LIMIT,
  DIAG_BODY_LIMIT,
  TIMELINE_LIMIT,
  backupHandler,
  balanceHandler,
  debugHandler,
  diagHandler,
  exportHandler,
  mermaidFetchHandler,
  mermaidScriptHandler,
  searchHandler,
  stateHandler,
  timelineHandler,
  usageScanHandler,
} from './route-handlers.ts'

const ROUTE_PATHS = {
  state: `${CUSTOM_PLUGIN_API_PREFIX}/state`,
  timeline: `${CUSTOM_PLUGIN_API_PREFIX}/timeline`,
  backup: `${CUSTOM_PLUGIN_API_PREFIX}/backup`,
  search: `${CUSTOM_PLUGIN_API_PREFIX}/search`,
  export: `${CUSTOM_PLUGIN_API_PREFIX}/export`,
  balance: `${CUSTOM_PLUGIN_API_PREFIX}/balance`,
  usageScan: `${CUSTOM_PLUGIN_API_PREFIX}/usage-scan`,
  mermaidFetch: `${CUSTOM_PLUGIN_API_PREFIX}/mermaid`,
  mermaidScript: MERMAID_SCRIPT_PATH,
  diag: `${CUSTOM_PLUGIN_API_PREFIX}/diag`,
  debug: `${CUSTOM_PLUGIN_API_PREFIX}/debug`,
} as const

export { defineRoute, STATE_BODY_LIMIT } from './route-kit.ts'
export type { RouteContext, DefineRouteOptions } from './route-kit.ts'

/** Build the plugin's route set. */
export function makeCustomPluginRoutes(host: CustomPluginHost, ready: Promise<void> = Promise.resolve()): WebRoute[] {
  return [
    defineRoute({
      path: ROUTE_PATHS.state,
      methods: ['GET', 'POST'],
      bodyLimit: STATE_BODY_LIMIT,
      ready,
      handler: stateHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.timeline,
      methods: ['GET'],
      handler: timelineHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.backup,
      methods: ['GET', 'POST'],
      bodyLimit: BACKUP_REQUEST_LIMIT,
      ready,
      handler: backupHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.search,
      methods: ['POST'],
      bodyLimit: TIMELINE_LIMIT,
      handler: searchHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.export,
      methods: ['POST'],
      bodyLimit: TIMELINE_LIMIT,
      handler: exportHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.balance,
      methods: ['GET'],
      ready,
      handler: balanceHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.usageScan,
      methods: ['POST'],
      ready,
      handler: usageScanHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.mermaidFetch,
      methods: ['POST'],
      handler: mermaidFetchHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.mermaidScript,
      methods: ['GET'],
      handler: mermaidScriptHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.diag,
      methods: ['POST'],
      bodyLimit: DIAG_BODY_LIMIT,
      handler: diagHandler(host),
    }),
    defineRoute({
      path: ROUTE_PATHS.debug,
      methods: ['GET'],
      ready,
      handler: debugHandler(host),
    }),
  ]
}
