/**
 * The glass engine: keeps every glass surface in a document on the material the
 * user picked.
 *
 * Three jobs, all of them page-global and therefore reverted by `dispose`:
 *
 * 1. **Tag the host's surfaces.** `host-surfaces.ts` finds them; the engine
 *    writes `data-vx-glass="<kind>"` (plus `data-vx-glass-rim` when the
 *    element's `::after` is free for our specular rim) so the stylesheet can
 *    give each kind its blur budget without knowing a single host class name.
 * 2. **Install the liquid filter.** Liquid needs a per-geometry SVG filter
 *    (`liquid-filter.ts`); the engine creates it in one owned `<svg>`, points
 *    the surface's `backdrop-filter` at it and rebuilds it when the surface
 *    resizes. Frost needs no filter — the stylesheet's blur is enough.
 * 3. **Follow the pointer.** Apple's highlights respond to the light, so the
 *    nearest surface gets `--vx-light-x / -y / -angle` from the pointer.
 *
 * Large surfaces (a full-viewport frame, or anything over the pixel budget)
 * stay on the frost blur: a refraction pass over the whole window is the one
 * thing that would cost frames, and Apple's own guidance keeps big persistent
 * surfaces on the regular material.
 * @module @alexpeng/dsh-custom-plugin/client/glass/glass-engine
 */

import { buildLiquidFilterMarkup, buildLiquidMap, liquidFilterId, liquidGeometry, type LiquidCanvasLike, type LiquidGeometry } from './liquid-filter.ts'
import { HOST_COMPOSER_SELECTOR, HOST_FLOATING_SELECTOR, HOST_SCAN_ROWS, HOST_STRUCTURAL_SHELL_SELECTOR, PLUGIN_OWNED_SELECTOR, PLUGIN_SURFACE_MANIFEST, backdropRootBlocked, keepsHostSurface, pluginSurfaceKindOf, pluginSurfaceSelector, scanHostSurfaces, type HostGlassKind, type HostGlassTarget, type PluginSurfaceKind } from './host-surfaces.ts'
import { liquidBlurForArea, liquidFilterChain, lensEligible, pluginSurfacePolicy, pluginSurfaceRole, rimPseudoFor, surfaceMode, watchesGeometry } from './glass-policy.ts'
import type { Rgba } from './glass-tokens.ts'

export interface GlassSyncOptions {
  readonly liquid: boolean
  /** Whether the runtime supports `backdrop-filter: url(#…)`. When false the
   * surfaces keep the liquid body (clear fill, rim, pointer highlight) and
   * only skip the SVG displacement lens. */
  readonly displacement?: boolean
  /** The translucent fills the token set installed, for surface discovery. An
   * empty list means the host's own surfaces are not part of the material. */
  readonly fills: readonly Rgba[]
  readonly dark: boolean
  /** Whether the host's own surfaces join the material at all. */
  readonly hostSurfaces: boolean
  /** Extra decorative node ids the host scan must ignore (for example a
   * page-background layer owned by another subsystem). */
  readonly ignoreIds?: readonly string[]
}

/** Plugin-owned surfaces that take the material directly. The selector set is
 * derived from `PLUGIN_SURFACE_MANIFEST`, so the manifest is the single source
 * of truth for which plugin elements the engine tags and observes. */
const PLUGIN_OVERLAY_SELECTOR = pluginSurfaceSelector(['popover', 'dialog', 'toast'])
const SETTINGS_SHEET_SELECTOR = `${pluginSurfaceSelector(['settings-sheet'])}.vx-glass-on`
const SETTINGS_CARD_SELECTOR = `${SETTINGS_SHEET_SELECTOR} ${pluginSurfaceSelector(['settings-card'])}`
export const PLUGIN_SURFACE_SELECTOR = `${PLUGIN_OVERLAY_SELECTOR}, ${SETTINGS_SHEET_SELECTOR}, ${SETTINGS_CARD_SELECTOR}`
const HOST_SURFACE_SELECTOR = '[data-vx-glass]'
const SURFACE_SELECTOR = `${PLUGIN_SURFACE_SELECTOR}, ${HOST_SURFACE_SELECTOR}`

/** DOM id of the owned filter host. */
export const GLASS_DEFS_ID = 'vx-glass-defs'

/** Re-scan throttle: the shell mutates the DOM constantly while streaming. */
const SYNC_THROTTLE_MS = 250
/** Longer coalescing window once mutations arrive continuously (streaming). */
const STREAM_THROTTLE_MS = 600
const STREAM_MUTATION_WINDOW_MS = 1000
const STREAM_MUTATION_BURST = 4
/** Wait for a resize gesture to settle before rebuilding geometry filters. */
export const GLASS_RESIZE_SETTLE_MS = 160
/** Recent filter definitions kept in the defs node (LRU) so drags/resizes and
 *  back-and-forth geometry reuse the existing maps instead of rebuilding. */
export const GLASS_FILTER_CACHE_SIZE = 8

const SVG_NS = 'http://www.w3.org/2000/svg'
/** Rows of the 14×9 host grid probed per mutation-triggered full pass; the
 *  remaining rows follow in short tasks so no single scan blocks for >20ms. */
const GRID_ROWS_PER_SLICE = 2
const GRID_SLICE_FOLLOWUP_MS = 40

/** How much of a DOM mutation pass is needed. `plugin` mutations (dialogs,
 *  popovers, settings sheet) cannot change host base shells; `floating` adds
 *  only the role-based floating-layer scan; `full` also runs the 14×9 colour
 *  grid. */
type SyncScope = 'plugin' | 'floating' | 'full'
const SYNC_SCOPE_RANK: Record<SyncScope, number> = { plugin: 0, floating: 1, full: 2 }
function maxSyncScope(a: SyncScope, b: SyncScope | null): SyncScope {
  if (b === null) return a
  return SYNC_SCOPE_RANK[b] > SYNC_SCOPE_RANK[a] ? b : a
}

interface EngineState {
  readonly doc: Document
  defs: SVGSVGElement | null
  options: GlassSyncOptions | null
  tagged: Set<HTMLElement>
  inlined: Set<HTMLElement>
  /** Every surface carrying our `data-vx-glass-mode` (plugin surfaces too). */
  modeMarked: Set<HTMLElement>
  /** Surfaces currently observed for geometry (only lens candidates/inlined). */
  observed: Set<HTMLElement>
  resize: ResizeObserver | null
  mutation: MutationObserver | null
  onPointer: ((event: PointerEvent) => void) | null
  onMotionChange: (() => void) | null
  motionQuery: MediaQueryList | null
  onVisibility: (() => void) | null
  healTimer: ReturnType<typeof setTimeout> | null
  healAttempts: number
  timer: ReturnType<typeof setTimeout> | null
  timerDelay: number
  timerScope: SyncScope
  resizeTimer: ReturnType<typeof setTimeout> | null
  resizeScope: SyncScope
  gridRow: number
  gridTimer: ReturnType<typeof setTimeout> | null
  /** Next-frame pass for a newly inserted plugin/floating overlay (see
   * scheduleFastPass); separate from the 250ms mutation throttle. */
  fastRaf: number | null
  fastTimer: ReturnType<typeof setTimeout> | null
  fastScope: SyncScope | null
  mutationCount: number
  mutationWindowStart: number
  pendingPointer: { x: number; y: number; target: EventTarget | null } | null
  lightSurface: HTMLElement | null
  lightRect: DOMRect | null
  pointerIdle: ReturnType<typeof setTimeout> | null
  lastPointerAt: number
  /** Pointer motion suspends floating blur/highlight repaints until it settles. */
  motionActive: boolean
  /** Floating surfaces carrying `data-vx-glass-frozen` while the pointer moves. */
  frozen: Set<HTMLElement>
  /** Floating surfaces waiting for an ancestor entry animation to settle before
   *  their lens can be evaluated (the opacity fade blocks the backdrop root). */
  animationWatched: WeakSet<Element>
  lastOptionsKey: string
  lastRunAt: number
  /** Previous material tier, to detect a liquid -> frost switch. */
  lastLiquid: boolean | null
}

