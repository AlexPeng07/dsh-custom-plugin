/**
 * Header balance pill view extracted from custom.tsx. The initial fetch and
 * 60 s refresh timer stay in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/balance-header
 */

import * as React from 'react'
import type { UsageRow } from '../../protocol.ts'
import { Icon } from '../ui/icons.tsx'
import { balancePillModel } from './balance-model.ts'

export interface HeaderBalanceViewProps {
  balance: Record<string, unknown> | null
  usageToday: Record<string, UsageRow>
  open: boolean
  onToggle: (anchor: HTMLElement) => void
}

export function HeaderBalanceView(props: HeaderBalanceViewProps): React.ReactElement {
  const { balance, usageToday, open } = props
  const pill = React.useMemo(() => balancePillModel(balance, usageToday), [balance, usageToday])
  return React.createElement('span', { className: 'vx-balance-wrap' },
    React.createElement('button', {
      type: 'button',
      className: 'vx-header-btn vx-balance-text' + (open ? ' vx-balance-open' : ''),
      'aria-expanded': open,
      'aria-haspopup': 'dialog',
      title: open ? '再次点击收起面板' : '点击打开面板',
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => { props.onToggle(event.currentTarget) },
    },
      React.createElement(Icon, { n: 'wallet', size: 13 }),
      React.createElement('span', { title: pill.title }, pill.text),
      pill.calls > 0 ? React.createElement('span', { className: 'vx-balance-today' }, `今日 ${pill.calls} 次`) : null,
    ),
  )
}
