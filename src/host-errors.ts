/** Shared Host error types that the route layer maps without importing the service. */

/** Error thrown when an edit is attempted while state persistence is
 * unavailable. The routes map it to a read-only failure envelope. */
export class StateReadOnlyError extends Error {
  readonly code = 'STATE_READ_ONLY'
  readonly readOnly = true
  constructor(message = '状态文件只读，本次修改未保存') {
    super(message)
    this.name = 'StateReadOnlyError'
  }
}

export function isStateReadOnlyError(error: unknown): error is StateReadOnlyError {
  if (error instanceof StateReadOnlyError) return true
  const candidate = error as { code?: unknown; readOnly?: unknown } | null
  return candidate !== null && candidate !== undefined && (candidate.code === 'STATE_READ_ONLY' || candidate.readOnly === true)
}
