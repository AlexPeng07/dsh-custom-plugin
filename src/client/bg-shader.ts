/**
 * WebGL2 light-and-shadow backdrop, built on Paper Shaders.
 *
 * The shader tier used to be a hand-written full-screen triangle per style.
 * It is now a thin wrapper around `@paper-design/shaders` (Apache-2.0,
 * https://github.com/paper-design/shaders): each preset is one of their
 * audited fragment shaders, mounted through `ShaderMount`, which owns the
 * WebGL2 context, DPR/size handling, visibility pausing and teardown.
 *
 * The page tint (`--vx-bg-tint`) is the shader's background colour, so a
 * palette/theme flip keeps the page hue and only moves the ink. The calm zone
 * is a separate tinted veil over the shell's centre column (`bg-layer.ts`),
 * and the user's 浓度 knob is the wrapper's opacity: the field fades toward the
 * tint without the shader being recompiled.
 *
 * A missing WebGL2 context makes `createShaderBackdrop` return null; the
 * caller then falls back to the character tier, exactly like the old WebGL1
 * gate did.
 * @module @alexpeng/dsh-custom-plugin/client/bg-shader
 */

import {
  ShaderMount,
  defaultObjectSizing,
  defaultPatternSizing,
  ditheringFragmentShader,
  getShaderColorFromString,
  godRaysFragmentShader,
  grainGradientFragmentShader,
  meshGradientFragmentShader,
  metaballsFragmentShader,
  neuroNoiseFragmentShader,
  smokeRingFragmentShader,
  spiralFragmentShader,
  swirlFragmentShader,
  voronoiFragmentShader,
  warpFragmentShader,
} from '@paper-design/shaders'
import type { ShaderMountUniforms } from '@paper-design/shaders'
import { inkFor, isDarkSurface } from './palette.ts'
import { clamp, hexToRgb, mixHex } from './shared/color.ts'
import { SHADER_NOISE_SRC } from './noise-texture.ts'

/** Every shader style id. Each one is a different Paper Shaders fragment
 * shader, not one field with different knobs. */export type ShaderStyle = 'mesh' | 'smoke' | 'rays' | 'dither' | 'grain' | 'warp' | 'swirl'
  | 'metaballs' | 'voronoi' | 'spiral' | 'neuro'

/** Inclusive numeric bounds for the settings panel. */
export interface ShaderRange {
  readonly min: number
  readonly max: number
}

/** Writable bounds per style. */
export interface ShaderStyleRanges {
  readonly speed: ShaderRange
  readonly intensity: ShaderRange
  readonly opacity: ShaderRange
}

/** Tunables of one style. `animated: false` means the shader only draws when
 * a uniform changes; Paper's mount handles the rAF stop for speed 0. */
export interface ShaderStyleSpec {
  readonly speed: number
  readonly intensity: number
  readonly opacity: number
  readonly animated: boolean
  readonly ranges: ShaderStyleRanges
}

/** The shipped styles. Every style keeps its own Paper Shaders fragment shader;
 * the shared calibration is a monochrome ink derived from the surface at a
 * fixed ΔL, a restrained default intensity at 0.5 and the unified concentration
 * default 0.32. All three slider defaults sit on the midpoint of their range. */
export const SHADER_STYLES: Record<ShaderStyle, ShaderStyleSpec> = {
  mesh: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  smoke: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  rays: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  dither: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  grain: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  warp: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  swirl: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  metaballs: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  voronoi: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  spiral: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
  neuro: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
}

/** Default style for the shader tier. */
export const DEFAULT_SHADER: ShaderStyle = 'mesh'

/** Resolve a stored id to a style; ASCII ids and unknown strings fall back. */
export function resolveShaderStyle(preset: string | undefined): ShaderStyle {
  if (preset !== undefined && Object.prototype.hasOwnProperty.call(SHADER_STYLES, preset)) {
    return preset as ShaderStyle
  }
  return DEFAULT_SHADER
}

/** Panel overrides; every value is clamped into the style's own ranges. */
export interface ShaderParams {
  readonly speed?: number
  readonly intensity?: number
  readonly opacity?: number
  /** Ink-strength multiplier from `BG_STRENGTH_SCALE`. */
  readonly strength?: number
}

/** Resolved values after merging overrides with the style defaults. */
export interface ShaderResolved {
  readonly speed: number
  readonly intensity: number
  readonly opacity: number
  readonly strength: number
}

