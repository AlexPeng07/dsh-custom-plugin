/**
 * Today's per-model usage table view extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/usage-table
 */

import * as React from 'react'
import { dayKey } from '../../shared/usage.ts'
import { DEEPSEEK_PRICING_CHECKED_ON, DEEPSEEK_PRICING_NOTE, DEEPSEEK_PRICING_SOURCE_URL } from '../../shared/pricing.ts'
import { formatTokenCount } from '../ui/format.ts'
import { usageTableModel, type UsageMapLike } from './usage-model.ts'

export interface UsageTableViewProps {
  usage: UsageMapLike
  compact?: boolean
}

export function UsageTableView(props: UsageTableViewProps): React.ReactElement {
  const day = props.usage[dayKey()] ?? {}
  const models = Object.keys(day)
  if (models.length === 0) return React.createElement('div', { className: 'vx-muted' }, '今日暂无 token 用量记录')
  const { rows, allSplitsKnown, totalPeakTokens, totalOffPeakTokens, totalPeakCost, totalOffPeakCost } = usageTableModel(day)
  return React.createElement('div', null,
    React.createElement('table', { className: 'vx-table' },
      React.createElement('thead', null, React.createElement('tr', null,
        React.createElement('th', null, '模型'),
        React.createElement('th', { title: '未命中缓存的输入 tokens' }, '输入'),
        React.createElement('th', { title: '缓存命中输入 tokens' }, '缓存'),
        React.createElement('th', null, '输出'),
        React.createElement('th', null, '调用'),
        React.createElement('th', null, '费用 ¥'),
      )),
      React.createElement('tbody', null, rows.map(({ model, row, breakdown }) => {
        return React.createElement('tr', { key: model },
          React.createElement('td', { title: model }, model),
          React.createElement('td', null, formatTokenCount(row.in ?? 0)),
          React.createElement('td', null, formatTokenCount(row.cacheIn ?? 0)),
          React.createElement('td', null, formatTokenCount(row.out ?? 0)),
          React.createElement('td', null, row.calls ?? 0),
          React.createElement('td', { title: breakdown.exact ? `峰时 ¥${breakdown.peakCostCny.toFixed(6)} · 空闲 ¥${breakdown.offPeakCostCny.toFixed(6)}` : '旧用量缺少峰闲时拆分，请先扫描今日会话日志' }, breakdown.exact ? breakdown.totalCostCny.toFixed(4) : '—'),
        )
      })),
    ),
    props.compact === true
      ? null
      : React.createElement(React.Fragment, null,
        allSplitsKnown
          ? React.createElement('div', { className: 'vx-muted' }, `峰时 token ${formatTokenCount(totalPeakTokens)} · 空闲 token ${formatTokenCount(totalOffPeakTokens)} · 峰时费用 ¥${totalPeakCost.toFixed(4)} · 空闲费用 ¥${totalOffPeakCost.toFixed(4)}`)
          : React.createElement('div', { className: 'vx-muted' }, '部分旧用量缺少峰闲时拆分，费用暂不估算；请先扫描今日会话日志。'),
        React.createElement('div', { className: 'vx-muted' }, `${DEEPSEEK_PRICING_NOTE}（${DEEPSEEK_PRICING_CHECKED_ON} 核对）· `,
          React.createElement('a', { href: DEEPSEEK_PRICING_SOURCE_URL, target: '_blank', rel: 'noreferrer' }, 'DeepSeek 官方价目'),
          ' · 费用仅供参考',
        ),
      ),
  )
}
