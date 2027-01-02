import { describe, expect, it, vi } from 'vitest'
import {
  BG_ASCII_PARAM_KEYS,
  BG_PARAM_UNSET,
  BG_SHADER_PARAM_KEYS,
  BG_STRENGTH_SCALE,
  activePresetForTier,
  asciiParamsFromCfg,
  createDebouncedSaver,
  effectiveParam,
  panelParamKeys,
  paramDefault,
  paramRange,
  presetForTier,
  presetGroups,
  presetStillNote,
  resetBgParams,
  sceneParamsResolver,
  selectAppearanceSlice,
  setParamInCfg,
  setStrengthInCfg,
  shaderParamsFromCfg,
  showsLagoonInk,
  strengthFromCfg,
  tierFromCfg,
  tierPresets,
} from '../src/client/bg-params.ts'
import { DEFAULT_CONFIG, type CustomPluginConfig } from '../src/protocol.ts'
import { SCENE_PRESETS, resolveSceneSpec } from '../src/client/bg-scene.ts'

const cfg = (patch: Partial<CustomPluginConfig> = {}): CustomPluginConfig => ({ ...DEFAULT_CONFIG, ...patch })

describe('density slider coverage', () => {
  it('maps every 0.05 density step to a distinct column count on every ink preset', () => {
    for (const preset of ['sharks', 'reef', 'night', 'turtle', 'manta', 'dolphin', 'seahorse', 'hammerhead'] as const) {
      const spec = SCENE_PRESETS[preset]
      let previous = -1
      for (let value = spec.ranges.density.min; value <= spec.ranges.density.max + 1e-9; value += 0.05) {
        const density = Math.round(value * 100) / 100
        const columns = resolveSceneSpec(preset, { density }).columns
        expect(columns, `${preset} density ${density}`).toBeGreaterThan(previous)
        previous = columns
      }
    }
  })
})

describe('panelParamKeys', () => {
  it('shows only the knobs each open-source renderer can honour', () => {
    expect(panelParamKeys('ascii')).toEqual(BG_ASCII_PARAM_KEYS)
    expect(panelParamKeys('shader')).toEqual(BG_SHADER_PARAM_KEYS)
    expect(BG_ASCII_PARAM_KEYS).toEqual(['density', 'speed', 'opacity'])
    expect(BG_SHADER_PARAM_KEYS).toEqual(['speed', 'intensity', 'opacity'])
    expect(panelParamKeys('none')).toEqual([])
  })

  it('shows density for ink glyph scenes and hides it for dark ambient scenes', () => {
    expect(panelParamKeys('ascii', 'reef')).toEqual(['density', 'speed', 'opacity'])
    expect(panelParamKeys('ascii', 'koi')).toEqual(['speed', 'opacity'])
    expect(panelParamKeys('ascii', 'sharks')).toEqual(['density', 'speed', 'opacity'])
    expect(panelParamKeys('shader', 'mesh')).toEqual(['speed', 'intensity', 'opacity'])
  })
})

describe('preset groups', () => {
  it('groups the character tier into ink (8) and ambient (5) in both themes', () => {
    for (const dark of [false, true]) {
      const groups = presetGroups('ascii', dark)
      expect(groups.map((group) => group.id)).toEqual(['ink', 'ambient'])
      expect(groups.find((group) => group.id === 'ink')?.presets).toEqual([
        'sharks', 'reef', 'night', 'turtle', 'manta', 'dolphin', 'seahorse', 'hammerhead',
      ])
      expect(groups.find((group) => group.id === 'ambient')?.presets).toEqual(['koi', 'starlings', 'fireflies', 'city', 'servers'])
    }
  })

  it('returns one shader group and nothing when the tier is off', () => {
    expect(presetGroups('shader', false)).toEqual([{ id: 'shader', label: '光影', presets: [...tierPresets('shader')] }])
    expect(presetGroups('shader', false)[0].presets).toHaveLength(6)
    expect(presetGroups('none', true)).toEqual([])
  })

  it('retires the old lagoon duotone switch for every preset', () => {
    expect(showsLagoonInk('ascii', 'reef')).toBe(false)
    expect(showsLagoonInk('ascii', 'sharks')).toBe(false)
    expect(showsLagoonInk('ascii', 'koi')).toBe(false)
    expect(showsLagoonInk('shader', 'mesh')).toBe(false)
    expect(showsLagoonInk('none', 'reef')).toBe(false)
  })
})

