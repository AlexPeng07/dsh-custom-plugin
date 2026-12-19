/**
 * Pure orchestration helpers extracted from custom.tsx: balance retry policy,
 * timeline polling guards, search request planning and export result
 * summarising. DOM-free so their decision tables stay unit-testable.
 * @module @alexpeng/dsh-custom-plugin/client/ui/flow-model
 */

export interface BalanceRetryShape {
  readonly ok?: boolean
  readonly accountPending?: boolean
  readonly accountError?: unknown
}

/** Retry only transient account/wallet failures, max 3 times: 8s then 30s. */
export function nextBalanceRetry(
  balance: BalanceRetryShape,
  retries: number,
): { readonly retries: number; readonly delayMs: number | null } {
  const failed = balance.ok === false
  const pending = balance.accountPending === true
  const retryableError = typeof balance.accountError === 'string' && balance.accountError !== ''
  if (failed && (pending || retryableError) && retries < 3) {
    const next = retries + 1
    return { retries: next, delayMs: next === 1 ? 8000 : 30000 }
  }
  return { retries, delayMs: null }
}

export interface TimelineResponseGuard {
  readonly requestedSessionId: string
  readonly currentSessionId: string | null
  readonly requestSerial: number
  readonly latestSerial: number
  readonly disposed: boolean
}

export function shouldApplyTimelineResponse(input: TimelineResponseGuard): boolean {
  return !input.disposed
    && input.requestedSessionId === input.currentSessionId
    && input.requestSerial === input.latestSerial
}

export interface TimelinePollGuard {
  readonly inFlight: boolean
  readonly hidden: boolean
  readonly sessionId: string | null
}

export function canPollTimeline(input: TimelinePollGuard): boolean {
  return !input.inFlight && !input.hidden && input.sessionId !== null
}

export function shouldFetchFinalTurns(disposed: boolean, currentSessionId: string | null, watchedId: string): boolean {
  return !disposed && currentSessionId === watchedId
}

/**
 * dsh's shipped web profile configures the session index with `openAt: never`,
 * so cross-session full-text search can legitimately be unavailable. Say what
 * still works instead of leaving a bare error that reads as a broken palette.
 */
export const CROSS_SEARCH_UNAVAILABLE = '跨会话全文搜索不可用；下方结果仍按标题匹配会话与工作区。'

/** Render a Remote failure envelope as one readable line. */
export function remoteErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string') return error
  if (error !== null && typeof error === 'object') {
    const code = String((error as { code?: unknown }).code ?? '')
    const message = String((error as { message?: unknown }).message ?? '')
    const joined = [code, message].filter((part) => part !== '').join(': ')
    if (joined !== '') return joined
  }
  return fallback
}

export interface SearchPlanInput {
  readonly query: string
  readonly scope: 'current' | 'all'
  readonly sessionId: string | null
  readonly remoteAvailable: boolean
}

export type SearchPlan =
  | { readonly kind: 'idle' }
  | { readonly kind: 'error'; readonly reason: 'search-unavailable' | 'no-session' }
  | { readonly kind: 'remote'; readonly query: string }
  | { readonly kind: 'current'; readonly query: string; readonly sessionId: string }

export function planSearchRequest(input: SearchPlanInput): SearchPlan {
  const query = input.query.trim()
  if (query === '') return { kind: 'idle' }
  if (input.scope === 'all') {
    if (!input.remoteAvailable) return { kind: 'error', reason: 'search-unavailable' }
    return { kind: 'remote', query }
  }
  if (input.sessionId === null) return { kind: 'error', reason: 'no-session' }
  return { kind: 'current', query, sessionId: input.sessionId }
}

export interface ExportResultLike {
  readonly ok?: boolean
  readonly error?: string
  readonly content?: string
  readonly fileName?: string
  readonly mime?: string
}

export interface ExportSummary {
  readonly ok: boolean
  readonly error?: string
  readonly fileName?: string
  readonly bytes?: number
}

export function summarizeExportResult(
  result: ExportResultLike,
  measure: (content: string) => number,
): ExportSummary {
  if (result.ok !== true) return { ok: false, error: result.error ?? '导出失败' }
  const content = result.content ?? ''
  return { ok: true, fileName: result.fileName, bytes: measure(content) }
}
