/**
 * The glass token set: what "glass is on" means for the host's own surfaces.
 *
 * The host paints every surface from `--dsw-*` fill tokens, and the theme
 * runtime applies overrides as inline custom properties on `<body>`, so
 * lowering those fills to a translucent alpha is what makes a surface able to
 * show a blurred / refracted backdrop at all — `backdrop-filter` on an opaque
 * element is invisible by definition, which is why the previous "global glass"
 * switch (a `backdrop-filter` rule on opaque host dialogs and menus) could
 * never change a pixel.
 *
 * Alphas are per material: frost keeps a matte milk tint, liquid is the clearer
 * Apple-style body. Both stay high enough that host copy keeps its contrast over
 * the ambient layer.
 * @module @alexpeng/dsh-custom-plugin/client/glass/glass-tokens
 */

import { BACKDROP_ALPHA_BASE, BACKDROP_ALPHA_LAYER1, BACKDROP_ALPHA_SIDEBAR, DARK_CANVAS_LIGHTNESS, toDarkRamp, type GlassMode } from '../palette.ts'
import { hexToRgb, parseLegacyRgba, rgba, shade, type Rgba } from '../shared/color.ts'

export type { GlassMode }

/** Resolve the material actually applied by CSS/glass engine. Liquid is a
 *  material in its own right: a browser without `backdrop-filter: url(#…)`
 *  keeps the liquid body (clear fill, specular rim, pointer highlight) and
 *  simply skips the displacement lens — it never falls back to frost. */
export function resolveGlassMode(glassOn: boolean, requested: string | undefined): GlassMode {
  if (!glassOn) return 'off'
  return requested === 'liquid' ? 'liquid' : 'frost'
}

/** Palette family the fills are tinted with (null = the host's own colours). */
export interface GlassFamily {
  readonly base: string
  readonly tab: string
  readonly darkBase: string
  readonly darkTab: string
}

export interface GlassTokenInput {
  readonly mode: GlassMode
  readonly family: GlassFamily | null
  /** A page renderer is mounted behind the surfaces. */
  readonly backdrop: boolean
  /**
   * Whether the host's own surfaces (sidebar, panels, dialogs, menus, cards,
   * inputs) become glass too. With this off only the three content tokens the
   * shell stacks over the page are lowered, which is the minimum that lets the
   * ambient layer or a page renderer reach the eye at all.
   */
  readonly hostSurfaces: boolean
}

/** One resolved colour, used to recognise the surfaces we just re-filled. */
export type { Rgba }

export type GlassTokenSet = Record<string, { light: string; dark: string }>

/** Logical surface keys, in the order the host stacks them. */
export type GlassSurfaceKey =
  | 'base'
  | 'layer1'
  | 'layer2'
  | 'layer3'
  | 'overlay'
  | 'sidebar'
  | 'input'
  | 'card'
  | 'settingsCard'
  | 'toast'
  | 'tooltip'
  | 'menu'

/** The host token each surface key overrides. */
export const GLASS_TOKEN_OF: Record<GlassSurfaceKey, string> = {
  base: '--dsw-alias-bg-base',
  layer1: '--dsw-alias-bg-layer-1',
  layer2: '--dsw-alias-bg-layer-2',
  layer3: '--dsw-alias-bg-layer-3',
  overlay: '--dsw-alias-bg-overlay',
  sidebar: '--dsw-specific-sidebar-fill',
  input: '--dsw-specific-input-major',
  card: '--dsw-alias-card-fill',
  settingsCard: '--dsw-alias-settings-card-fill',
  toast: '--dsw-alias-toast-bg',
  tooltip: '--dsw-alias-tooltip-bg',
  menu: '--dsw-menu-surface-fill',
}

/**
 * The host's own fill colours (dsh 0.2.2-rc.5, `dsh-client-ui-theme`
 * design-platform.css). Overriding a token must keep its hue, otherwise turning
 * glass on would recolour the page instead of making it translucent.
 */