const engines = new WeakMap<Document, EngineState>()

function ensureDefs(state: EngineState): SVGSVGElement | null {
  if (state.defs !== null && state.defs.isConnected) return state.defs
  const doc = state.doc
  const existing = doc.getElementById(GLASS_DEFS_ID)
  if (existing !== null) {
    state.defs = existing as unknown as SVGSVGElement
    return state.defs
  }
  try {
    const svg = doc.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('id', GLASS_DEFS_ID)
    svg.setAttribute('width', '0')
    svg.setAttribute('height', '0')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden')
    doc.documentElement.appendChild(svg)
    state.defs = svg
    return svg
  } catch {
    return null
  }
}

/** Create the `<filter>` for a geometry unless it already exists. */
function ensureFilter(state: EngineState, id: string, geometry: LiquidGeometry): boolean {
  const defs = ensureDefs(state)
  if (defs === null) return false
  if (defs.querySelector(`[id="${id}"]`) !== null) return true
  try {
    const canvas = state.doc.createElement('canvas') as unknown as LiquidCanvasLike
    const map = buildLiquidMap(geometry, canvas)
    if (map === null) return false
    const holder = state.doc.createElementNS(SVG_NS, 'svg')
    holder.innerHTML = buildLiquidFilterMarkup(id, geometry, map)
    const filter = holder.firstElementChild
    if (filter === null) return false
    defs.appendChild(filter)
    return true
  } catch {
    return false
  }
}

function dropEmptyStyle(el: HTMLElement): void {
  // Removing our last inline property can leave an empty `style=""` attribute
  // on a surface that never had one; drop it so the host DOM stays clean.
  try {
    if (el.getAttribute('style') === '') el.removeAttribute('style')
  } catch { /* style attribute unavailable */ }
}

function clearInline(el: HTMLElement): void {
  el.style.removeProperty('backdrop-filter')
  el.style.removeProperty('-webkit-backdrop-filter')
  el.style.removeProperty('--vx-glass-filter')
  dropEmptyStyle(el)
}

function clearLight(el: HTMLElement): void {
  el.style.removeProperty('--vx-light-x')
  el.style.removeProperty('--vx-light-y')
  el.style.removeProperty('--vx-light-angle')
  dropEmptyStyle(el)
}

/** Floating material surfaces whose backdrop-filter is suspended while the
 * pointer keeps moving. Plugin selectors are derived from the manifest entries
 * whose policy declares a floating backdrop; host layers use their tagged
 * kinds. Base shells, raised cards and the composer stay untouched. */
const MOTION_FROZEN_PLUGIN_SELECTOR = PLUGIN_SURFACE_MANIFEST
  .filter((entry) => pluginSurfacePolicy(entry.id).backdrop === 'floating')
  .map((entry) => entry.selector)
  .join(', ')
const MOTION_FROZEN_SELECTOR = [
  MOTION_FROZEN_PLUGIN_SELECTOR,
  "[data-vx-glass='dialog']",
  "[data-vx-glass='menu']",
  "[data-vx-glass='tooltip']",
  "[data-vx-glass='toast']",
].join(', ')

/** Enter pointer motion: mark floating surfaces as moving so descendant row
 * hover switches instantly (no transition frames) and no highlight variables
 * are written until the pointer settles. The backdrop-filter chain, the
 * inline SVG lens and the material mode are deliberately left untouched:
 * swapping them on every move re-rasterized the backdrop and rebuilt layers
 * on each interaction. */
function freezeFloatingSurfaces(state: EngineState): void {
  const options = state.options
  if (options === null || !options.liquid) return
  const doc = state.doc
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>(MOTION_FROZEN_SELECTOR))) {
    if (!el.isConnected || state.frozen.has(el)) continue
    state.frozen.add(el)
    el.setAttribute('data-vx-glass-frozen', '1')
  }
}

/** Apply the final pointer position once the pointer has settled. */
function applyPointerHighlight(state: EngineState): void {
  const pending = state.pendingPointer
  if (pending === null) return
  const view = state.doc.defaultView
  if (view === null || prefersReducedMotion(view)) return
  const target = pending.target instanceof Element ? pending.target : null
  const hit = target === null ? null : (target.closest(SURFACE_SELECTOR) as HTMLElement | null)
  const surface = hit === null ? null : lightTargetFor(hit)
  if (surface === null || !surface.isConnected) return
  // Read layout once per surface (or after a resize/mutation), never on every
  // pointer frame.
  if (state.lightSurface !== surface || state.lightRect === null) {
    state.lightSurface = surface
    state.lightRect = surface.getBoundingClientRect()
  }
  const rect = state.lightRect
  const px = pending.x - rect.left
  const py = pending.y - rect.top
  const x = `${Math.round(px)}px`
  const y = `${Math.round(py)}px`
  const angle = `${Math.round((Math.atan2(py - rect.height / 2, px - rect.width / 2) * 180) / Math.PI + 90)}deg`
  // Write only changed values: a repeated click at the same spot must not
  // invalidate the surface's inline style again.
  if (surface.style.getPropertyValue('--vx-light-x') !== x) surface.style.setProperty('--vx-light-x', x)
  if (surface.style.getPropertyValue('--vx-light-y') !== y) surface.style.setProperty('--vx-light-y', y)
  if (surface.style.getPropertyValue('--vx-light-angle') !== angle) surface.style.setProperty('--vx-light-angle', angle)
}

/** Pointer stopped: clear the motion marker and commit the final highlight
 * once (the filter chain never left its resting state). */
function settlePointer(state: EngineState): void {
  state.motionActive = false
  const frozen = Array.from(state.frozen)
  state.frozen.clear()
  for (const el of frozen) el.removeAttribute('data-vx-glass-frozen')
  applyPointerHighlight(state)
  state.pendingPointer = null
}

function watchGeometry(state: EngineState, el: HTMLElement, watch: boolean): void {
  const observer = state.resize
  if (observer === null) return
  if (watch) {
    if (state.observed.has(el)) return
    state.observed.add(el)
    observer.observe(el)
  } else if (state.observed.delete(el)) {
    observer.unobserve(el)
  }
}

function untag(el: HTMLElement, state: EngineState): void {
  el.removeAttribute('data-vx-glass')
  el.removeAttribute('data-vx-glass-rim')
  el.removeAttribute('data-vx-glass-float')
  el.removeAttribute('data-vx-glass-light')
  el.removeAttribute('data-vx-glass-mode')
  el.removeAttribute('data-vx-glass-frozen')
  state.modeMarked.delete(el)
  state.frozen.delete(el)
  if (state.inlined.delete(el)) clearInline(el)
  clearLight(el)
  watchGeometry(state, el, false)
}

