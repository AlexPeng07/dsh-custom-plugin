/**
 * Pure material policy for the glass engine: which surface gets a lens, which
 * blur budget it receives, and which pseudo-element carries the specular rim.
 * DOM reads and writes stay in `glass-engine.ts`; everything here is a plain
 * decision a node test can call directly.
 * @module @alexpeng/dsh-custom-plugin/client/glass/glass-policy
 */

/** Above this area a floating surface keeps the liquid body without a lens. */
export const GLASS_MAX_LIQUID_PIXELS = 1_200_000

/** The only non-floating surface that may take a lens while hovered/focused is
 * the input area, and only up to this area. Cards are raised glass (clear
 * fill, rim, shadows, pointer highlight) without any per-frame SVG
 * displacement: measured on dsh 0.3.0-rc.4, a 75k px card lens dropped
 * 59.0 -> 44.2 fps (-25.1%) while the 712x100 composer input lens held
 * 59.2 fps. */
export const GLASS_MAX_ACTIVE_PIXELS = 100_000

/** At most this many surfaces may carry a displacement filter at once. */
export const GLASS_MAX_LIQUID_SURFACES = 2

/** The large-sheet cutoff that keeps the extra lens blur at zero. */
export const GLASS_LARGE_SHEET_PIXELS = 400_000

export type GlassSurfaceMode = 'liquid' | 'liquid-body' | 'frost'
export type GlassRimPseudo = 'after' | 'before' | 'none'

/** Pick the pseudo-element that can carry the specular rim. A static element
 * cannot position an `inset: 0` overlay, so it gets no rim. */
export function rimPseudoFor(positioned: boolean, afterFree: boolean, beforeFree: boolean): GlassRimPseudo {
  if (!positioned) return 'none'
  if (afterFree) return 'after'
  if (beforeFree) return 'before'
  return 'none'
}

/** Lens blur added after the displacement filter. Liquid is clear glass, so
 * the lens keeps the backdrop sharp: 0–2px at most, never the old 10px pass
 * that erased the refraction. A large sheet gets 0px, a small floating panel
 * keeps a light 2px so its copy stays legible over moving content. */
export function liquidBlurForArea(area: number): number {
  return area > GLASS_LARGE_SHEET_PIXELS ? 0 : 2
}

/** The inline `backdrop-filter` chain for one lensed surface. The optical
 * parameters match `--vx-liquid-filter` / `--dsw-menu-backdrop-filter`
 * (`blur(2px) saturate(1.8) brightness(1.06)`) so a lensed floating surface
 * and a token-driven host surface share the same material signature. */
export function liquidFilterChain(id: string, blur: number): string {
  return `url(#${id}) blur(${blur}px) saturate(1.8) brightness(1.06)`
}

export interface LensCandidate {
  readonly liquid: boolean
  /** Whether the runtime can reference an SVG filter from backdrop-filter.
   * When false the surface stays on the liquid body (clear fill, rim and
   * pointer highlight) instead of falling back to frost. */
  readonly displacement: boolean
  readonly floating: boolean
  /** Whether the surface is the current hover/focus card or input. */
  readonly active: boolean
  readonly blocked: boolean
  readonly nested: boolean
  readonly overlaps: boolean
  readonly kind: string | null
  readonly area: number
  readonly claimedCount: number
}

/** Kinds that never carry a lens: the full-window frame, the sidebar and the
 * large panels. They keep the liquid material (fill, rim, shadows) but no
 * backdrop-filter at all, because a filter there erases the page animation or
 * becomes the containing block of the host's fixed sidebar toggle. */
export function lensExcludedKind(kind: string | null): boolean {
  // Composer is the host's official token-material surface: it follows the
  // menu fill/blur tokens and must not take our SDF lens.
  return kind === 'surface' || kind === 'sidebar' || kind === 'panel' || kind === 'composer'
}

/** Whether a non-floating surface may take the lens while hovered/focused.
 * Cards and list items are raised glass and never receive a lens; only the
 * input area is a measured exception. */
export function lensActiveKind(kind: string | null): boolean {
  return kind === 'input'
}

/** Whether a surface qualifies for the liquid displacement lens.
 *
 * Only topmost floating layers (dialogs, menus, popovers, toasts, tooltips)
 * and the currently hovered/focused input receive the SVG SDF lens. Cards and
 * other raised surfaces stay on the static raised material (clear fill, rim,
 * shadows, pointer highlight) with no per-frame displacement. Blocked backdrop
 * roots, nested sheets, overlapping clusters, oversized surfaces, excluded
 * shells and the two-surface budget all keep the liquid body without a lens. */
export function lensEligible(input: LensCandidate): boolean {
  if (!input.liquid || !input.displacement) return false
  if (input.blocked || input.nested || input.overlaps) return false
  if (lensExcludedKind(input.kind)) return false
  if (input.area > GLASS_MAX_LIQUID_PIXELS) return false
  if (input.claimedCount >= GLASS_MAX_LIQUID_SURFACES) return false
  if (input.floating) return true
  if (!input.active || !lensActiveKind(input.kind)) return false
  return input.area <= GLASS_MAX_ACTIVE_PIXELS
}

/** Whether the surface should be observed for geometry changes (only potential
 * lens candidates need the SDF map rebuilt on resize). */
export function watchesGeometry(
  input: Pick<LensCandidate, 'liquid' | 'displacement' | 'floating' | 'blocked' | 'nested' | 'kind'>,
): boolean {
  if (!input.liquid || !input.displacement || input.blocked || input.nested) return false
  if (lensExcludedKind(input.kind)) return false
  return input.floating || lensActiveKind(input.kind)
}

/** Material attribute recorded on a surface after the lens decision. */
export function surfaceMode(liquid: boolean, lensed: boolean): GlassSurfaceMode {
  if (!liquid) return 'frost'
  return lensed ? 'liquid' : 'liquid-body'
}