export const GLASS_HOST_FILL: Record<GlassSurfaceKey, { light: string; dark: string }> = {
  base: { light: '#ffffff', dark: '#151517' },
  layer1: { light: '#ffffff', dark: '#232324' },
  layer2: { light: '#ffffff', dark: '#2c2c2e' },
  layer3: { light: '#ffffff', dark: '#353638' },
  overlay: { light: '#e9ecf2', dark: '#61666b' },
  sidebar: { light: '#f9fafb', dark: '#1b1b1c' },
  input: { light: '#ffffff', dark: '#2c2c2e' },
  card: { light: '#fafafa', dark: '#212123' },
  settingsCard: { light: '#ffffff', dark: '#2c2c2e' },
  toast: { light: '#353638', dark: '#43454a' },
  tooltip: { light: '#2c2c2e', dark: '#43454a' },
  menu: { light: '#fcfdfe', dark: '#303136' },
}

/**
 * Fill alpha per material, for the surfaces that float above the page. Frost is
 * the matte acrylic pane, liquid the clearer body; both must stay well below
 * 0.85 or the surface reads as an opaque panel and the backdrop disappears
 * again. The first calibration sat at 0.72–0.8 and measured out as "the menu did
 * not change at all", because a 0.72 pane over a smooth ambient is the same
 * colour either way.
 *
 * The three content tokens (`base`, `layer1`, `sidebar`) are not listed here:
 * they always use the calibrated backdrop alphas while glass is on, since the
 * shell stacks them and their product is the page's transmission.
 */
export const GLASS_ALPHA: Record<Exclude<GlassMode, 'off'>, Record<GlassSurfaceKey, number>> = {
  frost: {
    base: 0.25,
    layer1: 0.27,
    layer2: 0.58,
    layer3: 0.62,
    overlay: 0.56,
    sidebar: 0.27,
    input: 0.6,
    card: 0.5,
    settingsCard: 0.42,
    toast: 0.7,
    tooltip: 0.72,
    menu: 0.5,
  },
  liquid: {
    base: 0.25,
    layer1: 0.27,
    layer2: 0.34,
    layer3: 0.30,
    overlay: 0.28,
    sidebar: 0.27,
    input: 0.32,
    card: 0.32,
    settingsCard: 0.32,
    toast: 0.46,
    tooltip: 0.50,
    menu: 0.49,
  },
}

/** The mask token the host ships as `none`. Frost keeps the full matte blur;
 * liquid only softens the page a little, because the glass panel in front is
 * clear — blurring the whole backdrop twice (mask + panel lens) is exactly the
 * "设置界面异常模糊" report from the live Desktop. */
export const GLASS_MASK_BLUR: Record<Exclude<GlassMode, 'off'>, string> = {
  frost: 'blur(16px) saturate(1.15)',
  // Liquid is clear glass: the page veil keeps only a 2px softening so the
  // material in front stays transparent and crisp instead of reading as fog.
  liquid: 'blur(2px) saturate(1.1)',
}

/** The official host material blur token (`--dsw-menu-backdrop-filter`). It
 * drives `[data-menu-material] > .material` menus and every host popover /
 * composer surface that consumes `--dsw-specific-menu`, so overriding it via
 * `ctx.theme.overrideTokens` makes the host's own material follow the same
 * optical parameters as our plugin surfaces without a second filter layer. */
export const GLASS_MENU_FILTER: Record<Exclude<GlassMode, 'off'>, string> = {
  frost: 'blur(30px) saturate(1.45) brightness(1.03)',
  liquid: 'blur(6px) saturate(1.20) brightness(1.01)',
}
export const GLASS_MENU_FILTER_DARK: Record<Exclude<GlassMode, 'off'>, string> = {
  frost: 'blur(30px) saturate(1.45) brightness(1.03)',
  liquid: 'blur(6px) saturate(1.20) brightness(1.02)',
}

/**
 * The token override a repaint installs while glass is on, or `null` when glass
 * is off (the painter then keeps its non-glass behaviour).
 */
