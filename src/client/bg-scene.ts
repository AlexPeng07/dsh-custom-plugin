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
 *    keeps them at the preset's own opacity over the page tint and lets the
 *    calm-zone mask dim the reading column.
 *
 * The calm zone is applied as a CSS `mask-image` built from the same
 * `focusWeight` geometry the old renderer used (`bg-focus.ts`), regenerated
 * only when the zone actually moves. DPR, visibility pausing, reduced motion
 * and resize are owned by the scene runtime inside `ascii-things`.
 * @module @alexpeng/dsh-custom-plugin/client/bg-scene
 */

import { createCity } from 'ascii-things/city'
import { createFireflies } from 'ascii-things/fireflies'
import { createJellyfish } from 'ascii-things/jellyfish'
import { createKoi } from 'ascii-things/koi'
import { createLagoon } from 'ascii-things/lagoon'
import { createServers } from 'ascii-things/servers'
import { createSharks } from 'ascii-things/sharks'
import { createStarlings } from 'ascii-things/starlings'
import type { Palette } from 'ascii-things'
import type { BgFocusRect } from './bg-focus.ts'
import { buildFocusMask, sameFocusRect, type FocusMaskDocLike } from './bg-focus.ts'
import { hexToRgb, inkFor, isDarkSurface } from './palette.ts'

