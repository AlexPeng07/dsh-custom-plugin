/**
 * Overlay-level balance card shell extracted from custom.tsx. The 60 s poll,
 * auto-scan and retry scheduling remain in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/balance-popover
 */

import * as React from 'react'
import { Popover } from '../ui/overlays.tsx'
import { Button, IconButton } from '../ui/primitives.tsx'
import { Icon } from '../ui/icons.tsx'

export interface BalancePopoverViewProps {
  open: boolean
  anchor: React.RefObject<HTMLElement | null>
  maxHeight: number
  scanning: boolean
  summary: React.ReactNode
  onClose: () => void
  onRefresh: () => void
  onScan: () => void
  onOpenUsage: () => void
}

export function BalancePopoverView(props: BalancePopoverViewProps): React.ReactElement {
  const { open, scanning } = props
  return React.createElement(Popover, {
    open,
    anchor: props.anchor,
    onClose: props.onClose,
    ariaLabel: '额度与用量',
    width: 380,
    maxHeight: props.maxHeight,
    align: 'end',
    className: 'vx-balance-pop',
  },
    React.createElement('div', { className: 'vx-pop-head' },
      React.createElement(Icon, { n: 'wallet', size: 13 }),
      React.createElement('span', null, '额度与用量'),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement(IconButton, {
        label: '关闭额度面板',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'x', size: 12 }),
        onClick: props.onClose,
      }),
    ),
    React.createElement('div', { className: 'vx-pop-body' }, props.summary),
    React.createElement('div', { className: 'vx-pop-foot' },
      React.createElement(Button, {
        variant: 'ghost',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'refresh', size: 12 }),
        onClick: props.onRefresh,
      }, '刷新'),
      React.createElement(Button, {
        variant: 'ghost',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'refresh', size: 12, cls: scanning ? 'vx-icon-spin' : '' }),
        onClick: props.onScan,
        disabled: scanning,
      }, scanning ? '扫描中…' : '扫描日志'),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement(Button, {
        variant: 'ghost',
        size: 'sm',
        onClick: props.onOpenUsage,
      }, '完整用量'),
    ),
  )
}