export function glassTokenSet(input: GlassTokenInput): GlassTokenSet | null {
  if (input.mode === 'off') return null
  const alphas = GLASS_ALPHA[input.mode]
  const fam = input.family
  const out: GlassTokenSet = {}
  for (const key of Object.keys(GLASS_TOKEN_OF) as GlassSurfaceKey[]) {
    const content = key === 'base' || key === 'layer1' || key === 'sidebar'
    if (!input.hostSurfaces && !content) continue
    let light = GLASS_HOST_FILL[key].light
    let dark = GLASS_HOST_FILL[key].dark
    if (fam !== null) {
      if (key === 'base') { light = fam.base; dark = fam.darkBase }
      else if (key === 'layer1' || key === 'sidebar') { light = fam.tab; dark = fam.darkTab }
      else if (key === 'layer2') { light = shade(fam.base, 0.96); dark = shade(fam.darkBase, 0.94) }
      else if (key === 'overlay') { light = shade(fam.base, 1.04); dark = shade(fam.darkBase, 0.86) }
    }
    // Liquid keeps the host window-chrome fill opaque: the Desktop titlebar
    // (`[data-windows-titlebar] .pI_x6G_frame::before`) and the sidebar root
    // both paint `--dsw-specific-sidebar-fill`, so lowering it stacked a
    // translucent gray band over the base shell and made the titlebar/sidebar
    // read dirty. Base shells are clean; the liquid material lives on cards,
    // floating layers and inputs.
    if (key === 'sidebar' && input.mode === 'liquid') {
      // Follow the selected palette's base/canvas tone so the opaque window
      // chrome (Desktop titlebar + sidebar root) matches the centre column
      // instead of forming a white-vs-tinted seam. With no palette it keeps
      // the host's neutral chrome colour.
      out[GLASS_TOKEN_OF[key]] = {
        light: rgba(fam !== null ? fam.base : GLASS_HOST_FILL.sidebar.light, 1),
        dark: rgba(fam !== null ? toDarkRamp(fam.base, DARK_CANVAS_LIGHTNESS) : GLASS_HOST_FILL.sidebar.dark, 1),
      }
      continue
    }
    let alpha = alphas[key]
    // The content tokens the shell stacks over the page always use the
    // calibrated backdrop alphas while glass is on. They multiply: at the
    // material alphas (0.62 / 0.66 / 0.6) only ~14% of whatever is behind the
    // page survives, which is why the first ambient calibration measured as no
    // change at all on the sidebar and the menu. Whether a page renderer or the
    // ambient layer is behind them, the page needs the same transmission.
    if (key === 'base') alpha = BACKDROP_ALPHA_BASE
    else if (key === 'layer1') alpha = BACKDROP_ALPHA_LAYER1
    else if (key === 'sidebar') alpha = BACKDROP_ALPHA_SIDEBAR
    out[GLASS_TOKEN_OF[key]] = { light: rgba(light, alpha), dark: rgba(dark, alpha) }
  }
  if (input.hostSurfaces) {
    // Host official menu/popover/composer material: menus read
    // --dsw-menu-surface-fill + --dsw-menu-backdrop-filter through their
    // `.material` child, while popovers and the composer dock card read
    // --dsw-specific-menu + the same blur token. Overriding these tokens is
    // the single entry point (ctx.theme.overrideTokens), so the host material
    // follows our optical parameters without us tagging or filtering it again.
    // Frost keeps the host's original menu blur (40px) and specific-menu
    // tokens; only liquid overrides this official material group.
    if (input.mode === 'liquid') {
      const menuEntry = out[GLASS_TOKEN_OF.menu]
      if (menuEntry !== undefined) out['--dsw-specific-menu'] = { light: menuEntry.light, dark: menuEntry.dark }
      out['--dsw-menu-backdrop-filter'] = { light: GLASS_MENU_FILTER.liquid, dark: GLASS_MENU_FILTER_DARK.liquid }
    }
    out['--dsw-mask-blur'] = { light: GLASS_MASK_BLUR[input.mode], dark: GLASS_MASK_BLUR[input.mode] }
  }
  return out
}

