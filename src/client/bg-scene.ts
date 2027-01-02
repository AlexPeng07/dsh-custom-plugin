/**
 * Open-source ASCII scene backdrop.
 *
 * The character tier no longer hand-draws its pictures: each preset is a real
 * scene from `ascii-things` (MIT, https://github.com/chuma-beep/ascii-things).
 * Two families share this wrapper:
 *
 *  - `ink` scenes (sharks) accept a palette, so they are rendered in
 *    the theme's own ink: a white canvas composited with `multiply` on light,
 *    a black one with `screen` on dark. The page tint never moves — only the
 *    glyphs darken/lighten it.
 *
 * The calm zone is a separate tinted veil over the shell's centre column
 * (`bg-layer.ts`), not a canvas mask: the renderer does not know where the
 * content is. DPR, visibility pausing, reduced motion and resize are owned by
 * the scene runtime inside `ascii-things`.
 * @module @alexpeng/dsh-custom-plugin/client/bg-scene
 */

import type { Palette } from 'ascii-things'
import type { ScenePreset } from '../protocol.ts'
import { inkFor, isDarkSurface } from './palette.ts'
import { clamp, hexToRgb, lumaOf, mixHex, scaleHex } from './shared/color.ts'
import { BG_CROSSFADE_MS, type BgVeilLook } from './bg-layer.ts'
import {
  createSceneModuleLoader,
  errorText,
  importSceneModule,
  preloadSceneChunks,
  type SceneModule,
  type SceneModuleLoader,
} from './scene-loader.ts'

export type { ScenePreset }

/** Scene family: palette-driven ink, or an ambient ink scene (the 夜色 group).
 * Both paint a monochrome ink derived from the surface at a fixed ΔL and render
 * in light and dark; the ambient group uses a slightly lighter light-mode
 * alpha variant and the same three-layer depth bands as the other glyphs. */
export type SceneKind = 'ink' | 'ambient'

/** Glyph-alpha multiplier for the 夜色 group on light surfaces. The ink colour
 * keeps the same fixed ΔL as every other scene; only the glyph alpha is scaled
 * down (≤1) so the five night algorithms stay below the ink presets in
 * contrast instead of falling back to sharks. */
export const LIGHT_AMBIENT_ALPHA_SCALE = 0.86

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

/** One scene's authored defaults. `columns` is the art-direction target at the
 * preset's own `density` default; the density slider scales it. Every default
 * sits exactly on the midpoint of its declared range (pinned by tests). */
export interface SceneSpec {
  readonly kind: SceneKind
  readonly columns: number
  readonly density: number
  readonly speed: number
  readonly opacity: number
  /** Backing-store pixel-ratio cap: full 2× for the ascii-things ink scene,
   * 1.5× for the per-glyph simulations where the extra pixels buy little. */
  readonly maxDpr: number
  readonly ranges: SceneRanges
}

/** Unified concentration cut: every preset's opacity default drops to the same
 * midpoint (0.36, range 0.06–0.66, slider step 0.05) so the page texture stays
 * below the copy in both themes. Old stored overrides still clamp into the new
 * range. */
export const BG_OPACITY_DEFAULT = 0.36

/** The shipped scene list. `sharks` keeps its ascii-things simulation and
 * style, only scaled by the unified concentration; the seven former lagoon ids
 * and five dark ambient ids are monochrome glyph simulations with distinct
 * algorithms (`scenes/glyph-worlds.ts`). */