function isPluginOwned(el: Element, ignoreIds: readonly string[]): boolean {
  // Derived from PLUGIN_SURFACE_MANIFEST (plus `.vx-root` / `.vx-dialog-mask`):
  // a new manifest surface is automatically excluded from host discovery.
  return el.closest(PLUGIN_OWNED_SELECTOR) !== null
    || ignoreIds.includes(el.id)
    || el.id === 'vx-ambient'
    || el.id === GLASS_DEFS_ID
}

function hasGlassAncestor(el: HTMLElement): boolean {
  let node: HTMLElement | null = el.parentElement
  while (node !== null) {
    if (node.hasAttribute('data-vx-glass')) return true
    node = node.parentElement
  }
  return false
}

function isFloatingSurface(el: HTMLElement): boolean {
  return el.matches("[role='dialog'], [role='menu'], [role='tooltip'], [role='listbox'], [role='alertdialog'], [data-menu-material]")
}

function isPluginSurfaceKind(kind: string | null): kind is PluginSurfaceKind {
  return kind !== null && PLUGIN_SURFACE_MANIFEST.some((entry) => entry.id === kind)
}

const HOST_GLASS_KINDS: readonly HostGlassKind[] = [
  'surface', 'sidebar', 'panel', 'dialog', 'menu', 'tooltip', 'toast', 'card', 'input', 'composer',
]

function isHostGlassKind(kind: string | null): kind is HostGlassKind {
  return kind !== null && (HOST_GLASS_KINDS as readonly string[]).includes(kind)
}

/** Host kind recorded on a surface, or the plugin kind resolved from the
 * manifest. */
function surfaceKindOf(el: HTMLElement): string | null {
  const hostKind = el.getAttribute('data-vx-glass')
  if (hostKind !== null) return hostKind
  return pluginSurfaceKindOf(el)
}

/** Pointer highlight belongs to the outermost material face: raised cards and
 * inputs pass the light up to their base panel/sheet, while floating surfaces
 * and the composer own it directly (the composer's raised family draws its
 * own pointer-following highlight and directional rim). The decision for
 * plugin-owned surfaces comes from `pluginSurfacePolicy`. */
function lightTargetFor(surface: HTMLElement): HTMLElement | null {
  const kind = surfaceKindOf(surface)
  if (isPluginSurfaceKind(kind) && pluginSurfacePolicy(kind).pointerHighlight) return surface
  if (kind === 'composer') return surface
  const raised = kind === 'card' || kind === 'input' || surface.matches(SETTINGS_CARD_SELECTOR)
    || (isPluginSurfaceKind(kind) && pluginSurfaceRole(kind) === 'raised')
  if (!raised) return surface
  const base = surface.closest("[data-vx-glass='panel'], [data-vx-glass='sidebar'], [data-vx-glass='surface']")
  if (base instanceof HTMLElement) return base
  const sheet = surface.closest(pluginSurfaceSelector(['settings-sheet']))
  return sheet instanceof HTMLElement ? sheet : null
}

function prefersReducedMotion(view: Window | null): boolean {
  try {
    return view !== null
      && typeof view.matchMedia === 'function'
      && view.matchMedia('(prefers-reduced-motion: reduce)').matches === true
  } catch {
    return false
  }
}

/** Structural shells and base kinds never carry a filter or rim. */
function isBaseKind(kind: string | null): boolean {
  if (kind === 'surface' || kind === 'sidebar' || kind === 'panel') return true
  return isPluginSurfaceKind(kind) && pluginSurfaceRole(kind) === 'base'
}

/** Raised surfaces use the soft multi-stop card edge instead of a hard 1px
 * `::after` specular ring; structural shells stay rim-free, while a floating
 * base panel (the settings sheet) keeps the directional base rim. Plugin
 * surfaces follow `pluginSurfacePolicy`: only floating plugin layers take the
 * engine's rim attribute (raised/base plugin surfaces render their own rim in
 * CSS). */
function isRimlessTarget(kind: string | null, floating: boolean): boolean {
  if (isPluginSurfaceKind(kind)) {
    const policy = pluginSurfacePolicy(kind)
    // Only floating plugin layers take the engine's rim attribute; raised/base
    // surfaces render their own rim in CSS and flat surfaces have none.
    return policy.rim === 'none' || policy.backdrop !== 'floating'
  }
  if (kind === 'surface' || kind === 'sidebar') return true
  if (kind === 'card' || kind === 'input' || kind === 'composer') return true
  if (kind === 'panel') return !floating
  return false
}

/** A host Modal can carry an inline `backdrop-filter: none`; never overwrite
 * it (and never lens that surface). */
function hasInlineBackdropFilter(el: HTMLElement): boolean {
  try {
    return el.style.getPropertyValue('backdrop-filter') !== ''
      || el.style.getPropertyValue('-webkit-backdrop-filter') !== ''
  } catch {
    return false
  }
}

/**
 * Paint order of a surface, read from the real hit-test stack at its centre:
 * the lower the index, the later it paints. A z-index alone is not enough —
 * a plugin popover inherits its stacking from `.vx-root`, not from itself.
 */
function paintOrderOf(
  el: HTMLElement,
  rect: DOMRect,
  doc: Document,
  styleOf: (el: Element) => CSSStyleDeclaration,
): number {
  const x = rect.left + rect.width / 2
  const y = rect.top + rect.height / 2
  const stack = doc.elementsFromPoint(x, y)
  for (let i = 0; i < stack.length; i++) {
    const hit = stack[i]
    if (hit === el || el.contains(hit)) return i
  }
  // Not hit at its own centre (covered, or outside the viewport): fall back to
  // the declared z-index so the order is still deterministic.
  const z = parseFloat(styleOf(el).zIndex)
  return stack.length + 1000 - (Number.isFinite(z) ? z : 0)
}

