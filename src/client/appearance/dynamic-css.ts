/**
 * Owned style element carrying the static stylesheet plus the dynamic body
 * rules. Extracted from the client entry so the appearance coordinator owns
 * the DOM style lifecycle; dedupes byte-identical writes to avoid reparsing the
 * full stylesheet on every slider tick.
 * @module @alexpeng/dsh-custom-plugin/client/appearance/dynamic-css
 */

import { STATIC_CSS } from '../styles.ts'

export interface DynamicCss {
  set(css: string): void
  remove(): void
}

export function createDynamicCss(): DynamicCss {
  /** One owned style element carrying the static rules plus the dynamic body rules. */
  let dynStyle: HTMLStyleElement | null = null
  // Rewriting a ~21 kB stylesheet re-parses it and recalculates style for the
  // whole document, so a repaint that would produce byte-identical text must not
  // touch `textContent` at all (the appearance painter runs on every theme/slider
  // update, most of which leave these rules alone).
  let dynCssText: string | null = null
  function set(css: string): void {
    const d = typeof document !== 'undefined' ? document : null
    if (d === null) return
    const text = STATIC_CSS + '\n' + css
    const styleMissed = dynStyle === null || !dynStyle.isConnected
    if (!styleMissed && dynCssText === text) return
    let style = dynStyle
    if (styleMissed) {
      style = d.createElement('style')
      style.setAttribute('data-custom-plugin-css', '')
      d.head.appendChild(style)
      dynStyle = style
    }
    if (style === null) return
    style.textContent = text
    dynCssText = text
  }
  function remove(): void {
    if (dynStyle !== null && dynStyle.isConnected) {
      try { dynStyle.remove() } catch { /* style already gone */ }
    }
    dynStyle = null
    dynCssText = null
  }
  return { set, remove }
}
