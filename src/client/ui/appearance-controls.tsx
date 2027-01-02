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
  strengthFromCfg,
  tierFromCfg,
  type BgParamKey,
  type BgTier,
} from '../bg-params.ts'
import { scenePresetForTheme, type ScenePreset } from '../bg-scene.ts'

import { Button, Segmented, Switch, cx } from './primitives.tsx'

const PRESET_LABELS: Record<string, string> = {
  sharks: '鲨群', reef: '潮纹', night: '浮星', turtle: '涟漪', manta: '暗流', dolphin: '涌浪', seahorse: '水草', hammerhead: '点阵',
  koi: '游痕', starlings: '群飞', fireflies: '流萤', city: '夜城', servers: '机柜',
  mesh: '流云', smoke: '烟岚', dither: '网点', grain: '颗粒', warp: '流纹', neuro: '游丝',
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
  reef: '单色字符场景：四组缓慢漂移的水波干涉，形成若隐若现的浅滩光纹。',
  night: '单色字符场景：稀疏星点缓慢上浮，明暗柔和变化，像夜里的微光。',
  turtle: '单色字符场景：几圈同心涟漪从水面缓缓扩散、淡出。',
  manta: '单色字符场景：细小的流线顺着无散水流缓慢滑行，留下渐淡的尾迹。',
  dolphin: '单色字符场景：数条起伏的涌浪等高线横向缓缓推进。',
  seahorse: '单色字符场景：几束竖直水草从底部向上轻轻摇摆。',
  hammerhead: '单色字符场景：规则点阵随呼吸般的行波缓慢明暗变化。',
  koi: '单色字符场景：深色池塘里几尾锦鲤沿轨道缓缓游弋，留下渐淡的水痕，适合深色主题。',
  starlings: '单色字符场景：暮色里的小群飞鸟随队形缓缓聚散，适合深色主题。',
  fireflies: '单色字符场景：夜色草地上的微光缓缓游走、明灭，适合深色主题。',
  city: '单色字符场景：安静的城市天际线与缓慢明暗的窗光，适合深色主题。',
  servers: '单色字符场景：机柜轮廓与依次呼吸的指示灯，适合深色主题。',
  mesh: '单色墨晕在底色上缓慢流动，颜色跟随当前色板与墨色强度。',
  smoke: '一团烟雾在整页缓慢旋绕，边缘被正文区域压淡。',
  dither: '网点抖动纹理，像印刷品一样铺满整页；强度控制网点大小。',
  grain: '带颗粒的渐变，缓慢流动，强度控制颗粒与形变。',
  warp: '噪声扭曲的大理石纹，颜色随色板流动。',
  neuro: '发光的游丝在暗处交织成网状，交叉点最亮。',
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
      ? '20 组低饱和色板，色块左浅右深。'
      : '20 组低饱和色板；色块左半为浅色模式、右半为暗色模式，选中后即时生效。'),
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
        // A dark-mode-only swatch turned all 20 families into the same near
        // black. Show both halves instead: the authored light colour and the
        // dark ramp the page will actually paint.
        const preview = dark
          ? `linear-gradient(90deg, ${entry[1]} 0 50%, ${toDarkRamp(entry[1], DARK_CANVAS_LIGHTNESS)} 50% 100%)`
          : entry[1]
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
    React.createElement('div', { className: 'vx-muted', style: { marginTop: 2 } }, '色块左浅右深，右半为暗色模式的实际颜色。'),

    React.createElement('div', { className: 'vx-section-title' }, '天气特效'),
    React.createElement(Segmented, {
      value: cfg.weather ?? 'none',
      options: WEATHER_OPTIONS.map((item) => ({ value: item.value, label: item.label })),
      onChange: (value) => onSet('weather', value),
      ariaLabel: '天气特效',
    }),

    React.createElement('div', { className: 'vx-section-title' }, '高级材质'),
    React.createElement(Switch, {
      label: '启用高级材质',
      checked: cfg.glass === true,
      onChange: (value) => onSet('glass', value),
    }),
    cfg.glass === true
      ? React.createElement(Segmented, {
        value: cfg.glassMode === 'liquid' ? 'liquid' : 'frost',
        options: [{ value: 'frost', label: '雾面' }, { value: 'liquid', label: '液态' }],
        onChange: (value) => onSet('glassMode', value),
        ariaLabel: '高级材质模式',
      })
      : null,
    cfg.glass === true && cfg.bgFx === 'none'
      ? React.createElement('div', { className: 'vx-muted' }, '未开启背景动效时，高级材质下方会自动铺一层很淡的静态柔光，开关前后的差异才看得出来。')
      : null,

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
