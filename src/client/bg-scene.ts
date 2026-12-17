/**
 * Open-source ASCII scene backdrop.
 *
 * The character tier no longer hand-draws its pictures: each preset is a real
 * scene from `ascii-things` (MIT, https://github.com/chuma-beep/ascii-things).
 * Two families share this wrapper:
 *
 *  - `ink` scenes (sharks, jellyfish) accept a palette, so they are rendered in
 *    the theme's own ink: a white canvas composited with `multiply` on light,
 *    a black one with `screen` on dark. The page tint never moves — only the
 *    glyphs darken/lighten it.
 *  - `lagoon` scenes are full-canvas paintings with their own authored colours
 *    (reef/night/turtle/manta/…). They cannot be re-paletted, so the wrapper
 *    keeps them at the preset's own opacity over the page tint.
 *
 * The calm zone is a separate tinted veil over the shell's centre column
 * (`bg-layer.ts`), not a canvas mask: the renderer does not know where the
 * content is. DPR, visibility pausing, reduced motion and resize are owned by
 * the scene runtime inside `ascii-things`.
 * @module @alexpeng/dsh-custom-plugin/client/bg-scene
 */

import type { Palette } from 'ascii-things'
import { hexToRgb, inkFor, isDarkSurface } from './palette.ts'
import {
  createSceneModuleLoader,
  importSceneModule,
  preloadSceneChunks,
  type SceneModule,
  type SceneModuleLoader,
} from './scene-loader.ts'

/** Scene ids the character tier can mount. */
export type ScenePreset =
  | 'sharks'
  | 'jellyfish'
  | 'robots'
  | 'dog'
  | 'reef'
  | 'night'
  | 'turtle'
  | 'manta'
  | 'dolphin'
  | 'seahorse'
  | 'hammerhead'
  | 'tang'
  | 'koi'
  | 'starlings'
  | 'fireflies'
  | 'city'
  | 'servers'

/** Scene family: palette-driven ink, a full-colour lagoon painting, or a dark
 * ambient scene (koi pond, starlings, city…). */
export type SceneKind = 'ink' | 'lagoon' | 'ambient'

/** Inclusive slider bounds a scene preset exposes. */
export interface SceneRange {
  readonly min: number
  readonly max: number
}

/** Writable bounds per scene preset. */
export interface SceneRanges {
  readonly density: SceneRange
  readonly speed: SceneRange
  readonly opacity: SceneRange
}

/** One scene's authored defaults. `columns` is the art-direction target at
 * density 0.65; the density slider scales it. */
export interface SceneSpec {
  readonly kind: SceneKind
  readonly variant?: 'reef' | 'night' | 'turtle' | 'manta' | 'seahorse' | 'dolphin' | 'hammerhead' | 'tang'
  readonly columns: number
  readonly speed: number
  readonly opacity: number
  /** Ink multiplier for the palette-driven scenes; lagoons carry their own. */
  readonly inkScale: number
  /** Backing-store pixel-ratio cap: full 2× for the crisp ink scenes, 1.5× for
   * the painted/ambient scenes where the extra pixels buy little. */
  readonly maxDpr: number
  /** Ambient paintings are authored on a dark backdrop and only make sense on
   * a dark page; the wrapper falls back to `sharks` in light mode. */
  readonly theme?: 'dark'
  /** Average colour of the authored canvas, sampled before the page tint and
   * the wrapper opacity are applied (headless Edge, ascii-things 1.1.1,
   * 2026-12-06). Dark mode fills the calm veil with this colour instead of the
   * page tint, so the rectangle only lowers local contrast and never shifts
   * the scene's luminance. Ink scenes omit it: their `screen` composite leaves
   * the tint itself as the visible base. */
  readonly veilBase?: string
  readonly ranges: SceneRanges
}

/** The shipped scene list. Every entry is a distinct scene from ascii-things —
 * not one field with different knobs. */
