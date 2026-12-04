/**
 * Appearance controls shared by the header quick panel and the settings page.
 *
 * Presentational only: config in, callbacks out. Every visual value comes from
 * the host tokens in styles.ts.
 * @module @alexpeng/dsh-custom-plugin/client/ui/appearance-controls
 */

import * as React from 'react'
import type { BgFxPreset, BgStrength, CustomPluginConfig } from '../../protocol.ts'
import { PALETTE, toDarkRamp, DARK_CANVAS_LIGHTNESS } from '../palette.ts'
import {
  BG_PARAM_META,
  BG_STRENGTH_META,
  effectiveParam,
  panelParamKeys,
  paramRange,
  presetForTier,
  presetGroups,
  presetStillNote,
  showsLagoonInk,
  strengthFromCfg,
  tierFromCfg,
  type BgParamKey,
  type BgTier,
} from '../bg-params.ts'
import { scenePresetForTheme, type ScenePreset } from '../bg-scene.ts'

import { Button, Segmented, Switch, cx } from './primitives.tsx'

const PRESET_LABELS: Record<string, string> = {
  sharks: '鲨群', jellyfish: '水母', reef: '礁湖', night: '夜礁', turtle: '海龟', manta: '蝠鲼', dolphin: '海豚', seahorse: '海马', hammerhead: '双髻鲨', tang: '鱼群',
  koi: '锦鲤池', starlings: '椋鸟群', fireflies: '萤火虫', city: '城市夜景', servers: '机房',
  mesh: '流云', smoke: '烟岚', rays: '光线', dither: '网点', grain: '颗粒', warp: '流纹', swirl: '漩涡',
}

const WEATHER_OPTIONS = [
  { value: 'none', label: '无' },
  { value: 'snow', label: '飘雪' },
  { value: 'rain', label: '雨滴' },
  { value: 'sakura', label: '樱花' },
] as const

const TIER_OPTIONS = [
  { value: 'none', label: '关闭' },
  { value: 'ascii', label: '字符' },
  { value: 'shader', label: '光影' },
] as const

const INTERACTION_HINTS: Record<string, string> = {
  sharks: '开源场景：一缸鲨鱼与鱼群在页面边缘巡游。正文所在的阅读列会自动变淡，四周保持完整画面。',
  jellyfish: '开源场景：水母成群上浮，伞盖一开一合，触手随水飘动。',
  reef: '开源插画：整幅礁湖珊瑚与鱼群，随水流缓慢摆动。',
  night: '开源插画：夜色礁湖，发光的水母与鱼群在深蓝里游动。',
  turtle: '开源插画：一只巨大的海龟贴着礁石缓缓游过。',
  manta: '开源插画：蝠鲼从画面中央滑翔而过。',
  dolphin: '开源插画：海豚群在蓝色水层里穿行。',
  seahorse: '开源插画：海马停在摇曳的水草之间。',
  hammerhead: '开源插画：双髻鲨从远处游近，又慢慢离开。',
  tang: '开源插画：成群的刺尾鱼绕着珊瑚巡游。',
  koi: '开源夜色场景：深色池塘里锦鲤缓缓游动，适合深色主题。',
  starlings: '开源夜色场景：暮色天空中的椋鸟群不断变换队形，适合深色主题。',
  fireflies: '开源夜色场景：夜草地上的萤火虫明灭漂移，适合深色主题。',
  city: '开源夜色场景：城市天际线的窗光亮起又暗下，适合深色主题。',
  servers: '开源夜色场景：机柜指示灯有节奏地闪烁，适合深色主题。',
  mesh: '柔和的网格渐变缓慢流动，颜色跟随当前色板与墨色强度。',
  smoke: '一团烟雾在整页缓慢旋绕，边缘被正文区域压淡。',
  rays: '光线从页面中心缓缓放射，像清晨的窗光。',
  dither: '网点抖动纹理，像印刷品一样铺满整页；强度控制网点大小。',
  grain: '带颗粒的渐变，缓慢流动，强度控制颗粒与形变。',
  warp: '噪声扭曲的大理石纹，颜色随色板流动。',
  swirl: '颜色带状旋转，形成缓慢的漩涡。',
}

