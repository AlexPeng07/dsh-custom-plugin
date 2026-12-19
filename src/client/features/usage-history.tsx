/**
 * Usage trend / budget view extracted from custom.tsx. CSV download and cfg
 * writes stay in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/usage-history
 */

import * as React from 'react'
import { usageCostBreakdown } from '../../shared/pricing.ts'
import { Segmented } from '../ui/primitives.tsx'
import { Icon } from '../ui/icons.tsx'
import { BudgetMeterView } from './budget-meter.tsx'
import { formatTokenCount } from '../ui/format.ts'
import { usageHistoryModel, type UsageMapLike } from './usage-model.ts'

export interface UsageHistoryViewProps {
  usage: UsageMapLike
  usageRange: 7 | 30 | 90
  monthlyBudgetCny: number
  budgetWarningPercent: number
  onRangeChange: (range: 7 | 30 | 90) => void
  onExportCsv: () => void
  onBudgetChange: (value: number) => void
  onWarningChange: (value: number) => void
  onSave: () => void
}

export function UsageHistoryView(props: UsageHistoryViewProps): React.ReactElement {
  const { usage, usageRange } = props
  // summarizeUsage walks every day/model row once per call; with the 90-day
  // range that is dozens of passes, and the budget inputs re-render this
  // component on every keystroke. The memo keys cover both inputs that
  // change the result; budget keystrokes change neither.
  const { summary, daily, maxTokens, byModel } = React.useMemo(
    () => usageHistoryModel(usage, usageRange),
    [usage, usageRange],
  )
  const budget = Math.max(0, props.monthlyBudgetCny)
  const warning = Math.max(1, Math.min(100, props.budgetWarningPercent))
  return React.createElement('div', { className: 'vx-col' },
    React.createElement('div', { className: 'vx-row wrap' },
      React.createElement(Segmented, {
        value: String(usageRange),
        options: [{ value: '7', label: '7 天' }, { value: '30', label: '30 天' }, { value: '90', label: '90 天' }],
        onChange: (value) => props.onRangeChange(Number(value) as 7 | 30 | 90),
        ariaLabel: '用量统计范围',
      }),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement('button', { className: 'vx-btn', onClick: props.onExportCsv }, React.createElement(Icon, { n: 'download', size: 12 }), ' CSV'),
    ),
    React.createElement('div', { className: 'vx-balance-lines' },
      React.createElement('div', null, `${formatTokenCount(summary.tokens)} token · ${summary.calls} 次调用 · ${summary.exact ? `¥${summary.costCny.toFixed(4)}` : '费用不精确'}`),
    ),
    React.createElement('div', { className: 'vx-col', style: { gap: 3 } }, daily.map((row) => React.createElement('div', { key: row.day, className: 'vx-row', title: `${row.day} · ${formatTokenCount(row.tokens)} token · ${row.calls} 次` },
      React.createElement('span', { className: 'vx-muted', style: { width: 46 } }, row.day.slice(5)),
      React.createElement('span', { className: 'vx-bar-track' },
        React.createElement('span', { className: 'vx-bar-fill', style: { width: `${Math.max(1, row.tokens / maxTokens * 100)}%` } }),
      ),
    ))),
    Object.keys(byModel).length > 0 ? React.createElement('table', { className: 'vx-table' },
      React.createElement('thead', null, React.createElement('tr', null, React.createElement('th', null, '模型'), React.createElement('th', null, 'Token'), React.createElement('th', null, '调用'), React.createElement('th', null, '费用 ¥'))),
      React.createElement('tbody', null, Object.entries(byModel).map(([model, row]) => { const cost = usageCostBreakdown(row, model); return React.createElement('tr', { key: model }, React.createElement('td', null, model), React.createElement('td', null, formatTokenCount(row.in + row.out + row.cacheIn + row.cacheW)), React.createElement('td', null, row.calls), React.createElement('td', null, cost.exact ? cost.totalCostCny.toFixed(4) : '—')) })),
    ) : null,
    React.createElement(BudgetMeterView, { usage, budget, warning }),
    React.createElement('div', { className: 'vx-row wrap' },
      React.createElement('label', { className: 'vx-muted' }, '月预算 ¥ ', React.createElement('input', {
        className: 'vx-input',
        style: { width: 100 },
        type: 'number',
        min: 0,
        step: 1,
        value: budget,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => props.onBudgetChange(Math.max(0, Number(e.target.value) || 0)),
        onBlur: props.onSave,
      })),
      React.createElement('label', { className: 'vx-muted' }, '预警 ', React.createElement('input', {
        className: 'vx-input',
        style: { width: 72 },
        type: 'number',
        min: 1,
        max: 100,
        value: warning,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => props.onWarningChange(Math.max(1, Math.min(100, Number(e.target.value) || 80))),
        onBlur: props.onSave,
      }), ' %'),
    ),
  )
}