/** Parse the `rgba()` / `rgb()` strings this module emits. */
export function parseRgba(value: string): Rgba | null {
  return parseLegacyRgba(value)
}

/**
 * Every colour the token set can paint, for the surface scanner: an element
 * whose computed background is one of these is a surface we just made
 * translucent, whatever its class name is.
 */
export function glassFillColors(set: GlassTokenSet | null, dark: boolean): Rgba[] {
  if (set === null) return []
  const out: Rgba[] = []
  for (const key of Object.keys(GLASS_TOKEN_OF) as GlassSurfaceKey[]) {
    const entry = set[GLASS_TOKEN_OF[key]]
    if (entry === undefined) continue
    const parsed = parseRgba(dark ? entry.dark : entry.light)
    // The liquid sidebar chrome fill is opaque but the scanner still has to
    // recognise the sidebar/frame hosts that paint it.
    if (parsed !== null && (parsed.a < 0.985 || key === 'sidebar')) out.push(parsed)
  }
  return out
}

const AMBIENT_ACCENTS_LIGHT = ['#7dd3fc', '#c4b5fd', '#86efac', '#fda4af', '#fcd34d', '#a5b4fc']
const AMBIENT_ACCENTS_DARK = ['#38bdf8', '#a78bfa', '#34d399', '#fb7185', '#fbbf24', '#818cf8']
const AMBIENT_POSITIONS = ['8% 4%', '92% 10%', '86% 92%', '12% 88%', '52% 46%', '30% 62%']
const AMBIENT_SIZES = ['52% 46%', '46% 44%', '50% 52%', '56% 50%', '62% 56%', '40% 36%']

function mixRgb(a: [number, number, number], b: [number, number, number], weightOfA: number): [number, number, number] {
  return [
    Math.round(a[0] * weightOfA + b[0] * (1 - weightOfA)),
    Math.round(a[1] * weightOfA + b[1] * (1 - weightOfA)),
    Math.round(a[2] * weightOfA + b[2] * (1 - weightOfA)),
  ]
}

/**
 * The ambient layer: soft colour fields over the page tint. Glass needs
 * something to blur and refract; without it a translucent pane over a flat page
 * is indistinguishable from an opaque one, which is exactly the "turning glass
 * on changes nothing" report. The first calibration was deliberately timid and
 * measured out as no change at all on a near-white page (sidebar 0.7 luma, menu
 * 0.3 luma), so the fields are now strong enough to read as a wallpaper: the
 * shell's own fills stay at 50–80% alpha, which keeps body copy legible over
 * them. The layer only exists while glass is on and no page renderer supplies
 * texture of its own.
 */
export function ambientBackground(base: string, dark: boolean): string {
  const accents = dark ? AMBIENT_ACCENTS_DARK : AMBIENT_ACCENTS_LIGHT
  const weight = dark ? 0.42 : 0.62
  const alpha = dark ? 0.34 : 0.46
  const baseRgb = hexToRgb(base)
  const layers = accents.map((accent, i) => {
    const [r, g, b] = mixRgb(hexToRgb(accent), baseRgb, weight)
    return `radial-gradient(${AMBIENT_SIZES[i]} at ${AMBIENT_POSITIONS[i]}, rgba(${r},${g},${b},${alpha}), rgba(${r},${g},${b},0) 72%)`
  })
  layers.push(`linear-gradient(180deg, ${base}, ${base})`)
  return layers.join(', ')
}

/**
 * The matte grain of the frost material: monochrome fractal noise, blended as
 * an overlay. It is what separates "frosted" from "blurred white" (the noise
 * layer is part of Microsoft's Acrylic recipe).
 */
export function noiseDataUrl(): string {
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'>"
    + "<filter id='n' x='0' y='0' width='100%' height='100%'>"
    + "<feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/>"
    + "<feColorMatrix type='matrix' values='1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 1 0'/>"
    + '</filter>'
    + "<rect width='100%' height='100%' filter='url(#n)'/>"
    + '</svg>'
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}