export function resolveShaderSpec(style: ShaderStyle, params: ShaderParams): ShaderResolved {
  const spec = SHADER_STYLES[style]
  const pick = (value: number | undefined, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return {
    speed: clamp(pick(params.speed, spec.speed), spec.ranges.speed.min, spec.ranges.speed.max),
    intensity: clamp(pick(params.intensity, spec.intensity), spec.ranges.intensity.min, spec.ranges.intensity.max),
    opacity: clamp(pick(params.opacity, spec.opacity), spec.ranges.opacity.min, spec.ranges.opacity.max),
    strength: clamp(pick(params.strength, 0.62), 0.2, 1.4),
  }
}

/** Whether two resolved specs produce the same look, used to skip redundant
 *  uniform uploads and motion queries during appearance repaints. */
export function sameShaderResolved(a: ShaderResolved, b: ShaderResolved): boolean {
  return a.speed === b.speed && a.intensity === b.intensity
    && a.opacity === b.opacity && a.strength === b.strength
}

/** The colour set one shader field is built from. All colours are derived from
 * the page tint and the theme's ink, so the palette never turns neon. */
export interface ShaderPalette {
  readonly back: string
  readonly ink: string
  /** The ink lifted further on dark surfaces; used by small, localised
   * shapes (metaballs) that would otherwise disappear into the dark tint. */
  readonly strongInk: string
  readonly soft: string
  readonly mid: string
  readonly deep: string
}

export { mixHex } from './shared/color.ts'

/** Same colour with alpha, for shaders that take a front colour. */
function inkWithAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`
}

/** Theme-aware colours for the shader tier. The ink is derived from the
 * surface lightness at the fixed per-theme ΔL (`inkFor`), never a per-style
 * hue or a neon accent; `strength` only scales how far the field mixes travel
 * from the tint toward that same ink. */
export function shaderPalette(tint: string, dark: boolean, strength: number): ShaderPalette {
  const ink = inkFor(tint, dark, 1)
  // The dark ink sits higher above the surface (fixed ΔL +0.48) than the old
  // dark shader palette, so dark mixes are scaled down to keep large gradient
  // fields from lifting the page behind copy and lowering text contrast.
  const scale = clamp(strength / 0.62, 0.6, 1.45) * (dark ? 0.25 : 1)
  return {
    back: tint,
    ink,
    strongInk: ink,
    soft: mixHex(tint, ink, 0.22 * scale),
    mid: mixHex(tint, ink, 0.4 * scale),
    deep: mixHex(tint, ink, 0.62 * scale),
  }
}

/** Styles whose uniform set carries the shared noise sampler. Keep this in
 * sync with the `u_noiseTexture` branches in `shaderUniformsFor`; the remount
 * retry only runs for these, otherwise noise-free styles would remount on
 * every tick because their uniforms never contain the sampler. */
export const SHADER_NOISE_STYLES: ReadonlySet<ShaderStyle> = new Set([
  'smoke', 'rays', 'grain', 'warp', 'swirl', 'metaballs', 'voronoi',
])

const FIT = { none: 0, contain: 1, cover: 2 } as const

function sizing(pattern: boolean): Record<string, number> {
  const s = pattern ? defaultPatternSizing : defaultObjectSizing
  return {
    u_fit: FIT[s.fit],
    u_scale: s.scale,
    u_rotation: s.rotation,
    u_originX: s.originX,
    u_originY: s.originY,
    u_offsetX: s.offsetX,
    u_offsetY: s.offsetY,
    u_worldWidth: s.worldWidth,
    u_worldHeight: s.worldHeight,
  }
}

/** The fragment shader each style mounts. */
const FRAGMENT: Record<ShaderStyle, string> = {
  mesh: meshGradientFragmentShader,
  smoke: smokeRingFragmentShader,
  rays: godRaysFragmentShader,
  dither: ditheringFragmentShader,
  grain: grainGradientFragmentShader,
  warp: warpFragmentShader,
  swirl: swirlFragmentShader,
  metaballs: metaballsFragmentShader,
  voronoi: voronoiFragmentShader,
  spiral: spiralFragmentShader,
  neuro: neuroNoiseFragmentShader,
}

function readyNoise(texture: HTMLImageElement | undefined): HTMLImageElement | undefined {
  return texture !== undefined && texture.complete === true ? texture : undefined
}

/** Create the noise image in the surface's own document/window instead of a
 * module-global singleton. The caller owns it and releases it in destroy(). */
function createNoiseTexture(doc: ShaderDocLike | undefined, win: ShaderWinLike | undefined): HTMLImageElement | undefined {
  try {
    const view = win ?? (doc as { defaultView?: ShaderWinLike } | undefined)?.defaultView
    if (doc !== undefined && typeof doc.createElement === 'function') {
      const img = doc.createElement('img') as unknown as HTMLImageElement
      if (img !== undefined && img !== null) {
        img.src = SHADER_NOISE_SRC
        return img
      }
    }
    if (view !== undefined && typeof view.Image === 'function') {
      const img = new view.Image()
      img.src = SHADER_NOISE_SRC
      return img
    }
  } catch { /* image unavailable in this host */ }
  return undefined
}

/** Build one style's uniform set. Exported so a test can pin the mapping
 * between the panel's 强度 knob and each shader's own parameter. */
export function shaderUniformsFor(
  style: ShaderStyle,
  palette: ShaderPalette,
  intensity: number,
  noiseTexture?: HTMLImageElement,
): ShaderMountUniforms {
  const color = getShaderColorFromString
  const i = clamp(intensity, 0, 1)
  const texture = readyNoise(noiseTexture)
  switch (style) {
    case 'mesh':
      return {
        ...sizing(false),
        u_colors: [color(palette.soft), color(palette.mid), color(palette.deep), color(palette.back)],
        u_colorsCount: 4,
        u_distortion: 0.32 + i * 0.4,
        u_swirl: 0.15 + i * 0.28,
        u_grainMixer: 0.12,
        u_grainOverlay: 0.05,
      }
    case 'smoke':
      return {
        ...sizing(false),
        u_colorBack: color(palette.back),
        u_colors: [color(palette.soft), color(palette.mid), color(palette.deep)],
        u_colorsCount: 3,
        u_noiseScale: 0.9 + i * 0.8,
        u_thickness: 0.25 + i * 0.32,
        u_radius: 0.7,
        u_innerShape: 1.2,
        u_noiseIterations: 6,
        ...(texture === undefined ? {} : { u_noiseTexture: texture }),
      }
    case 'rays':
      return {
        ...sizing(false),
        u_colorBack: color(palette.back),
        u_colorBloom: color(palette.back),
        u_colors: [color(palette.soft), color(palette.mid)],
        u_colorsCount: 2,
        u_spotty: 0.3 + i * 0.32,
        u_midSize: 0.32,
        u_midIntensity: 0.5,
        u_density: 0.3 + i * 0.4,
        u_intensity: 0.26 + i * 0.5,
        u_bloom: 0.1,
        ...(texture === undefined ? {} : { u_noiseTexture: texture }),
      }
    case 'dither':
      return {
        ...sizing(true),
        u_colorBack: color(palette.back),
        u_colorFront: color(inkWithAlpha(palette.ink, isDarkSurface(palette.back) ? 0.2 : 0.42)),
        u_shape: 2,
        u_type: 4,
        u_pxSize: 1.5 + i * 4,
      }
    case 'warp':
      return {
        ...sizing(false),
        u_colors: [color(palette.soft), color(palette.mid), color(palette.deep), color(palette.back)],
        u_colorsCount: 4,
        u_proportion: 0.5,
        u_softness: 0.8,
        u_shape: 2,
        u_shapeScale: 0.6,
        u_distortion: 0.3 + i * 0.34,
        u_swirl: 0.2 + i * 0.26,
        u_swirlIterations: 8,
        ...(texture === undefined ? {} : { u_noiseTexture: texture }),
      }
    case 'swirl':
      return {
        ...sizing(false),
        u_colorBack: color(palette.back),
        u_colors: [color(palette.soft), color(palette.mid), color(palette.deep)],
        u_colorsCount: 3,
        u_bandCount: 5,
        u_twist: 0.24 + i * 0.26,
        u_center: 0.3,
        u_proportion: 0.5,
        u_softness: 0.8,
        u_noiseFrequency: 0.4,
        u_noise: 0.14 + i * 0.22,
        ...(texture === undefined ? {} : { u_noiseTexture: texture }),
      }
    case 'metaballs':
      return {
        ...sizing(false),
        u_colorBack: color(palette.back),
        u_colors: [
          color(inkWithAlpha(palette.strongInk, 0.55)),
          color(inkWithAlpha(palette.strongInk, 0.72)),
          color(inkWithAlpha(palette.strongInk, 0.9)),
        ],
        u_colorsCount: 3,
        u_count: Math.round(8 + i * 5),
        u_size: 0.1 + i * 0.12,
        ...(texture === undefined ? {} : { u_noiseTexture: texture }),
      }
    case 'voronoi':
      return {
        ...sizing(false),
        // The shader draws one cell per pattern unit, so the global scale is
        // what turns a single giant square into a field of cells.
        u_scale: 5.5 + i * 1.5,
        u_colors: [color(palette.soft), color(palette.mid), color(palette.deep)],
        u_colorsCount: 3,
        u_stepsPerColor: 2,
        u_colorGap: color(palette.back),
        u_colorGlow: color(inkWithAlpha(palette.ink, 0.24)),
        u_distortion: 0.12 + i * 0.18,
        u_gap: 0.015 + i * 0.015,
        u_glow: 0.12 + i * 0.24,
        ...(texture === undefined ? {} : { u_noiseTexture: texture }),
      }
    case 'spiral':
      return {
        ...sizing(false),
        u_colorBack: color(palette.back),
        u_colorFront: color(inkWithAlpha(palette.ink, 0.72)),
        u_density: 0.18 + i * 0.25,
        u_distortion: 0.03 + i * 0.1,
        u_strokeWidth: 0.22 + i * 0.1,
        u_strokeTaper: 0.15,
        u_strokeCap: 0.2,
        u_noise: 0.03 + i * 0.08,
        u_noiseFrequency: 0.3,
        u_softness: 0.04 + i * 0.03,
      }
    case 'neuro':
      return {
        ...sizing(false),
        u_colorBack: color(palette.back),
        u_colorMid: color(palette.mid),
        u_colorFront: color(inkWithAlpha(palette.ink, 0.62)),
        u_brightness: 0.06 + i * 0.14,
        u_contrast: 0.22 + i * 0.22,
      }
    default:
      return {
        ...sizing(true),
        u_colorBack: color(palette.back),
        u_colors: [color(palette.soft), color(palette.mid), color(palette.deep), color(palette.back)],
        u_colorsCount: 4,
        u_softness: 0.65,
        u_intensity: 0.25 + i * 0.45,
        u_noise: 0.2 + i * 0.35,
        u_shape: 1,
        ...(texture === undefined ? {} : { u_noiseTexture: texture }),
      }
  }
}

/** Host element (`div#vx-bg`) as the shader wrapper sees it. */
export interface ShaderHostLike {
  readonly clientWidth: number
  readonly clientHeight: number
  getAttribute(name: string): string | null
  appendChild(node: ShaderElementLike): unknown
  style: { getPropertyValue(name: string): string }
}

/** Wrapper element created inside the host. */
export interface ShaderElementLike {
  readonly clientWidth: number
  readonly clientHeight: number
  style: Record<string, string>
  remove(): void
}

/** The slice of `Document` this renderer touches. */
export interface ShaderDocLike {
  createElement(tag: string): ShaderElementLike
}

/** Kept for the appearance painter's structural typing; the mount owns window
 * access, so only the pixel ratio is read here. */
export interface ShaderWinLike {
  readonly devicePixelRatio?: number
  readonly Image?: new () => HTMLImageElement
  readonly matchMedia?: (query: string) => MediaQueryList
}

/** Backing-store pixel cap for the shader tier. A page background does not
 * need the full 8.3M default; 4M keeps 1920×1080 crisp while roughly halving
 * the fill cost on high-DPR screens. */
export const SHADER_MAX_PIXELS = 4_000_000

/** Clamp the renderer's DPR to the device's own ratio (max 2×). Forcing 2× on
 * a 1×/1.25× display only wastes fill rate for a soft background. */
export function resolveShaderDpr(win: ShaderWinLike): number {
  const dpr = typeof win.devicePixelRatio === 'number' && Number.isFinite(win.devicePixelRatio)
    ? win.devicePixelRatio
    : 1
  return Math.min(2, Math.max(1, dpr))
}

/** The slice of a canvas event target the context-loss watcher needs. */
export interface ContextLossTarget {
  addEventListener(type: string, listener: (event: Event) => void): void
  removeEventListener(type: string, listener: (event: Event) => void): void
}

/** Watch for a lost GPU context. The handler prevents the browser's automatic
 * restore (Paper's mount does not reinitialise its resources) and reports once;
 * the returned function detaches the listener. */
export function attachContextLoss(target: ContextLossTarget, onLost: () => void): () => void {
  let fired = false
  const handler = (event: Event): void => {
    if (typeof event.preventDefault === 'function') event.preventDefault()
    if (fired) return
    fired = true
    onLost()
  }
  target.addEventListener('webglcontextlost', handler)
  return () => target.removeEventListener('webglcontextlost', handler)
}

/** Observable renderer state. */
export interface ShaderBackdropStats {
  level: number
  width: number
  height: number
  frames: number
  alive: boolean
  contextLost: boolean
  style: ShaderStyle
  renderer: string | null
}

/** Options accepted by {@link createShaderBackdrop}. */
export interface ShaderBackdropOptions {
  doc: ShaderDocLike
  win: ShaderWinLike
  host: ShaderHostLike
  style?: ShaderStyle
  params?: ShaderParams
  /** Called once when the GPU drops this context; the caller falls back to the
   * character tier. Paper's mount does not recover on its own. */
  onFallback?: (reason: 'context-lost') => void
}

/** Handle owned by the appearance painter. */
export interface ShaderBackdrop {
  sync(): void
  /** Rebuild the mount for another style. False means WebGL2 creation failed
   * and the caller should fall back to the character tier. */
  setStyle(style: ShaderStyle): boolean
  setParams(params: ShaderParams): void
  destroy(): void
  readonly stats: ShaderBackdropStats
}

/** Create the shader tier. Returns null when WebGL2 is unavailable. */
export function createShaderBackdrop(options: ShaderBackdropOptions): ShaderBackdrop | null {
  const { doc, host } = options
  let style = resolveShaderStyle(options.style)
  let params: ShaderParams = { ...options.params }
  let resolved = resolveShaderSpec(style, params)
  let mount: ShaderMount | null = null
  let detachLoss: (() => void) | null = null
  let wrapper: ShaderElementLike | null = null
  let disposed = false
  let tint = readTint(host) ?? '#f8f9fb'
  let dark = isDarkSurface(tint)
  let lastLookKey = ''
  const stats: ShaderBackdropStats = {
    level: 0, width: 0, height: 0, frames: 0, alive: true, contextLost: false, style, renderer: null,
  }
  // A reduced-motion flip while the page is open has to stop the loop now, not
  // on the next appearance repaint. Use the injected window/owner document,
  // never the module's ambient global.
  const motionWindow = options.win ?? (doc as { defaultView?: ShaderWinLike }).defaultView
  const motionQuery = motionWindow !== undefined && typeof motionWindow.matchMedia === 'function'
    ? motionWindow.matchMedia('(prefers-reduced-motion: reduce)')
    : null
  const onMotionChange = (): void => { applyLook() }
  let noiseRequested = false
  let noiseImage: HTMLImageElement | undefined
  let noiseLoadHandler: (() => void) | null = null
  function noise(): HTMLImageElement | undefined {
    if (!noiseRequested) {
      noiseRequested = true
      noiseImage = createNoiseTexture(doc, options.win ?? motionWindow)
    }
    return readyNoise(noiseImage)
  }

  function createWrapper(): ShaderElementLike {
    const next = doc.createElement('div')
    next.style.position = 'absolute'
    next.style.inset = '0'
    next.style.width = '100%'
    next.style.height = '100%'
    next.style.pointerEvents = 'none'
    next.style.overflow = 'hidden'
    host.appendChild(next)
    return next
  }

  function readTint(target: ShaderHostLike): string | null {
    try {
      const value = target.style.getPropertyValue('--vx-bg-tint')
      return value.trim() === '' ? null : value.trim()
    } catch {
      return null
    }
  }

  function motion(): 'animated' | 'static' | 'paused' {
    if (motionQuery !== null && motionQuery.matches) return 'static'
    const value = host.getAttribute('data-vx-bg-motion')
    return value === 'paused' ? 'paused' : value === 'static' ? 'static' : 'animated'
  }

  function applyLook(): void {
    if (wrapper === null || mount === null) return
    const speed = motion() === 'animated' ? resolved.speed : 0
    const key = `${resolved.opacity}|${speed}`
    if (key === lastLookKey) return
    lastLookKey = key
    wrapper.style.opacity = String(resolved.opacity)
    mount.setSpeed(speed)
  }

  function uniforms(): ShaderMountUniforms {
    const texture = SHADER_NOISE_STYLES.has(style) ? noise() : undefined
    return shaderUniformsFor(style, shaderPalette(tint, dark, resolved.strength), resolved.intensity, texture)
  }

  function refreshUniforms(): void {
    mount?.setUniforms(uniforms())
  }

  function build(): boolean {
    // Build the replacement in a fresh wrapper first; the live mount keeps
    // drawing until creation succeeds, so a failed compile cannot blank the
    // current shader. On success the old mount/wrapper are torn down.
    const nextWrapper = createWrapper()
    let created: ShaderMount
    let nextDetach: (() => void) | null = null
    let builtUniforms: ShaderMountUniforms
    try {
      builtUniforms = uniforms()
      created = new ShaderMount(
        nextWrapper as unknown as HTMLElement,
        FRAGMENT[style],
        builtUniforms,
        { alpha: true, premultipliedAlpha: false },
        resolved.speed,
        undefined,
        resolveShaderDpr(options.win),
        SHADER_MAX_PIXELS,
      )
      nextDetach = attachContextLoss(created.canvasElement as unknown as ContextLossTarget, () => {
        if (disposed || stats.contextLost) return
        stats.contextLost = true
        stats.alive = false
        options.onFallback?.('context-lost')
      })
    } catch {
      nextWrapper.remove()
      if (mount === null) stats.alive = false
      return false
    }
    const previousMount = mount
    const previousDetach = detachLoss
    const previousWrapper = wrapper
    mount = created
    detachLoss = nextDetach
    wrapper = nextWrapper
    lastLookKey = ''
    previousDetach?.()
    previousMount?.dispose()
    previousWrapper?.remove()
    stats.style = style
    stats.alive = true
    applyLook()
    // `ShaderMount` caches uniform locations at construction, so a sampler
    // added later through `setUniforms` is ignored. The noise texture is a
    // data URL that may still be decoding here; remount once it is ready so
    // noise-driven shaders get their sampler at construction time. The
    // `complete` re-check covers the image finishing between the mount and
    // the listener registration.
    if (SHADER_NOISE_STYLES.has(style)
      && !Object.prototype.hasOwnProperty.call(builtUniforms, 'u_noiseTexture')) {
      const texture = noiseImage
      if (texture !== undefined) {
        const retry = (): void => {
          noiseLoadHandler = null
          if (!disposed) build()
        }
        if (texture.complete) setTimeout(retry, 0)
        else if (noiseLoadHandler === null && typeof texture.addEventListener === 'function') {
          noiseLoadHandler = retry
          texture.addEventListener('load', retry, { once: true })
        }
      }
    }
    return true
  }

  if (!build()) return null
  motionQuery?.addEventListener('change', onMotionChange)

  return {
    sync(): void {
      if (disposed) return
      const nextTint = readTint(host)
      if (nextTint !== null && nextTint !== tint) {
        tint = nextTint
        dark = isDarkSurface(tint)
        refreshUniforms()
      }
      applyLook()
    },
    setStyle(next: ShaderStyle): boolean {
      if (disposed) return false
      if (next === style) return true
      const previousStyle = style
      const previousResolved = resolved
      style = next
      resolved = resolveShaderSpec(style, params)
      if (build()) return true
      style = previousStyle
      resolved = previousResolved
      return false
    },
    setParams(next: ShaderParams): void {
      if (disposed) return
      const previous = resolved
      const nextParams = { ...next }
      const nextResolved = resolveShaderSpec(style, nextParams)
      if (sameShaderResolved(previous, nextResolved)) {
        params = nextParams
        return
      }
      params = nextParams
      resolved = nextResolved
      applyLook()
      // Speed and opacity are wrapper/rAF settings; only intensity and
      // strength change the colour uniforms.
      if (previous.intensity !== nextResolved.intensity || previous.strength !== nextResolved.strength) {
        refreshUniforms()
      }
    },
    destroy(): void {
      if (disposed) return
      disposed = true
      stats.alive = false
      motionQuery?.removeEventListener('change', onMotionChange)
      detachLoss?.()
      detachLoss = null
      if (noiseImage !== undefined) {
        if (noiseLoadHandler !== null) {
          try { noiseImage.removeEventListener?.('load', noiseLoadHandler) } catch { /* image gone */ }
          noiseLoadHandler = null
        }
        try { noiseImage.src = '' } catch { /* image gone */ }
        noiseImage = undefined
      }
      mount?.dispose()
      mount = null
      wrapper?.remove()
      wrapper = null
    },
    stats,
  }
}
