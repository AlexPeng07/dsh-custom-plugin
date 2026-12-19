/**
 * Balance and usage UI wiring extracted from the client entry: header pill,
 * overlay summary card, settings usage history/table and the balance panel.
 * @module @alexpeng/dsh-custom-plugin/client/features/balance-wiring
 */

import * as React from 'react'
import type { UsageRow } from '../../protocol.ts'
import { dayKey } from '../../shared/usage.ts'
import { usageCsv } from '../../shared/productivity.ts'
import { downloadText } from '../ui/download.ts'
import { BalancePanelView } from './balance-panel.tsx'
import { BalancePopoverView } from './balance-popover.tsx'
import { BalanceSummaryView } from './balance-summary.tsx'
import { HeaderBalanceView } from './balance-header.tsx'
import { UsageHistoryView } from './usage-history.tsx'
import { UsageTableView } from './usage-table.tsx'
import type { BalanceController } from './balance-controller.ts'
import type { SessionScopedProps, ViewedSessionHook } from './slot-props.ts'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface BalanceWiringDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
  readonly balance: BalanceController
  readonly useViewedSession: ViewedSessionHook
  readonly openHostSettings: (sectionLabel?: string) => void
  readonly saveCfg: () => void
}

export interface BalanceWiring {
  HeaderBalance(props: SessionScopedProps): React.ReactElement
  BalancePopover(): React.ReactElement
  UsageHistory(): React.ReactElement
  BalancePanelContent(): React.ReactElement
}

