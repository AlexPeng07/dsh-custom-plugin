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

import { parseLegacyRgba, type Rgba } from '../shared/color.ts'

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
  | 'composer'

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

/** Stable host anchors for the composer dock. The card is the only material
 * owner; the seat is a structural shell that must stay filter-free. */
export const HOST_COMPOSER_SELECTOR = '[data-composer-card]'
export const HOST_COMPOSER_SEAT_SELECTOR = '[data-composer-seat]'

/** Plugin-owned visible surfaces and their material kind. Every selector that
 * takes the advanced-material family is listed here once; the role and optics
 * are decided in `glass-policy.ts` (pure, unit-tested). */
export type PluginSurfaceKind =
  | 'settings-sheet'
  | 'settings-card'
  | 'composer'
  | 'popover'
  | 'dialog'
  | 'toast'
  | 'small-button'
  | 'inline-button'
  | 'input'
  | 'raised-card'
  | 'row'
  | 'row-action'
  | 'table'
  | 'empty'
  | 'legacy-glass'

export interface PluginSurfaceManifestEntry {
  readonly id: PluginSurfaceKind
  readonly selector: string
  readonly surfaces: string
}

export const PLUGIN_SURFACE_MANIFEST: readonly PluginSurfaceManifestEntry[] = [
  { id: 'settings-sheet', selector: '.vx-settings-page', surfaces: '设置页底 / 设置面板' },
  { id: 'settings-card', selector: '.vx-card', surfaces: '设置卡片' },
  { id: 'composer', selector: "[data-vx-glass='composer']", surfaces: '输入区 composer 卡片' },
  { id: 'popover', selector: '.vx-popover', surfaces: '文件夹 / 余额 / 提示词 / 个性化浮层' },
  { id: 'dialog', selector: '.vx-dialog', surfaces: '命令面板 / 询问确认 / 批量归档 / 导出等对话框' },
  { id: 'toast', selector: '.vx-toast', surfaces: '提示 toast' },
  { id: 'small-button', selector: '.vx-foot-btn, .vx-button-secondary, .vx-button-ghost, .vx-btn:not(.vx-btn-danger), .vx-icon-button, .vx-segmented-item.on', surfaces: '侧栏底部按钮 / 次要与图标按钮 / 分段选中项' },
  { id: 'inline-button', selector: '.vx-header-btn, .vx-balance-text, .vx-chip, .vx-mmd-btn, .vx-mmd-live, .md-code-block button', surfaces: '顶部按钮与对话正文内按钮（个性化 / 提示词 / 额度 / turn-tail 芯片 / Mermaid 切换 / 代码块复制等，平面无材质）' },
  { id: 'input', selector: '.vx-input, .vx-textarea', surfaces: '搜索输入 / 提示词工具栏 / 文件夹重命名 / 对话框输入 / 预算输入' },
  { id: 'raised-card', selector: '.vx-prompt-card, .vx-format-card, .vx-count-cell', surfaces: '提示词卡片 / 导出格式卡 / 备份预览统计格' },
  { id: 'row', selector: '.vx-list-item, .vx-prompt-row, .vx-folder-head, .vx-item-row, .vx-settings-nav-item', surfaces: '搜索结果 / 提示词行 / 文件夹节点 / 设置导航行' },
  { id: 'row-action', selector: '.vx-mini', surfaces: '文件夹行内图标操作' },
  { id: 'table', selector: '.vx-table, .vx-balance-totals', surfaces: '用量 / 余额表格与汇总' },
  { id: 'empty', selector: '.vx-empty', surfaces: '搜索等空状态' },
  { id: 'legacy-glass', selector: '.vx-glass', surfaces: '历史通用玻璃别名（保留类名兼容，不参与引擎透镜）' },
]

/** Structural plugin-owned roots outside the material manifest. */
export const PLUGIN_OWNED_ROOT_SELECTOR = '.vx-root, .vx-dialog-mask'

/** Selector used by host discovery to ignore every plugin-owned subtree.
 * Derived from the manifest (minus the host-tagged composer selector) plus the
 * plugin overlay roots, so adding a manifest surface also keeps the host scan
 * from claiming it. */
