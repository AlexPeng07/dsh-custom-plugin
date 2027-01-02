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
  grainGradientFragmentShader,
  meshGradientFragmentShader,
  neuroNoiseFragmentShader,
  smokeRingFragmentShader,
  warpFragmentShader,
} from '@paper-design/shaders'
import type { ShaderMountUniforms } from '@paper-design/shaders'
import { inkFor, isDarkSurface } from './palette.ts'
import { clamp, hexToRgb, mixHex } from './shared/color.ts'
import { SHADER_NOISE_SRC } from './noise-texture.ts'
import { PAPER_VERTEX_SHADER } from './shader-vertex.ts'
import { BG_CROSSFADE_MS } from './bg-layer.ts'

/** Every shader style id. Each one is a different Paper Shaders fragment
 * shader, not one field with different knobs. */export type ShaderStyle = 'mesh' | 'smoke' | 'dither' | 'grain' | 'warp' | 'neuro'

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
  neuro: {
    speed: 0.5, intensity: 0.5, opacity: 0.36, animated: true,
    ranges: { speed: { min: 0, max: 1.0 }, intensity: { min: 0.1, max: 0.9 }, opacity: { min: 0.06, max: 0.66 } },
  },
}

/** Default style for the shader tier. */
export const DEFAULT_SHADER: ShaderStyle = 'mesh'

/** Every shipped shader style id, in declaration order (used by idle prewarm). */
export const SHADER_STYLE_IDS = Object.keys(SHADER_STYLES) as ShaderStyle[]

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
  'smoke', 'grain', 'warp',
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
  dither: ditheringFragmentShader,
  grain: grainGradientFragmentShader,
  warp: warpFragmentShader,
  neuro: neuroNoiseFragmentShader,
}

function readyNoise(texture: HTMLImageElement | undefined): HTMLImageElement | undefined {
  return texture !== undefined && texture.complete === true ? texture : undefined
}

/** Create the noise image in the surface's own document/window instead of a
 * module-global singleton. */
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

/** Decoded noise texture shared per document. Sharing it lets the idle
 * prewarm decode the data URL once so the first noise-driven style mounts with
 * its sampler immediately (no second ShaderMount/context remount), and keeps
 * style switches from re-decoding the image. */
const sharedNoiseImages = new WeakMap<object, HTMLImageElement>()

function noiseImageFor(doc: ShaderDocLike | undefined, win: ShaderWinLike | undefined): HTMLImageElement | undefined {
  const key = (doc ?? win) as object | undefined
  if (key === undefined) return undefined
  const cached = sharedNoiseImages.get(key)
  if (cached !== undefined) return cached
  const created = createNoiseTexture(doc, win)
  if (created !== undefined) sharedNoiseImages.set(key, created)
  return created
}

/** Start decoding the shared noise texture without creating a mount. */
export function prewarmShaderNoise(doc?: Document, win?: ShaderWinLike): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined)
  if (targetDoc === undefined) return
  noiseImageFor(targetDoc as unknown as ShaderDocLike, win)
}

/** Compile and link one shader style's program on a throwaway 1×1 WebGL2
 * context and release it immediately. Runs only from the background runtime's
 * idle warmup when the configured tier is shader; failures are swallowed so a
 * warmup can never surface an error or toast. */
export function prewarmShaderStyle(
  style: ShaderStyle,
  doc?: Document,
  win?: ShaderWinLike,
): boolean {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined)
  if (targetDoc === undefined) return false
  const resolvedStyle = resolveShaderStyle(style)
  const target = targetDoc as unknown as ShaderDocLike & { querySelector?: (selector: string) => { remove(): void } | null }
  let wrapper: ShaderElementLike | null = null
  let mount: ShaderMount | null = null
  const hadStyle = typeof target.querySelector === 'function'
    && target.querySelector('style[data-paper-shader]') !== null
  try {
    if (SHADER_NOISE_STYLES.has(resolvedStyle)) prewarmShaderNoise(targetDoc, win)
    wrapper = target.createElement('div')
    const uniforms = shaderUniformsFor(resolvedStyle, shaderPalette('#f8f9fb', false, 0.62), 0.5)
    mount = new ShaderMount(
      wrapper as unknown as HTMLElement,
      FRAGMENT[resolvedStyle],
      uniforms,
      { alpha: true, premultipliedAlpha: false },
      0,
      undefined,
      1,
      1,
    )
    return true
  } catch {
    return false
  } finally {
    try { mount?.dispose() } catch { /* already disposed */ }
    try { wrapper?.remove() } catch { /* detached wrapper */ }
    if (!hadStyle && typeof target.querySelector === 'function') {
      try { target.querySelector('style[data-paper-shader]')?.remove() } catch { /* host removed it */ }
    }
  }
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
  setAttribute?(name: string, value: string): void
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
  addEventListener?(type: string, listener: () => void): void
  removeEventListener?(type: string, listener: () => void): void
}

