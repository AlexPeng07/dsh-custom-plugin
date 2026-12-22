/**
 * Appearance control bindings shared by the header quick panel and the
 * settings page. Discrete picks save once; a slider drag publishes immediately
 * and only the host POST is debounced.
 * @module @alexpeng/dsh-custom-plugin/client/appearance/bindings
 */

import type { BgFxPreset, BgStrength, CustomPluginConfig } from '../../protocol.ts'
import {
  presetForTier,
  resetBgParams,
  setParamInCfg,
  setStrengthInCfg,
  strengthFromCfg,
  tierFromCfg,
  type BgParamKey,
  type BgTier,
  type DebouncedSaver,
} from '../bg-params.ts'

export interface AppearanceBindingsDeps {
  readCfg(): CustomPluginConfig
  setCfg(next: CustomPluginConfig): void
  save(): void
  debounced: DebouncedSaver
}

export interface AppearanceBindingsModel {
  readonly tier: BgTier
  readonly preset: BgFxPreset
  readonly onSet: (key: keyof CustomPluginConfig, value: string | boolean) => void
  readonly onTier: (tier: BgTier) => void
  readonly onPreset: (preset: BgFxPreset) => void
  readonly onStrength: (strength: BgStrength) => void
  readonly onFocus: (on: boolean) => void
  readonly onLagoonInk: (on: boolean) => void
  readonly onParam: (key: BgParamKey, value: number) => void
  readonly onRestoreParams: () => void
}

export function createAppearanceBindings(deps: AppearanceBindingsDeps): (cfg: CustomPluginConfig) => AppearanceBindingsModel {
  return (cfg: CustomPluginConfig): AppearanceBindingsModel => {
    const tier = tierFromCfg(cfg)
    const preset = presetForTier(tier, cfg.bgFxPreset)
    const set = (key: keyof CustomPluginConfig, value: string | boolean): void => {
      // Picking a background color is an explicit user choice: record it so the
      // legacy-default migration never resets this palette on a later upgrade.
      if (key === 'bg') deps.setCfg({ ...deps.readCfg(), bg: String(value), bgPicked: true })
      else deps.setCfg({ ...deps.readCfg(), [key]: value })
      deps.save()
    }
    const pickTier = (next: BgTier): void => {
      if (next === tier) return
      deps.debounced.cancel()
      const current = deps.readCfg()
      const remembered = next === 'shader' ? current.bgShaderPreset : current.bgAsciiPreset
      deps.setCfg({ ...current, bgFx: next, bgFxPreset: presetForTier(next, remembered) })
      deps.save()
    }
    const pickPreset = (next: BgFxPreset): void => {
      deps.debounced.cancel()
      const current = deps.readCfg()
      const key = tier === 'shader' ? 'bgShaderPreset' : 'bgAsciiPreset'
      deps.setCfg({ ...current, bgFxPreset: next, [key]: next })
      deps.save()
    }
    const pickLagoonInk = (next: boolean): void => {
      const current = deps.readCfg()
      if ((current.bgLagoonInk === true) === next) return
      deps.debounced.cancel()
      deps.setCfg({ ...current, bgLagoonInk: next })
      deps.save()
    }
    const moveParam = (key: BgParamKey, value: number): void => {
      deps.setCfg(setParamInCfg(deps.readCfg(), tier, preset, key, value))
      deps.debounced.push()
    }
    const pickStrength = (next: BgStrength): void => {
      if (next === strengthFromCfg(cfg)) return
      deps.debounced.cancel()
      deps.setCfg(setStrengthInCfg(deps.readCfg(), next))
      deps.save()
    }
    const pickFocus = (next: boolean): void => {
      const current = deps.readCfg()
      if ((current.bgFocus !== false) === next) return
      deps.debounced.cancel()
      deps.setCfg({ ...current, bgFocus: next })
      deps.save()
    }
    const restoreDefaults = (): void => {
      deps.debounced.cancel()
      deps.setCfg(resetBgParams(deps.readCfg()))
      deps.save()
    }
    return {
      tier,
      preset,
      onSet: set,
      onTier: pickTier,
      onPreset: pickPreset,
      onStrength: pickStrength,
      onFocus: pickFocus,
      onLagoonInk: pickLagoonInk,
      onParam: moveParam,
      onRestoreParams: restoreDefaults,
    }
  }
}