export interface AppearanceControlsProps {
  cfg: CustomPluginConfig
  dark: boolean
  onSet: (key: keyof CustomPluginConfig, value: string | boolean) => void
  onTier: (tier: BgTier) => void
  onPreset: (preset: BgFxPreset) => void
  onStrength: (strength: BgStrength) => void
  onFocus: (on: boolean) => void
  onLagoonInk: (on: boolean) => void
  onParam: (key: BgParamKey, value: number) => void
  onRestoreParams: () => void
  compact?: boolean
}

/** Colour, weather, glass and background-motion controls. */
export function AppearanceControls(props: AppearanceControlsProps): React.ReactElement {
  const { cfg, dark, onSet, onTier, onPreset, onStrength, onFocus, onLagoonInk, onParam, onRestoreParams, compact = false } = props
  const tier = tierFromCfg(cfg)
  const preset = presetForTier(tier, cfg.bgFxPreset)
  const strength = strengthFromCfg(cfg)
  const params = panelParamKeys(tier, preset)
  const groups = presetGroups(tier, dark)
  const stillNote = presetStillNote(tier, preset)
  const hint = tier === 'ascii' ? INTERACTION_HINTS[preset] : (tier === 'shader' ? INTERACTION_HINTS[preset] : undefined)
  const effectivePreset = tier === 'ascii' ? scenePresetForTheme(preset as ScenePreset, dark) : preset
  const hiddenByTheme = tier === 'ascii' && effectivePreset !== preset
  return React.createElement(React.Fragment, null,
    React.createElement('div', { className: 'vx-section-title' }, '背景颜色'),
    React.createElement('div', { className: 'vx-muted' }, compact
      ? '20 组低饱和色板，深浅色模式通用。'
      : '20 组低饱和色板，深浅色模式均可用；深色下自动使用同色系的深色变体（预览即实际效果）。'),
    React.createElement('div', { className: 'vx-swatches' },
      React.createElement('button', {
        type: 'button',
        className: cx('vx-swatch', cfg.bg === 'default' ? 'on' : ''),
        onClick: () => onSet('bg', 'default'),
        title: '无颜色（默认主题）',
      },
        React.createElement('span', { className: 'vx-swatch-box', style: { background: 'repeating-conic-gradient(#ccc 0 25%, #eee 0 50%) 0 0/10px 10px' } }),
        React.createElement('span', { className: 'vx-swatch-label' }, '无颜色'),
      ),
      PALETTE.map((entry) => {
        const preview = dark ? toDarkRamp(entry[1], DARK_CANVAS_LIGHTNESS) : entry[1]
        return React.createElement('button', {
          key: entry[0],
          type: 'button',
          className: cx('vx-swatch', cfg.bg === entry[0] ? 'on' : ''),
          onClick: () => onSet('bg', entry[0]),
          title: entry[0] + ' ' + entry[1],
        },
          React.createElement('span', { className: 'vx-swatch-box', style: { background: preview } }),
          React.createElement('span', { className: 'vx-swatch-label' }, entry[0]),
        )
      }),
    ),

    React.createElement('div', { className: 'vx-section-title' }, '天气特效'),
    React.createElement(Segmented, {
      value: cfg.weather ?? 'none',
      options: WEATHER_OPTIONS.map((item) => ({ value: item.value, label: item.label })),
      onChange: (value) => onSet('weather', value),
      ariaLabel: '天气特效',
    }),

    React.createElement('div', { className: 'vx-section-title' }, '玻璃效果'),
    React.createElement(Switch, {
      label: '启用玻璃',
      checked: cfg.glass === true,
      onChange: (value) => onSet('glass', value),
    }),
    cfg.glass === true
      ? React.createElement(Segmented, {
        value: cfg.glassMode === 'liquid' ? 'liquid' : 'frost',
        options: [{ value: 'frost', label: '毛玻璃' }, { value: 'liquid', label: '液态玻璃' }],
        onChange: (value) => onSet('glassMode', value),
        ariaLabel: '玻璃模式',
      })
      : null,
    React.createElement(Switch, {
      label: '全局浮层玻璃',
      checked: cfg.globalGlass === true,
      onChange: (value) => onSet('globalGlass', value),
      hint: '对弹窗、菜单等浮层应用玻璃质感；液态玻璃模式下浮层同样位移折射',
    }),

    React.createElement('div', { className: 'vx-section-title' }, '背景动效'),
    React.createElement('div', { className: 'vx-muted' }, '整页铺一层很淡的背景动效，垫在内容下面，不挡任何操作。'),
    React.createElement(Segmented, {
      value: tier,
      options: TIER_OPTIONS.map((item) => ({ value: item.value, label: item.label })),
      onChange: (value) => onTier(value as BgTier),
      ariaLabel: '背景动效档位',
    }),
    tier === 'none'
      ? React.createElement('div', { className: 'vx-muted' }, '背景动效已关闭，页面只用当前色板的底色。')
      : React.createElement(React.Fragment, null,
        groups.map((group) => React.createElement(React.Fragment, { key: group.id },
          React.createElement('div', { className: 'vx-preset-group-label' }, group.label),
          React.createElement('div', { className: 'vx-row wrap', role: 'group', 'aria-label': '背景动效预设 · ' + group.label },
            group.presets.map((id) => React.createElement('button', {
              key: id,
              type: 'button',
              className: cx('vx-button vx-button-sm', preset === id ? 'vx-button-secondary' : 'vx-button-ghost'),
              'aria-pressed': preset === id,
              onClick: () => onPreset(id),
            }, PRESET_LABELS[id] ?? id)),
          ),
        )),
        hiddenByTheme
          ? React.createElement('div', { className: 'vx-note' },
            '「' + (PRESET_LABELS[preset] ?? preset) + '」只在深色主题显示；浅色下临时使用「' + (PRESET_LABELS[effectivePreset] ?? effectivePreset) + '」。')
          : null,
        hint === undefined ? null : React.createElement('div', { className: 'vx-muted' }, hint),
        showsLagoonInk(tier, preset)
          ? React.createElement(Switch, {
            label: '单色印刷',
            checked: cfg.bgLagoonInk === true,
            onChange: onLagoonInk,
            disabled: dark,
            hint: dark
              ? '深色主题保留插画原色；切回浅色后按此处设置生效。'
              : '用当前底色与墨色做双色调，保留插画构图，但不再显示原作彩色。',
          })
          : null,
        React.createElement('div', { className: 'vx-row wrap', role: 'group', 'aria-label': '背景墨色强度' },
          React.createElement('span', { className: 'vx-param-label' }, '墨色强度'),
          BG_STRENGTH_META.map((item) => React.createElement('button', {
            key: item.value,
            type: 'button',
            className: cx('vx-button vx-button-sm', strength === item.value ? 'vx-button-secondary' : 'vx-button-ghost'),
            'aria-pressed': strength === item.value,
            onClick: () => onStrength(item.value),
          }, item.label)),
        ),
        stillNote === null ? null : React.createElement('div', { className: 'vx-note' }, stillNote),
        React.createElement('div', { className: 'vx-param-list' },
          params.map((key) => {
            const meta = BG_PARAM_META[key]
            const range = paramRange(tier, preset, key)
            const value = effectiveParam(cfg, tier, preset, key)
            return React.createElement('div', { className: 'vx-param-row', key },
              React.createElement('span', { className: 'vx-param-label' }, meta.label),
              React.createElement('input', {
                type: 'range',
                className: 'vx-range',
                min: range === null ? 0 : range.min,
                max: range === null ? 0 : range.max,
                step: meta.step,
                value,
                'aria-label': '背景' + meta.label,
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => onParam(key, Number(event.currentTarget.value)),
              }),
              React.createElement('span', { className: 'vx-param-val' }, value.toFixed(meta.decimals) + meta.unit),
            )
          }),
        ),
        React.createElement('div', { className: 'vx-row' },
          React.createElement(Button, { variant: 'ghost', size: 'sm', onClick: onRestoreParams, title: '只把参数恢复为「跟随预设」，不改变动效档位与预设。' }, '恢复默认参数'),
          React.createElement('span', { className: 'vx-muted' }, '仅重置参数'),
        ),
      ),
    React.createElement(Switch, {
      label: '避让正文',
      checked: cfg.bgFocus !== false,
      onChange: onFocus,
      hint: '打开时内容区域会更淡、四周更浓；关掉则整页均匀。',
    }),
  )
}
