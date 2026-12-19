/**
 * Pure material policy for the glass engine: which surface gets a lens, which
 * blur budget it receives, and which pseudo-element carries the specular rim.
 * DOM reads and writes stay in `glass-engine.ts`; everything here is a plain
 * decision a node test can call directly.
 * @module @alexpeng/dsh-custom-plugin/client/glass/glass-policy
 */

/** Above this area a floating surface keeps the liquid body without a lens. */
export const GLASS_MAX_LIQUID_PIXELS = 1_200_000

/** Raised surfaces (cards/inputs) never take a lens or backdrop-filter in the
 * current material spec; only floating layers refract. */
export const GLASS_RAISED_LENS_ALLOWED = false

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

/** Lens blur added after the displacement filter. Floating material uses
 * blur(6px) saturate(1.20) brightness(1.01 light / 1.02 dark). */
export function liquidBlurForArea(_area: number): number {
  return 6
}

/** The inline `backdrop-filter` chain for one lensed floating surface. The
 * optical parameters match `--vx-liquid-filter` / `--dsw-menu-backdrop-filter`
 * (`blur(6px) saturate(1.20) brightness(1.01)` light, `1.02` dark). */
export function liquidFilterChain(id: string, blur: number, dark = false): string {
  return `url(#${id}) blur(${blur}px) saturate(1.20) brightness(${dark ? '1.02' : '1.01'})`
}

export interface LensCandidate {
  readonly liquid: boolean
  /** Whether the runtime can reference an SVG filter from backdrop-filter.
   * When false the surface stays on the liquid body (clear fill, rim and
   * pointer highlight) instead of falling back to frost. */
  readonly displacement: boolean
  readonly floating: boolean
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

/** Whether a surface qualifies for the liquid displacement lens.
 *
 * Only topmost floating layers (dialogs, menus, popovers, toasts, tooltips)
 * receive the SVG SDF lens. Raised cards/inputs stay on the static raised
 * material (fill, top thin light, 4px bevel, soft shadows, hover sweep) with
 * no per-frame displacement. Blocked backdrop roots, nested sheets,
 * overlapping clusters, oversized surfaces, excluded shells and the
 * two-surface budget all keep the liquid body without a lens. */
export function lensEligible(input: LensCandidate): boolean {
  if (!input.liquid || !input.displacement) return false
  if (input.blocked || input.nested || input.overlaps) return false
  if (lensExcludedKind(input.kind)) return false
  if (input.area > GLASS_MAX_LIQUID_PIXELS) return false
  if (input.claimedCount >= GLASS_MAX_LIQUID_SURFACES) return false
  return input.floating
}

/** Whether the surface should be observed for geometry changes (only potential
 * lens candidates need the SDF map rebuilt on resize). */
export function watchesGeometry(
  input: Pick<LensCandidate, 'liquid' | 'displacement' | 'floating' | 'blocked' | 'nested' | 'kind'>,
): boolean {
  if (!input.liquid || !input.displacement || input.blocked || input.nested) return false
  if (lensExcludedKind(input.kind)) return false
  return input.floating
}

/** Material attribute recorded on a surface after the lens decision. */
export function surfaceMode(liquid: boolean, lensed: boolean): GlassSurfaceMode {
  if (!liquid) return 'frost'
  return lensed ? 'liquid' : 'liquid-body'
}
