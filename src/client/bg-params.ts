/**
 * The background-motion panel's pure half: which knobs a tier exposes, how a
 * stored flat value maps onto a preset's declared `ranges`, and the debounced
 * saver the sliders use.
 *
 * Everything here is React-free and DOM-free on purpose. The panel component
 * only renders; all clamping, fallback and timing rules live in functions a
 * node test can call directly. The two renderer modules own the `ranges`
 * themselves — this module never duplicates a bound.
 * @module @alexpeng/dsh-custom-plugin/client/bg-params
 */

import { SCENE_PRESETS, resolveScenePreset, type SceneParams, type ScenePreset } from './bg-scene.ts'
import { SHADER_STYLES, resolveShaderStyle, type ShaderParams, type ShaderStyle } from './bg-shader.ts'
import { BG_FX_ASCII_PRESETS, BG_FX_SHADER_STYLES, BG_STRENGTHS, type BgFxPreset, type BgStrength, type CustomPluginConfig } from '../protocol.ts'

/** Stored value meaning "follow the active preset's own default". */
export const BG_PARAM_UNSET = -1

/** Slider debounce: one POST per pause, not one per input event. */
export const BG_PARAM_SAVE_MS = 320

/** The three-tier value space of `bgFx`. */
export type BgTier = 'none' | 'ascii' | 'shader'

/** Every knob the panel can render. */
export type BgParamKey = 'density' | 'speed' | 'fps' | 'fontPx' | 'opacity' | 'intensity'

/** The flat config field that stores one knob. */
export type BgParamCfgKey = 'bgDensity' | 'bgSpeed' | 'bgFps' | 'bgFontPx' | 'bgOpacity' | 'bgIntensity'

/** Presentation metadata for one slider row. */
export interface BgParamMeta {
  readonly key: BgParamKey
  readonly cfgKey: BgParamCfgKey
  readonly label: string
  readonly unit: string
  readonly step: number
  readonly decimals: number
}

export const BG_PARAM_META: Record<BgParamKey, BgParamMeta> = {
  density: { key: 'density', cfgKey: 'bgDensity', label: '密度', unit: '', step: 0.05, decimals: 2 },
  speed: { key: 'speed', cfgKey: 'bgSpeed', label: '速度', unit: '', step: 0.05, decimals: 2 },
  fps: { key: 'fps', cfgKey: 'bgFps', label: '帧率', unit: '', step: 1, decimals: 0 },
  fontPx: { key: 'fontPx', cfgKey: 'bgFontPx', label: '字号', unit: ' px', step: 1, decimals: 0 },
  opacity: { key: 'opacity', cfgKey: 'bgOpacity', label: '浓度', unit: '', step: 0.05, decimals: 2 },
  intensity: { key: 'intensity', cfgKey: 'bgIntensity', label: '强度', unit: '', step: 0.05, decimals: 2 },
}

/** Knobs the character tier exposes, in render order. The scene runtime owns
 * frame pacing and glyph size, so only the knobs it can honour are shown. */
export const BG_ASCII_PARAM_KEYS: readonly BgParamKey[] = ['density', 'speed', 'opacity']

/** Lagoon scenes are fixed-stage paintings; density has no meaning there. */
const MINIMAL_PARAM_KEYS: readonly BgParamKey[] = ['speed', 'opacity']

/** Knobs the shader tier exposes, in render order. */
export const BG_SHADER_PARAM_KEYS: readonly BgParamKey[] = ['speed', 'intensity', 'opacity']

/** Which sliders a tier shows. `none` shows none, so the panel can hide the
 * whole block instead of rendering disabled rows. */
export function panelParamKeys(tier: BgTier, preset?: BgFxPreset): readonly BgParamKey[] {
  if (tier === 'ascii') {
    // Lagoon paintings are authored on a fixed stage and ambient scenes are
    // fixed compositions; neither takes a column count from the panel.
    return SCENE_PRESETS[resolveScenePreset(preset)].kind === 'ink'
      ? BG_ASCII_PARAM_KEYS
      : MINIMAL_PARAM_KEYS
  }
  if (tier === 'shader') return BG_SHADER_PARAM_KEYS
  return []
}

/** `单色印刷` only makes sense on a full-colour lagoon painting. */
export function showsLagoonInk(tier: BgTier, preset: BgFxPreset): boolean {
  return tier === 'ascii' && SCENE_PRESETS[resolveScenePreset(preset)].kind === 'lagoon'
}