/** Scene ids the character tier can mount. */
export type ScenePreset =
  | 'sharks'
  | 'jellyfish'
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
  // Full-colour lagoon paintings. The authored art is the preset; opacity is
  // the one honest knob (the page tint stays visible underneath).
  reef: {
    kind: 'lagoon', variant: 'reef', columns: 150, speed: 0.55, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  night: {
    kind: 'lagoon', variant: 'night', columns: 150, speed: 0.55, opacity: 0.6, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  turtle: {
    kind: 'lagoon', variant: 'turtle', columns: 150, speed: 0.5, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  manta: {
    kind: 'lagoon', variant: 'manta', columns: 150, speed: 0.55, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  dolphin: {
    kind: 'lagoon', variant: 'dolphin', columns: 150, speed: 0.55, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  seahorse: {
    kind: 'lagoon', variant: 'seahorse', columns: 150, speed: 0.5, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  hammerhead: {
    kind: 'lagoon', variant: 'hammerhead', columns: 150, speed: 0.55, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  tang: {
    kind: 'lagoon', variant: 'tang', columns: 150, speed: 0.6, opacity: 0.55, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  // Dark ambient scenes. They paint their own night backdrop and ignore the
  // palette, so the wrapper only exposes speed/opacity and falls back to
  // `sharks` while the page is in light mode.
  koi: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.6, opacity: 0.8, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  starlings: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.6, opacity: 0.85, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  fireflies: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.6, opacity: 0.7, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  city: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.5, opacity: 0.75, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
  servers: {
    kind: 'ambient', theme: 'dark', columns: 150, speed: 0.5, opacity: 0.75, inkScale: 1, maxDpr: 1.5,
    ranges: { density: { min: 0.3, max: 1.0 }, speed: { min: 0, max: 1.2 }, opacity: { min: 0.1, max: 1.0 } },
  },
}

/** Scene id fallback for a stale preset in the character tier. */
export const DEFAULT_SCENE: ScenePreset = 'sharks'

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

/** Visual treatment for one scene. Ink scenes always follow the theme;
 * lagoons keep their authored colour unless the user turns on 单色印刷, which
 * grayscales them and lets the page tint supply the duotone. Ambient scenes
 * are dark-only and composite normally. */
export function sceneLook(spec: SceneSpec, dark: boolean, lagoonInk: boolean, opacity: number): SceneLook {
  if (spec.kind === 'ink') {
    return { opacity, blend: dark ? 'screen' : 'multiply', filter: 'none' }
  }
  if (spec.kind === 'lagoon') {
    // The paintings are light-background art: inverting them on a dark page
    // turns whole water/sky areas into a grey wash, so duotone is light-only.
    // Dark keeps the authored colour, which reads as a lit aquarium.
    if (!lagoonInk || dark) return { opacity, blend: 'normal', filter: 'none' }
    return { opacity, blend: 'multiply', filter: 'grayscale(1) contrast(1.3)' }
  }
  return { opacity, blend: 'normal', filter: 'none' }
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

/** Build a quarter-resolution alpha mask as a data URL. Thin wrapper over the
 * shared calm-zone builder so both open-source renderers use one geometry. */
export function buildSceneMask(doc: SceneDocLike, rect: BgFocusRect, width: number, height: number, scale = 4): string | null {
  return buildFocusMask(doc as unknown as FocusMaskDocLike, rect, width, height, scale)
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
}

/** The mounted scene renderer. */
export interface SceneBackdrop {
  sync(): void
  setPreset(preset: ScenePreset): void
  setParams(params: SceneParams): void
  setLagoonInk(on: boolean): void
  setFocus(rect: BgFocusRect | null): void
  setTint(tint: string, dark: boolean): void
  destroy(): void
}

/** Create the scene canvas and mount the active ascii-things engine. */
export function createSceneBackdrop(options: SceneBackdropOptions): SceneBackdrop {
  const { doc, host } = options
  let preset = options.preset
  let params: SceneParams = { ...options.params }
  let tint = options.tint
  let dark = options.dark
  let lagoonInk = options.lagoonInk === true
  let active = scenePresetForTheme(preset, dark)
  let resolved = resolveSceneSpec(active, params)
  let focus: BgFocusRect | null = null
  let maskedFor: BgFocusRect | null = null
  let engine: SceneEngine | null = null
  let disposed = false

  const canvas = doc.createElement('canvas')
  canvas.style.position = 'absolute'
  canvas.style.inset = '0'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.display = 'block'
  canvas.style.pointerEvents = 'none'
  host.appendChild(canvas)
  applyHostTint()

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

  function applyLook(): void {
    const look = sceneLook(SCENE_PRESETS[active], dark, lagoonInk, resolved.opacity)
    canvas.style.opacity = String(look.opacity)
    canvas.style.mixBlendMode = look.blend
    canvas.style.filter = look.filter
  }

  function applyMotion(): void {
    if (sceneMotion(host) === 'animated') engine?.resume()
    else engine?.pause()
  }

  function createAmbientEngine(spec: SceneSpec, common: Record<string, unknown>): SceneEngine {
    const cv = canvas as unknown as HTMLCanvasElement
    switch (active) {
      case 'koi': return createKoi(cv, common) as unknown as SceneEngine
      case 'starlings': return createStarlings(cv, common) as unknown as SceneEngine
      case 'fireflies': return createFireflies(cv, common) as unknown as SceneEngine
      case 'city': return createCity(cv, common) as unknown as SceneEngine
      case 'servers': return createServers(cv, common) as unknown as SceneEngine
      default:
        // Unreachable: only ambient-preset ids reach this branch. Keeping the
        // lagoon fallback here would paint a second scene on top.
        throw new Error('unknown ambient scene: ' + spec.kind)
    }
  }

  function buildEngine(): SceneEngine {
    const spec = SCENE_PRESETS[active]
    const cv = canvas as unknown as HTMLCanvasElement
    const common = {
      speed: resolved.speed,
      columns: resolved.columns,
      maxDpr: spec.maxDpr,
      interactive: false,
      calm: false,
      seed: 11,
    }
    if (spec.kind === 'ink') {
      if (active === 'jellyfish') {
        return createJellyfish(cv, {
          ...common,
          palette: scenePalette(tint, dark, resolved.strength),
        }) as unknown as SceneEngine
      }
      return createSharks(cv, {
        ...common,
        density: 1.2,
        palette: scenePalette(tint, dark, resolved.strength),
      }) as unknown as SceneEngine
    }
    if (spec.kind === 'lagoon') {
      return createLagoon(cv, {
        ...common,
        variant: spec.variant ?? 'reef',
      }) as unknown as SceneEngine
    }
    return createAmbientEngine(spec, common)
  }

  function build(): void {
    engine?.destroy()
    engine = null
    active = scenePresetForTheme(preset, dark)
    resolved = resolveSceneSpec(active, params)
    engine = buildEngine()
    engine.resize()
    applyLook()
    applyMotion()
    if (focus !== null) applyMask(focus, true)
  }

  function applyMask(rect: BgFocusRect | null, force = false): void {
    if (!force && sameFocusRect(maskedFor, rect)) return
    maskedFor = rect
    if (rect === null) {
      canvas.style.maskImage = 'none'
      canvas.style.webkitMaskImage = 'none'
      return
    }
    const width = canvas.clientWidth > 0 ? canvas.clientWidth : 1280
    const height = canvas.clientHeight > 0 ? canvas.clientHeight : 822
    const url = buildSceneMask(doc, rect, width, height)
    if (url === null) return
    canvas.style.maskImage = `url(${url})`
    canvas.style.webkitMaskImage = `url(${url})`
    canvas.style.maskSize = '100% 100%'
    canvas.style.webkitMaskSize = '100% 100%'
    canvas.style.maskRepeat = 'no-repeat'
    canvas.style.webkitMaskRepeat = 'no-repeat'
  }

  build()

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
            applyHostTint()
            build()
            return
          }
        }
        applyHostTint()
        applyLook()
        if (SCENE_PRESETS[active].kind === 'ink') {
          engine?.setOptions({ palette: scenePalette(tint, dark, resolved.strength) })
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
      build()
    },
    setParams(next: SceneParams): void {
      if (disposed) return
      const prev = resolved
      const nextResolved = resolveSceneSpec(active, next)
      params = { ...next }
      if (sameSceneResolved(prev, nextResolved)) return
      const spec = SCENE_PRESETS[active]
      const patch = sceneSetOptionsPatch(prev, nextResolved, spec.kind, scenePalette(tint, dark, nextResolved.strength))
      resolved = nextResolved
      applyLook()
      if (patch !== null) engine?.setOptions(patch)
    },
    setLagoonInk(on: boolean): void {
      if (disposed || lagoonInk === on) return
      lagoonInk = on
      applyLook()
    },
    setFocus(rect: BgFocusRect | null): void {
      if (disposed) return
      focus = rect
      applyMask(rect)
    },
    setTint(nextTint: string, nextDark: boolean): void {
      if (disposed) return
      tint = nextTint
      dark = nextDark
      applyHostTint()
      if (scenePresetForTheme(preset, dark) !== active) {
        build()
        return
      }
      applyLook()
      if (SCENE_PRESETS[active].kind === 'ink') {
        engine?.setOptions({ palette: scenePalette(tint, dark, resolved.strength) })
      }
    },
    destroy(): void {
      if (disposed) return
      disposed = true
      engine?.destroy()
      engine = null
      host.style.background = ''
      canvas.remove()
    },
  }
}
