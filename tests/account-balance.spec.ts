/**
 * Unit tests for the pure account-balance outcome mapping and the lazy
 * DeepSeek account adapter extracted from `host-service.ts` / `index.ts`.
 */
import { describe, expect, it, vi } from 'vitest'
import { balanceResultFromOutcome, readAccountBalance, type AccountBalanceOutcome, type DeepSeekAccountLike } from '../src/account-balance.ts'

const LINKS = { usageUrl: 'https://platform.deepseek.com/usage', topUpUrl: 'https://platform.deepseek.com/top_up' }
const USAGE = { '2026-12-19': { 'deepseek-v4-flash': { calls: 1 } } }

describe('balanceResultFromOutcome', () => {
  it('maps an absent account service to accountUnavailable', () => {
    expect(balanceResultFromOutcome(undefined, USAGE)).toEqual({
      ok: false,
      accountUnavailable: true,
      error: '当前环境没有 DSH 账号余额服务',
      usageToday: USAGE,
    })
  })

  it('maps signed-out, pending and failed outcomes with their flags and links', () => {
    expect(balanceResultFromOutcome({ status: 'signed-out', links: LINKS }, USAGE)).toEqual({
      ok: false, accountSignedOut: true, links: LINKS, error: 'DSH 账号未登录', usageToday: USAGE,
    })
    expect(balanceResultFromOutcome({ status: 'pending', links: LINKS }, USAGE)).toEqual({
      ok: false, accountPending: true, links: LINKS, error: '账号余额加载中，正在重试', usageToday: USAGE,
    })
    expect(balanceResultFromOutcome({ status: 'failed', links: LINKS }, USAGE)).toEqual({
      ok: false, accountError: '账号余额读取失败', links: LINKS, error: '账号余额读取失败', usageToday: USAGE,
    })
  })

  it('maps ready wallets and rejects an empty wallet set', () => {
    const ready: AccountBalanceOutcome = {
      status: 'ready',
      value: [{ currency: 'CNY', balance: '10.00' }],
      bonusWallets: [{ currency: 'CNY', balance: '2.50' }],
      links: LINKS,
    }
    expect(balanceResultFromOutcome(ready, USAGE)).toEqual({
      ok: true,
      source: 'account',
      balance: { currency: 'CNY', total: '12.50', granted: '2.50', toppedUp: '10.00' },
      links: LINKS,
      error: null,
      usageToday: USAGE,
    })
    expect(balanceResultFromOutcome({ status: 'ready', value: [], bonusWallets: [] }, USAGE)).toEqual({
      ok: false,
      accountError: '账号没有可用的余额信息',
      links: undefined,
      error: '账号没有可用的余额信息',
      usageToday: USAGE,
    })
  })
})

describe('readAccountBalance adapter', () => {
  const account = (overrides: Partial<DeepSeekAccountLike>): DeepSeekAccountLike => ({
    getState: async () => ({ status: 'credential-stored', links: LINKS }),
    getBalance: async () => ({ status: 'ready', value: [{ currency: 'CNY', balance: '1.00' }], bonusWallets: [] }),
    ...overrides,
  })

  it('returns undefined when the account service is absent or has no balance method', async () => {
    expect(await readAccountBalance(undefined, () => '1.0.0')).toBeUndefined()
    expect(await readAccountBalance({} as DeepSeekAccountLike, () => '1.0.0')).toBeUndefined()
  })

  it('short-circuits signed-out accounts and maps a getState failure', async () => {
    const getBalance = vi.fn()
    const signedOut = await readAccountBalance(account({
      getState: async () => ({ status: 'signed-out', links: LINKS }),
      getBalance,
    }), () => '1.0.0')
    expect(signedOut).toEqual({ status: 'signed-out', links: LINKS })
    expect(getBalance).not.toHaveBeenCalled()

    const failed = await readAccountBalance(account({
      getState: async () => { throw new Error('boom') },
    }), () => '1.0.0')
    expect(failed).toEqual({ status: 'failed' })
  })

  it('forwards the client descriptor and links on a ready balance', async () => {
    const getBalance = vi.fn(async () => ({ status: 'ready' as const, value: [{ currency: 'CNY', balance: '3.00' }], bonusWallets: [] }))
    const outcome = await readAccountBalance(account({ getBalance }), () => '2.3.4')
    expect(getBalance).toHaveBeenCalledWith({
      version: '2.3.4',
      locale: 'zh-CN',
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    })
    expect(outcome).toEqual({
      status: 'ready',
      value: [{ currency: 'CNY', balance: '3.00' }],
      bonusWallets: [],
      links: LINKS,
    })
  })

  it('retries one null wallet after 800ms and settles as pending when still null', async () => {
    const waits: number[] = []
    const getBalance = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ status: 'ready' as const, value: [{ currency: 'CNY', balance: '5.00' }], bonusWallets: [] })
    const ready = await readAccountBalance(account({ getBalance }), () => '1.0.0', async (ms) => { waits.push(ms) })
    expect(waits).toEqual([800])
    expect(getBalance).toHaveBeenCalledTimes(2)
    expect(ready).toMatchObject({ status: 'ready', links: LINKS })

    const pendingBalance = vi.fn(async () => null)
    const pending = await readAccountBalance(account({ getBalance: pendingBalance }), () => '1.0.0', async () => {})
    expect(pendingBalance).toHaveBeenCalledTimes(2)
    expect(pending).toEqual({ status: 'pending', links: LINKS })
  })
})
