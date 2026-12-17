/**
 * Settings-page usage/balance panel view extracted from custom.tsx. Store
 * subscriptions, scanning state and host refreshes stay in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/balance-panel
 */

import * as React from 'react'
import { Badge, Button, Spinner } from '../ui/primitives.tsx'
import { accountBadgeState, accountNotices, readBalanceState } from './balance-model.ts'

export interface BalancePanelViewProps {
  balance: Record<string, unknown> | null
  balanceUpdatedAt: number | null
  scanning: boolean
  onRefreshBalance: () => void
  onScan: () => void
  usageHistory: React.ReactNode
  usageTable: React.ReactNode
}

export function BalancePanelView(props: BalancePanelViewProps): React.ReactElement {
  const { balance: b, balanceUpdatedAt, scanning } = props
  const state = readBalanceState(b)
  const info = state.info
  const sym = state.sym
  const links = state.links
  const badgeKind = accountBadgeState(b)
  const badge = badgeKind === 'pending'
    ? React.createElement(Badge, null, '账号余额加载中')
    : badgeKind === 'signed-out'
      ? React.createElement(Badge, null, '账号未登录')
      : badgeKind === 'error'
        ? React.createElement(Badge, { tone: 'danger' }, '余额读取失败')
        : null
  return React.createElement('div', { className: 'vx-col' },
    React.createElement('div', { className: 'vx-row wrap' },
      React.createElement(Button, { variant: 'secondary', size: 'sm', onClick: props.onRefreshBalance }, '刷新余额'),
      React.createElement(Button, { variant: 'ghost', size: 'sm', onClick: props.onScan, disabled: scanning },
        scanning ? React.createElement(Spinner, { label: '扫描中' }) : null, scanning ? ' 扫描中…' : '扫描今日日志'),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement('span', { className: 'vx-muted' }, balanceUpdatedAt === null
        ? '尚未读取账号余额'
        : `更新于 ${new Date(balanceUpdatedAt).toLocaleTimeString('zh-CN')}`),
      badge,
    ),
    React.createElement('div', { className: 'vx-section-title' }, '账号余额'),
    info !== null
      ? React.createElement(React.Fragment, null,
        React.createElement('div', { className: 'vx-balance-totals' }, `可用额度 ${sym}${info.total ?? '0.00'}`),
        React.createElement('div', { className: 'vx-muted' }, `赠送 ${sym}${info.granted ?? '0'} · 充值 ${sym}${info.toppedUp ?? '0'}`),
        React.createElement('div', { className: 'vx-muted' }, '余额来源：DSH 账号余额（与「设置 → 账号与余额」一致）'),
        state.empty ? React.createElement('div', { className: 'vx-muted' }, '余额不足，充值后即可继续使用。') : null,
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
      : b === null
        ? React.createElement('div', { className: 'vx-muted' }, '点「刷新余额」读取 DSH 账号余额。')
        : null,
    accountNotices(b, 'panel').map((notice) => React.createElement('div', {
      key: notice.text,
      className: notice.tone === 'error' ? 'vx-error' : 'vx-muted',
    }, notice.text)),
    React.createElement('div', { className: 'vx-section-title' }, '用量趋势与预算'),
    props.usageHistory,
    React.createElement('div', { className: 'vx-section-title' }, '今日模型明细'),
    props.usageTable,
  )
}
