/**
 * Host surface discovery for the glass materials.
 *
 * The shell paints its surfaces from CSS Modules, so every class name is a
 * build hash (`mP3x-q_frame`, `_surface_1w4el_1`, …) and no stylesheet can
 * target them. What *is* stable is the colour: while glass is on, the plugin
 * lowers the host fill tokens to known translucent alphas, so an element whose
 * computed background is one of those colours is a surface we just made
 * translucent — whatever its class is. Floating surfaces are found by role
 * instead, because they appear and disappear at runtime.
 *
 * Discovery is therefore version-agnostic and needs no host source change.
 * @module @alexpeng/dsh-custom-plugin/client/glass/host-surfaces
 */

import type { Rgba } from './glass-tokens.ts'

/** What a tagged surface is, which decides its blur budget and optics. */
export type HostGlassKind =
  | 'surface'
  | 'sidebar'
  | 'panel'
  | 'dialog'
  | 'menu'
  | 'tooltip'
  | 'toast'
  | 'card'
  | 'input'

export interface HostGlassTarget {
  readonly el: HTMLElement
  readonly kind: HostGlassKind
  /** Floating layers (dialog / menu / tooltip) may sit on top of another
   * glass surface; everything else must not stack glass on glass. */
  readonly floating: boolean
}

export interface HostViewport {
  readonly width: number
  readonly height: number
}

/** Role / attribute selectors the shell's floating layers carry. */
export const HOST_FLOATING_SELECTORS: Array<{ selector: string; kind: HostGlassKind }> = [
  { selector: "[role='tooltip']", kind: 'tooltip' },
  { selector: "[role='menu']", kind: 'menu' },
  { selector: "[role='listbox']", kind: 'menu' },
  { selector: '[data-menu-material]', kind: 'menu' },
  { selector: "[role='alertdialog']", kind: 'dialog' },
  { selector: "[role='dialog']", kind: 'dialog' },
]

/** Viewport sampling grid. Big surfaces are hit by many points; small cards by
 * at least one, and the cost stays at ~130 hit tests instead of a full-tree
 * computed-style walk. */
export const HOST_SCAN_COLUMNS = 14
export const HOST_SCAN_ROWS = 9

/**
 * Parse a computed `background-color`. Chromium returns `rgb()` / `rgba()` for
 * legacy colours and `color(srgb …)` for `color-mix()` results; anything else
 * (oklch, a gradient keyword, an empty value) is reported as unknown so the
 * caller never matches a surface it cannot reason about.
 */
export function parseCssColor(value: string): Rgba | null {
  const raw = String(value ?? '').trim().toLowerCase()
  if (raw === '') return null
  if (raw === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const legacy = /^rgba?\(([^)]*)\)$/.exec(raw)
  if (legacy !== null) {
    const parts = legacy[1].split(/[\s,/]+/).filter((part) => part !== '')
    if (parts.length < 3) return null
    const channel = (raw2: string): number => (raw2.endsWith('%') ? (parseFloat(raw2) / 100) * 255 : parseFloat(raw2))
    const alphaRaw = parts.length > 3 ? parts[3] : '1'
    const out = {
      r: channel(parts[0]),
      g: channel(parts[1]),
      b: channel(parts[2]),
      a: alphaRaw.endsWith('%') ? parseFloat(alphaRaw) / 100 : parseFloat(alphaRaw),
    }
    return Number.isFinite(out.r) && Number.isFinite(out.g) && Number.isFinite(out.b) && Number.isFinite(out.a) ? out : null
  }
  const srgb = /^color\(srgb\s+([^)]*)\)$/.exec(raw)
  if (srgb !== null) {
    const parts = srgb[1].split(/[\s,/]+/).filter((part) => part !== '')
    if (parts.length < 3) return null
    // Channels are 0..1 numbers or percentages; alpha is 0..1 or a percentage.
    const unit = (raw2: string): number => (raw2.endsWith('%') ? parseFloat(raw2) / 100 : parseFloat(raw2))
    const alphaRaw = parts.length > 3 ? parts[3] : '1'
    const out = {
      r: unit(parts[0]) * 255,
      g: unit(parts[1]) * 255,
      b: unit(parts[2]) * 255,
      a: unit(alphaRaw),
    }
    return Number.isFinite(out.r) && Number.isFinite(out.g) && Number.isFinite(out.b) && Number.isFinite(out.a) ? out : null
  }
  return null
}

