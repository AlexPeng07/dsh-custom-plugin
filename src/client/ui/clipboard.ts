/**
 * Clipboard helper extracted from the client entry: uses the async Clipboard
 * API when available and falls back to a temporary textarea + execCommand.
 * @module @alexpeng/dsh-custom-plugin/client/ui/clipboard
 */

export async function copyText(text: string): Promise<boolean> {
  try {
    const d = typeof document !== 'undefined' ? document : null
    if (d !== null && navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
    if (d === null) return false
    const ta = d.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    d.body.appendChild(ta)
    ta.select()
    const ok = d.execCommand('copy')
    ta.remove()
    return ok
  } catch { return false }
}