export const SCENE_PRESETS: Record<ScenePreset, SceneSpec> = {
  // Palette-driven ink scenes (ascii-things, MIT). Sharks read best as a page
  // background in the browser harness (1280×822, multiply blend, calm zone on).
  sharks: {
    kind: 'ink', columns: 150, density: 0.65, speed: 0.9, opacity: BG_OPACITY_DEFAULT, maxDpr: 2,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0.2, max: 1.6 }, opacity: { min: 0.06, max: 0.66 } },
  },
  // Monochrome glyph simulations (each a distinct algorithm in glyph-worlds).
  reef: {
    kind: 'ink', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  night: {
    kind: 'ink', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  turtle: {
    kind: 'ink', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  manta: {
    kind: 'ink', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  dolphin: {
    kind: 'ink', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  seahorse: {
    kind: 'ink', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  hammerhead: {
    kind: 'ink', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  // Ambient ink scenes (夜色): fixed-ΔL ink on both surfaces; light mode uses
  // the 0.86 alpha variant in glyph-runtime instead of falling back to sharks.
  koi: {
    kind: 'ambient', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  starlings: {
    kind: 'ambient', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  fireflies: {
    kind: 'ambient', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  city: {
    kind: 'ambient', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
  },
  servers: {
    kind: 'ambient', columns: 100, density: 0.5, speed: 0.5, opacity: BG_OPACITY_DEFAULT, maxDpr: 1.5,
    ranges: { density: { min: 0.2, max: 0.8 }, speed: { min: 0, max: 1.0 }, opacity: { min: 0.06, max: 0.66 } },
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

/** Theme resolution for a stored preset. Every preset (including the 夜色
 * group) now renders in both themes, so the stored choice is always honoured.
 * Kept as a pure function because the runtime and tests resolve the active
 * scene through it. */
export function scenePresetForTheme(preset: ScenePreset, _dark: boolean): ScenePreset {
  return preset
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
  const density = clamp(pick(params.density, spec.density), spec.ranges.density.min, spec.ranges.density.max)
  // Lower bound matches the glyph runtime's 40-column floor; clamping at 60
  // collapsed the 0.20–0.30 density steps into one identical grid (dead zone).
  const columns = Math.max(40, Math.min(240, Math.round(spec.columns * (density / spec.density))))
  return {
    columns,
    speed: clamp(pick(params.speed, spec.speed), spec.ranges.speed.min, spec.ranges.speed.max),
    opacity: clamp(pick(params.opacity, spec.opacity), spec.ranges.opacity.min, spec.ranges.opacity.max),
    strength: clamp(pick(params.strength, 0.62), 0.2, 1.4),
  }
}

/** True when two resolved scene states would render identically, so a slider
 * event that lands on the same quantised value does not touch the engine. */
export function sameSceneResolved(a: SceneResolved, b: SceneResolved): boolean {
  return a.columns === b.columns && a.speed === b.speed
    && a.opacity === b.opacity && a.strength === b.strength
}

/** Build the `setOptions` payload for a resolved-state change. Returning null
 * means "nothing to send". The palette is attached only when the ink strength
 * actually changed, so dragging density/speed never rebuilds it. */
export function sceneSetOptionsPatch(
  prev: SceneResolved,
  next: SceneResolved,
  _kind: SceneKind,
  palette: Palette,
): Record<string, unknown> | null {
  if (sameSceneResolved(prev, next)) return null
  const patch: Record<string, unknown> = { speed: next.speed, columns: next.columns }
  if (next.strength !== prev.strength) patch.palette = palette
  return patch
}

/** How the scene canvas composites over the page tint. */
export interface SceneLook {
  readonly opacity: number
  readonly blend: 'multiply' | 'screen' | 'normal'
  readonly filter: string
}

/** Visual treatment for one scene. Both families are monochrome ink on an
 * opaque white/black canvas, so they composite `multiply` on light and `screen`
 * on dark; the dark-only ambient set only ever mounts on a dark page. There is
 * no per-scene exposure or colour filter: the ink step is fixed by the palette
 * and the wrapper opacity is the single concentration control. */
export function sceneLook(spec: SceneSpec, dark: boolean, opacity: number): SceneLook {
  if (spec.kind === 'ambient') {
    return { opacity, blend: dark ? 'screen' : 'multiply', filter: 'none' }
  }
  return { opacity, blend: dark ? 'screen' : 'multiply', filter: 'none' }
}

/** Per-family calm-veil recipe. The veil lowers local contrast behind the
 * transcript; it must not erase the scene. Glyph scenes draw at 8–14px, so a
 * backdrop blur of even a few pixels merges neighbouring characters into flat
 * blobs — both families keep 0px and the tint does the calming. The dark
 * ambient scenes get the lightest tint so their small lights survive. */
export type SceneVeilLook = BgVeilLook

export function sceneVeilLook(kind: SceneKind, dark: boolean): SceneVeilLook {
  if (!dark) return { alpha: '28%', blur: '0px', feather: '16px' }
  if (kind === 'ambient') return { alpha: '18%', blur: '0px', feather: '28px' }
  return { alpha: '34%', blur: '0px', feather: '24px' }
}

/**
 * Visible scene base for the dark calm veil. Every scene is ink on a white or
 * black canvas composited with `multiply`/`screen`, so the tint itself is the
 * visible base (the black canvas contributes nothing under `screen`, and the
 * white canvas is the page tint under `multiply`); the veil fills with the tint
 * and only lowers local contrast. Kept as a pure function for the runtime.
 */
export function sceneVeilBase(_spec: SceneSpec, tint: string): string {
  return tint
}

/**
 * Build the palette the ink scenes render with. The page tint supplies the
 * ink hue (through `inkFor`'s lightness step), and the five fish levels become
 * alphas of that single colour, so the scene stays monochrome and theme-aware.
 */
export function scenePalette(tint: string, dark: boolean, strength: number): Palette {
  const [r, g, b] = hexToRgb(inkFor(tint, dark, 1))
  const scale = clamp(strength / 0.62, 0.6, 1.45)
  const darkScale = 1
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

/** The slice of `window` the backdrop uses for focus/motion pausing. */
export interface SceneWinLike {
  addEventListener?(type: string, listener: () => void): void
  removeEventListener?(type: string, listener: () => void): void
  matchMedia?(query: string): {
    readonly matches: boolean
    addEventListener?(type: string, listener: () => void): void
    removeEventListener?(type: string, listener: () => void): void
  }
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
  readonly win?: SceneWinLike | null
  readonly host: SceneHostLike
  readonly preset: ScenePreset
  readonly params: SceneParams
  readonly tint: string
  readonly dark: boolean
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
  setTint(tint: string, dark: boolean): void
  /** Fade this canvas in from transparent over {@link BG_CROSSFADE_MS} while a
   * previous renderer stays visible underneath; `onDone` runs once the fade
   * completes (or immediately when animation is unavailable). */
  crossfadeIn(onDone: () => void): void
  /** Visible scene base for the dark calm veil (see {@link sceneVeilBase}). */
  veilBase(): string
  /** Per-family veil recipe for the current theme (see {@link sceneVeilLook}). */
  veilLook(): SceneVeilLook
  destroy(): void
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
  let active = scenePresetForTheme(preset, dark)
  let resolved = resolveSceneSpec(active, params)
  let rendered = active
  let renderedResolved = resolved
  let renderedFallback = false
  let engine: SceneEngine | null = null
  let buildToken = 0
  let disposed = false
  let mounted = false
  let blurred = false

  const loader = options.loader ?? createSceneModuleLoader({
    importScene: importSceneModule,
    preload: preloadSceneChunks,
    diag: (message) => { options.onDiag?.(message) },
  })

  function makeCanvas(): SceneCanvasLike {
    const next = doc.createElement('canvas')
    next.style.position = 'absolute'
    next.style.inset = '0'
    next.style.width = '100%'
    next.style.height = '100%'
    next.style.display = 'block'
    next.style.pointerEvents = 'none'
    return next
  }
  let currentCanvas = makeCanvas()
  let fading: { engine: SceneEngine; canvas: SceneCanvasLike; raf: number | null } | null = null
  let enterFade: { raf: number; startTs: number; onDone: () => void } | null = null
  function cancelEnterFade(runDone = false): void {
    if (enterFade === null) return
    const current = enterFade
    enterFade = null
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(current.raf)
    if (runDone) current.onDone()
  }

  function finishFade(): void {
    if (fading === null) return
    const old = fading
    fading = null
    if (old.raf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(old.raf)
    try { old.engine.destroy() } catch { /* already destroyed */ }
    old.canvas.remove()
  }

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

  function applyLook(target: SceneCanvasLike = currentCanvas): void {
    const look = sceneLook(SCENE_PRESETS[rendered], dark, renderedResolved.opacity)
    const ownsOpacity = (enterFade !== null && target === currentCanvas)
      || (fading !== null && target === fading.canvas)
    if (!ownsOpacity) target.style.opacity = String(look.opacity)
    target.style.mixBlendMode = look.blend
    target.style.filter = look.filter
  }

  function applyMotion(): void {
    if (blurred || reducedMotion) {
      engine?.pause()
      return
    }
    if (sceneMotion(host) === 'animated') engine?.resume()
    else engine?.pause()
  }

  const motionQuery = options.win?.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
  let reducedMotion = motionQuery?.matches === true
  const onMotionPreference = (): void => {
    if (disposed) return
    reducedMotion = motionQuery?.matches === true
    if (reducedMotion) {
      // A preference flip mid-fade settles immediately: the outgoing canvas is
      // released and the current one shows its static frame.
      finishFade()
      cancelEnterFade(true)
      applyLook()
    }
    applyMotion()
  }
  motionQuery?.addEventListener?.('change', onMotionPreference)
  const onWindowBlur = (): void => {
    if (disposed) return
    blurred = true
    applyMotion()
  }
  const onWindowFocus = (): void => {
    if (disposed) return
    blurred = false
    applyMotion()
  }
  options.win?.addEventListener?.('blur', onWindowBlur)
  options.win?.addEventListener?.('focus', onWindowFocus)

  function lightAlphaScaleFor(scene: ScenePreset, isDark: boolean): number {
    return SCENE_PRESETS[scene].kind === 'ambient' && !isDark ? LIGHT_AMBIENT_ALPHA_SCALE : 1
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
    const palette = scenePalette(tint, dark, state.strength)
    // The ascii-things ink scene keeps its own density option; every other
    // preset (the monochrome glyph simulations) takes the shared palette and
    // grid directly. The ambient light variant uses 86% glyph alpha so the
    // five 夜色 scenes stay below the ink presets in contrast.
    if (scene === 'sharks') return { ...common, density: 1.2, palette }
    return { ...common, palette, lightAlphaScale: lightAlphaScaleFor(scene, dark) }
  }

  function createEngineFor(scene: ScenePreset, module: SceneModule, state: SceneResolved, target: SceneCanvasLike): SceneEngine {
    const raw = module.create(target as unknown as HTMLCanvasElement, sceneCreateOptions(scene, state))
    if (raw === null || typeof raw !== 'object') throw new Error(`scene ${scene} returned no engine`)
    return raw as SceneEngine
  }

  function installEngine(next: SceneEngine, scene: ScenePreset, state: SceneResolved, fallback = false, target: SceneCanvasLike = currentCanvas): void {
    cancelEnterFade(true)
    const old = engine
    const oldCanvas = currentCanvas
    const oldOpacity = Number(oldCanvas.style.opacity)
    const switching = old !== null && old !== next && oldCanvas !== target
    if (switching) {
      finishFade()
      fading = { engine: old, canvas: oldCanvas, raf: null }
      currentCanvas = target
      engine = next
      rendered = scene
      renderedResolved = state
      renderedFallback = fallback
      active = scene
      resolved = state
      host.appendChild(target)
      mounted = true
      applyHostTint()
      next.resize()
      const look = sceneLook(SCENE_PRESETS[rendered], dark, renderedResolved.opacity)
      target.style.mixBlendMode = look.blend
      target.style.filter = look.filter
      const animate = !reducedMotion && sceneMotion(host) === 'animated' && typeof requestAnimationFrame === 'function'
      if (animate) {
        const startOpacity = Number.isFinite(oldOpacity) ? oldOpacity : look.opacity
        target.style.opacity = '0'
        oldCanvas.style.opacity = String(startOpacity)
        let startTs = 0
        const fadeRecord = fading
        const step = (ts: number): void => {
          if (fading !== fadeRecord) return
          if (startTs === 0) startTs = ts
          const t = Math.max(0, Math.min(1, (ts - startTs) / BG_CROSSFADE_MS))
          const ease = t * t * (3 - 2 * t)
          target.style.opacity = String(look.opacity * ease)
          oldCanvas.style.opacity = String(startOpacity * (1 - ease))
          if (t < 1) fadeRecord.raf = requestAnimationFrame(step)
          else finishFade()
        }
        fadeRecord.raf = requestAnimationFrame(step)
      } else {
        target.style.opacity = String(look.opacity)
        finishFade()
      }
      applyMotion()
      return
    }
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
      host.appendChild(currentCanvas)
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
      const target = engine === null ? currentCanvas : (doc.createElement('canvas') as SceneCanvasLike)
      if (target !== currentCanvas) {
        target.style.position = 'absolute'
        target.style.inset = '0'
        target.style.width = '100%'
        target.style.height = '100%'
        target.style.display = 'block'
        target.style.pointerEvents = 'none'
      }
      const next = createEngineFor(result.preset, result.module, state, target)
      if (disposed || token !== buildToken) {
        try { next.destroy() } catch { /* disposed mid-build */ }
        return
      }
      installEngine(next, result.preset, state, result.fallback, target)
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
      const target = engine === null ? currentCanvas : (doc.createElement('canvas') as SceneCanvasLike)
      if (target !== currentCanvas) {
        target.style.position = 'absolute'
        target.style.inset = '0'
        target.style.width = '100%'
        target.style.height = '100%'
        target.style.display = 'block'
        target.style.pointerEvents = 'none'
      }
      const next = createEngineFor(fallback.preset, fallback.module, fallbackState, target)
      if (disposed || token !== buildToken) {
        try { next.destroy() } catch { /* disposed mid-build */ }
        return
      }
      installEngine(next, fallback.preset, fallbackState, true, target)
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
    options.win?.removeEventListener?.('blur', onWindowBlur)
    options.win?.removeEventListener?.('focus', onWindowFocus)
    motionQuery?.removeEventListener?.('change', onMotionPreference)
    finishFade()
    try { currentCanvas.remove() } catch { /* canvas never attached */ }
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
        const nextPalette = scenePalette(tint, dark, renderedResolved.strength)
        const nextScale = lightAlphaScaleFor(rendered, dark)
        engine?.setOptions({ palette: nextPalette, lightAlphaScale: nextScale })
        if (fading !== null) {
          try { fading.engine.setOptions({ palette: nextPalette, lightAlphaScale: nextScale }) } catch { /* old engine gone */ }
          applyLook(fading.canvas)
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
      const nextPalette = scenePalette(tint, dark, renderedResolved.strength)
      const nextScale = lightAlphaScaleFor(rendered, dark)
      engine?.setOptions({ palette: nextPalette, lightAlphaScale: nextScale })
      if (fading !== null) {
        try { fading.engine.setOptions({ palette: nextPalette, lightAlphaScale: nextScale }) } catch { /* old engine gone */ }
        applyLook(fading.canvas)
      }
    },
    crossfadeIn(onDone: () => void): void {
      if (disposed || reducedMotion || typeof requestAnimationFrame !== 'function') {
        onDone()
        return
      }
      cancelEnterFade(true)
      const target = currentCanvas
      target.style.opacity = '0'
      const record = { raf: 0, startTs: 0, onDone }
      enterFade = record
      const step = (ts: number): void => {
        if (enterFade !== record) return
        if (disposed) {
          cancelEnterFade(true)
          return
        }
        if (record.startTs === 0) record.startTs = ts
        const t = Math.max(0, Math.min(1, (ts - record.startTs) / BG_CROSSFADE_MS))
        const ease = t * t * (3 - 2 * t)
        const look = sceneLook(SCENE_PRESETS[rendered], dark, renderedResolved.opacity)
        target.style.opacity = String(look.opacity * ease)
        if (t < 1) record.raf = requestAnimationFrame(step)
        else {
          enterFade = null
          onDone()
        }
      }
      record.raf = requestAnimationFrame(step)
    },
    veilBase(): string {
      return sceneVeilBase(SCENE_PRESETS[rendered], tint)
    },
    veilLook(): SceneVeilLook {
      return sceneVeilLook(SCENE_PRESETS[rendered].kind, dark)
    },
    destroy(): void {
      if (disposed) return
      disposed = true
      buildToken++
      options.win?.removeEventListener?.('blur', onWindowBlur)
      options.win?.removeEventListener?.('focus', onWindowFocus)
      motionQuery?.removeEventListener?.('change', onMotionPreference)
      cancelEnterFade(true)
      finishFade()
      try { engine?.destroy() } catch { /* already destroyed */ }
      engine = null
      host.style.background = ''
      currentCanvas.remove()
    },
  }
}