/** Backing-store pixel cap for the shader tier. A page background does not
 * need the full 8.3M default; 4M keeps 1920×1080 crisp while roughly halving
 * the fill cost on high-DPR screens. */
export const SHADER_MAX_PIXELS = 4_000_000

/** Adaptive quality steps, richest first. The frame-rate monitor steps down
 * when the shader cannot hold ~28 fps and only steps back up after several
 * windows above ~52 fps, so a borderline machine cannot oscillate between two
 * resolutions. Level 0 keeps the device DPR; lower levels reduce both the
 * pixel budget and the minimum pixel ratio. */
export interface ShaderQualityLevel {
  readonly maxPixels: number
  readonly minPixelRatio: number
}

export const SHADER_QUALITY_LEVELS: readonly ShaderQualityLevel[] = [
  { maxPixels: SHADER_MAX_PIXELS, minPixelRatio: 1 },
  { maxPixels: 2_000_000, minPixelRatio: 0.75 },
  { maxPixels: 1_000_000, minPixelRatio: 0.5 },
  { maxPixels: 500_000, minPixelRatio: 0.35 },
]

/** Hysteresis thresholds for the shader quality monitor. */
export const SHADER_ADAPT = {
  windowMs: 1000,
  degradeFps: 28,
  recoverFps: 52,
  degradeWindows: 2,
  recoverWindows: 4,
} as const

