/**
 * Cold-start appearance gate: keep plugin-owned UI (the overlay root and the
 * surfaces injected into host slots) transparent from install until the first
 * `applyAppearance()` pass has installed the user's material/palette, then
 * reveal with a short opacity-only fade (no layout shift). A timeout releases
 * the gate if the state read stalls; the reveal animation is disabled under
 * `prefers-reduced-motion` in CSS.
 * @module @alexpeng/dsh-custom-plugin/client/appearance/boot-gate
 */

/** Fallback release when appearance has not been applied in time (ms). */
export const BOOT_GATE_TIMEOUT_MS = 500
/** How long the reveal class stays before cleanup (ms); matches the CSS fade
 * plus a frame of slack. */
export const BOOT_REVEAL_MS = 220

export const BOOT_PENDING_CLASS = 'vx-boot-pending'
export const BOOT_REVEAL_CLASS = 'vx-boot-reveal'

export interface BootGate {
  /** Hide plugin UI and arm the fallback timeout. Idempotent. */
  begin(): void
  /** Remove the pending gate and start the short reveal. Idempotent. */
  release(): void
  /** Clear timers and both classes (plugin dispose). */
  dispose(): void
}

export function createBootGate(doc: Document | null, timeoutMs = BOOT_GATE_TIMEOUT_MS): BootGate {
  let started = false
  let released = false
  let disposed = false
  let releaseTimer: ReturnType<typeof setTimeout> | null = null
  let cleanupTimer: ReturnType<typeof setTimeout> | null = null

  const root = (): Element | null => doc?.documentElement ?? null

  function clearTimers(): void {
    if (releaseTimer !== null) {
      clearTimeout(releaseTimer)
      releaseTimer = null
    }
    if (cleanupTimer !== null) {
      clearTimeout(cleanupTimer)
      cleanupTimer = null
    }
  }

  function begin(): void {
    if (disposed || started) return
    started = true
    released = false
    try { root()?.classList.add(BOOT_PENDING_CLASS) } catch { /* classList unavailable */ }
    releaseTimer = setTimeout(() => {
      releaseTimer = null
      release()
    }, timeoutMs)
  }

  function release(): void {
    if (disposed || !started || released) return
    released = true
    if (releaseTimer !== null) {
      clearTimeout(releaseTimer)
      releaseTimer = null
    }
    const el = root()
    try { el?.classList.remove(BOOT_PENDING_CLASS) } catch { /* classList unavailable */ }
    try { el?.classList.add(BOOT_REVEAL_CLASS) } catch { /* classList unavailable */ }
    cleanupTimer = setTimeout(() => {
      cleanupTimer = null
      try { root()?.classList.remove(BOOT_REVEAL_CLASS) } catch { /* classList unavailable */ }
    }, BOOT_REVEAL_MS)
  }

  function dispose(): void {
    disposed = true
    clearTimers()
    try {
      const el = root()
      el?.classList.remove(BOOT_PENDING_CLASS)
      el?.classList.remove(BOOT_REVEAL_CLASS)
    } catch { /* classList unavailable */ }
  }

  return { begin, release, dispose }
}