function rectsIntersect(a: DOMRect, b: DOMRect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

/** Intersection area as a fraction of the smaller rect (0 when either is empty). */
function rectOverlapRatio(a: DOMRect, b: DOMRect): number {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
  const smaller = Math.min(a.width * a.height, b.width * b.height)
  return smaller > 0 ? (width * height) / smaller : 0
}

/** DOM depth from the document root: the outermost wrapper has the smallest value. */
function domDepth(el: Element): number {
  let depth = 0
  let node: Element | null = el.parentElement
  while (node !== null) {
    depth++
    node = node.parentElement
  }
  return depth
}

function runSync(state: EngineState, force = false, reevaluateHosts = false, scope: SyncScope = 'full', sliceGrid = false): void {
  const options = state.options
  const doc = state.doc
  const view = doc.defaultView
  if (options === null || view === null) return
  // A hidden tab does not need the scan, but an explicit sync (a repaint, a
  // theme flip) must always run: a document can report itself hidden while it
  // is still being laid out, and skipping it would leave the material unset.
  if (doc.hidden === true && !force) return
  // A resize gesture is in flight: let it settle before rebuilding SDF maps.
  if (!force && state.resizeTimer !== null) return
  // Surface geometry may have moved since the last pointer frame; the next
  // pointer rAF reads one fresh rect and caches it again.
  state.lightRect = null
  if (state.lightSurface !== null && !state.lightSurface.isConnected) state.lightSurface = null
  // Merge computed-style reads across the whole pass: host grid sampling hits
  // the same element dozens of times, and every surface reads several styles.
  const styleCache = new Map<Element, CSSStyleDeclaration>()
  const styleOf = (el: Element): CSSStyleDeclaration => {
    let cached = styleCache.get(el)
    if (cached === undefined) {
      cached = view.getComputedStyle(el)
      styleCache.set(el, cached)
    }
    return cached
  }
  const pseudoCache = new Map<Element, { after?: string; before?: string }>()
  const pseudoContent = (el: HTMLElement, pseudo: '::after' | '::before'): string => {
    let entry = pseudoCache.get(el)
    if (entry === undefined) {
      entry = {}
      pseudoCache.set(el, entry)
    }
    let value = entry[pseudo === '::after' ? 'after' : 'before']
    if (value === undefined) {
      value = view.getComputedStyle(el, pseudo).content
      if (pseudo === '::after') entry.after = value
      else entry.before = value
    }
    return value
  }

  // 1. host surfaces
  const hostScan = scope !== 'plugin'
  const viewport = { width: view.innerWidth || 1280, height: view.innerHeight || 800 }
  const ignoreIds = options.ignoreIds ?? []
  let gridRowStart = 0
  let gridRowEnd = HOST_SCAN_ROWS
  if (scope === 'full' && sliceGrid) {
    if (state.gridTimer !== null) {
      clearTimeout(state.gridTimer)
      state.gridTimer = null
    }
    const start = state.gridRow
    const end = Math.min(HOST_SCAN_ROWS, start + GRID_ROWS_PER_SLICE)
    gridRowStart = start
    gridRowEnd = end
    if (end >= HOST_SCAN_ROWS) {
      state.gridRow = 0
    } else {
      state.gridRow = end
      state.gridTimer = setTimeout(() => {
        state.gridTimer = null
        if (state.options !== null && state.doc.hidden !== true) {
          runSync(state, false, false, 'full', true)
        }
      }, GRID_SLICE_FOLLOWUP_MS)
    }
  } else if (scope === 'full') {
    if (state.gridTimer !== null) {
      clearTimeout(state.gridTimer)
      state.gridTimer = null
    }
    state.gridRow = 0
  }
  const targets: HostGlassTarget[] = hostScan && options.hostSurfaces && options.fills.length > 0
    ? scanHostSurfaces({
      doc, viewport, fills: options.fills, styleOf,
      skipOfficialMenus: options.liquid,
      floatingOnly: scope === 'floating',
      gridRowStart,
      gridRowEnd,
      ignore: (el) => isPluginOwned(el, ignoreIds)
        || (!options.liquid && el.closest(HOST_COMPOSER_SELECTOR) !== null),
    })
    : []
  const preserved: HostGlassTarget[] = []
  if (hostScan && options.hostSurfaces && options.fills.length > 0) {
    // Keep surfaces already carrying our tag even when a scan cannot see them
    // (our own stylesheet replaced their background, or a modal covers the
    // viewport) and across a fill-set change (light/dark theme switch). Dropping
    // and re-adding the tag flickers every base shell's fill/shadow, the
    // settings sheet's material, and lost the full-window frame until a sidebar
    // collapse/expand forced a rediscovery.
    const known = new Set(targets.map((target) => target.el))
    for (const el of state.tagged) {
      if (!el.isConnected || known.has(el)) continue
      const kind = el.getAttribute('data-vx-glass')
      if (!isHostGlassKind(kind)) continue
      if (scope !== 'floating' && el.matches(HOST_STRUCTURAL_SHELL_SELECTOR)) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 8 || rect.height < 8) continue
      preserved.push({ el, kind, floating: el.hasAttribute('data-vx-glass-float') })
      known.add(el)
    }
  }
  // Deterministic base-shell ownership: host shells nest wrapper + inner root
  // with the same translucent fill and nearly identical rect (sidebar column +
  // inner sidebar root). Group non-floating base candidates of the same kind
  // and region and keep exactly the outermost element (smallest DOM depth), so
  // light/dark switches, resize, sidebar collapse/expand and settings
  // open/close always resolve to the same owner without untag/retag churn.
  // A genuinely different region (full-window frame vs sidebar/centre panel)
  // still keeps its own owner.
  const mergedTargets: HostGlassTarget[] = []
  const baseGroups: Array<{ kind: HostGlassKind; rect: DOMRect; items: Array<{ target: HostGlassTarget; depth: number; order: number }> }> = []
  let targetOrder = 0
  for (const target of [...preserved, ...targets]) {
    const base = target.kind === 'surface' || target.kind === 'sidebar' || target.kind === 'panel'
    if (!base || target.floating) {
      mergedTargets.push(target)
      targetOrder++
      continue
    }
    const rect = target.el.getBoundingClientRect()
    const kind = target.kind
    const item = { target: { el: target.el, kind, floating: target.floating }, depth: domDepth(target.el), order: targetOrder++ }
    const group = baseGroups.find((candidate) => candidate.kind === kind && rectOverlapRatio(candidate.rect, rect) >= 0.9)
    if (group !== undefined) group.items.push(item)
    else baseGroups.push({ kind, rect, items: [item] })
  }
  for (const group of baseGroups) {
    group.items.sort((a, b) => a.depth - b.depth || a.order - b.order)
    mergedTargets.push(group.items[0].target)
  }
  const next = new Set<HTMLElement>()
  if (!hostScan) {
    for (const el of state.tagged) if (el.isConnected) next.add(el)
  }
  for (const target of mergedTargets) {
    // A host surface with its own inline backdrop-filter (Modal's inline
    // `backdrop-filter: none`) is left completely untouched: no tag, no float,
    // no rim, no ::after.
    if (hasInlineBackdropFilter(target.el) && !state.inlined.has(target.el)) {
      target.el.removeAttribute('data-vx-glass')
      target.el.removeAttribute('data-vx-glass-rim')
      target.el.removeAttribute('data-vx-glass-float')
      target.el.removeAttribute('data-vx-glass-light')
      target.el.removeAttribute('data-vx-glass-mode')
      state.modeMarked.delete(target.el)
      state.tagged.delete(target.el)
      continue
    }
    const alreadyTagged = target.el.hasAttribute('data-vx-glass')
    // The settings dialog's first-frame material is painted by our stylesheet
    // (keyed on the stable dialog selector + root material class), not by the
    // host. Its computed backdrop-filter is therefore ours; do not classify it
    // as a host-provided blur and skip tagging (frost's pre-tag blur(24px)
    // would otherwise leave the dialog untagged).
    const settingsDialog = target.el.matches("[role='dialog'][data-shortcut-modal='settings']")
    let selfBlur: string
    if (alreadyTagged && reevaluateHosts) {
      // Read the host's own filter without our tagged stylesheet rule active.
      const savedKind = target.el.getAttribute('data-vx-glass')
      const savedFloat = target.el.getAttribute('data-vx-glass-float')
      target.el.removeAttribute('data-vx-glass')
      target.el.removeAttribute('data-vx-glass-float')
      styleCache.delete(target.el)
      selfBlur = settingsDialog ? 'none' : styleOf(target.el).backdropFilter
      if (savedKind !== null) target.el.setAttribute('data-vx-glass', savedKind)
      if (savedFloat !== null) target.el.setAttribute('data-vx-glass-float', savedFloat)
      styleCache.delete(target.el)
    } else {
      selfBlur = alreadyTagged || settingsDialog ? 'none' : styleOf(target.el).backdropFilter
    }
    if (!keepsHostSurface(alreadyTagged, options.liquid, selfBlur, reevaluateHosts)) continue
    next.add(target.el)
    if (target.el.getAttribute('data-vx-glass') !== target.kind) target.el.setAttribute('data-vx-glass', target.kind)
    // Floating layers may blur what is behind them (conversation, other
    // panels). Persistent shells sit directly on the page-level animated
    // background, and blurring them erases that animation — so the stylesheet
    // gives the two groups different budgets, keyed by this attribute.
    if (target.floating) {
      if (target.el.getAttribute('data-vx-glass-float') !== '1') target.el.setAttribute('data-vx-glass-float', '1')
    } else if (target.el.hasAttribute('data-vx-glass-float')) {
      target.el.removeAttribute('data-vx-glass-float')
    }
    // Base shells (frame/sidebar/panel) only keep fill, border and shadows;
    // the specular rim belongs to raised/floating surfaces where a
    // pseudo-element is free. `inset: 0` resolves against the nearest
    // positioned ancestor, hence the static-position check.
    if (isRimlessTarget(target.kind, target.floating)) {
      if (target.el.hasAttribute('data-vx-glass-rim')) target.el.removeAttribute('data-vx-glass-rim')
    } else {
      const positioned = styleOf(target.el).position !== 'static'
      const free = (pseudo: '::after' | '::before'): boolean => {
        const content = pseudoContent(target.el, pseudo)
        return content === 'none' || content === 'normal' || content === '""'
      }
      const rim = rimPseudoFor(positioned, free('::after'), free('::before'))
      if (rim !== 'none') {
        if (target.el.getAttribute('data-vx-glass-rim') !== rim) target.el.setAttribute('data-vx-glass-rim', rim)
      } else if (target.el.hasAttribute('data-vx-glass-rim')) {
        target.el.removeAttribute('data-vx-glass-rim')
      }
    }
    // Base shells drive their pointer highlight through a dedicated composited
    // pseudo-element (transform-only) so pointer movement never repaints the
    // panel's fill/shadow. Pick a free pseudo that is not used by the rim.
    if (isBaseKind(target.kind)) {
      const positioned = styleOf(target.el).position !== 'static'
      const free = (pseudo: '::after' | '::before'): boolean => {
        const content = pseudoContent(target.el, pseudo)
        return content === 'none' || content === 'normal' || content === '""'
      }
      const rim = target.el.getAttribute('data-vx-glass-rim')
      let light = 'none'
      if (positioned) {
        if (rim !== 'after' && free('::after')) light = 'after'
        else if (rim !== 'before' && free('::before')) light = 'before'
        else if (rim !== 'after' && free('::after')) light = 'after'
      }
      if (light === 'none') {
        if (target.el.hasAttribute('data-vx-glass-light')) target.el.removeAttribute('data-vx-glass-light')
      } else if (target.el.getAttribute('data-vx-glass-light') !== light) {
        target.el.setAttribute('data-vx-glass-light', light)
      }
    } else if (target.el.hasAttribute('data-vx-glass-light')) {
      target.el.removeAttribute('data-vx-glass-light')
    }
  }
  for (const el of Array.from(state.tagged)) {
    if (!next.has(el) || !el.isConnected) untag(el, state)
  }
  state.tagged = next

  // 2. per-surface material
  //
  // Liquid refraction is handed out topmost-first and never twice in an
  // overlapping cluster: two surfaces that both sample the backdrop through an
  // SVG displacement filter stall Chromium's compositor outright (measured:
  // a menu over a glass panel stops producing frames), and Apple's own
  // guidance is "no glass on glass". The loser of an overlap keeps the liquid
  // body, rim and pointer highlight and only loses the lens.
  const reducedMotion = prefersReducedMotion(view)
  const displacement = options.displacement !== false && !reducedMotion
  const used = new Set<string>()
  const entries: Array<{ el: HTMLElement; rect: DOMRect; area: number; kind: string | null; paintOrder: number }> = []
  const matched = new Set<HTMLElement>()
  for (const el of doc.querySelectorAll<HTMLElement>(SURFACE_SELECTOR)) {
    if (!el.isConnected) continue
    const rect = el.getBoundingClientRect()
    if (rect.width < 8 || rect.height < 8) {
      // A collapsed surface must not keep a lens inline style whose filter
      // definition is about to be dropped from the defs node.
      untag(el, state)
      state.tagged.delete(el)
      continue
    }
    matched.add(el)
    entries.push({
      el,
      rect,
      area: rect.width * rect.height,
      kind: surfaceKindOf(el),
      paintOrder: paintOrderOf(el, rect, doc, styleOf),
    })
  }
  // A surface that was lensed and has since been removed from the document
  // never reaches the loop below, so its inline filter and observer would leak
  // for the rest of the session (popovers and menus open and close constantly).
  for (const stale of Array.from(state.inlined)) {
    if (matched.has(stale) && stale.isConnected) continue
    clearInline(stale)
    clearLight(stale)
    stale.removeAttribute('data-vx-glass-mode')
    state.modeMarked.delete(stale)
    watchGeometry(state, stale, false)
    state.inlined.delete(stale)
  }
  for (const marked of Array.from(state.modeMarked)) {
    if (marked.isConnected) continue
    marked.removeAttribute('data-vx-glass-mode')
    state.modeMarked.delete(marked)
  }
  entries.sort((a, b) => a.paintOrder - b.paintOrder)
  const claimed: DOMRect[] = []
  for (const entry of entries) {
    const { el, rect, area, kind } = entry
    const pluginKind = pluginSurfaceKindOf(el)
    const pluginPolicy = pluginKind !== null ? pluginSurfacePolicy(pluginKind) : null
    const settingsPage = el.matches(pluginSurfaceSelector(['settings-sheet']))
    const settingsCard = el.matches(SETTINGS_CARD_SELECTOR)
    const floating = pluginPolicy !== null
      ? pluginPolicy.role === 'floating'
      : (!settingsPage && !settingsCard && isFloatingSurface(el))
    if (pluginPolicy !== null && pluginPolicy.fill === 'none') {
      // A policy with no fill is flat: never tag or lens it even if a selector
      // matches. This keeps role changes observable in production.
      state.frozen.delete(el)
      if (state.inlined.delete(el)) clearInline(el)
      el.removeAttribute('data-vx-glass-mode')
      state.modeMarked.delete(el)
      watchGeometry(state, el, false)
      continue
    }
    // The settings sheet is a plugin surface, but when it sits inside a host
    // panel that already carries glass it must not stack a second lens: its
    // own material is the clear fill plus the panel's material.
    const nested = settingsPage && hasGlassAncestor(el)
    const blocked = backdropRootBlocked(el, view, styleOf)
    // Only a host-provided inline filter blocks the lens; our own lensed
    // surface carries an inline url(#vx-lg-…) chain between scans.
    const inlineFilter = !state.inlined.has(el) && hasInlineBackdropFilter(el)
    const overlaps = claimed.some((other) => rectsIntersect(other, rect))
    const policyAllowsLens = pluginPolicy === null || pluginPolicy.lens
    const wantLiquid = policyAllowsLens && lensEligible({
      liquid: options.liquid,
      displacement,
      floating,
      blocked: blocked || inlineFilter,
      nested,
      overlaps,
      kind,
      area,
      claimedCount: claimed.length,
    })
    if (wantLiquid) {
      const radius = parseFloat(styleOf(el).borderTopLeftRadius) || 0
      const geometry = liquidGeometry(rect.width, rect.height, radius, 'floating')
      const id = liquidFilterId(geometry)
      if (ensureFilter(state, id, geometry)) {
        used.add(id)
        claimed.push(rect)
        const chain = liquidFilterChain(id, liquidBlurForArea(area), options.dark)
        // Writing an identical inline value still invalidates style for the
        // subtree, and this runs on every DOM mutation while a turn streams.
        if (el.style.getPropertyValue('backdrop-filter') !== chain) {
          el.style.setProperty('backdrop-filter', chain)
          el.style.setProperty('-webkit-backdrop-filter', chain)
        }
        state.inlined.add(el)
        const mode = surfaceMode(options.liquid, true)
        if (el.getAttribute('data-vx-glass-mode') !== mode) el.setAttribute('data-vx-glass-mode', mode)
        state.modeMarked.add(el)
      }
    } else {
      state.frozen.delete(el)
      if (state.inlined.delete(el)) clearInline(el)
      const mode = surfaceMode(options.liquid, false)
      if (el.getAttribute('data-vx-glass-mode') !== mode) el.setAttribute('data-vx-glass-mode', mode)
      state.modeMarked.add(el)
      // A dialog scanned while its fade-in mask still has opacity < 1 is
      // rejected as blocked; unblock and rescans when the entry animation
      // settles so the lens is evaluated once and not lost permanently.
      if (blocked && !inlineFilter && policyAllowsLens && options.liquid && displacement && floating && !nested && !overlaps) {
        watchAncestorAnimation(state, el, styleOf)
      }
    }
    // Only potential lens candidates (or a surface still carrying an inline
    // lens) take part in displacement geometry decisions; static shells and
    // frost-only cards do not need a ResizeObserver.
    watchGeometry(state, el, watchesGeometry({
      liquid: options.liquid,
      displacement,
      floating,
      kind,
      blocked,
      nested,
    }))
  }
  for (const el of Array.from(state.observed)) {
    if (!matched.has(el) || !el.isConnected) watchGeometry(state, el, false)
  }

  // 3. keep a bounded LRU of filter definitions: referenced filters always
  // survive, and the most recently created unused ones cover resize gestures
  // and repeated open/close geometry without re-encoding the SDF map.
  if (state.defs !== null) {
    const children = Array.from(state.defs.children)
    const keep = new Set<string>(used)
    for (let i = children.length - 1; i >= 0 && keep.size < GLASS_FILTER_CACHE_SIZE; i--) {
      const id = children[i].getAttribute('id')
      if (id !== null && !keep.has(id)) keep.add(id)
    }
    for (const child of children) {
      const id = child.getAttribute('id')
      if (id === null || !keep.has(id)) child.remove()
    }
  }

  // The shell can mount after the first paint (or while the window is still
  // hidden), so an early pass can legitimately find nothing. Re-check a few
  // times instead of leaving the page untagged until the next DOM mutation.
  if (next.size === 0 && state.healAttempts < 3) {
    const attempt = ++state.healAttempts
    if (state.healTimer !== null) clearTimeout(state.healTimer)
    state.healTimer = setTimeout(() => {
      state.healTimer = null
      if (state.options !== null) runSync(state, true)
    }, 200 * attempt)
  } else if (next.size > 0) {
    state.healAttempts = 0
  }
}