/** One caption + its preset buttons in the panel. */
export interface PresetGroup {
  readonly id: 'ink' | 'lagoon' | 'ambient' | 'shader'
  readonly label: string
  readonly presets: readonly BgFxPreset[]
}

/** Presets grouped by family. The dark-only ambient group disappears in light
 * mode; the panel shows a note if the stored preset is hidden by the theme. */
export function presetGroups(tier: BgTier, dark: boolean): readonly PresetGroup[] {
  if (tier === 'none') return []
  if (tier === 'shader') {
    return [{ id: 'shader', label: '光影', presets: BG_FX_SHADER_STYLES }]
  }
  const bucket: Record<'ink' | 'lagoon' | 'ambient', BgFxPreset[]> = { ink: [], lagoon: [], ambient: [] }
  for (const id of BG_FX_ASCII_PRESETS) {
    bucket[SCENE_PRESETS[resolveScenePreset(id)].kind].push(id)
  }
  const groups: PresetGroup[] = [
    { id: 'ink', label: '墨色', presets: bucket.ink },
    { id: 'lagoon', label: '插画', presets: bucket.lagoon },
  ]
  if (dark && bucket.ambient.length > 0) groups.push({ id: 'ambient', label: '夜色', presets: bucket.ambient })
  return groups
}

/** Read the tier from a config snapshot; unknown modes are `none`. */
export function tierFromCfg(cfg: CustomPluginConfig): BgTier {
  const mode = cfg.bgFx
  return mode === 'ascii' || mode === 'shader' ? mode : 'none'
}

/**
 * Ink-strength multipliers on top of each piece's calibrated ink step.
 *
 * Re-scaled on 2026-11-11: the user found the old `standard` (1.0×) too dark,
 * so the default moved to the value he had been using as 柔和 (0.62×) and the
 * whole ladder was shifted down — 柔和 0.45× / 标准 0.62× / 强烈 0.9×. They
 * scale only the ink's lightness step; the grid geometry, speed and frame
 * pacing are untouched.
 */
export const BG_STRENGTH_SCALE: Record<BgStrength, number> = {
  soft: 0.45,
  standard: 0.62,
  strong: 0.9,
}

/** Presentation order and labels of the three strength choices. The labels
 * are 柔和 / 标准 / 强烈 (2026-11-11): the first step keeps its original name
 * and the top step is 强烈; the stored values and scales never moved. */
export const BG_STRENGTH_META: ReadonlyArray<{ readonly value: BgStrength, readonly label: string }> = [
  { value: 'soft', label: '柔和' },
  { value: 'standard', label: '标准' },
  { value: 'strong', label: '强烈' },
]

/** Read the strength from a config snapshot; unknown values are 'soft'. */
export function strengthFromCfg(cfg: CustomPluginConfig): BgStrength {
  const value = cfg.bgStrength
  return value !== undefined && (BG_STRENGTHS as readonly string[]).includes(value) ? value : 'standard'
}

/** Write the strength into a config snapshot (shallow copy, like every panel
 * edit). The value space is closed, so an unknown input lands on 'standard'. */
export function setStrengthInCfg(cfg: CustomPluginConfig, value: BgStrength): CustomPluginConfig {
  return { ...cfg, bgStrength: (BG_STRENGTHS as readonly string[]).includes(value) ? value : 'standard' }
}

/**
 * Pick the preset a tier can mount. Switching tiers with a preset id from the
 * other tier (or a hand-edited unknown value) lands on that tier's default
 * instead of mounting a piece the renderer does not know.
 */
export function presetForTier(tier: BgTier, preset: string | undefined): BgFxPreset {
  if (tier === 'shader') return resolveShaderStyle(preset)
  return resolveScenePreset(preset)
}

/**
 * Pick the preset that matches the renderer tier actually mounted. When the
 * shader tier loses WebGL and falls back to the character tier, the stored
 * `bgFx` is still `'shader'` and `bgFxPreset` still holds a shader style; the
 * scene must use that tier's remembered character preset instead of resolving
 * the shader id to the default scene.
 */
