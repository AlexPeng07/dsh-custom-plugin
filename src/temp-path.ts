/** Process-qualified temporary path used by atomic state and recovery writes. */

/**
 * Temp name for an atomic replace, qualified by the writing process.
 *
 * `$DSH_HOME` is shared by dsh Web and dsh Desktop hosts (separate profiles,
 * one home), so a fixed temp name would let the two hosts write and rename the
 * same file and hand each other a partially written document.
 */
export function tempPathFor(target: string, pid: number = process.pid): string {
  return `${target}.${pid}.tmp`
}