function hasElementNode(nodes: NodeList): boolean {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]?.nodeType === 1) return true
  }
  return false
}

/** Re-evaluate a floating surface once after an ancestor entry animation
 *  settles. During `.vx-dialog-mask` fade-in the ancestor opacity is < 0.999,
 *  which blocks the backdrop root; if a scan already ran in that window the
 *  surface would otherwise stay on `liquid-body` forever because no DOM
 *  mutation follows the animation. */
function watchAncestorAnimation(
  state: EngineState,
  el: HTMLElement,
  styleOf: (el: Element) => CSSStyleDeclaration,
): void {
  if (state.animationWatched.has(el)) return
  let node: HTMLElement | null = el.parentElement
  while (node !== null && node !== state.doc.body) {
    let running: Animation[] = []
    try {
      if (typeof node.getAnimations === 'function') running = node.getAnimations()
    } catch { /* unsupported */ }
    const style = styleOf(node)
    const cssAnimated = (style.animationName !== undefined && style.animationName !== 'none' && style.animationName !== '')
      || (style.transitionDuration !== undefined && style.transitionDuration !== '' && style.transitionDuration !== '0s')
    if (running.length > 0 || cssAnimated) {
      state.animationWatched.add(el)
      let done = false
      const recheck = (): void => {
        if (done) return
        done = true
        state.animationWatched.delete(el)
        try {
          node?.removeEventListener('animationend', recheck)
          node?.removeEventListener('transitionend', recheck)
        } catch { /* node detached */ }
        if (state.options === null || !el.isConnected) return
        let nextScope: SyncScope = 'plugin'
        if (state.timer !== null) {
          // Never downgrade or drop a pending wider scan (for example the host
          // settings dialog insertion waiting for its floating/full pass).
          nextScope = maxSyncScope(nextScope, state.timerScope)
          clearTimeout(state.timer)
          state.timer = null
          state.timerDelay = 0
          state.timerScope = 'full'
          state.mutationCount = 0
        }
        // The host surfaces did not change when a dialog faded in; a
        // plugin-only pass evaluates the newly unblocked lens without paying
        // for the 14×9 host colour grid.
        runSync(state, true, false, nextScope, nextScope === 'full')
      }
      try {
        node.addEventListener('animationend', recheck, { once: true })
        node.addEventListener('transitionend', recheck, { once: true })
      } catch { /* fake DOM */ }
      for (const animation of running) {
        if (typeof animation.finished?.then === 'function') animation.finished.then(recheck).catch(() => {})
      }
      return
    }
    node = node.parentElement
  }
}

