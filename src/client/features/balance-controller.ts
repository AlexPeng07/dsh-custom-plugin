/**
 * Balance and usage-scan controller extracted from the client entry: the
 * account balance query with its transient-failure backoff, the usage-scan
 * route call and the retry timer teardown.
 * @module @alexpeng/dsh-custom-plugin/client/features/balance-controller
 */

import { apiBalanceGet, apiUsageScan } from '../api.ts'
import { dayKey } from '../../shared/usage.ts'
import { nextBalanceRetry } from '../ui/flow-model.ts'
import type { PluginStore, StoreActions, StoreState } from './runtime.ts'

export interface BalanceControllerDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
}

export interface BalanceController {
  refreshBalance(): Promise<void>
  refreshUsageScan(silent?: boolean): Promise<void>
  dispose(): void
}

export function createBalanceController(deps: BalanceControllerDeps): BalanceController {
  const { S, setS } = deps.store
  const { toast } = deps.actions

  // The host's outbound balance call shares the machine's network path with
  // TLS-intercepting proxies and security suites, so a failure is often
  // transient — retry on a short backoff before the pill settles on the last
  // error (the 60s poll in HeaderBalance keeps healing after that).
  let balanceRetryTimer: ReturnType<typeof setTimeout> | null = null
  let balanceRetries = 0
  async function refreshBalance(): Promise<void> {
    if (balanceRetryTimer !== null) { clearTimeout(balanceRetryTimer); balanceRetryTimer = null }
    try {
      const result = await apiBalanceGet()
      S.balance = result as unknown as Record<string, unknown>
      balanceRetries = 0
      // The route also carries the host's live usage ledger; fold today's row
      // in so the 「今日 N 次」 badge refreshes together with the figure.
      const usageToday = result.usageToday
      if (usageToday !== undefined && usageToday !== null && typeof usageToday === 'object') {
        S.usage = { ...S.usage }
        S.usage[dayKey()] = usageToday as StoreState['usage'][string]
        setS({ balance: S.balance, usage: S.usage, balanceUpdatedAt: Date.now() })
      } else {
        setS({ balance: S.balance, balanceUpdatedAt: Date.now() })
      }
    } catch (error) {
      S.balance = { ok: false, error: String((error as Error)?.message ?? error) }
      setS({ balance: S.balance })
    }
    const retry = nextBalanceRetry(S.balance as { ok?: boolean; accountPending?: boolean; accountError?: unknown }, balanceRetries)
    balanceRetries = retry.retries
    if (retry.delayMs !== null) {
      balanceRetryTimer = setTimeout(() => { balanceRetryTimer = null; void refreshBalance() }, retry.delayMs)
    }
  }
  async function refreshUsageScan(silent = false): Promise<void> {
    try {
      const result = await apiUsageScan()
      if (result.ok === true) {
        S.usage = { ...S.usage }
        const scanDay = result.day || dayKey()
        S.usage[scanDay] = result.usageToday as StoreState['usage'][string]
        setS({ usage: S.usage })
        if (!silent) toast(`已扫描 ${scanDay} 会话日志（${String(result.scannedSessions)} 个活跃会话）`, 'info')
      } else {
        toast(result.error ?? '扫描失败', 'error')
      }
    } catch (error) {
      toast('扫描失败: ' + String((error as Error)?.message ?? error), 'error')
    }
  }

  function dispose(): void {
    if (balanceRetryTimer !== null) {
      clearTimeout(balanceRetryTimer)
      balanceRetryTimer = null
    }
  }

  return { refreshBalance, refreshUsageScan, dispose }
}