/** Minimum pixel ratio for a quality level: level 0 uses the device ratio. */
export function shaderQualityMinPixelRatio(level: number, win: ShaderWinLike): number {
  const index = Math.max(0, Math.min(SHADER_QUALITY_LEVELS.length - 1, Math.round(level)))
  if (index === 0) return resolveShaderDpr(win)
  return Math.min(resolveShaderDpr(win), SHADER_QUALITY_LEVELS[index].minPixelRatio)
}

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
  /** Compile/link one style's program on the live context without mounting it
   * (idle prewarm); returns false when the context is unavailable. */
  prewarmStyle(style: ShaderStyle): boolean
  /** Fade this mount in from transparent over {@link BG_CROSSFADE_MS} while a
   * previous renderer stays visible underneath; `onDone` runs once the fade
   * completes (or immediately when animation is unavailable). */
  crossfadeIn(onDone: () => void): void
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
  let blurred = false
  let quality = 0
  let fading: { mount: ShaderMount; detach: (() => void) | null; wrapper: ShaderElementLike; raf: number | null } | null = null
  let enterFade: { raf: number; startTs: number; onDone: () => void } | null = null
  function cancelEnterFade(runDone = false): void {
    if (enterFade === null) return
    const current = enterFade
    enterFade = null
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(current.raf)
    if (runDone) current.onDone()
  }
  let adaptRaf: number | null = null
  let adaptWindowStart = 0
  let adaptFrames = 0
  let lowStreak = 0
  let highStreak = 0
  const stats: ShaderBackdropStats = {
    level: 0, width: 0, height: 0, frames: 0, alive: true, contextLost: false, style, renderer: null,
  }
  function finishFade(): void {
    if (fading === null) return
    const old = fading
    fading = null
    if (old.raf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(old.raf)
    try { old.detach?.() } catch { /* already detached */ }
    try { old.mount.dispose() } catch { /* already disposed */ }
    try { old.wrapper.remove() } catch { /* already removed */ }
  }
  function stopAdapt(): void {
    if (adaptRaf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(adaptRaf)
    adaptRaf = null
    adaptWindowStart = 0
    adaptFrames = 0
    lowStreak = 0
    highStreak = 0
  }
  function applyQuality(): void {
    stats.level = quality
    const level = SHADER_QUALITY_LEVELS[quality]
    try {
      mount?.setMaxPixelCount?.(level.maxPixels)
      mount?.setMinPixelRatio?.(shaderQualityMinPixelRatio(quality, options.win))
    } catch { /* mock mount without adaptive setters */ }
    wrapper?.setAttribute?.('data-vx-bg-quality', String(quality))
  }
  function adaptTick(ts: number): void {
    adaptRaf = null
    if (disposed || mount === null || motion() !== 'animated' || resolved.speed <= 0) return
    if (adaptWindowStart === 0) adaptWindowStart = ts
    adaptFrames++
    stats.frames++
    const elapsed = ts - adaptWindowStart
    if (elapsed >= SHADER_ADAPT.windowMs) {
      const fps = adaptFrames * 1000 / elapsed
      if (fps < SHADER_ADAPT.degradeFps && quality < SHADER_QUALITY_LEVELS.length - 1) {
        lowStreak++
        highStreak = 0
        if (lowStreak >= SHADER_ADAPT.degradeWindows) {
          quality++
          lowStreak = 0
          applyQuality()
        }
      } else if (fps > SHADER_ADAPT.recoverFps && quality > 0) {
        highStreak++
        lowStreak = 0
        if (highStreak >= SHADER_ADAPT.recoverWindows) {
          quality--
          highStreak = 0
          applyQuality()
        }
      } else {
        lowStreak = 0
        highStreak = 0
      }
      adaptWindowStart = ts
      adaptFrames = 0
    }
    if (typeof requestAnimationFrame === 'function') adaptRaf = requestAnimationFrame(adaptTick)
  }
  function syncAdapt(): void {
    if (adaptRaf !== null) return
    if (disposed || mount === null || typeof requestAnimationFrame !== 'function') return
    if (motion() !== 'animated' || resolved.speed <= 0) return
    adaptWindowStart = 0
    adaptFrames = 0
    adaptRaf = requestAnimationFrame(adaptTick)
  }
  // A reduced-motion flip while the page is open has to stop the loop now, not
  // on the next appearance repaint. Use the injected window/owner document,
  // never the module's ambient global.
  const motionWindow = options.win ?? (doc as { defaultView?: ShaderWinLike }).defaultView
  const motionQuery = motionWindow !== undefined && typeof motionWindow.matchMedia === 'function'
    ? motionWindow.matchMedia('(prefers-reduced-motion: reduce)')
    : null
  const onMotionChange = (): void => {
    if (motionQuery?.matches) {
      finishFade()
      cancelEnterFade(true)
    }
    applyLook()
  }
  const onWindowBlur = (): void => { blurred = true; applyLook() }
  const onWindowFocus = (): void => { blurred = false; applyLook() }
  motionWindow?.addEventListener?.('blur', onWindowBlur)
  motionWindow?.addEventListener?.('focus', onWindowFocus)
  let noiseLoadHandler: (() => void) | null = null
  function noise(): HTMLImageElement | undefined {
    return readyNoise(noiseImageFor(doc, options.win ?? motionWindow))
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
    if (blurred) return 'paused'
    if (motionQuery !== null && motionQuery.matches) return 'static'
    const value = host.getAttribute('data-vx-bg-motion')
    return value === 'paused' ? 'paused' : value === 'static' ? 'static' : 'animated'
  }

  function applyLook(): void {
    if (wrapper === null || mount === null) return
    const animated = motion() === 'animated'
    const speed = animated ? resolved.speed : 0
    const key = `${resolved.opacity}|${speed}`
    if (key === lastLookKey) return
    lastLookKey = key
    // A cross-tier fade owns the wrapper opacity until it finishes.
    if (enterFade === null) wrapper.style.opacity = String(resolved.opacity)
    mount.setSpeed(speed)
    if (animated && resolved.speed > 0) syncAdapt()
    else stopAdapt()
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
      const q = SHADER_QUALITY_LEVELS[quality]
      created = new ShaderMount(
        nextWrapper as unknown as HTMLElement,
        FRAGMENT[style],
        builtUniforms,
        { alpha: true, premultipliedAlpha: false },
        resolved.speed,
        undefined,
        shaderQualityMinPixelRatio(quality, options.win),
        q.maxPixels,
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
    finishFade()
    cancelEnterFade(true)
    const previousMount = mount
    const previousDetach = detachLoss
    const previousWrapper = wrapper
    mount = created
    detachLoss = nextDetach
    wrapper = nextWrapper
    lastLookKey = ''
    stats.style = style
    stats.alive = true
    wrapper.setAttribute?.('data-vx-bg-quality', String(quality))
    const animate = previousMount !== null && previousWrapper !== null
      && motion() === 'animated' && typeof requestAnimationFrame === 'function'
    if (animate) {
      const look = { opacity: resolved.opacity }
      const oldOpacity = Number(previousWrapper.style.opacity)
      const startOpacity = Number.isFinite(oldOpacity) && oldOpacity > 0 ? oldOpacity : look.opacity
      nextWrapper.style.opacity = '0'
      const record = { mount: previousMount, detach: previousDetach, wrapper: previousWrapper, raf: null as number | null }
      fading = record
      lastLookKey = `${resolved.opacity}|${resolved.speed}`
      created.setSpeed(resolved.speed)
      let startTs = 0
      const step = (ts: number): void => {
        if (fading !== record) return
        if (startTs === 0) startTs = ts
        const t = Math.max(0, Math.min(1, (ts - startTs) / BG_CROSSFADE_MS))
        const ease = t * t * (3 - 2 * t)
        nextWrapper.style.opacity = String(look.opacity * ease)
        previousWrapper.style.opacity = String(startOpacity * (1 - ease))
        if (t < 1) record.raf = requestAnimationFrame(step)
        else finishFade()
      }
      record.raf = requestAnimationFrame(step)
      if (motion() === 'animated' && resolved.speed > 0) syncAdapt()
      else stopAdapt()
    } else {
      previousDetach?.()
      previousMount?.dispose()
      previousWrapper?.remove()
      applyLook()
    }
    // `ShaderMount` caches uniform locations at construction, so a sampler
    // added later through `setUniforms` is ignored. The noise texture is a
    // data URL that may still be decoding here; remount once it is ready so
    // noise-driven shaders get their sampler at construction time. The
    // `complete` re-check covers the image finishing between the mount and
    // the listener registration.
    if (SHADER_NOISE_STYLES.has(style)
      && !Object.prototype.hasOwnProperty.call(builtUniforms, 'u_noiseTexture')) {
      const texture = noiseImageFor(doc, options.win ?? motionWindow)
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
    prewarmStyle(nextStyle: ShaderStyle): boolean {
      if (disposed || mount === null) return false
      const targetStyle = resolveShaderStyle(nextStyle)
      if (SHADER_NOISE_STYLES.has(targetStyle)) prewarmShaderNoise(doc as unknown as Document, options.win ?? motionWindow)
      const live = mount as unknown as { gl?: WebGL2RenderingContext }
      const gl = live.gl
      if (gl === undefined || gl === null) return false
      try {
        // Reuse the live mount's context and the pinned vertex shader source
        // so the driver's program cache is warmed without creating another
        // WebGL context (new contexts while the shader is rendering caused
        // ~50ms idle long tasks under software rasterisation).
        let vsSource = PAPER_VERTEX_SHADER
        let fsSource = FRAGMENT[targetStyle]
        const format = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT)
        const precision = format ? format.precision : null
        if (precision !== null && precision < 23) {
          vsSource = vsSource.replace(/precision\s+(lowp|mediump)\s+float;/g, 'precision highp float;')
          fsSource = fsSource
            .replace(/precision\s+(lowp|mediump)\s+float/g, 'precision highp float')
            .replace(/\b(uniform|varying|attribute)\s+(lowp|mediump)\s+(\w+)/g, '$1 highp $3')
        }
        const compile = (type: number, source: string): WebGLShader | null => {
          const shader = gl.createShader(type)
          if (shader === null) return null
          gl.shaderSource(shader, source)
          gl.compileShader(shader)
          if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) {
            gl.deleteShader(shader)
            return null
          }
          return shader
        }
        const vertex = compile(gl.VERTEX_SHADER, vsSource)
        const fragment = compile(gl.FRAGMENT_SHADER, fsSource)
        if (vertex === null || fragment === null) {
          if (vertex !== null) gl.deleteShader(vertex)
          if (fragment !== null) gl.deleteShader(fragment)
          return false
        }
        const prewarmProgram = gl.createProgram()
        if (prewarmProgram === null) {
          gl.deleteShader(vertex)
          gl.deleteShader(fragment)
          return false
        }
        gl.attachShader(prewarmProgram, vertex)
        gl.attachShader(prewarmProgram, fragment)
        gl.linkProgram(prewarmProgram)
        const linked = gl.getProgramParameter(prewarmProgram, gl.LINK_STATUS) === true
        gl.deleteProgram(prewarmProgram)
        gl.deleteShader(vertex)
        gl.deleteShader(fragment)
        return linked
      } catch {
        return false
      }
    },
    crossfadeIn(onDone: () => void): void {
      if (disposed || wrapper === null || mount === null || typeof requestAnimationFrame !== 'function'
        || (motionQuery !== null && motionQuery.matches)) {
        onDone()
        return
      }
      cancelEnterFade(true)
      wrapper.style.opacity = '0'
      lastLookKey = `${resolved.opacity}|${motion() === 'animated' ? resolved.speed : 0}`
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
        if (wrapper !== null) wrapper.style.opacity = String(resolved.opacity * ease)
        if (t < 1) record.raf = requestAnimationFrame(step)
        else {
          enterFade = null
          onDone()
        }
      }
      record.raf = requestAnimationFrame(step)
    },
    destroy(): void {
      if (disposed) return
      disposed = true
      stats.alive = false
      motionQuery?.removeEventListener('change', onMotionChange)
      motionWindow?.removeEventListener?.('blur', onWindowBlur)
      motionWindow?.removeEventListener?.('focus', onWindowFocus)
      stopAdapt()
      cancelEnterFade(true)
      finishFade()
      detachLoss?.()
      detachLoss = null
      if (noiseLoadHandler !== null) {
        const shared = noiseImageFor(doc, options.win ?? motionWindow)
        try { shared?.removeEventListener?.('load', noiseLoadHandler) } catch { /* image gone */ }
        noiseLoadHandler = null
      }
      mount?.dispose()
      mount = null
      wrapper?.remove()
      wrapper = null
    },
    stats,
  }
}