function schedule(state: EngineState, scope: SyncScope = 'full'): void {
  if (state.doc.hidden === true) return
  const now = Date.now()
  if (now - state.mutationWindowStart > STREAM_MUTATION_WINDOW_MS) {
    state.mutationWindowStart = now
    state.mutationCount = 0
  }
  state.mutationCount++
  // Continuous DOM churn (a streaming turn) widens the coalescing window, so
  // the scan runs a few times per second instead of every 250 ms.
  const delay = state.mutationCount >= STREAM_MUTATION_BURST ? STREAM_THROTTLE_MS : SYNC_THROTTLE_MS
  const fire = (): void => {
    const nextScope = state.timerScope
    state.timer = null
    state.timerDelay = 0
    state.timerScope = 'full'
    state.mutationCount = 0
    runSync(state, false, false, nextScope, nextScope === 'full')
  }
  if (state.timer !== null) {
    if (SYNC_SCOPE_RANK[scope] > SYNC_SCOPE_RANK[state.timerScope]) state.timerScope = scope
    if (delay > state.timerDelay) {
      clearTimeout(state.timer)
      state.timerDelay = delay
      state.timer = setTimeout(fire, delay)
    }
    return
  }
  state.timerDelay = delay
  state.timerScope = scope
  state.timer = setTimeout(fire, delay)
}

/** Newly inserted plugin overlays and host floating layers are scanned on the
 * next animation frame so their lens/rim/light attributes exist for the first
 * painted frame instead of appearing after the 250ms mutation throttle
 * (measured 254–261ms after open — after the 180ms entrance animation ended).
 * The pass is plugin/floating scoped and never walks the 14×9 host grid. */
