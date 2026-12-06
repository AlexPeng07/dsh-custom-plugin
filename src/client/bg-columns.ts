/**
 * Shell-column measurement for the calm zone. The shell is a three-column
 * grid (sidebar | centre | right panel) with hashed class names, so the centre
 * column is found geometrically instead of by selector:
 *
 * - walk up from the composer to the nearest ancestor that spans ≥75% of the
 *   viewport and is ≥60% of its height — the shell frame;
 * - inside it, the direct child that contains the composer is the centre
 *   column; at least one tall narrow sibling (sidebar/rail or right panel)
 *   must exist, otherwise there is no chrome to protect and the caller keeps
 *   the old single-rect behaviour;
 * - the centre column must be at least 320×240 so a transient layout (or a
 *   hidden panel) cannot become the calm-zone bounds.
 *
 * The observer-driven veil needs the centre element, not only its rectangle;
 * both wrappers below share the same walk.
 *
 * The DOM is injected structurally so the rule is unit-testable without jsdom.
 */

/** Rectangle in CSS pixels, top-left origin, viewport coordinates. */
export interface BgColumnRect {
  x: number
  y: number
  w: number
  h: number
}

/** Minimal DOM node surface the measurement needs. */
export interface ColumnNodeLike {
  getBoundingClientRect(): { left: number; top: number; width: number; height: number }
  readonly parentElement: ColumnNodeLike | null
  readonly children: ArrayLike<ColumnNodeLike>
  contains(other: ColumnNodeLike): boolean
}

/** Minimal document surface; only the body is used as the walk sentinel. */
export interface ColumnDocLike {
  readonly body: ColumnNodeLike
}

interface CenterColumnHit {
  readonly element: ColumnNodeLike
  readonly rect: BgColumnRect
}

function findCenterColumn(
  doc: ColumnDocLike,
  anchor: ColumnNodeLike,
  viewportWidth: number,
  viewportHeight: number,
): CenterColumnHit | null {
  let node: ColumnNodeLike | null = anchor
  while (node !== null && node !== doc.body) {
    const nr = node.getBoundingClientRect()
    if (nr.width >= viewportWidth * 0.75 && nr.height >= viewportHeight * 0.6) {
      let center: ColumnNodeLike | null = null
      let sides = 0
      const children = node.children
      for (let i = 0; i < children.length; i++) {
        const el = children[i]
        const r = el.getBoundingClientRect()
        if (r.height < nr.height * 0.5) continue
        if (el === anchor || el.contains(anchor)) {
          center = el
          continue
        }
        if (r.width >= 24 && r.width < nr.width * 0.95) sides++
      }
      if (center !== null && sides >= 1) {
        const cr = center.getBoundingClientRect()
        if (cr.width >= 320 && cr.height >= 240) {
          return { element: center, rect: { x: cr.left, y: cr.top, w: cr.width, h: cr.height } }
        }
      }
    }
    node = node.parentElement
  }
  return null
}

/** The centre column's DOM node, for a `ResizeObserver` that tracks its
 * geometry frame-by-frame. */
export function findCenterColumnElement(
  doc: ColumnDocLike,
  anchor: ColumnNodeLike,
  viewportWidth: number,
  viewportHeight: number,
): ColumnNodeLike | null {
  return findCenterColumn(doc, anchor, viewportWidth, viewportHeight)?.element ?? null
}

export function measureCenterColumn(
  doc: ColumnDocLike,
  anchor: ColumnNodeLike,
  viewportWidth: number,
  viewportHeight: number,
): BgColumnRect | null {
  return findCenterColumn(doc, anchor, viewportWidth, viewportHeight)?.rect ?? null
}