export const SCENE_PRESETS: Record<ScenePreset, SceneSpec> = {
  // Palette-driven ink scenes. Sharks read best as a page background in the
  // browser harness (1280×822, multiply blend, calm zone on); jellyfish are
  // translucent by design, so they ship a step stronger.
  sharks: {
    kind: 'ink', columns: 150, speed: 0.9, opacity: 0.7, inkScale: 1.2, maxDpr: 2,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.6 }, opacity: { min: 0.1, max: 1.0 } },
  },
  jellyfish: {
    kind: 'ink', columns: 140, speed: 0.9, opacity: 0.82, inkScale: 1.3, maxDpr: 2,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.6 }, opacity: { min: 0.1, max: 1.0 } },
  },
  // Mechanical ink scenes share the CellGrid renderer: the palette paints the
  // floor and the glyphs, so they follow the page tint like the shark tank.
  robots: {
    kind: 'ink', columns: 150, speed: 0.55, opacity: 0.8, inkScale: 1.1, maxDpr: 2,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.6 }, opacity: { min: 0.1, max: 1.0 } },
  },
  dog: {
    kind: 'ink', columns: 150, speed: 0.6, opacity: 0.7, inkScale: 1.1, maxDpr: 2,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.6 }, opacity: { min: 0.1, max: 1.0 } },
  },
  // Full-colour lagoon paintings. The authored art is the preset; opacity is
  // the one honest knob (the page tint stays visible underneath).
  reef: {
    kind: 'lagoon', variant: 'reef', columns: 150, speed: 0.55, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    veilBase: '#c9c2cc',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  night: {
    kind: 'lagoon', variant: 'night', columns: 150, speed: 0.55, opacity: 0.6, inkScale: 1, maxDpr: 1.5,
    veilBase: '#29304c',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  turtle: {
    kind: 'lagoon', variant: 'turtle', columns: 150, speed: 0.5, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    veilBase: '#b0c4a3',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  manta: {
    kind: 'lagoon', variant: 'manta', columns: 150, speed: 0.55, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    veilBase: '#4eb5d0',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  dolphin: {
    kind: 'lagoon', variant: 'dolphin', columns: 150, speed: 0.55, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    veilBase: '#78c1d7',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  seahorse: {
    kind: 'lagoon', variant: 'seahorse', columns: 150, speed: 0.5, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    veilBase: '#b2c9ac',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  hammerhead: {
    kind: 'lagoon', variant: 'hammerhead', columns: 150, speed: 0.55, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    veilBase: '#d0bec8',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  tang: {
    kind: 'lagoon', variant: 'tang', columns: 150, speed: 0.6, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    veilBase: '#98d4d6',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  // Dark ambient scenes. They paint their own night backdrop and ignore the
  // palette, so the wrapper only exposes speed/opacity and falls back to
  // `sharks` while the page is in light mode.
  koi: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.6, opacity: 0.8, inkScale: 1, maxDpr: 1.5,
    veilBase: '#161e1f',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  starlings: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.6, opacity: 0.85, inkScale: 1, maxDpr: 1.5,
    veilBase: '#090f14',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  fireflies: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.6, opacity: 0.7, inkScale: 1, maxDpr: 1.5,
    veilBase: '#09150e',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  city: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.5, opacity: 0.75, inkScale: 1, maxDpr: 1.5,
    veilBase: '#080e18',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  servers: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.5, opacity: 0.75, inkScale: 1, maxDpr: 1.5,
    veilBase: '#070b12',
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
}

/** Scene id fallback for a stale preset in the character tier. */
export const DEFAULT_SCENE: ScenePreset = 'sharks'

/**
 * Explicit canvas font family for every scene engine. ascii-things resolves
 * `getComputedStyle(canvas).fontFamily` when its runtime is constructed and
 * immediately calls `document.fonts.load('600 16px ' + family)`; our engine is
 * built on a detached canvas (to keep first-frame parity), where computed
 * style is empty, so the load rejects with `SyntaxError: Could not resolve
 * '600 16px ' as a font.` and surfaces as an unhandled rejection. Passing the
 * renderer's own monospace default explicitly keeps glyph drawing unchanged
 * and gives the font-load shorthand a real family.
 */
export const SCENE_FONT_FAMILY = 'ui-monospace, Menlo, monospace'

/** Resolve a stored id to a scene; unknown ids fall back to sharks. */
export function resolveScenePreset(preset: string | undefined): ScenePreset {
  if (preset !== undefined && Object.prototype.hasOwnProperty.call(SCENE_PRESETS, preset)) {
    return preset as ScenePreset
  }
  return DEFAULT_SCENE
}

/** Theme gate for the dark-only ambient paintings. The stored preset is kept
 * (so returning to dark restores it); only the renderer substitutes `sharks`
 * while the page is light. */
export function scenePresetForTheme(preset: ScenePreset, dark: boolean): ScenePreset {
  return SCENE_PRESETS[preset].theme === 'dark' && !dark ? DEFAULT_SCENE : preset
}

/** Scene params written by the panel; every field is already clamped. */
export interface SceneParams {
  readonly density?: number
  readonly speed?: number
  readonly opacity?: number
  /** Ink-strength multiplier from `BG_STRENGTH_SCALE`. */
  readonly strength?: number
}

/** Resolved values after merging overrides with the preset's defaults. */
export interface SceneResolved {
  readonly columns: number
  readonly speed: number
  readonly opacity: number
  readonly strength: number
}

/** Merge panel overrides onto the preset defaults. Pure and testable. */
export function resolveSceneSpec(preset: ScenePreset, params: SceneParams): SceneResolved {
  const spec = SCENE_PRESETS[preset]
  const pick = (value: number | undefined, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback
  const density = clamp(pick(params.density, 0.65), spec.ranges.density.min, spec.ranges.density.max)
  const columns = Math.max(60, Math.min(240, Math.round(spec.columns * (density / 0.65))))
  return {
    columns,
    speed: clamp(pick(params.speed, spec.speed), spec.ranges.speed.min, spec.ranges.speed.max),
    opacity: clamp(pick(params.opacity, spec.opacity), spec.ranges.opacity.min, spec.ranges.opacity.max),
    strength: clamp(pick(params.strength, 0.62), 0.2, 1.4),
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return value < min ? min : value > max ? max : value
}

/** True when two resolved scene states would render identically, so a slider
 * event that lands on the same quantised value does not touch the engine. */
export function sameSceneResolved(a: SceneResolved, b: SceneResolved): boolean {
  return a.columns === b.columns && a.speed === b.speed
    && a.opacity === b.opacity && a.strength === b.strength
}

/** Build the `setOptions` payload for a resolved-state change. Returning null
 * means "nothing to send". The palette is attached only when an ink scene's
 * strength actually changed, so dragging density/speed never rebuilds it. */
export function sceneSetOptionsPatch(
  prev: SceneResolved,
  next: SceneResolved,
  kind: SceneKind,
  palette: Palette,
): Record<string, unknown> | null {
  if (sameSceneResolved(prev, next)) return null
  const patch: Record<string, unknown> = { speed: next.speed, columns: next.columns }
  if (kind === 'ink' && next.strength !== prev.strength) patch.palette = palette
  return patch
}

/** How the scene canvas composites over the page tint. */
export interface SceneLook {
  readonly opacity: number
  readonly blend: 'multiply' | 'screen' | 'normal'
  readonly filter: string
}

/**
 * Target luma of the *visible* scene base in dark mode, after the wrapper
 * opacity and the exposure are applied. 88 keeps the bright lagoon paintings
 * readable as colour on a dark page instead of nearly black, while the
 * content column still lands below the old bright lagoon sides and the veil
 * base matches the scene so no rectangle appears. Tune this one number, not
 * the veil alpha, when the dark aquarium needs to be brighter or dimmer.
 */
export const DARK_SCENE_TARGET_LUMA = 88

/** Dark-mode brightness lift for the near-black ambient scenes. Fireflies and
 * the other night paintings are mostly black with tiny lights; at the shell's
 * 40% transmission they read as an empty page. The lift makes the lights
 * survive without turning the background into a lit panel. */
export const DARK_AMBIENT_BOOST = 1.35

/** Visual treatment for one scene. Ink scenes always follow the theme;
 * lagoons keep their authored colour unless the user turns on 单色印刷, which
 * grayscales them and lets the page tint supply the duotone. Ambient scenes
 * are dark-only and composite normally.
 *
 * `exposure` is the dark-mode global dim computed by {@link sceneExposure}. It
 * is applied to the canvas itself, never to the calm veil: a rectangular veil
 * that dims a bright painting is exactly what made the content column read as
 * a pasted dark slab. */
export function sceneLook(spec: SceneSpec, dark: boolean, lagoonInk: boolean, opacity: number, exposure = 1): SceneLook {
  if (spec.kind === 'ink') {
    return { opacity, blend: dark ? 'screen' : 'multiply', filter: 'none' }
  }
  if (spec.kind === 'lagoon') {
    // The paintings are light-background art: inverting them on a dark page
    // turns whole water/sky areas into a grey wash, so duotone is light-only.
    // Dark keeps the authored colour, dimmed globally to a dark-page exposure.
    if (!lagoonInk || dark) {
      return {
        opacity,
        blend: 'normal',
        filter: dark && exposure < 0.999 ? `brightness(${exposure.toFixed(3)})` : 'none',
      }
    }
    return { opacity, blend: 'multiply', filter: 'grayscale(1) contrast(1.3)' }
  }
  if (spec.kind === 'ambient') {
    return { opacity, blend: 'normal', filter: dark ? `brightness(${DARK_AMBIENT_BOOST})` : 'none' }
  }
  return { opacity, blend: 'normal', filter: 'none' }
}

/** Per-family calm-veil recipe. The veil lowers local contrast behind the
 * transcript; it must not erase the scene. Glyph scenes draw at 8–14px, so a
 * backdrop blur of even a few pixels merges neighbouring characters into flat
 * blobs (the reported "背景动效全部糊没了") — ink and ambient scenes keep 0px
 * and the tint does the calming. Only the painted lagoons, whose texture is
 * much larger than a glyph, keep a small softening pass. The dark ambient
 * scenes get the lightest tint so fireflies and other small lights survive. */
export interface SceneVeilLook {
  readonly alpha: string
  readonly blur: string
  readonly feather: string
}

export function sceneVeilLook(kind: SceneKind, dark: boolean): SceneVeilLook {
  if (!dark) return { alpha: '28%', blur: '0px', feather: '16px' }
  if (kind === 'ambient') return { alpha: '18%', blur: '0px', feather: '28px' }
  if (kind === 'ink') return { alpha: '34%', blur: '0px', feather: '24px' }
  return { alpha: '40%', blur: '3px', feather: '28px' }
}

function lumaOf(hex: string): number {
  const [r, g, b] = hexToRgb(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function scaleHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex)
  const scale = (v: number): number => Math.max(0, Math.min(255, Math.round(v * factor)))
  return '#' + [scale(r), scale(g), scale(b)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

function mixHex(a: string, b: string, t: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  const k = Math.max(0, Math.min(1, t))
  const mix = (i: number): number => Math.round(ca[i] * (1 - k) + cb[i] * k)
  return '#' + [mix(0), mix(1), mix(2)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

/**
 * Dark-mode exposure for a scene, derived from its sampled canvas base and the
 * resolved opacity. Ink scenes leave the tint as their base, ambient scenes
 * already sit below the target, and the dark lagoon variant is dark enough, so
 * all three return 1. Bright lagoon paintings are dimmed *globally* here; the
 * calm veil must never be the thing that darkens the content column.
 */
export function sceneExposure(spec: SceneSpec, tint: string, dark: boolean, opacity: number): number {
  if (!dark || spec.kind !== 'lagoon' || spec.veilBase === undefined) return 1
  const baseL = lumaOf(spec.veilBase)
  const tintL = lumaOf(tint)
  const visible = opacity * baseL + (1 - opacity) * tintL
  if (visible <= DARK_SCENE_TARGET_LUMA) return 1
  const artL = opacity * baseL
  if (artL <= 0) return 1
  return clamp((DARK_SCENE_TARGET_LUMA - (1 - opacity) * tintL) / artL, 0.35, 1)
}

/**
 * The colour the dark calm veil fills with: the scene's own visible base
 * (authored average → exposure → opacity × tint), not the page tint. Matching
 * the base is what makes the veil only reduce local contrast; using the page
 * tint instead turns it into a dark slab over bright lagoons and a light grey
 * panel over near-black ambient scenes.
 */
export function sceneVeilBase(
  spec: SceneSpec,
  tint: string,
  dark: boolean,
  opacity: number,
  exposure = sceneExposure(spec, tint, dark, opacity),
): string {
  if (spec.kind === 'ink' || spec.veilBase === undefined) return tint
  const factor = dark && spec.kind === 'ambient' ? DARK_AMBIENT_BOOST : exposure
  return mixHex(scaleHex(spec.veilBase, factor), tint, 1 - opacity)
}

/**
 * Build the palette the ink scenes render with. The page tint supplies the
 * ink hue (through `inkFor`'s lightness step), and the five fish levels become
 * alphas of that single colour, so the scene stays monochrome and theme-aware.
 */
export function scenePalette(tint: string, dark: boolean, strength: number): Palette {
  const [r, g, b] = hexToRgb(inkFor(tint, dark, 1))
  const scale = clamp(strength / 0.62, 0.6, 1.45)
  // `screen` on a dark page lifts even small alphas; trim the dark palette so
  // the block glyphs read as ink rather than bright tiles.
  const darkScale = dark ? 0.8 : 1
  const alpha = (base: number): string =>
    `rgba(${r}, ${g}, ${b}, ${Math.round(clamp(base * scale * darkScale, 0.06, 1) * 100) / 100})`
  return {
    name: dark ? 'dsh-dark' : 'dsh-light',
    dark,
    background: dark ? '#000000' : '#ffffff',
    grid: 'rgba(0,0,0,0)',
    fish: [alpha(0.2), alpha(0.3), alpha(0.42), alpha(0.56), alpha(0.74)],
    wake: [r, g, b],
    heat: [r, g, b],
    heatHot: [r, g, b],
    accents: [alpha(0.62), alpha(0.48), alpha(0.4), alpha(0.54)],
    eye: `rgb(${r}, ${g}, ${b})`,
    mark: [r, g, b],
    textOnBody: dark ? '#000000' : '#ffffff',
    textOnBodyAlt: dark ? '#0a0a0a' : '#ffffff',
    edge: [r, g, b],
  }
}

/** The slice of a canvas element this module touches. */
export interface SceneCanvasLike {
  width: number
  height: number
  readonly clientWidth: number
  readonly clientHeight: number
  style: Record<string, string>
  getContext(type: string): SceneCtxLike | null
  remove(): void
}

/** The slice of a 2D context the mask builder needs. */
export interface SceneCtxLike {
  createImageData(w: number, h: number): { data: Uint8ClampedArray }
  putImageData(image: { data: Uint8ClampedArray }, x: number, y: number): void
}

/** The slice of `document` this module touches. */
export interface SceneDocLike {
  createElement(tag: string): SceneCanvasLike & { toDataURL(): string }
}

/** The layer host (`div#vx-bg`). */
export interface SceneHostLike {
  appendChild(node: unknown): unknown
  style: Record<string, string>
  getAttribute?: (name: string) => string | null
}

/** Runtime surface returned by `ascii-things` that the wrapper drives. */
interface SceneEngine {
  setOptions(options: Record<string, unknown>): void
  resize(): void
  pause(): void
  resume(): void
  destroy(): void
}

/** Read the plugin's motion attribute so the scene tier pauses exactly like
 * the shader tier when the page is hidden or reduced motion is requested. */
export function sceneMotion(host: SceneHostLike): 'animated' | 'paused' | 'static' {
  const value = host.getAttribute?.('data-vx-bg-motion')
  return value === 'paused' ? 'paused' : value === 'static' ? 'static' : 'animated'
}

/** Options for {@link createSceneBackdrop}. */
export interface SceneBackdropOptions {
  readonly doc: SceneDocLike
  readonly host: SceneHostLike
  readonly preset: ScenePreset
  readonly params: SceneParams
  readonly tint: string
  readonly dark: boolean
  /** 单色印刷 for lagoon paintings; ignored by ink/ambient scenes. */
  readonly lagoonInk?: boolean
  /** Re-resolve panel params for a scene other than the configured one (used
   * when a failed scene falls back to the default, so sharks keeps its own
   * defaults instead of inheriting the failed scene's opacity/speed). */
  readonly resolveParams?: (preset: ScenePreset) => SceneParams
  /** Diagnostic sink for chunk load / fallback failures. */
  readonly onDiag?: (message: string) => void
  /** Called when even the default scene cannot be loaded or created, so the
   * caller can restore the opaque page instead of leaving it transparent. */
  readonly onFailure?: (message: string) => void
  /** Test seam: replace the chunk loader. */
  readonly loader?: SceneModuleLoader
}

/** The mounted scene renderer. */
export interface SceneBackdrop {
  sync(): void
  setPreset(preset: ScenePreset): void
  setParams(params: SceneParams): void
  setLagoonInk(on: boolean): void
  setTint(tint: string, dark: boolean): void
  /** Visible scene base for the dark calm veil (see {@link sceneVeilBase}). */
  veilBase(): string
  /** Per-family veil recipe for the current theme (see {@link sceneVeilLook}). */
  veilLook(): SceneVeilLook
  destroy(): void
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Create the scene canvas and mount the active ascii-things engine. Scene
 * modules are fetched on demand; the canvas sits over the opaque host tint
 * while a chunk loads, so the page never turns blank or transparent. */
export function createSceneBackdrop(options: SceneBackdropOptions): SceneBackdrop {
  const { doc, host } = options
  let preset = options.preset
  let params: SceneParams = { ...options.params }
  let tint = options.tint
  let dark = options.dark
  let lagoonInk = options.lagoonInk === true
  let active = scenePresetForTheme(preset, dark)
  let resolved = resolveSceneSpec(active, params)
  let rendered = active
  let renderedResolved = resolved
  let renderedFallback = false
  let engine: SceneEngine | null = null
  let buildToken = 0
  let disposed = false
  let mounted = false

  const loader = options.loader ?? createSceneModuleLoader({
    importScene: importSceneModule,
    preload: preloadSceneChunks,
    diag: (message) => { options.onDiag?.(message) },
  })

  const canvas = doc.createElement('canvas')
  canvas.style.position = 'absolute'
  canvas.style.inset = '0'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.display = 'block'
  canvas.style.pointerEvents = 'none'

  function applyHostTint(): void {
    host.style.background = tint
  }

  /** The appearance painter writes the current tint onto the layer as a CSS
   * variable; reading it keeps a theme/palette flip working without the caller
   * having to pass every value down. */
  function readHostTint(): string | null {
    const style = host.style as unknown as { getPropertyValue?: (name: string) => string }
    if (typeof style.getPropertyValue !== 'function') return null
    const value = style.getPropertyValue('--vx-bg-tint')
    return value.trim() === '' ? null : value.trim()
  }

  function paramsForRendered(next: SceneParams = params): SceneParams {
    if (!renderedFallback) return next
    return options.resolveParams?.(rendered) ?? next
  }

  function currentExposure(): number {
    return sceneExposure(SCENE_PRESETS[rendered], tint, dark, renderedResolved.opacity)
  }

  function applyLook(): void {
    const look = sceneLook(SCENE_PRESETS[rendered], dark, lagoonInk, renderedResolved.opacity, currentExposure())
    canvas.style.opacity = String(look.opacity)
    canvas.style.mixBlendMode = look.blend
    canvas.style.filter = look.filter
  }

  function applyMotion(): void {
    if (sceneMotion(host) === 'animated') engine?.resume()
    else engine?.pause()
  }

  function sceneCreateOptions(scene: ScenePreset, state: SceneResolved): Record<string, unknown> {
    const spec = SCENE_PRESETS[scene]
    const common = {
      speed: state.speed,
      columns: state.columns,
      maxDpr: spec.maxDpr,
      interactive: false,
      calm: false,
      seed: 11,
      fontFamily: SCENE_FONT_FAMILY,
    }
    if (spec.kind === 'ink') {
      const palette = scenePalette(tint, dark, state.strength)
      if (scene === 'jellyfish') return { ...common, palette }
      if (scene === 'robots') return { ...common, count: 12, scale: 1.25, palette }
      if (scene === 'dog') return { ...common, count: 2, palette }
      return { ...common, density: 1.2, palette }
    }
    if (spec.kind === 'lagoon') return { ...common, variant: spec.variant ?? 'reef' }
    return { ...common }
  }

  function createEngineFor(scene: ScenePreset, module: SceneModule, state: SceneResolved): SceneEngine {
    const raw = module.create(canvas as unknown as HTMLCanvasElement, sceneCreateOptions(scene, state))
    if (raw === null || typeof raw !== 'object') throw new Error(`scene ${scene} returned no engine`)
    return raw as SceneEngine
  }

  function installEngine(next: SceneEngine, scene: ScenePreset, state: SceneResolved, fallback = false): void {
    const old = engine
    engine = next
    rendered = scene
    renderedResolved = state
    renderedFallback = fallback
    active = scene
    resolved = state
    if (old !== null && old !== next) {
      try { old.destroy() } catch { /* already destroyed */ }
    }
    // Initial mount keeps the pre-split order: the engine is constructed on a
    // detached canvas, then the canvas is attached and resized. Constructing
    // it attached changes the first frame (observed as different ink/ambient
    // pixels against the single-file build); host tint covers the page while
    // the scene chunk loads, so nothing is blank or transparent in between.
    if (!mounted) {
      host.appendChild(canvas)
      mounted = true
      applyHostTint()
    }
    next.resize()
    applyLook()
    applyMotion()
  }

  async function runBuild(token: number, target: ScenePreset): Promise<void> {
    let result
    try {
      result = await loader.load(target)
    } catch (error) {
      if (disposed || token !== buildToken) return
      options.onFailure?.(`scene unavailable: ${errorText(error)}`)
      return
    }
    if (disposed || token !== buildToken) return
    const stateParams = result.fallback
      ? (options.resolveParams?.(result.preset) ?? params)
      : params
    const state = resolveSceneSpec(result.preset, stateParams)
    try {
      const next = createEngineFor(result.preset, result.module, state)
      if (disposed || token !== buildToken) {
        try { next.destroy() } catch { /* disposed mid-build */ }
        return
      }
      installEngine(next, result.preset, state, result.fallback)
      return
    } catch (error) {
      if (disposed || token !== buildToken) return
      options.onDiag?.(`scene create failed: ${result.preset} (${errorText(error)})`)
      if (result.preset === DEFAULT_SCENE) {
        options.onFailure?.(`scene unavailable: ${DEFAULT_SCENE}`)
        return
      }
    }
    // A failed engine build on a non-default scene also falls back to sharks.
    let fallback
    try {
      fallback = await loader.load(DEFAULT_SCENE)
    } catch (error) {
      if (disposed || token !== buildToken) return
      options.onFailure?.(`scene unavailable: ${DEFAULT_SCENE} (${errorText(error)})`)
      return
    }
    if (disposed || token !== buildToken) return
    const fallbackParams = options.resolveParams?.(fallback.preset) ?? params
    const fallbackState = resolveSceneSpec(fallback.preset, fallbackParams)
    try {
      const next = createEngineFor(fallback.preset, fallback.module, fallbackState)
      if (disposed || token !== buildToken) {
        try { next.destroy() } catch { /* disposed mid-build */ }
        return
      }
      installEngine(next, fallback.preset, fallbackState, true)
    } catch (error) {
      if (disposed || token !== buildToken) return
      options.onDiag?.(`scene create failed: ${fallback.preset} (${errorText(error)})`)
      options.onFailure?.(`scene unavailable: ${fallback.preset}`)
    }
  }

  function startBuild(target: ScenePreset): void {
    const token = ++buildToken
    active = target
    resolved = resolveSceneSpec(active, params)
    if (engine === null) {
      rendered = active
      renderedResolved = resolved
    }
    applyHostTint()
    applyLook()
    void runBuild(token, target)
  }

  try {
    // Probe on a throwaway canvas: calling getContext on the real canvas would
    // lock its context attributes before ascii-things chooses them (ink scenes
    // need 2D alpha:false, ambient scenes try WebGL first), changing pixels
    // against the pre-split single-file build.
    const probe = doc.createElement('canvas')
    if (probe.getContext('2d') === null) throw new Error('2d canvas context unavailable')
    applyHostTint()
    applyLook()
    startBuild(active)
  } catch (error) {
    const mountedEngine = engine as SceneEngine | null
    try { mountedEngine?.destroy() } catch { /* already destroyed */ }
    engine = null
    try { canvas.remove() } catch { /* canvas never attached */ }
    try { host.style.background = '' } catch { /* host vanished */ }
    throw error
  }

  return {
    sync(): void {
      if (disposed) return
      const nextTint = readHostTint()
      if (nextTint !== null && nextTint !== tint) {
        tint = nextTint
        const nextDark = isDarkSurface(tint)
        if (nextDark !== dark) {
          dark = nextDark
          if (scenePresetForTheme(preset, dark) !== active) {
            startBuild(scenePresetForTheme(preset, dark))
            return
          }
        }
        applyHostTint()
        applyLook()
        if (SCENE_PRESETS[rendered].kind === 'ink') {
          engine?.setOptions({ palette: scenePalette(tint, dark, renderedResolved.strength) })
        }
      }
      engine?.resize()
      applyHostTint()
      applyLook()
      applyMotion()
    },
    setPreset(next: ScenePreset): void {
      if (disposed || next === preset) return
      preset = next
      const nextActive = scenePresetForTheme(preset, dark)
      if (nextActive === active && engine !== null) {
        renderedFallback = false
        resolved = resolveSceneSpec(active, params)
        renderedResolved = resolveSceneSpec(rendered, params)
        applyLook()
        return
      }
      startBuild(nextActive)
    },
    setParams(next: SceneParams): void {
      if (disposed) return
      const prev = resolved
      const renderedParams = paramsForRendered(next)
      const nextResolved = resolveSceneSpec(active, renderedFallback && active === rendered ? renderedParams : next)
      params = { ...next }
      if (sameSceneResolved(prev, nextResolved)) return
      const spec = SCENE_PRESETS[rendered]
      const prevRendered = renderedResolved
      const nextRendered = resolveSceneSpec(rendered, renderedParams)
      const patch = sceneSetOptionsPatch(prevRendered, nextRendered, spec.kind, scenePalette(tint, dark, nextRendered.strength))
      resolved = nextResolved
      renderedResolved = nextRendered
      applyLook()
      if (patch !== null) engine?.setOptions(patch)
    },
    setLagoonInk(on: boolean): void {
      if (disposed || lagoonInk === on) return
      lagoonInk = on
      applyLook()
    },
    setTint(nextTint: string, nextDark: boolean): void {
      if (disposed) return
      tint = nextTint
      dark = nextDark
      applyHostTint()
      const nextActive = scenePresetForTheme(preset, dark)
      if (nextActive !== active) {
        startBuild(nextActive)
        return
      }
      applyLook()
      if (SCENE_PRESETS[rendered].kind === 'ink') {
        engine?.setOptions({ palette: scenePalette(tint, dark, renderedResolved.strength) })
      }
    },
    veilBase(): string {
      const spec = SCENE_PRESETS[rendered]
      return sceneVeilBase(spec, tint, dark, renderedResolved.opacity, currentExposure())
    },
    veilLook(): SceneVeilLook {
      return sceneVeilLook(SCENE_PRESETS[rendered].kind, dark)
    },
    destroy(): void {
      if (disposed) return
      disposed = true
      buildToken++
      try { engine?.destroy() } catch { /* already destroyed */ }
      engine = null
      host.style.background = ''
      canvas.remove()
    },
  }
}