function scheduleFastPass(state: EngineState, scope: SyncScope): void {
  if (state.doc.hidden === true) return
  if (state.fastScope !== null) {
    state.fastScope = maxSyncScope(state.fastScope, scope)
    return
  }
  state.fastScope = scope
  const fire = (): void => {
    state.fastRaf = null
    state.fastTimer = null
    const next = state.fastScope ?? 'plugin'
    state.fastScope = null
    if (state.options === null || state.doc.hidden === true) return
    runSync(state, false, false, next, false)
  }
  const view = state.doc.defaultView
  if (view !== null && typeof view.requestAnimationFrame === 'function') {
    state.fastRaf = view.requestAnimationFrame(fire)
  } else {
    state.fastTimer = setTimeout(fire, 16)
  }
}

function scheduleResize(state: EngineState, scope: SyncScope = 'full'): void {
  if (state.doc.hidden === true) return
  if (SYNC_SCOPE_RANK[scope] > SYNC_SCOPE_RANK[state.resizeScope]) state.resizeScope = scope
  if (state.resizeTimer !== null) clearTimeout(state.resizeTimer)
  state.resizeTimer = setTimeout(() => {
    let nextScope = state.resizeScope
    state.resizeScope = 'plugin'
    state.resizeTimer = null
    if (state.doc.hidden === true) return
    if (state.timer !== null) {
      nextScope = maxSyncScope(nextScope, state.timerScope)
      clearTimeout(state.timer)
      state.timer = null
      state.timerScope = 'full'
    }
    runSync(state, true, false, nextScope, nextScope === 'full')
  }, GLASS_RESIZE_SETTLE_MS)
}

/** A geometry change on a plugin-owned or already-tagged surface never changes
 *  host base-shell ownership, so its resize resync can stay off the colour
 *  grid. Only an untagged host element needs the full scan. */
function resizeScopeOf(state: EngineState, entries: readonly ResizeObserverEntry[] | undefined): SyncScope {
  if (entries === undefined) return 'full'
  for (const entry of entries) {
    const target = entry.target
    if (target.nodeType !== 1) continue
    const el = target as HTMLElement
    if (insidePluginRoot(el) || state.tagged.has(el)) continue
    try {
      if (el.closest(HOST_FLOATING_SELECTOR) !== null) continue
    } catch { /* unsupported selector */ }
    return 'full'
  }
  return 'plugin'
}

/** Lightweight tag for newly inserted plugin overlays: only marks the mode
 *  attribute the surfaces already expect (no layout/style reads). The
 *  throttled pass still evaluates rims, lenses and host surfaces. */
function markInsertedOverlays(state: EngineState, records: MutationRecord[]): void {
  const options = state.options
  if (options === null) return
  const mode = surfaceMode(options.liquid, false)
  for (const record of records) {
    if (record.type !== 'childList') continue
    for (let i = 0; i < record.addedNodes.length; i++) {
      const node = record.addedNodes[i]
      if (node === undefined || node === null || node.nodeType !== 1) continue
      const el = node as Element
      try {
        if (el.matches(PLUGIN_OVERLAY_SELECTOR)) {
          if (el.getAttribute('data-vx-glass-mode') !== mode) el.setAttribute('data-vx-glass-mode', mode)
        }
        for (const child of Array.from(el.querySelectorAll(PLUGIN_OVERLAY_SELECTOR))) {
          if (child.getAttribute('data-vx-glass-mode') !== mode) child.setAttribute('data-vx-glass-mode', mode)
        }
      } catch { /* unsupported selector */ }
    }
  }
}

function insidePluginRoot(el: Element | null): boolean {
  if (el === null) return false
  try {
    // Use the full plugin-owned set (roots + manifest surfaces): toasts and
    // dialogs can be portalled outside `.vx-root`.
    return el.closest(PLUGIN_OWNED_SELECTOR) !== null
  } catch {
    return false
  }
}

function isHostFloatingElement(el: Element): boolean {
  try {
    return el.matches(HOST_FLOATING_SELECTOR) || el.querySelector(HOST_FLOATING_SELECTOR) !== null
  } catch {
    return false
  }
}

/** Classify one relevant mutation so a plugin dialog/popover insertion skips
 *  the expensive host colour grid instead of forcing a full scan. */
function mutationScopeOf(record: MutationRecord): SyncScope {
  const target = record.target
  const targetEl = target.nodeType === 1
    ? target as Element
    : target.parentElement
  const targetPlugin = insidePluginRoot(targetEl)
  const nodes: Element[] = []
  for (const list of [record.addedNodes, record.removedNodes]) {
    for (let i = 0; i < list.length; i++) {
      const node = list[i]
      if (node !== undefined && node !== null && node.nodeType === 1) nodes.push(node as Element)
    }
  }
  if (targetPlugin) return 'plugin'
  if (nodes.length > 0 && nodes.every((el) => insidePluginRoot(el))) return 'plugin'
  if (targetEl !== null) {
    try {
      if (targetEl.closest(HOST_FLOATING_SELECTOR) !== null) return 'floating'
    } catch { /* unsupported selector */ }
  }
  if (nodes.some((el) => isHostFloatingElement(el))) return 'floating'
  if (targetEl !== null) {
    // Host base shells live under #root; body-level portals (menus, backdrops,
    // modals) only add floating layers and never need the 14×9 colour grid.
    try {
      const root = targetEl.ownerDocument.getElementById('root')
      if (root !== null && targetEl !== root && !root.contains(targetEl)) {
        const addsRoot = nodes.some((el) => el.id === 'root' || el.querySelector('#root') !== null)
        if (!addsRoot) return 'floating'
      }
    } catch { /* fall through to full */ }
  }
  return 'full'
}