describe('tier / preset resolution', () => {
  it('reads the tier and falls back for unknown modes', () => {
    expect(tierFromCfg(cfg({ bgFx: 'ascii' }))).toBe('ascii')
    expect(tierFromCfg(cfg({ bgFx: 'shader' }))).toBe('shader')
    expect(tierFromCfg(cfg({ bgFx: 'nope' as never }))).toBe('none')
  })

  it('re-homes a cross-tier or unknown preset to that tier default', () => {
    expect(presetForTier('ascii', 'mesh')).toBe('sharks')
    expect(presetForTier('ascii', 'whale')).toBe('sharks')
    expect(presetForTier('shader', 'sharks')).toBe('mesh')
    expect(presetForTier('shader', 'liquid')).toBe('mesh')
    expect(presetForTier('shader', 'smoke')).toBe('smoke')
    expect(presetForTier('none', 'reef')).toBe('reef')
  })

  it('falls back to sharks for removed character presets and to mesh for removed shader styles', () => {
    for (const id of ['jellyfish', 'robots', 'dog', 'tang']) {
      expect(presetForTier('ascii', id), id).toBe('sharks')
    }
    for (const id of ['rays', 'swirl', 'metaballs', 'voronoi', 'spiral']) {
      expect(presetForTier('shader', id), id).toBe('mesh')
    }
    expect(paramDefault('ascii', 'jellyfish' as never, 'opacity')).toBe(0.36)
    expect(paramRange('ascii', 'jellyfish' as never, 'density')).toEqual({ min: 0.3, max: 1.0 })
  })

  it('lists the presets the panel renders', () => {
    expect(tierPresets('ascii')).toHaveLength(13)
    expect(tierPresets('shader')).toEqual(['mesh', 'smoke', 'dither', 'grain', 'warp', 'neuro'])
    expect(tierPresets('none')).toEqual([])
  })
})

describe('strength', () => {
  it('defaults to standard and accepts only the closed set', () => {
    expect(strengthFromCfg(cfg())).toBe('standard')
    expect(strengthFromCfg(cfg({ bgStrength: 'soft' }))).toBe('soft')
    expect(strengthFromCfg(cfg({ bgStrength: 'neon' as never }))).toBe('standard')
    expect(setStrengthInCfg(cfg(), 'strong')).toMatchObject({ bgStrength: 'strong' })
    expect(setStrengthInCfg(cfg(), 'nope' as never)).toMatchObject({ bgStrength: 'standard' })
    expect(BG_STRENGTH_SCALE.standard).toBe(0.62)
  })
})

describe('param ranges and defaults', () => {
  it('reads the scene ranges for the character tier', () => {
    expect(paramRange('ascii', 'sharks', 'density')).toEqual({ min: 0.3, max: 1.0 })
    expect(paramRange('ascii', 'sharks', 'speed')).toEqual({ min: 0.2, max: 1.6 })
    expect(paramRange('ascii', 'sharks', 'opacity')).toEqual({ min: 0.06, max: 0.66 })
    expect(paramRange('ascii', 'sharks', 'fontPx')).toBeNull()
    expect(paramRange('ascii', 'sharks', 'intensity')).toBeNull()
  })

  it('reads the shader ranges for the shader tier', () => {
    expect(paramRange('shader', 'mesh', 'speed')).toEqual({ min: 0, max: 1.0 })
    expect(paramRange('shader', 'mesh', 'intensity')).toEqual({ min: 0.1, max: 0.9 })
    expect(paramRange('shader', 'mesh', 'opacity')).toEqual({ min: 0.06, max: 0.66 })
    expect(paramRange('shader', 'mesh', 'density')).toBeNull()
  })

  it('returns the authored defaults', () => {
    expect(paramDefault('ascii', 'sharks', 'density')).toBe(0.65)
    expect(paramDefault('ascii', 'sharks', 'opacity')).toBe(0.36)
    expect(paramDefault('shader', 'smoke', 'intensity')).toBe(0.5)
    expect(paramDefault('none', 'sharks', 'density')).toBe(0)
  })

  it('puts every exposed slider default exactly on its range midpoint', () => {
    for (const tier of ['ascii', 'shader'] as const) {
      for (const preset of tierPresets(tier)) {
        for (const key of panelParamKeys(tier, preset)) {
          const range = paramRange(tier, preset, key)
          expect(range, `${tier}:${preset}:${key}`).not.toBeNull()
          expect(paramDefault(tier, preset, key), `${tier}:${preset}:${key}`)
            .toBeCloseTo((range!.min + range!.max) / 2, 6)
        }
      }
    }
  })

  it('clamps stored overrides and falls back to the default when unset', () => {
    expect(effectiveParam(cfg({ bgOpacity: BG_PARAM_UNSET }), 'ascii', 'reef', 'opacity')).toBe(0.36)
    expect(effectiveParam(cfg({ bgOpacity: 0.5 }), 'ascii', 'reef', 'opacity')).toBe(0.5)
    expect(effectiveParam(cfg({ bgOpacity: 0.9 }), 'ascii', 'reef', 'opacity')).toBe(0.66)
    expect(effectiveParam(cfg({ bgOpacity: 9 }), 'ascii', 'reef', 'opacity')).toBe(0.66)
    expect(effectiveParam(cfg({ bgSpeed: -3 }), 'shader', 'mesh', 'speed')).toBe(0.5)
  })

  it('clamps legacy config values from the old ranges into the new ones', () => {
    expect(effectiveParam(cfg({ bgOpacity: 0.7 }), 'ascii', 'sharks', 'opacity')).toBe(0.66)
    expect(effectiveParam(cfg({ bgOpacity: 0.95 }), 'shader', 'mesh', 'opacity')).toBe(0.66)
    expect(effectiveParam(cfg({ bgSpeed: 1.6 }), 'shader', 'mesh', 'speed')).toBe(1.0)
    expect(effectiveParam(cfg({ bgIntensity: 0.75 }), 'shader', 'smoke', 'intensity')).toBe(0.75)
    expect(effectiveParam(cfg({ bgDensity: 0.95 }), 'ascii', 'reef', 'density')).toBe(0.8)
    expect(effectiveParam(cfg({ bgDensity: 0.3 }), 'ascii', 'sharks', 'density')).toBe(0.3)
  })

  it('writes a clamped value into the flat config field', () => {
    const next = setParamInCfg(cfg(), 'ascii', 'sharks', 'opacity', 5)
    expect(next.bgOpacity).toBe(0.66)
    expect(setParamInCfg(cfg(), 'shader', 'mesh', 'intensity', -1).bgIntensity).toBe(0.1)
  })

  it('clears every override on restore-defaults', () => {
    const next = resetBgParams(cfg({ bgDensity: 0.4, bgSpeed: 0.2, bgIntensity: 0.8, bgOpacity: 0.7, bgFps: 20, bgFontPx: 14 }))
    for (const key of ['bgDensity', 'bgSpeed', 'bgIntensity', 'bgOpacity', 'bgFps', 'bgFontPx'] as const) {
      expect(next[key]).toBe(BG_PARAM_UNSET)
    }
  })
})

