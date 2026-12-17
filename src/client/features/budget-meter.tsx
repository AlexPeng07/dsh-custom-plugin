/**
 * Monthly budget line + ratio bar, shared by the header card and settings
 * usage history. Behaviour comes from `usage-model`'s pure helper.
 * @module @alexpeng/dsh-custom-plugin/client/features/budget-meter
 */

import * as React from 'react'
import { budgetMeterModel, type UsageMapLike } from './usage-model.ts'

export interface BudgetMeterViewProps {
  usage: UsageMapLike
  budget: number
  warning: number
}

export function BudgetMeterView(props: BudgetMeterViewProps): React.ReactElement {
  const { ratio, state, text } = React.useMemo(
    () => budgetMeterModel(props.usage, props.budget, props.warning),
    [props.usage, props.budget, props.warning],
  )
  return React.createElement(React.Fragment, null,
    React.createElement('div', { className: state === 'over' ? 'vx-error' : 'vx-muted' }, text),
    state === 'disabled' || state === 'unknown'
      ? null
      : React.createElement('div', {
        className: 'vx-budget-track',
        role: 'progressbar',
        'aria-label': '本月预算使用比例',
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'aria-valuenow': Math.min(100, Math.round(ratio)),
      }, React.createElement('div', { className: 'vx-budget-fill' + (state === 'over' || state === 'warning' ? ' over' : ''), style: { width: `${Math.min(100, Math.max(0, ratio))}%` } })),
  )
}