export function activePresetForTier(
  cfg: Pick<CustomPluginConfig, 'bgFx' | 'bgFxPreset' | 'bgAsciiPreset' | 'bgShaderPreset'>,
  tier: 'ascii',
): ScenePreset
export function activePresetForTier(
  cfg: Pick<CustomPluginConfig, 'bgFx' | 'bgFxPreset' | 'bgAsciiPreset' | 'bgShaderPreset'>,
  tier: 'shader',
): ShaderStyle
export function activePresetForTier(
  cfg: Pick<CustomPluginConfig, 'bgFx' | 'bgFxPreset' | 'bgAsciiPreset' | 'bgShaderPreset'>,
  tier: 'ascii' | 'shader',
): BgFxPreset {
  if (tier === 'shader') {
    if (cfg.bgFx === 'shader') {
      const current = cfg.bgFxPreset
      if (typeof current === 'string' && (BG_FX_SHADER_STYLES as readonly string[]).includes(current)) return resolveShaderStyle(current)
    }
    return resolveShaderStyle(cfg.bgShaderPreset)
  }
  if (cfg.bgFx === 'shader') return resolveScenePreset(cfg.bgAsciiPreset)
  const current = cfg.bgFxPreset
  if (typeof current === 'string' && (BG_FX_ASCII_PRESETS as readonly string[]).includes(current)) return resolveScenePreset(current)
  return resolveScenePreset(cfg.bgAsciiPreset)
}

/** Inclusive slider bounds for one knob, or null when the tier has no such
 * knob. Reads the active preset's own `ranges` — never a local copy. */
export function paramRange(tier: BgTier, preset: BgFxPreset, key: BgParamKey): { min: number, max: number } | null {
  if (tier === 'ascii') {
    const spec = SCENE_PRESETS[resolveScenePreset(preset)]
    const range = key === 'density' || key === 'speed' || key === 'opacity'
      ? spec.ranges[key]
      : null
    return range === null ? null : { min: range.min, max: range.max }
  }
  if (tier === 'shader') {
    const spec = SHADER_STYLES[resolveShaderStyle(preset)]
    const range = key === 'speed' || key === 'intensity' || key === 'opacity'
      ? spec.ranges[key]
      : null
    return range === null ? null : { min: range.min, max: range.max }
  }
  return null
}

/** The preset's own value for a knob. */
export function paramDefault(tier: BgTier, preset: BgFxPreset, key: BgParamKey): number {
  if (tier === 'ascii') {
    const spec = SCENE_PRESETS[resolveScenePreset(preset)]
    if (key === 'density') return 0.65
    if (key === 'speed') return spec.speed
    if (key === 'opacity') return spec.opacity
    return 0
  }
  if (tier === 'shader') {
    const spec = SHADER_STYLES[resolveShaderStyle(preset)] as unknown as Record<string, number>
    return typeof spec[key] === 'number' ? spec[key] : 0
  }
  return 0
}

/** True when the stored value is a real override (anything but the sentinel). */
export function paramConfigured(cfg: CustomPluginConfig, key: BgParamKey): boolean {
  const raw = cfg[BG_PARAM_META[key].cfgKey]
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0
}

/**
 * The value a slider should display: the stored override clamped into the
 * current preset's range, or that preset's default when unset. An unknown
 * preset already resolved to the tier default upstream.
 */
export function effectiveParam(cfg: CustomPluginConfig, tier: BgTier, preset: BgFxPreset, key: BgParamKey): number {
  const range = paramRange(tier, preset, key)
  if (range === null) return 0
  const value = cfg[BG_PARAM_META[key].cfgKey]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return clampInto(paramDefault(tier, preset, key), range.min, range.max)
  }
  return clampInto(value, range.min, range.max)
}

/** Clamp a number into an inclusive band. Non-finite values take the minimum,
 * which is the conservative choice for every knob here. */
export function clampInto(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return value < min ? min : value > max ? max : value
}

/**
 * Write one slider value into a config snapshot: clamp first, then overwrite
 * the flat field. The cfg object is shallow-copied, matching every other panel
 * edit, so the store can diff and subscribers re-render once.
 */
export function setParamInCfg(cfg: CustomPluginConfig, tier: BgTier, preset: BgFxPreset, key: BgParamKey, value: number): CustomPluginConfig {
  const range = paramRange(tier, preset, key)
  const next = { ...cfg }
  next[BG_PARAM_META[key].cfgKey] = range === null ? BG_PARAM_UNSET : clampInto(value, range.min, range.max)
  return next
}

/** Drop every flat parameter override so each preset's own defaults apply. */
export function clearBgParamOverrides(cfg: CustomPluginConfig): CustomPluginConfig {
  const next = { ...cfg }
  for (const meta of Object.values(BG_PARAM_META)) next[meta.cfgKey] = BG_PARAM_UNSET
  return next
}

/** Clear every override so each preset's own defaults apply again. */
export function resetBgParams(cfg: CustomPluginConfig): CustomPluginConfig {
  return clearBgParamOverrides(cfg)
}