describe('renderer params', () => {
  it('maps cfg overrides into the scene params', () => {
    expect(asciiParamsFromCfg(cfg({ bgDensity: 0.8, bgSpeed: 0.4, bgOpacity: 0.5 }), 'sharks')).toEqual({
      density: 0.8, speed: 0.4, opacity: 0.5, strength: BG_STRENGTH_SCALE.standard,
    })
  })

  it('ignores flat overrides for a fallback scene but keeps them for the configured preset', () => {
    const reefCfg = cfg({ bgFx: 'ascii', bgFxPreset: 'reef', bgOpacity: 0.5, bgSpeed: 0.2, bgStrength: 'strong' })
    const resolve = sceneParamsResolver(() => reefCfg)
    expect(resolve('reef')).toMatchObject({ opacity: 0.5, speed: 0.2, strength: BG_STRENGTH_SCALE.strong })
    expect(resolve('sharks')).toMatchObject({ opacity: 0.36, speed: 0.9, strength: BG_STRENGTH_SCALE.strong })

    const sharksCfg = cfg({ bgFx: 'ascii', bgFxPreset: 'sharks', bgOpacity: 0.5 })
    expect(sceneParamsResolver(() => sharksCfg)('sharks')).toMatchObject({ opacity: 0.5 })
  })

  it('maps cfg overrides into the shader params', () => {
    expect(shaderParamsFromCfg(cfg({ bgSpeed: 0.2, bgIntensity: 0.9, bgOpacity: 0.6, bgStrength: 'strong' }), 'mesh')).toEqual({
      speed: 0.2, intensity: 0.9, opacity: 0.6, strength: BG_STRENGTH_SCALE.strong,
    })
  })

  it('has no still-frame note for the current animated presets', () => {
    expect(presetStillNote('ascii', 'sharks')).toBeNull()
    expect(presetStillNote('shader', 'mesh')).toBeNull()
    expect(presetStillNote('none', 'sharks')).toBeNull()
  })
})

describe('createDebouncedSaver', () => {
  it('coalesces a burst into one save and can be cancelled', () => {
    vi.useFakeTimers()
    try {
      const save = vi.fn()
      const saver = createDebouncedSaver(save, 320)
      saver.push(); saver.push(); saver.push()
      expect(save).not.toHaveBeenCalled()
      vi.advanceTimersByTime(320)
      expect(save).toHaveBeenCalledTimes(1)
      saver.push()
      saver.cancel()
      vi.advanceTimersByTime(500)
      expect(save).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('selectAppearanceSlice', () => {
  it('returns only cfg and dark', () => {
    const state = { cfg: cfg(), dark: false, turns: [], toasts: [], usage: {} }
    expect(selectAppearanceSlice(state)).toEqual({ cfg: state.cfg, dark: false })
  })
})

describe('activePresetForTier', () => {
  it('uses the remembered character preset when a shader tier is degrading to ascii', () => {
    const shaderCfg = cfg({ bgFx: 'shader', bgFxPreset: 'mesh', bgAsciiPreset: 'turtle', bgShaderPreset: 'smoke' })
    expect(activePresetForTier(shaderCfg, 'ascii')).toBe('turtle')
    expect(activePresetForTier(shaderCfg, 'shader')).toBe('mesh')
  })

  it('keeps a valid active preset for the mounted tier and falls back to its memory', () => {
    expect(activePresetForTier(cfg({ bgFx: 'ascii', bgFxPreset: 'reef', bgAsciiPreset: 'sharks' }), 'ascii')).toBe('reef')
    expect(activePresetForTier(cfg({ bgFx: 'ascii', bgFxPreset: 'reef', bgAsciiPreset: 'night', bgShaderPreset: 'smoke' }), 'shader')).toBe('smoke')
  })
})
