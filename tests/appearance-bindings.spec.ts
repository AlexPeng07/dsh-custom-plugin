/**
 * Unit tests for the extracted appearance bindings (tier/preset memory,
 * clamping and debounced slider saves).
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type CustomPluginConfig } from '../src/protocol.ts'
import { BG_PARAM_SAVE_MS, BG_PARAM_UNSET, createDebouncedSaver } from '../src/client/bg-params.ts'
import { createAppearanceBindings } from '../src/client/appearance/bindings.ts'
import { normalizeCfg } from '../src/state-model.ts'

interface Harness {
  cfg: CustomPluginConfig
  saves: number
  pushes: number
  cancels: number
  bindings: ReturnType<ReturnType<typeof createAppearanceBindings>>
  set: (cfg: CustomPluginConfig) => void
}

function harness(initial: Partial<CustomPluginConfig> = {}): Harness {
  const state = { cfg: { ...DEFAULT_CONFIG, ...initial }, saves: 0, pushes: 0, cancels: 0 }
  const debounced = createDebouncedSaver(() => { state.saves++ }, BG_PARAM_SAVE_MS)
  const originalPush = debounced.push
  const originalCancel = debounced.cancel
  debounced.push = () => { state.pushes++; originalPush() }
  debounced.cancel = () => { state.cancels++; originalCancel() }
  const factory = createAppearanceBindings({
    readCfg: () => state.cfg,
    setCfg: (cfg) => { state.cfg = cfg },
    save: () => { state.saves++ },
    debounced,
  })
  return {
    get cfg() { return state.cfg },
    get saves() { return state.saves },
    get pushes() { return state.pushes },
    get cancels() { return state.cancels },
    bindings: factory(state.cfg),
    set: (cfg) => { state.cfg = cfg },
  }
}

describe('createAppearanceBindings', () => {
  it('writes discrete controls and saves immediately', () => {
    const h = harness()
    h.bindings.onSet('weather', 'snow')
    expect(h.cfg.weather).toBe('snow')
    expect(h.saves).toBe(1)
    h.bindings.onFocus(false)
    expect(h.cfg.bgFocus).toBe(false)
    expect(h.saves).toBe(2)
    h.bindings.onFocus(false)
    expect(h.saves).toBe(2)
    h.bindings.onLagoonInk(true)
    expect(h.cfg.bgLagoonInk).toBe(true)
    expect(h.saves).toBe(3)
  })

  it('marks a background colour as an explicit user pick that survives migration', () => {
    const h = harness()
    expect(h.cfg.bgPicked).toBe(false)
    h.bindings.onSet('bg', '天青灰')
    expect(h.cfg.bg).toBe('天青灰')
    expect(h.cfg.bgPicked).toBe(true)
    expect(h.saves).toBe(1)
    // Re-normalizing the saved document later keeps the chosen 天青灰.
    expect(normalizeCfg(h.cfg).bg).toBe('天青灰')
    // Picking another control does not turn the pick flag on.
    const h2 = harness()
    h2.bindings.onSet('weather', 'snow')
    expect(h2.cfg.bgPicked).toBe(false)
    expect(h2.cfg.bg).toBe('default')
  })

  it('remembers each tier preset when switching tiers', () => {
    const h = harness({ bgFx: 'ascii', bgAsciiPreset: 'reef', bgShaderPreset: 'smoke', bgFxPreset: 'reef' })
    const make = () => createAppearanceBindings({
      readCfg: () => h.cfg,
      setCfg: (cfg) => h.set(cfg),
      save: () => { /* noop */ },
      debounced: createDebouncedSaver(() => {}, BG_PARAM_SAVE_MS),
    })(h.cfg)
    h.bindings.onTier('shader')
    expect(h.cfg.bgFx).toBe('shader')
    expect(h.cfg.bgFxPreset).toBe('smoke')
    make().onPreset('spiral')
    expect(h.cfg.bgShaderPreset).toBe('spiral')
    make().onTier('ascii')
    expect(h.cfg.bgFx).toBe('ascii')
    expect(h.cfg.bgFxPreset).toBe('reef')
  })

  it('clamps slider writes and debounces only the save', () => {
    const h = harness()
    h.bindings.onParam('density', 99)
    expect(h.cfg.bgDensity).toBe(1)
    expect(h.pushes).toBe(1)
    expect(h.saves).toBe(0)
    h.bindings.onRestoreParams()
    expect(h.cfg.bgDensity).toBe(BG_PARAM_UNSET)
    expect(h.saves).toBe(1)
  })

  it('ignores a repeated tier and strength choice', () => {
    const h = harness({ bgFx: 'ascii', bgStrength: 'standard' })
    h.bindings.onTier('ascii')
    expect(h.saves).toBe(0)
    h.bindings.onStrength('standard')
    expect(h.saves).toBe(0)
    h.bindings.onStrength('soft')
    expect(h.cfg.bgStrength).toBe('soft')
    expect(h.saves).toBe(1)
  })
})