/** Whether a surface colour is one of the fills the token set installed. */
export function matchesFill(color: Rgba, fills: readonly Rgba[]): boolean {
  return fills.some((fill) => Math.abs(fill.r - color.r) <= 4
    && Math.abs(fill.g - color.g) <= 4
    && Math.abs(fill.b - color.b) <= 4
    && Math.abs(fill.a - color.a) <= 0.02)
}

/**
 * Whether a discovered surface keeps the material. Frost leaves a surface that
 * already carries its own backdrop filter alone (the shell's menu material),
 * but that check must not run on a surface we tagged in an earlier pass: our
 * own `[data-vx-glass]` rule supplies the blur, so reading the computed filter
 * would classify it as "host-provided" and untag it again. That exact
 * re-scan flipped the sidebar and centre panel off 250 ms after they came on.
 */
export function keepsHostSurface(alreadyTagged: boolean, liquid: boolean, selfBackdropFilter: string, reevaluate = false): boolean {
  if (liquid) return true
  // Keep an already-tagged surface on ordinary re-scans: its computed filter is
  // our own stylesheet blur, not a host-provided one. When the material tier
  // changed (liquid -> frost), the engine reads the host's own filter with our
  // attributes temporarily removed and passes `reevaluate`, so the frost rule
  // gets a fresh verdict instead of unconditionally keeping the surface.
  if (alreadyTagged && !reevaluate) return true
  return selfBackdropFilter === 'none' || selfBackdropFilter === ''
}

/**
 * Whether a surface of this kind suppresses the glass of the surfaces nested
 * inside it. This is the "no glass on glass" rule for one pane inside another:
 * a card inside a glass panel does not need its own backdrop pass. The
 * full-window frame is the exception — it deliberately carries no filter
 * (kind `surface`), so it must never silence the sidebar and the centre panel
 * inside it. That exact case removed every real surface on Desktop 0.2.2-rc.5.
 */
export function suppressesDescendants(kind: HostGlassKind): boolean {
  return kind !== 'surface'
}

/**
 * Remove surfaces that sit inside another glass surface. The map is keyed by
 * element, so the parent walk is the only DOM part; the decision itself is
 * `suppressesDescendants`.
 */
export function dropNestedSurfaces<T extends { kind: HostGlassKind; floating: boolean }>(
  accepted: Map<Element, T>,
  parentOf: (el: Element) => Element | null,
): void {
  for (const [el, target] of Array.from(accepted)) {
    if (target.floating) continue
    let parent = parentOf(el)
    while (parent !== null) {
      const ancestor = accepted.get(parent)
      if (ancestor !== undefined && suppressesDescendants(ancestor.kind)) {
        accepted.delete(el)
        break
      }
      parent = parentOf(parent)
    }
  }
}
export function classifyContainer(
  rect: { width: number; height: number },
  viewport: HostViewport,
  hasTextbox: boolean,
): HostGlassKind | null {
  const { width, height } = rect
  if (width < 48 || height < 32) return null
  if (width >= viewport.width * 0.92 && height >= viewport.height * 0.92) return 'surface'
  if (height >= viewport.height * 0.6 && width <= viewport.width * 0.5) return 'sidebar'
  if (width >= viewport.width * 0.45 && height >= viewport.height * 0.45) return 'panel'
  if (hasTextbox) return 'input'
  if (width * height < 24 * 24) return null
  return 'card'
}

/**
 * `will-change` only establishes a backdrop root for the properties that would
 * create one; `will-change: transform` (very common in the shell) does not.
 */
const BACKDROP_ROOT_WILL_CHANGE = /(^|[\s,])(filter|opacity|mask|mask-image|clip-path|mix-blend-mode)($|[\s,])/

/**
 * Whether an ancestor truncates the backdrop the surface could sample. This is
 * the most common reason a `backdrop-filter` "does nothing": the element is
 * inside a `filter` / `opacity` / `mask` / `clip-path` / `mix-blend-mode`
 * ancestor, so the sampled region stops there. An ancestor's own
 * `backdrop-filter` also establishes a root, but that is the glass-on-glass
 * case we deliberately keep (the child still refracts the parent pane).
 */
