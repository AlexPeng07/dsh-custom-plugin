/**
 * One-screen balance summary view extracted from custom.tsx: today's totals,
 * per-model table and monthly budget.
 * @module @alexpeng/dsh-custom-plugin/client/features/balance-summary
 */

import * as React from 'react'
import { dayKey } from '../../shared/usage.ts'
import { accountNotices, readBalanceState } from './balance-model.ts'
import { BudgetMeterView } from './budget-meter.tsx'
import { UsageTableView } from './usage-table.tsx'
import { formatTokenCount } from '../ui/format.ts'
import { summarizeDayUsage, type UsageMapLike } from './usage-model.ts'

export interface BalanceSummaryViewProps {
  usage: UsageMapLike
  balance: Record<string, unknown> | null
  monthlyBudgetCny: number
  budgetWarningPercent: number
}

export function BalanceSummaryView(props: BalanceSummaryViewProps): React.ReactElement {
  const usage = props.usage
  const day = usage[dayKey()] ?? {}
  const summary = summarizeDayUsage(day)
  const models = summary.models
  const state = readBalanceState(props.balance)
  const notices = accountNotices(props.balance, 'popover')
  const info = state.info
  const sym = state.sym
  const links = state.links
  return React.createElement('div', { className: 'vx-col' },
    info !== null
      ? React.createElement(React.Fragment, null,
        React.createElement('div', { className: 'vx-pop-group' }, '可用额度'),
        React.createElement('div', { className: 'vx-balance-totals' }, `${sym}${info.total ?? '0.00'}`),
        React.createElement('div', { className: 'vx-muted' }, `赠送 ${sym}${info.granted ?? '0'} · 充值 ${sym}${info.toppedUp ?? '0'} · 来源：DSH 账号`),
        state.empty
          ? React.createElement('div', { className: 'vx-muted' }, '余额不足，充值后即可继续使用。')
          : null,
        links !== undefined && (links.usageUrl !== undefined || links.topUpUrl !== undefined)
          ? React.createElement('div', { className: 'vx-row wrap' },
            links.usageUrl !== undefined
              ? React.createElement('a', { className: 'vx-link', href: links.usageUrl, target: '_blank', rel: 'noreferrer' }, '用量明细')
              : null,
            links.topUpUrl !== undefined
              ? React.createElement('a', { className: 'vx-link', href: links.topUpUrl, target: '_blank', rel: 'noreferrer' }, '充值')
              : null,
          )
          : null,
      )
      : null,
    notices.map((notice) => React.createElement('div', {
      key: notice.text,
      className: notice.tone === 'error' ? 'vx-error' : 'vx-muted',
    }, notice.text)),
    models.length === 0
      ? React.createElement('div', { className: 'vx-muted' }, '今日暂无 token 用量记录；会话产生用量后会自动累计，也可点「扫描日志」从本机会话补算。')
      : React.createElement(React.Fragment, null,
        React.createElement('div', { className: 'vx-pop-group' }, '今日用量'),
        React.createElement('div', { className: 'vx-balance-totals' }, `${formatTokenCount(summary.tokens)} token · ${summary.calls} 次调用 · 估算 ¥${summary.costCny.toFixed(4)}${summary.exact ? '' : '（不精确）'}`),
        summary.exact
          ? null
          : React.createElement('div', { className: 'vx-muted' }, '部分旧用量缺少峰闲时拆分，费用合计未计入；请先扫描今日会话日志。'),
        React.createElement(UsageTableView, { usage, compact: true }),
      ),
    React.createElement('div', { className: 'vx-pop-group' }, '本月预算'),
    React.createElement(BudgetMeterView, {
      usage,
      budget: Math.max(0, props.monthlyBudgetCny),
      warning: Math.max(1, Math.min(100, props.budgetWarningPercent)),
    }),
    React.createElement('div', { className: 'vx-muted vx-balance-hint' }, '用量来自本机会话记录，费用为按官方价目折算的估算值，非账号账单。'),
  )
}
