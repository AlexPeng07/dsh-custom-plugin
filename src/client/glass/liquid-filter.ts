/**
 * Per-surface liquid-glass displacement filter.
 *
 * Apple's Liquid Glass reads as glass because the *edge* of the surface bends
 * the content behind it (lensing) while the middle stays clean, with a faint
 * specular rim and a thicker material on larger surfaces. This
 * module builds exactly that as one SVG filter per surface geometry:
 *
 * - the displacement map is generated from the rounded-rect signed distance
 *   field — neutral grey in the flat middle, the outward normal in the bevel
 *   band, alpha 255 because Chromium premultiplies transparent PNGs to zeros
 *   (the approach of shuding/liquid-glass, MIT);
 * - a single `feDisplacementMap` pass bends the backdrop. The filter stays
 *   **achromatic** on purpose: an earlier version displaced R/G/B at slightly
 *   different scales (the rdev/liquid-glass-react dispersion), which read as a
 *   coloured fringe on card and window edges — the reported "边缘异常泛色" —
 *   instead of glass;
 * - `filterUnits="userSpaceOnUse"` in CSS pixels, so the bevel is a constant
 *   thickness in px instead of a percentage of the box. A shared
 *   `objectBoundingBox` filter cannot do that: a 6% bevel is 23px on a 380px
 *   card and 59px on a 980px sheet, and it stretches anisotropically on a
 *   sidebar.
 *
 * The filter is referenced from `backdrop-filter`, which only Chromium supports
 * for `url()`; every caller keeps a plain blur fallback for the rest.
 * @module @alexpeng/dsh-custom-plugin/client/glass/liquid-filter
 */

/** Resolved geometry of one liquid surface, in CSS px. */
export interface LiquidGeometry {
  readonly width: number
  readonly height: number
  readonly radius: number
  /** Edge band that carries the lens, px. */
  readonly bevel: number
  /** `feDisplacementMap` scale; the map's amplitude is 0.25 of the range. */
  readonly scale: number
  /** Softening blur applied to the displaced result, px. */
  readonly blur: number
}

/** Map pixel budget. The map is smooth, so a large surface may be sampled at a
 * lower resolution without changing the lens; the budget keeps a 1000x800
 * sheet from spending 800k SDF evaluations on every resize. */
export const LIQUID_MAP_MAX_PIXELS = 240_000

/** Hard floor/ceiling for the edge band, px. */
export const LIQUID_BEVEL_MIN = 8
export const LIQUID_BEVEL_MAX = 26

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value))
}

/**
 * Size-adaptive geometry: a larger surface is a thicker material with a
 * stronger lens, which is what Apple's material does ("larger elements get
 * thicker material, deeper shadows, stronger refraction"). The steps are
 * deliberately gentle so a 380px card and a 900px sheet still read as the same
 * glass.
 */
export function liquidGeometry(width: number, height: number, radius: number): LiquidGeometry {
  const w = Math.max(8, Math.round(width))
  const h = Math.max(8, Math.round(height))
  const minSide = Math.min(w, h)
  const r = clamp(Number.isFinite(radius) ? radius : 0, 0, minSide / 2)
  const bevel = clamp(6 + minSide * 0.03, LIQUID_BEVEL_MIN, LIQUID_BEVEL_MAX)
  // Apple's lens is a few pixels of bend at the very edge, not a warp of the
  // whole bevel: a tighter shift reads as glass, a wide one as a funhouse
  // mirror. 0.55 x the bevel lands at ~8px on a card and ~12px on a sheet.
  const maxShift = bevel * 0.55
  return {
    width: w,
    height: h,
    radius: r,
    bevel,
    // The map's channel offset peaks at 0.25 of the full range, so a scale of
    // 4x the wanted shift lands the outermost pixel exactly on it.
    scale: Math.round(maxShift * 4),
    blur: 0.5,
  }
}

/** Deterministic filter id: equal geometry reuses the same `<filter>`. */
export function liquidFilterId(g: LiquidGeometry): string {
  return `vx-lg-${g.width}x${g.height}-r${Math.round(g.radius)}-b${Math.round(g.bevel)}`
}