export function createBalanceWiring(deps: BalanceWiringDeps): BalanceWiring {
  const { S, setS, shallowEqual, useSSelector } = deps.store
  const { toast } = deps.actions
  const balance = deps.balance
  const refreshBalance = balance.refreshBalance
  const refreshUsageScan = balance.refreshUsageScan
  const useViewedSession = deps.useViewedSession
  const openHostSettings = deps.openHostSettings
  const saveCfg = deps.saveCfg
  const balanceAnchorRef: { current: HTMLElement | null } = { current: null }

  function HeaderBalance(props: SessionScopedProps): React.ReactElement {
    useViewedSession(props)
    // Only the balance pill's own fields: a streaming turn writes turns/toasts
    // continuously and must not re-render this header or recompute the ledger.
    const { balance: b, usageRow, balanceOpen: open } = useSSelector(
      (state) => ({
        balance: state.balance,
        usageRow: state.usage[dayKey()] ?? null,
        balanceOpen: state.balanceOpen === true,
      }),
      shallowEqual,
    )
    // Initial fetch plus a refresh every minute while visible, so the balance
    // figure and the today-usage badge stay current without pressing 刷新.
    React.useEffect(() => {
      if (S.balance === null) void refreshBalance()
      const tick = (): void => {
        if (typeof document !== 'undefined' && document.hidden) return
        void refreshBalance()
      }
      const timer = setInterval(tick, 60_000)
      const onVisibility = (): void => {
        if (typeof document === 'undefined' || document.hidden) return
        void refreshBalance()
      }
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      return () => {
        clearInterval(timer)
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
      }
    }, [])
    const usageToday: Record<string, UsageRow> = usageRow ?? {}
    const togglePanel = (): void => setS({ balanceOpen: !open, panelOpen: false, promptOpen: false, foldersOpen: false })
    return React.createElement(HeaderBalanceView, {
      balance: b,
      usageToday,
      open,
      onToggle: (anchor: HTMLElement) => {
        balanceAnchorRef.current = anchor
        togglePanel()
      },
    })
  }

  /** Balance card at overlay level so it shares the prompt popover's surface
   *  material and stacking, instead of sitting under the chat content. */
  function BalancePopover(): React.ReactElement {
    const open = useSSelector((state) => state.balanceOpen === true)
    // Leave the composer visible: the old 600px cap reached over the input
    // dock at 1280×822. Cap against the viewport instead of a fixed number.
    const [maxHeight, setMaxHeight] = React.useState(500)
    const [scanning, setScanning] = React.useState(false)
    React.useEffect(() => {
      if (!open || typeof window === 'undefined') return
      const compute = (): void => setMaxHeight(Math.max(360, Math.min(600, window.innerHeight - 320)))
      compute()
      window.addEventListener('resize', compute)
      return () => { window.removeEventListener('resize', compute) }
    }, [open])
    const scan = async (): Promise<void> => {
      setScanning(true)
      try { await refreshUsageScan() } finally { setScanning(false) }
    }
    // The live ledger only sees events while this host runs, and a title
    // generation can land before its own request/context. The first time the
    // card is opened, replay today's logs when the ledger is empty or still
    // carries an unknown-model row, so the numbers are not silently partial.
    const autoScanned = React.useRef(false)
    React.useEffect(() => {
      if (!open || autoScanned.current) return
      autoScanned.current = true
      const today = Object.keys(S.usage[dayKey()] ?? {})
      if (today.length === 0 || today.includes('unknown')) void refreshUsageScan(true)
    }, [open])
    return React.createElement(BalancePopoverView, {
      open,
      anchor: balanceAnchorRef,
      maxHeight,
      scanning,
      summary: React.createElement(BalanceSummary, null),
      onClose: () => setS({ balanceOpen: false }),
      onRefresh: () => { void refreshBalance() },
      onScan: () => { void scan() },
      onOpenUsage: () => {
        setS({ balanceOpen: false, settingsSection: 'usage' })
        openHostSettings('用量与额度')
      },
    })
  }

  /** One-screen summary: today's totals, the per-model table and the monthly
   *  budget. Ranges, CSV, balance details and the API key stay in the settings
   *  hub, where the same card has room for them. */
  function BalanceSummary(): React.ReactElement {
    const { usage, balance: b, monthlyBudgetCny, budgetWarningPercent } = useSSelector(
      (state) => ({
        usage: state.usage,
        balance: state.balance,
        monthlyBudgetCny: Number(state.cfg.monthlyBudgetCny ?? 0),
        budgetWarningPercent: Number(state.cfg.budgetWarningPercent ?? 80),
      }),
      shallowEqual,
    )
    return React.createElement(BalanceSummaryView, {
      usage,
      balance: b,
      monthlyBudgetCny,
      budgetWarningPercent,
    })
  }

  function UsageTable(props: { compact?: boolean }): React.ReactElement {
    const usage = useSSelector((state) => state.usage)
    return React.createElement(UsageTableView, { usage, compact: props.compact })
  }

  function UsageHistory(): React.ReactElement {
    const { usage, usageRange, monthlyBudgetCny, budgetWarningPercent } = useSSelector(
      (state) => ({
        usage: state.usage,
        usageRange: state.usageRange,
        monthlyBudgetCny: Number(state.cfg.monthlyBudgetCny ?? 0),
        budgetWarningPercent: Number(state.cfg.budgetWarningPercent ?? 80),
      }),
      shallowEqual,
    )
    return React.createElement(UsageHistoryView, {
      usage,
      usageRange,
      monthlyBudgetCny,
      budgetWarningPercent,
      onRangeChange: (range) => setS({ usageRange: range }),
      onExportCsv: () => { try { downloadText(usageCsv(usage), `custom-usage-${dayKey()}.csv`, 'text/csv;charset=utf-8') } catch { toast('CSV 导出失败', 'error') } },
      onBudgetChange: (value) => setS({ cfg: { ...S.cfg, monthlyBudgetCny: value } }),
      onWarningChange: (value) => setS({ cfg: { ...S.cfg, budgetWarningPercent: value } }),
      onSave: saveCfg,
    })
  }

  function BalancePanelContent(): React.ReactElement {
    const { balance: b, balanceUpdatedAt } = useSSelector(
      (state) => ({ balance: state.balance, balanceUpdatedAt: state.balanceUpdatedAt }),
      shallowEqual,
    )
    const [scanning, setScanning] = React.useState(false)
    const scan = async (): Promise<void> => {
      setScanning(true)
      try { await refreshUsageScan() } finally { setScanning(false) }
    }
    return React.createElement(BalancePanelView, {
      balance: b,
      balanceUpdatedAt,
      scanning,
      onRefreshBalance: () => { void refreshBalance() },
      onScan: () => { void scan() },
      usageHistory: React.createElement(UsageHistory, null),
      usageTable: React.createElement(UsageTable, null),
    })
  }

  return { HeaderBalance, BalancePopover, UsageHistory, BalancePanelContent }
}