function createState(doc: Document): EngineState {
  const state: EngineState = {
    doc,
    defs: null,
    options: null,
    tagged: new Set(),
    inlined: new Set(),
    modeMarked: new Set(),
    observed: new Set(),
    resize: null,
    mutation: null,
    onPointer: null,
    onMotionChange: null,
    motionQuery: null,
    onVisibility: null,
    healTimer: null,
    healAttempts: 0,
    timer: null,
    timerDelay: 0,
    timerScope: 'full',
    resizeTimer: null,
    resizeScope: 'plugin',
    gridRow: 0,
    gridTimer: null,
    fastRaf: null,
    fastTimer: null,
    fastScope: null,
    mutationCount: 0,
    mutationWindowStart: 0,
    pendingPointer: null,
    lightSurface: null,
    lightRect: null,
    pointerIdle: null,
    lastPointerAt: 0,
    motionActive: false,
    frozen: new Set(),
    animationWatched: new WeakSet<Element>(),
    lastOptionsKey: '',
    lastRunAt: 0,
    lastLiquid: null,
  }
  if (typeof ResizeObserver === 'function') {
    state.resize = new ResizeObserver((entries) => scheduleResize(state, resizeScopeOf(state, entries)))
  }
  // The appearance painter calls `syncGlassDocument` on every slider tick; a
  // full scan per tick is wasted work, so an unchanged input within the
  // throttle window is coalesced into one scheduled run.
  state.lastOptionsKey = ''
  state.lastRunAt = 0
  if (typeof MutationObserver === 'function' && doc.body !== null) {
    state.mutation = new MutationObserver((records) => {
      let scope: SyncScope | null = null
      for (const record of records) {
        if (state.defs !== null && state.defs.contains(record.target)) continue
        // Streaming text updates arrive as characterData or element-free
        // childList records; they cannot change surface geometry or material.
        if (record.type === 'characterData') continue
        if (record.type === 'childList'
          && !hasElementNode(record.addedNodes) && !hasElementNode(record.removedNodes)) continue
        const next = mutationScopeOf(record)
        if (scope === null || SYNC_SCOPE_RANK[next] > SYNC_SCOPE_RANK[scope]) scope = next
        if (scope === 'full') break
      }
      // Never run the scan in the mutation microtask: doing so forced
      // synchronous style/layout for a freshly inserted overlay and produced
      // 60ms+ long tasks. The pass stays throttled, and its scope keeps
      // plugin-only overlay insertions from running the 14×9 host grid.
      // First-frame settings material comes from the stylesheet pre-rule;
      // dialogs blocked by their fade-in are rechecked on animationend.
      if (scope !== null) {
        markInsertedOverlays(state, records)
        if (scope === 'plugin' || scope === 'floating') scheduleFastPass(state, scope)
        schedule(state, scope)
      }
    })
    state.mutation.observe(doc.body, { childList: true, subtree: true })
  }
  const view = doc.defaultView
  if (view !== null) {
    state.onPointer = (event: PointerEvent): void => {
      // Pointer motion writes nothing per frame: record the latest position,
      // suspend floating filters once, and commit the highlight + full
      // material after the pointer settles. One self-rescheduling timer avoids
      // clearing and recreating a timeout on every move.
      // Use the cached media query: calling matchMedia on every pointermove is
      // measurable under software rendering.
      const reduced = state.motionQuery !== null ? state.motionQuery.matches : prefersReducedMotion(view)
      if (reduced) return
      state.pendingPointer = { x: event.clientX, y: event.clientY, target: event.target }
      state.lastPointerAt = performance.now()
      if (!state.motionActive) {
        state.motionActive = true
        freezeFloatingSurfaces(state)
      }
      if (state.pointerIdle === null) {
        const settle = (): void => {
          const idle = performance.now() - state.lastPointerAt
          if (idle < 150) {
            state.pointerIdle = setTimeout(settle, 150 - idle)
            return
          }
          state.pointerIdle = null
          settlePointer(state)
        }
        state.pointerIdle = setTimeout(settle, 150)
      }
    }
    doc.addEventListener('pointermove', state.onPointer, { passive: true })
    if (typeof view.matchMedia === 'function') {
      try {
        const query = view.matchMedia('(prefers-reduced-motion: reduce)')
        state.motionQuery = query
        state.onMotionChange = (): void => { if (state.options !== null) runSync(state, true) }
        if (typeof query.addEventListener === 'function') query.addEventListener('change', state.onMotionChange)
        else if (typeof query.addListener === 'function') query.addListener(state.onMotionChange)
      } catch { /* matchMedia unavailable */ }
    }
    // A window that starts hidden skips the mutation-driven scans (see
    // `runSync`), so coming back to the foreground must trigger one full pass.
    state.onVisibility = (): void => {
      if (doc.hidden) return
      runSync(state, true)
    }
    doc.addEventListener('visibilitychange', state.onVisibility)
  }
  return state
}

/**
 * Bring a document in line with the current material. Safe to call on every
 * appearance repaint: identical input re-tags nothing and creates no filter.
 */
export function syncGlassDocument(doc: Document, options: GlassSyncOptions): void {
  let state = engines.get(doc)
  if (state === undefined) {
    state = createState(doc)
    engines.set(doc, state)
  }
  const fillsKey = options.fills.map((fill) => `${fill.r},${fill.g},${fill.b},${fill.a}`).join(';')
  const key = `${options.liquid ? 1 : 0}|${options.displacement === false ? 0 : 1}|${options.dark ? 1 : 0}|${options.hostSurfaces ? 1 : 0}|${fillsKey}`
  const now = Date.now()
  const unchanged = key === state.lastOptionsKey && now - state.lastRunAt < SYNC_THROTTLE_MS
  const materialChanged = state.lastLiquid !== null && state.lastLiquid !== options.liquid
  state.options = options
  state.lastOptionsKey = key
  state.lastLiquid = options.liquid
  if (unchanged) {
    schedule(state)
    return
  }
  state.lastRunAt = now
  runSync(state, true, materialChanged)
}

/** Revert every page-global effect this engine installed in `doc`. */
export function disposeGlassDocument(doc: Document): void {
  const state = engines.get(doc)
  if (state === undefined) return
  engines.delete(doc)
  if (state.timer !== null) {
    clearTimeout(state.timer)
    state.timer = null
    state.timerDelay = 0
  }
  if (state.resizeTimer !== null) {
    clearTimeout(state.resizeTimer)
    state.resizeTimer = null
    state.resizeScope = 'plugin'
  }
  if (state.gridTimer !== null) {
    clearTimeout(state.gridTimer)
    state.gridTimer = null
  }
  if (state.fastTimer !== null) {
    clearTimeout(state.fastTimer)
    state.fastTimer = null
  }
  if (state.fastRaf !== null) {
    try { doc.defaultView?.cancelAnimationFrame(state.fastRaf) } catch { /* already gone */ }
    state.fastRaf = null
  }
  state.fastScope = null
  if (state.healTimer !== null) {
    clearTimeout(state.healTimer)
    state.healTimer = null
  }
  const view = doc.defaultView
  if (view !== null) {
    if (state.onPointer !== null) doc.removeEventListener('pointermove', state.onPointer)
  }
  if (state.motionQuery !== null && state.onMotionChange !== null) {
    try {
      if (typeof state.motionQuery.removeEventListener === 'function') state.motionQuery.removeEventListener('change', state.onMotionChange)
      else if (typeof state.motionQuery.removeListener === 'function') state.motionQuery.removeListener(state.onMotionChange)
    } catch { /* already removed */ }
  }
  if (state.onVisibility !== null) doc.removeEventListener('visibilitychange', state.onVisibility)
  if (state.pointerIdle !== null) { clearTimeout(state.pointerIdle); state.pointerIdle = null }
  state.motionActive = false
  for (const el of Array.from(state.frozen)) el.removeAttribute('data-vx-glass-frozen')
  state.frozen.clear()
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('[data-vx-glass-frozen]'))) {
    el.removeAttribute('data-vx-glass-frozen')
  }
  state.pendingPointer = null
  state.lightSurface = null
  state.lightRect = null
  state.resize?.disconnect()
  state.mutation?.disconnect()
  for (const el of Array.from(state.tagged)) untag(el, state)
  for (const el of Array.from(state.inlined)) {
    clearInline(el)
    clearLight(el)
    el.removeAttribute('data-vx-glass-mode')
    state.modeMarked.delete(el)
  }
  for (const el of Array.from(state.modeMarked)) {
    el.removeAttribute('data-vx-glass-mode')
    clearLight(el)
  }
  // Also sweep any marked plugin surface a previous pass tracked indirectly.
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('[data-vx-glass-mode]'))) {
    el.removeAttribute('data-vx-glass-mode')
  }
  state.tagged.clear()
  state.inlined.clear()
  state.modeMarked.clear()
  state.observed.clear()
  try { state.defs?.remove() } catch { /* node already gone */ }
  state.defs = null
}
