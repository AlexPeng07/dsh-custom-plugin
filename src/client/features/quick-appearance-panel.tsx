/**
 * Header quick appearance panel extracted from custom.tsx.
 *
 * Presentational only: the store subscription, save bindings and host-settings
 * navigation stay in the custom.tsx wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/quick-appearance-panel
 */

import * as React from 'react'
import type { CustomPluginConfig } from '../../protocol.ts'
import { AppearanceControls, type AppearanceControlsProps } from '../ui/appearance-controls.tsx'
import { Icon } from '../ui/icons.tsx'
import { Popover } from '../ui/overlays.tsx'
import { Button, IconButton } from '../ui/primitives.tsx'

export type AppearanceBindings = Pick<AppearanceControlsProps,
  'onSet' | 'onTier' | 'onPreset' | 'onStrength' | 'onFocus' | 'onLagoonInk' | 'onParam' | 'onRestoreParams'>

export interface QuickAppearancePanelViewProps {
  open: boolean
  anchor: React.RefObject<HTMLElement | null>
  cfg: CustomPluginConfig
  dark: boolean
  bindings: AppearanceBindings
  onClose: () => void
  onOpenSettings: () => void
}

/**
 * A 380px anchored popover with the appearance controls only. Management lives
 * in the settings page; this surface opens under the button, closes on
 * Escape/outside press, and hands focus back to it.
 */
export function QuickAppearancePanelView(props: QuickAppearancePanelViewProps): React.ReactElement {
  return React.createElement(Popover, {
    open: props.open,
    anchor: props.anchor,
    onClose: props.onClose,
    ariaLabel: '个性化',
    width: 380,
    maxHeight: 620,
    align: 'end',
  },
    React.createElement('div', { className: 'vx-pop-head' },
      React.createElement(Icon, { n: 'sliders', size: 13 }),
      React.createElement('span', null, '个性化'),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement(IconButton, {
        label: '关闭个性化面板',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'x', size: 12 }),
        onClick: props.onClose,
      }),
    ),
    React.createElement('div', { className: 'vx-pop-body' },
      React.createElement(AppearanceControls, { cfg: props.cfg, dark: props.dark, compact: true, ...props.bindings }),
    ),
    React.createElement('div', { className: 'vx-pop-foot' },
      React.createElement(Button, {
        variant: 'ghost',
        size: 'sm',
        onClick: () => { props.onClose(); props.onOpenSettings() },
      }, '完整设置'),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement('span', { className: 'vx-muted' }, '外观即时生效'),
    ),
  )
}
