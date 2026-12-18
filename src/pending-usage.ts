/** Bounded pre-load buffer for usage events that arrive during state loading. */

/** Ceiling for usage buffered while the state document is still loading. */
export const PENDING_USAGE_LIMIT = 4096

/** Buffer one pre-load usage event; overflow drops the oldest entries so a
 * slow or stuck load cannot grow memory without bound. */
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