/** The 2D-canvas surface this module needs; injected so tests need no DOM. */
export interface LiquidCanvasLike {
  width: number
  height: number
  getContext(id: '2d'): LiquidContextLike | null
  toDataURL(type: string): string
}

export interface LiquidContextLike {
  createImageData(width: number, height: number): { data: Uint8ClampedArray }
  putImageData(image: { data: Uint8ClampedArray }, x: number, y: number): void
}

/** Resolution of the map for a geometry: 1 unless the pixel budget bites. */
export function liquidMapSize(g: LiquidGeometry): { width: number; height: number; scale: number } {
  const pixels = g.width * g.height
  const scale = pixels <= LIQUID_MAP_MAX_PIXELS ? 1 : Math.sqrt(LIQUID_MAP_MAX_PIXELS / pixels)
  return {
    width: Math.max(8, Math.round(g.width * scale)),
    height: Math.max(8, Math.round(g.height * scale)),
    scale,
  }
}

/** Signed distance to the rounded rect, negative inside. */
function roundedRectSdf(x: number, y: number, halfW: number, halfH: number, radius: number): number {
  const qx = Math.abs(x) - (halfW - radius)
  const qy = Math.abs(y) - (halfH - radius)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius
}

/**
 * Build the displacement map as a PNG data URL. R carries the x normal, G the y
 * normal, both offset around 128 so the flat middle displaces by exactly zero;
 * alpha stays 255 for the premultiplication reason above.
 */
export function buildLiquidMap(g: LiquidGeometry, canvas: LiquidCanvasLike): string | null {
  const size = liquidMapSize(g)
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (ctx === null) return null
  const image = ctx.createImageData(size.width, size.height)
  const data = image.data
  const halfW = g.width / 2
  const halfH = g.height / 2
  const step = 0.75
  for (let py = 0; py < size.height; py++) {
    const y = (py + 0.5) / size.scale - halfH
    for (let px = 0; px < size.width; px++) {
      const x = (px + 0.5) / size.scale - halfW
      // t runs 0 in the flat middle to 1 on the outline.
      const t = clamp(1 + roundedRectSdf(x, y, halfW, halfH, g.radius) / g.bevel, 0, 1)
      let r = 128
      let gr = 128
      if (t > 0) {
        const dx = roundedRectSdf(x + step, y, halfW, halfH, g.radius) - roundedRectSdf(x - step, y, halfW, halfH, g.radius)
        const dy = roundedRectSdf(x, y + step, halfW, halfH, g.radius) - roundedRectSdf(x, y - step, halfW, halfH, g.radius)
        const length = Math.hypot(dx, dy) || 1
        const amount = 0.5 * Math.pow(t, 1.6)
        r = Math.round(128 + (dx / length) * amount * 127)
        gr = Math.round(128 + (dy / length) * amount * 127)
      }
      const i = (py * size.width + px) * 4
      data[i] = r
      data[i + 1] = gr
      data[i + 2] = 128
      data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * Filter markup for one geometry: one displacement pass bends the backdrop,
 * a sub-pixel blur softens the sampling, and only that result is output —
 * never the map itself. The pass is achromatic: the three-pass RGB split it
 * replaced showed a coloured fringe on card and window edges.
 */
export function buildLiquidFilterMarkup(id: string, g: LiquidGeometry, mapHref: string): string {
  const box = `x="0" y="0" width="${g.width}" height="${g.height}"`
  return `<filter id="${id}" ${box} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">`
    + `<feImage href="${mapHref}" ${box} preserveAspectRatio="none" result="map"/>`
    + `<feDisplacementMap in="SourceGraphic" in2="map" scale="${g.scale}" xChannelSelector="R" yChannelSelector="G" result="displaced"/>`
    + `<feGaussianBlur in="displaced" stdDeviation="${g.blur}" result="soft"/>`
    + '<feMerge><feMergeNode in="soft"/></feMerge>'
    + '</filter>'
}
