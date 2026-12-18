/**
 * DSH account-balance mapping and service adapter (Settings → 账号与余额).
 * The wallet mapping and outcome envelope are pure; the reader wraps the
 * lazily-resolved host account service without depending on the account
 * bundle at build time.
 * @module @alexpeng/dsh-custom-plugin/account-balance
 */

import type { BalanceInfo } from './protocol.ts'

/** Minimal wallet face of the DSH account service (Settings → 账号与余额). */
export interface AccountWalletLike {
  readonly currency: string
  readonly balance: string
}

/** The account service's balance outcome, mirrored locally so the plugin does
 * not take a hard dependency on `@deepseek-ai/dsh-deepseek-account`. */
export type AccountBalanceLike =
  | { readonly status: 'ready'; readonly value: readonly AccountWalletLike[]; readonly bonusWallets: readonly AccountWalletLike[] }
  | { readonly status: 'failed' }

/** Platform links the account service exposes for the balance rows. */
export interface AccountLinksLike {
  readonly usageUrl: string
  readonly topUpUrl: string
}

/** Wrapper used by the host entry: `pending` means the account is signed in
 * but the wallet query has not settled (a startup grant race), so the caller
 * must retry instead of showing an error. */
export type AccountBalanceOutcome =
  | { readonly status: 'ready'; readonly value: readonly AccountWalletLike[]; readonly bonusWallets: readonly AccountWalletLike[]; readonly links?: AccountLinksLike }
  | { readonly status: 'failed'; readonly links?: AccountLinksLike }
  | { readonly status: 'signed-out'; readonly links?: AccountLinksLike }
  | { readonly status: 'pending'; readonly links?: AccountLinksLike }

/** Minimal face of the host's DeepSeek account service. Declared locally so
 * the plugin does not hard-depend on the account bundle; the service is
 * looked up lazily and may be absent on the web profile. */
export interface DeepSeekAccountLike {
  getState(): Promise<{ status: 'signed-out' | 'credential-stored'; links?: { usageUrl: string; topUpUrl: string } }>
  getBalance(client: { version: string; locale: string; timezoneOffsetSeconds: number }): Promise<AccountBalanceLike | null>
}

/**
 * Sum the account's normal (recharge) and bonus wallets into the balance shape
 * the header card renders. CNY wins when both currencies exist, matching the
 * balance endpoint's own preference; decimal strings are summed as numbers and
 * re-quantized to two decimals for display.
 */
export function balanceFromAccountWallets(normal: readonly AccountWalletLike[], bonus: readonly AccountWalletLike[]): BalanceInfo | null {
  const currencies = [...normal, ...bonus].map((wallet) => wallet.currency)
  const currency = currencies.includes('CNY') ? 'CNY' : currencies.includes('USD') ? 'USD' : ''
  if (currency === '') return null
  const sum = (wallets: readonly AccountWalletLike[]): number => wallets
    .filter((wallet) => wallet.currency === currency)
    .reduce((total, wallet) => total + (Number.isFinite(Number(wallet.balance)) ? Number(wallet.balance) : 0), 0)
  const toppedUp = sum(normal)
  const granted = sum(bonus)
  return {
    currency,
    total: (toppedUp + granted).toFixed(2),
    granted: granted.toFixed(2),
    toppedUp: toppedUp.toFixed(2),
  }
}

/** Result envelope of the balance query, shared by the host service and route. */
export interface AccountBalanceResult {
  ok: boolean
  balance?: BalanceInfo | null
  links?: AccountLinksLike
  usageToday?: unknown
  error?: string | null
  source?: 'account'
  accountError?: string | null
  accountSignedOut?: boolean
  accountPending?: boolean
  accountUnavailable?: boolean
}

/** Map one account outcome (or an absent service) to the browser envelope. */
export function balanceResultFromOutcome(account: AccountBalanceOutcome | undefined, usageToday: unknown): AccountBalanceResult {
  const unavailable = (): AccountBalanceResult =>
    ({ ok: false, accountUnavailable: true, error: '当前环境没有 DSH 账号余额服务', usageToday })
  if (account === undefined) return unavailable()
  if (account.status === 'signed-out') {
    return { ok: false, accountSignedOut: true, links: account.links, error: 'DSH 账号未登录', usageToday }
  }
  if (account.status === 'pending') {
    return { ok: false, accountPending: true, links: account.links, error: '账号余额加载中，正在重试', usageToday }
  }
  if (account.status === 'failed') {
    return { ok: false, accountError: '账号余额读取失败', links: account.links, error: '账号余额读取失败', usageToday }
  }
  const mapped = balanceFromAccountWallets(account.value, account.bonusWallets)
  if (mapped === null) {
    return { ok: false, accountError: '账号没有可用的余额信息', links: account.links, error: '账号没有可用的余额信息', usageToday }
  }
  return { ok: true, source: 'account', balance: mapped, links: account.links, error: null, usageToday }
}

/** Read the host account service once; null wallets get one short retry so a
 * startup grant race reports `pending` instead of a false signed-out state. */
export async function readAccountBalance(
  account: DeepSeekAccountLike | undefined,
  clientVersion: () => string,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<AccountBalanceOutcome | undefined> {
  if (account === undefined || typeof account.getBalance !== 'function') return undefined
  let links: { usageUrl: string; topUpUrl: string } | undefined
  try {
    if (typeof account.getState === 'function') {
      const state = await account.getState()
      links = state.links
      if (state.status === 'signed-out') return { status: 'signed-out', links }
    }
  } catch {
    return { status: 'failed' }
  }
  const client = {
    version: clientVersion(),
    locale: 'zh-CN',
    timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
  }
  let balance = await account.getBalance(client)
  if (balance === null) {
    await wait(800)
    balance = await account.getBalance(client)
  }
  return balance === null ? { status: 'pending', links } : { ...balance, links }
}