export type ComputedStyleReader = (el: Element) => CSSStyleDeclaration

export function backdropRootBlocked(el: HTMLElement, view: Window, styleOf: ComputedStyleReader = (node) => view.getComputedStyle(node)): boolean {
  let node: HTMLElement | null = el.parentElement
  while (node !== null) {
    const style = styleOf(node)
    // An ancestor's own backdrop-filter isolates its subtree into a backdrop
    // root, so a child's filter would sample the parent's group instead of the
    // page and composite a noticeably darker pane (measured: the settings
    // sheet inside the glassed host panel lost 35 luma). It is also the
    // "glass on glass" case Apple's guidance rules out.
    if (style.backdropFilter !== 'none' && style.backdropFilter !== '') return true
    if (style.filter !== 'none' && style.filter !== '') return true
    const opacity = parseFloat(style.opacity)
    if (Number.isFinite(opacity) && opacity < 0.999) return true
    if (style.maskImage !== 'none' && style.maskImage !== '') return true
    if (style.getPropertyValue('-webkit-mask-image') !== 'none' && style.getPropertyValue('-webkit-mask-image') !== '') return true
    if (style.clipPath !== 'none' && style.clipPath !== '') return true
    if (style.mixBlendMode !== 'normal') return true
    if (BACKDROP_ROOT_WILL_CHANGE.test(style.willChange ?? '')) return true
    node = node.parentElement
  }
  return false
}

export interface HostScanOptions {
  readonly doc: Document
  readonly viewport: HostViewport
  readonly fills: readonly Rgba[]
  /** Elements the scanner must ignore (plugin-owned subtrees and layers). */
  readonly ignore?: (el: Element) => boolean
  /** Shared per-run computed-style cache (one style read per hit element). */
  readonly styleOf?: ComputedStyleReader
}

/** Every glass surface currently in the document, floating ones included. */
export function scanHostSurfaces(options: HostScanOptions): HostGlassTarget[] {
  const { doc, viewport, fills } = options
  const view = doc.defaultView
  if (view === null) return []
  const ignore = options.ignore ?? ((): boolean => false)
  const styleOf: ComputedStyleReader = options.styleOf ?? ((el) => view.getComputedStyle(el))
  const accepted = new Map<HTMLElement, HostGlassTarget>()

  for (const { selector, kind } of HOST_FLOATING_SELECTORS) {
    for (const el of doc.querySelectorAll<HTMLElement>(selector)) {
      if (ignore(el)) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 24 || rect.height < 20) continue
      const area = rect.width * rect.height
      const resolved: HostGlassKind = kind === 'dialog' && area > viewport.width * viewport.height * 0.5 ? 'panel' : kind
      accepted.set(el, { el, kind: resolved, floating: true })
    }
  }

  if (fills.length > 0) {
    for (let row = 0; row < HOST_SCAN_ROWS; row++) {
      for (let column = 0; column < HOST_SCAN_COLUMNS; column++) {
        const x = ((column + 0.5) / HOST_SCAN_COLUMNS) * viewport.width
        const y = ((row + 0.5) / HOST_SCAN_ROWS) * viewport.height
        for (const hit of doc.elementsFromPoint(x, y)) {
          if (!(hit instanceof HTMLElement) || ignore(hit)) continue
          const color = parseCssColor(styleOf(hit).backgroundColor)
          if (color === null || color.a < 0.04 || !matchesFill(color, fills)) continue
          const rect = hit.getBoundingClientRect()
          const kind = classifyContainer(rect, viewport, hit.querySelector("[role='textbox'], textarea, input[type='text']") !== null)
          if (kind !== null && !accepted.has(hit)) accepted.set(hit, { el: hit, kind, floating: false })
          // The nearest translucent container at this point is the surface; its
          // ancestors are the same material one level up.
          break
        }
      }
    }
  }

  // No glass on glass: a card inside a glass panel must not add a second
  // backdrop pass. Floating layers are exempt — a menu over a glass panel is
  // ordinary macOS behaviour.
  dropNestedSurfaces(accepted, (el) => el.parentElement)
  return Array.from(accepted.values())
}