export const PLUGIN_OWNED_SELECTOR = [
  PLUGIN_OWNED_ROOT_SELECTOR,
  ...PLUGIN_SURFACE_MANIFEST
    .filter((entry) => entry.id !== 'composer')
    .map((entry) => entry.selector),
].join(', ')


/** Join manifest selectors for the requested surface ids. Production engine
 * selectors are derived from the manifest, so changing an entry changes which
 * elements the engine tags and observes. */
export function pluginSurfaceSelector(ids: readonly PluginSurfaceKind[]): string {
  return PLUGIN_SURFACE_MANIFEST
    .filter((entry) => ids.includes(entry.id))
    .map((entry) => entry.selector)
    .join(', ')
}

/** Resolve the plugin-owned surface kind for an element from the manifest. */
export function pluginSurfaceKindOf(el: Element): PluginSurfaceKind | null {
  for (const entry of PLUGIN_SURFACE_MANIFEST) {
    try {
      if (el.matches(entry.selector)) return entry.id
    } catch {
      // A malformed or unsupported selector must never break a sync pass.
    }
  }
  return null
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

/** Combined floating-layer selector for mutation classification. */
export const HOST_FLOATING_SELECTOR = HOST_FLOATING_SELECTORS.map((entry) => entry.selector).join(', ')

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
  if (/^rgba?\(/.test(raw)) return parseLegacyRgba(raw)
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
 * Whether a discovered surface keeps the material. A host surface that already
 * carries its own backdrop filter (the official menu/popover material driven by
 * `--dsw-menu-backdrop-filter`) is left alone in both materials: the token
 * override already gives it our optical parameters, and tagging it would stack
 * a second filter layer on top of the host's material. The check must not run
 * on a surface we tagged in an earlier pass: our own `[data-vx-glass]` rule
 * supplies the blur, so reading the computed filter would classify it as
 * "host-provided" and untag it again (live Desktop 0.2.2-rc.5). When the
 * material tier changes the engine reads the host's own filter with our
 * attributes temporarily removed and passes `reevaluate`.
 */
export function keepsHostSurface(alreadyTagged: boolean, _liquid: boolean, selfBackdropFilter: string, reevaluate = false): boolean {
  if (alreadyTagged && !reevaluate) return true
  return selfBackdropFilter === 'none' || selfBackdropFilter === ''
}

/**
 * Whether a surface of this kind suppresses the glass of the surfaces nested
 * inside it. This is the "no glass on glass" rule for one pane inside another:
 * a card inside a glass panel does not need its own backdrop pass.
 *
 * The persistent shells (frame, sidebar, panel) carry no backdrop-filter in
 * either material — the frame deliberately has none, and a filter on the
 * sidebar becomes the containing block of the host's fixed toggle. They must
 * therefore never silence the cards and inputs inside them: those surfaces
 * take the liquid body (clear fill, rim, shadows, pointer highlight) and are
 * the ones that receive a lens on hover/focus. Only a surface that already
 * owns a backdrop pass (dialog/menu/tooltip/toast/card/input) suppresses a
 * nested non-floating child.
 */
export function suppressesDescendants(kind: HostGlassKind): boolean {
  return kind !== 'surface' && kind !== 'sidebar' && kind !== 'panel'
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
      // A floating layer owns its own backdrop pass, so a nested non-floating
      // surface would stack glass on glass (e.g. a settings card inside the
      // floating settings dialog).
      if (ancestor !== undefined && (ancestor.floating || suppressesDescendants(ancestor.kind))) {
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
  if (width >= viewport.width * 0.98 && height >= viewport.height * 0.98) return 'surface'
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
  /** Skip official `[data-menu-material]` roots (liquid reuses their token
   * material directly; frost keeps the legacy tagged root). */
  readonly skipOfficialMenus?: boolean
  /** Only discover the role-based floating layers: the 14×9 hit-test grid is
   * the expensive part of a scan and host base shells do not change when a
   * dialog/menu opens. */
  readonly floatingOnly?: boolean
  /** Optional row range for the viewport sampling grid (inclusive start,
   * exclusive end). Mutation-triggered scans walk the grid in slices so one
   * pass never blocks the main thread for the full 126 hit tests. */
  readonly gridRowStart?: number
  readonly gridRowEnd?: number
}

/** Host-owned official-material menus (`data-menu-material="translucent"`):
 * their child `.material` already consumes the overridden menu tokens, so the
 * engine must never tag the root or stack a second filter on it. */
export const HOST_OFFICIAL_MATERIAL_SELECTOR = '[data-menu-material]'

/** Structural shells that must never receive a backdrop-filter (even
 * `blur(0px)` creates a containing block / backdrop root for fixed
 * descendants such as the sidebar collapse toggle, tooltips and `/` menus). */
export const HOST_STRUCTURAL_SHELL_SELECTOR = [
  '[data-conversation-scroll]',
  HOST_COMPOSER_SEAT_SELECTOR,
  '[data-dockkit-pane]',
  '[data-dockkit-float]',
  '[data-sidebar-right-session]',
  '[data-shell-overlay]',
  '[data-shell-bottom]',
].join(', ')

/** Every glass surface currently in the document, floating ones included. */
export function scanHostSurfaces(options: HostScanOptions): HostGlassTarget[] {
  const { doc, viewport, fills } = options
  const view = doc.defaultView
  if (view === null) return []
  const ignore = options.ignore ?? ((): boolean => false)
  const styleOf: ComputedStyleReader = options.styleOf ?? ((el) => view.getComputedStyle(el))
  const skipOfficialMenus = options.skipOfficialMenus !== false
  const accepted = new Map<HTMLElement, HostGlassTarget>()

  for (const { selector, kind } of HOST_FLOATING_SELECTORS) {
    for (const el of doc.querySelectorAll<HTMLElement>(selector)) {
      if (ignore(el)) continue
      // In liquid the official menu root is left alone: its `.material` child
      // consumes the overridden tokens and tagging would stack a second filter.
      if (skipOfficialMenus && el.closest(HOST_OFFICIAL_MATERIAL_SELECTOR) !== null) continue
      if (el.matches(HOST_STRUCTURAL_SHELL_SELECTOR)) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 24 || rect.height < 20) continue
      const area = rect.width * rect.height
      const resolved: HostGlassKind = kind === 'dialog' && area > viewport.width * viewport.height * 0.5 ? 'panel' : kind
      accepted.set(el, { el, kind: resolved, floating: true })
    }
  }

  if (fills.length > 0 && options.floatingOnly !== true) {
    const rowStart = Math.max(0, options.gridRowStart ?? 0)
    const rowEnd = Math.min(HOST_SCAN_ROWS, options.gridRowEnd ?? HOST_SCAN_ROWS)
    for (let row = rowStart; row < rowEnd; row++) {
      for (let column = 0; column < HOST_SCAN_COLUMNS; column++) {
        const x = ((column + 0.5) / HOST_SCAN_COLUMNS) * viewport.width
        const y = ((row + 0.5) / HOST_SCAN_ROWS) * viewport.height
        let foundBase = false
        for (const hit of doc.elementsFromPoint(x, y)) {
          if (!(hit instanceof HTMLElement) || hit === doc.body || hit === doc.documentElement || ignore(hit)) continue
          const officialRoot = hit.closest(HOST_OFFICIAL_MATERIAL_SELECTOR)
          if (skipOfficialMenus && officialRoot !== null) continue
          if (officialRoot !== null && officialRoot !== hit) continue
          if (hit.matches(HOST_STRUCTURAL_SHELL_SELECTOR)) continue
          const color = parseCssColor(styleOf(hit).backgroundColor)
          if (color === null || color.a < 0.04 || !matchesFill(color, fills)) continue
          const rect = hit.getBoundingClientRect()
          const kind: HostGlassKind | null = hit.matches(HOST_COMPOSER_SELECTOR)
            ? 'composer'
            : classifyContainer(rect, viewport, hit.querySelector("[role='textbox'], textarea, input[type='text']") !== null)
          if (kind === null) {
            if (!foundBase) break
            continue
          }
          const base = kind === 'surface' || kind === 'sidebar' || kind === 'panel'
          if (foundBase && !base) continue
          if (!accepted.has(hit)) accepted.set(hit, { el: hit, kind, floating: false })
          // Base shells nest wrappers with the same translucent token fill
          // (e.g. sidebar column + inner sidebar root). Collect every matching
          // base ancestor along this hit chain so the engine can apply its
          // deterministic outermost-owner rule in one pass instead of
          // discovering the inner wrapper first and switching later.
          if (base) {
            foundBase = true
            continue
          }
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
