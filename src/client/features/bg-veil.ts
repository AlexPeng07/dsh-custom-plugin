/**
 * Calm-zone geometry helpers extracted from custom.tsx.
 *
 * Pure measurement over explicit document/window inputs: the ResizeObserver,
 * poll timer, veil application and store reads stay in the custom.tsx wiring
 * layer's appearance painter.
 * @module @alexpeng/dsh-custom-plugin/client/features/bg-veil
 */

import { findCenterColumnElement, type ColumnDocLike, type ColumnNodeLike } from '../bg-columns.ts'
import type { BgVeilRect } from '../bg-layer.ts'

/**
 * The calm zone is a rectangle over the shell's centre column: the sidebar,
 * logo band, titlebar and right panel stay outside it and keep the full
 * texture. Covering the whole column (including the header and the hero's
 * blank top area) avoids the old partial patch; the veil is one DOM box,
 * observed together with the column so it follows every layout frame.
 *
 * The composer is used only as the anchor for the column measurement (the
 * lowest visible wide editable box). When the shell has no side columns and
 * no centre column can be measured, the whole viewport is the content area.
 */
export function measureContentZone(doc: Document, win: Window): { rect: BgVeilRect; element: Element | null } | null {
  const vh = win.innerHeight
  let anchor: HTMLElement | null = null
  let bottom = -Infinity
  const boxes = doc.querySelectorAll('[role="textbox"]')
  for (let k = 0; k < boxes.length; k++) {
    const el = boxes[k] as HTMLElement
    const r = el.getBoundingClientRect()
    // The composer is the lowest wide editable box; a dialog field and the
    // command palette's search input are narrower and/or higher.
    if (r.width < 300 || r.height < 16) continue
    if (r.top < 0 || r.bottom > vh + 1) continue
    if (r.bottom > bottom) {
      anchor = el
      bottom = r.bottom
    }
  }
  if (anchor === null) return null
  const center = findCenterColumnElement(
    { body: doc.body as unknown as ColumnNodeLike } as ColumnDocLike,
    anchor as unknown as ColumnNodeLike,
    win.innerWidth,
    vh,
  )
  if (center !== null) {
    const element = center as unknown as Element
    const r = element.getBoundingClientRect()
    return { rect: { x: r.left, y: r.top, w: r.width, h: r.height }, element }
  }
  return { rect: { x: 0, y: 0, w: win.innerWidth, h: vh }, element: doc.documentElement }
}

export function sameBgVeilRect(a: BgVeilRect | null, b: BgVeilRect | null): boolean {
  if (a === null || b === null) return a === b
  return Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01
    && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.h - b.h) < 0.01
}

export function bgFocusRectFor(element: Element, d: Document, w: Window): BgVeilRect {
  if (element === d.documentElement) return { x: 0, y: 0, w: w.innerWidth, h: w.innerHeight }
  const r = element.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}
