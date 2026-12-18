/**
 * Pure material policy for the glass engine: which surface gets a lens, which
 * blur budget it receives, and which pseudo-element carries the specular rim.
 * DOM reads and writes stay in `glass-engine.ts`; everything here is a plain
 * decision a node test can call directly.
 * @module @alexpeng/dsh-custom-plugin/client/glass/glass-policy
 */

/** Above this area a surface keeps the frost blur instead of a lens. */
export const GLASS_MAX_LIQUID_PIXELS = 1_200_000

/** At most this many surfaces may carry a displacement filter at once. */
export const GLASS_MAX_LIQUID_SURFACES = 2

/** The large-sheet cutoff that lowers the extra lens blur to keep copy legible. */
export const GLASS_LARGE_SHEET_PIXELS = 400_000

export type GlassSurfaceMode = 'liquid' | 'liquid-blur' | 'frost'
export type GlassRimPseudo = 'after' | 'before' | 'none'

/** Pick the pseudo-element that can carry the specular rim. A static element
 * cannot position an `inset: 0` overlay, so it gets no rim. */
export function rimPseudoFor(positioned: boolean, afterFree: boolean, beforeFree: boolean): GlassRimPseudo {
  if (!positioned) return 'none'
  if (afterFree) return 'after'
  if (beforeFree) return 'before'
  return 'none'
}

/** Lens blur added after the displacement filter. A large sheet usually sits
 * behind its own dim mask, so it keeps a light 2px; a small floating panel
 * directly over content keeps 10px for legible copy. */
export function liquidBlurForArea(area: number): number {
  return area > GLASS_LARGE_SHEET_PIXELS ? 2 : 10
}

/** The inline `backdrop-filter` chain for one lensed surface. */
export function liquidFilterChain(id: string, blur: number): string {
  return `url(#${id}) blur(${blur}px) saturate(1.6) brightness(1.05)`
}

export interface LensCandidate {
  readonly liquid: boolean
  readonly floating: boolean
  readonly blocked: boolean
  readonly nested: boolean
  readonly overlaps: boolean
  readonly kind: string | null
  readonly area: number
  readonly claimedCount: number
}

/** Whether a surface qualifies for the liquid displacement lens. Persistent
 * shells (`surface`), blocked backdrop roots, nested panes, overlapping
 * clusters, oversized surfaces and the surface budget all keep the material
 * without the lens. */
export function lensEligible(input: LensCandidate): boolean {
  return input.liquid
    && input.floating
    && !input.blocked
    && !input.nested
    && !input.overlaps
    && input.kind !== 'surface'
    && input.area <= GLASS_MAX_LIQUID_PIXELS
    && input.claimedCount < GLASS_MAX_LIQUID_SURFACES
}

/** Whether the surface should be observed for geometry changes (only lens
 * candidates need the SDF map rebuilt on resize). */
export function watchesGeometry(input: Pick<LensCandidate, 'liquid' | 'floating' | 'blocked' | 'nested' | 'kind'>): boolean {
  return input.liquid && input.floating && input.kind !== 'surface' && !input.blocked && !input.nested
}

/** Material attribute recorded on a surface after the lens decision. */
export function surfaceMode(liquid: boolean, lensed: boolean): GlassSurfaceMode {
  if (!liquid) return 'frost'
  return lensed ? 'liquid' : 'liquid-blur'
}
