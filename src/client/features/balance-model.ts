/**
 * Pure balance-pill/account-status helpers extracted from custom.tsx so the
 * loading, signed-out, failure and retry copy stays unit-testable.
 * @module @alexpeng/dsh-custom-plugin/client/features/balance-model
 */

import type { UsageRow } from '../../protocol.ts'
import { DEEPSEEK_PRICING_CHECKED_ON } from '../../shared/pricing.ts'
import { summarizeHeaderUsage } from './usage-model.ts'

export interface BalanceWalletInfo {
  currency?: string
  total?: string
  granted?: string
  toppedUp?: string
}

export interface BalanceLinks {
  usageUrl?: string
  topUpUrl?: string
}

export interface BalanceAccountState {
  pending: boolean
  signedOut: boolean
  unavailable: boolean
  error: string | null
  balanceOk: boolean
  info: BalanceWalletInfo | null
  sym: string
  links: BalanceLinks | undefined
  empty: boolean
}

export function readBalanceState(b: Record<string, unknown> | null | undefined): BalanceAccountState {
  const balance = b ?? null
  const pending = (balance as { accountPending?: unknown } | null)?.accountPending === true
  const signedOut = (balance as { accountSignedOut?: unknown } | null)?.accountSignedOut === true
  const unavailable = (balance as { accountUnavailable?: unknown } | null)?.accountUnavailable === true
  const error = typeof (balance as { accountError?: unknown } | null)?.accountError === 'string'
    ? (balance as { accountError: string }).accountError
    : null
  const balanceOk = balance?.ok === true && balance.balance !== null && balance.balance !== undefined
  const info = balanceOk
    ? balance.balance as BalanceWalletInfo
    : null
  const sym = info === null ? '' : (info.currency ?? 'CNY') === 'CNY' ? '¥' : `${info.currency ?? ''} `
  const links = (balance as { links?: BalanceLinks } | null)?.links
  const empty = info !== null && Number(info.total ?? '0') <= 0
  return { pending, signedOut, unavailable, error, balanceOk, info, sym, links, empty }
}

export type AccountBadgeKind = 'pending' | 'signed-out' | 'error' | null

export function accountBadgeState(b: Record<string, unknown> | null | undefined): AccountBadgeKind {
  const state = readBalanceState(b)
  if (state.pending) return 'pending'
  if (state.signedOut) return 'signed-out'
  if (state.error !== null && state.error !== '') return 'error'
  return null
}

export interface AccountNotice {
  tone: 'muted' | 'error'
  text: string
}

/** Status lines under the wallet figures; copy differs between card and settings. */
export function accountNotices(b: Record<string, unknown> | null | undefined, variant: 'popover' | 'panel'): AccountNotice[] {
  const state = readBalanceState(b)
  const notices: AccountNotice[] = []
  if (state.pending) {
    notices.push({
      tone: 'muted',
      text: variant === 'popover'
        ? '账号余额加载中，稍后自动重试；当前显示本机费用估算。'
        : '账号余额加载中，稍后自动重试。',
    })
  }
  if (state.signedOut) {
    notices.push({
      tone: 'muted',
      text: variant === 'popover'
        ? 'DSH 账号未登录；请到 设置 → 账号与余额 登录，登录后自动显示官方余额。当前显示本机费用估算。'
        : 'DSH 账号未登录；请到「设置 → 账号与余额」登录，登录后这里会自动显示官方余额。',
    })
  }
  if (state.unavailable) {
    notices.push({
      tone: 'muted',
      text: variant === 'popover'
        ? '当前环境没有 DSH 账号余额服务；当前显示本机费用估算。'
        : '当前环境没有 DSH 账号余额服务。',
    })
  }
  if (state.error !== null && state.error !== '') {
    notices.push({
      tone: 'error',
      text: variant === 'popover'
        ? `账号余额读取失败：${state.error}`
        : `账号余额读取失败：${state.error}，请点「刷新余额」重试。`,
    })
  }
  return notices
}

export interface BalancePillModel {
  text: string
  title: string | undefined
  calls: number
}

export function balancePillModel(
  b: Record<string, unknown> | null,
  usageToday: Record<string, UsageRow>,
): BalancePillModel {
  const state = readBalanceState(b)
  const summary = summarizeHeaderUsage(usageToday)
  const estimate = summary.costCny
  const estimateExact = summary.exact
  const estimateTitle = `按本机 token 用量与官方价目表折算的估算值（${DEEPSEEK_PRICING_CHECKED_ON} 核对），非账号账单；登录 DSH 账号后显示官方余额${estimateExact ? '' : '；部分旧用量缺少峰闲时拆分，未计入费用合计，估算不精确'}`
  const bal = state.balanceOk ? state.info : null
  const balance = bal !== null
    ? ((bal.currency ?? 'CNY') === 'CNY' ? '¥' + (bal.total ?? '') : `${bal.total ?? ''} ${bal.currency ?? ''}`)
    : (state.pending || b === null ? '额度…' : `≈¥${estimate.toFixed(2)}${estimateExact ? '' : '（不精确）'}`)
  const title = bal !== null ? undefined
    : state.pending ? '账号余额加载中，稍后自动重试'
    : state.signedOut ? 'DSH 账号未登录；登录后显示官方余额，当前为本机费用估算'
    : state.unavailable ? '当前环境没有 DSH 账号余额服务，当前为本机费用估算'
    : state.error !== null ? `账号余额读取失败：${state.error}（当前为本机费用估算）`
    : b === null ? undefined
    : estimateTitle
  return { text: balance, title, calls: summary.calls }
}
