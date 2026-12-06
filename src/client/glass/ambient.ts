/**
 * The ambient layer: a decorative, static colour field below every surface.
 *
 * Glass is only visible when there is something behind it to blur and refract.
 * With a page renderer mounted that is the renderer; with 背景动效 off the page
 * is a flat fill, and a translucent pane over a flat fill looks exactly like an
 * opaque one — the "turning glass on changes nothing" report. This layer is the
 * guarantee that glass always has something to work with. It exists only while
 * glass is on, never while a page renderer is mounted, and it is reverted by the
 * plugin disposer.
 * @module @alexpeng/dsh-custom-plugin/client/glass/ambient
 */

import { ambientBackground } from './glass-tokens.ts'

/** DOM id of the owned ambient node. */
export const AMBIENT_ID = 'vx-ambient'

/** Last gradient written per node, so a repaint can skip the write. */
const lastPaint = new WeakMap<Element, string>()

/** Create or update the layer; a second call only re-paints the background. */
export function mountAmbient(doc: Document, base: string, dark: boolean): HTMLElement | null {
  try {
    let el = doc.getElementById(AMBIENT_ID)
    if (el === null) {
      el = doc.createElement('div')
      el.id = AMBIENT_ID
      el.className = 'vx-ambient'
      el.setAttribute('aria-hidden', 'true')
      doc.body.appendChild(el)
    }
    // The appearance painter runs on every slider tick; re-assigning an
    // identical full-screen gradient still invalidates the whole layer.
    const next = ambientBackground(base, dark)
    if (lastPaint.get(el) !== next) {
      el.style.background = next
      lastPaint.set(el, next)
    }
    return el
  } catch {
    return null
  }
}

/** Remove the layer; a missing node is a no-op. */
export function unmountAmbient(doc: Document): void {
  try { doc.getElementById(AMBIENT_ID)?.remove() } catch { /* node already gone */ }
}