/** Character-tier renderer overrides for the current config. */
export function asciiParamsFromCfg(cfg: CustomPluginConfig, preset: ScenePreset): SceneParams {
  return {
    density: effectiveParam(cfg, 'ascii', preset, 'density'),
    speed: effectiveParam(cfg, 'ascii', preset, 'speed'),
    opacity: effectiveParam(cfg, 'ascii', preset, 'opacity'),
    strength: BG_STRENGTH_SCALE[strengthFromCfg(cfg)],
  }
}

/**
 * Renderer params for a scene rendered in place of the configured preset (a
 * failed chunk falls back to the default scene). The flat override fields
 * belong to the configured preset, so the fallback scene uses its own
 * defaults; the global strength choice still applies.
 */
export function fallbackSceneParamsFromCfg(cfg: CustomPluginConfig, scene: ScenePreset): SceneParams {
  return asciiParamsFromCfg(clearBgParamOverrides(cfg), scene)
}

/**
 * Build the resolver the appearance painter hands to the scene backdrop.
 * Only fallback scenes (different from the configured preset) ignore the flat
 * overrides; the configured preset resolves exactly as the panel displays it.
 */
export function sceneParamsResolver(readCfg: () => CustomPluginConfig): (scene: ScenePreset) => SceneParams {
  return (scene) => {
    const cfg = readCfg()
    const configured = activePresetForTier(cfg, 'ascii')
    return scene === configured
      ? asciiParamsFromCfg(cfg, scene)
      : fallbackSceneParamsFromCfg(cfg, scene)
  }
}

/** Shader-tier renderer overrides for the current config. */
export function shaderParamsFromCfg(cfg: CustomPluginConfig, style: ShaderStyle): ShaderParams {
  return {
    speed: effectiveParam(cfg, 'shader', style, 'speed'),
    intensity: effectiveParam(cfg, 'shader', style, 'intensity'),
    opacity: effectiveParam(cfg, 'shader', style, 'opacity'),
    strength: BG_STRENGTH_SCALE[strengthFromCfg(cfg)],
  }
}

/** Timer surface the debounced saver needs; injectable for tests. */
export interface DebounceTimers {
  set(callback: () => void, delayMs: number): unknown
  clear(handle: unknown): void
}

/** Handle returned by {@link createDebouncedSaver}. */
export interface DebouncedSaver {
  /** (Re)start the timer; a burst of calls still fires `save` once. */
  push(): void
  /** Drop the pending call, e.g. when "restore defaults" saves immediately. */
  cancel(): void
  isPending(): boolean
}

const DEFAULT_TIMERS: DebounceTimers = {
  set: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/**
 * One timer per burst: every slider input restarts it, and only the pause
 * after the last event POSTs. The save reads the live store when it fires, so
 * the debounced write always carries the final value.
 */
export function createDebouncedSaver(save: () => void, delayMs: number, timers: DebounceTimers = DEFAULT_TIMERS): DebouncedSaver {
  let handle: unknown = null
  const cancel = (): void => {
    if (handle === null) return
    timers.clear(handle)
    handle = null
  }
  return {
    push() {
      cancel()
      handle = timers.set(() => {
        handle = null
        save()
      }, delayMs)
    },
    cancel,
    isPending() {
      return handle !== null
    },
  }
}

/** The slice the appearance tab subscribes to. Kept as one named function so
 * a test can pin the scope: the tab never subscribes to turns, toasts, usage
 * or any other per-turn field. */
export function selectAppearanceSlice(state: { cfg: CustomPluginConfig, dark: boolean }): { cfg: CustomPluginConfig, dark: boolean } {
  return { cfg: state.cfg, dark: state.dark }
}

/**
 * The one-line note the panel shows when the active preset draws exactly one
 * frame and never animates. Switching to such a preset looks like "nothing
 * happened" because the still picture is the whole point, so the panel says so
 * in place instead of firing a toast. Returns null for every animated preset.
 */
export function presetStillNote(tier: BgTier, preset: BgFxPreset): string | null {
  if (tier === 'shader' && SHADER_STYLES[resolveShaderStyle(preset)].animated === false) {
    return '这个光影样式只画一帧、不占动画帧，看不到流动属正常。'
  }
  return null
}

/** Every preset id the active tier can show, in panel order. */
export function tierPresets(tier: BgTier): readonly BgFxPreset[] {
  if (tier === 'shader') return BG_FX_SHADER_STYLES
  if (tier === 'ascii') return BG_FX_ASCII_PRESETS
  return []
}
