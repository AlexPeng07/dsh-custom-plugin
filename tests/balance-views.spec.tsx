// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UsageRow } from '../src/protocol.ts'
import { dayKey } from '../src/shared/usage.ts'
import { accountBadgeState, accountNotices, balancePillModel, readBalanceState } from '../src/client/features/balance-model.ts'
import { HeaderBalanceView } from '../src/client/features/balance-header.tsx'
import { BalancePanelView } from '../src/client/features/balance-panel.tsx'
import { BalancePopoverView } from '../src/client/features/balance-popover.tsx'
import { BalanceSummaryView } from '../src/client/features/balance-summary.tsx'
import { UsageHistoryView } from '../src/client/features/usage-history.tsx'
import { UsageTableView } from '../src/client/features/usage-table.tsx'
import { budgetMeterModel, summarizeDayUsage, summarizeHeaderUsage, usageHistoryModel, usageTableModel } from '../src/client/features/usage-model.ts'

interface View {
  container: HTMLDivElement
  root: Root
  rerender: (next: React.ReactElement) => void
}

function mount(element: React.ReactElement): View {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  return {
    container,
    root,
    rerender: (next: React.ReactElement) => { act(() => { root.render(next) }) },
  }
}

function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function buttonByText(root: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((item) => (item.textContent ?? '').trim().includes(text))
  if (button === undefined) throw new Error(`button not found: ${text}`)
  return button
}

function radioByText(root: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find((item) => (item.textContent ?? '').trim().includes(text))
  if (button === undefined) throw new Error(`radio not found: ${text}`)
  return button
}

let roots: Root[] = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  for (const root of roots) act(() => { root.unmount() })
  roots = []
  document.body.innerHTML = ''
})

function track(view: View): View {
  roots.push(view.root)
  return view
}

function exactRow(extra: Partial<UsageRow> = {}): UsageRow {
  return {
    in: 1_000_000,
    out: 0,
    cacheIn: 0,
    cacheW: 0,
    reason: 0,
    calls: 2,
    peakIn: 0,
    peakCacheIn: 0,
    peakCacheW: 0,
    peakOut: 0,
    peakSplitKnown: true,
    ...extra,
  }
}

function legacyRow(extra: Partial<UsageRow> = {}): UsageRow {
  return {
    in: 1_000_000,
    out: 0,
    cacheIn: 0,
    cacheW: 0,
    reason: 0,
    calls: 1,
    ...extra,
  }
}

function usageFor(row: UsageRow, model = 'deepseek-flash'): Record<string, Record<string, UsageRow>> {
  return { [dayKey()]: { [model]: row } }
}

const walletBalance = {
  ok: true,
  balance: { currency: 'CNY', total: '12.34', granted: '5', toppedUp: '7.34' },
  links: { usageUrl: 'https://example.test/usage', topUpUrl: 'https://example.test/topup' },
}

describe('usage model', () => {
  it('summarizes exact and inexact day usage', () => {
    const exact = summarizeDayUsage({ 'deepseek-flash': exactRow() })
    expect(exact).toEqual({ models: ['deepseek-flash'], calls: 2, tokens: 1_000_000, costCny: 1, exact: true })
    const legacy = summarizeDayUsage({ 'deepseek-flash': legacyRow() })
    expect(legacy).toEqual({ models: ['deepseek-flash'], calls: 1, tokens: 1_000_000, costCny: 0, exact: false })
    expect(summarizeHeaderUsage({ 'deepseek-flash': exactRow() })).toEqual({ calls: 2, costCny: 1, exact: true })
    expect(summarizeHeaderUsage({ 'deepseek-flash': legacyRow() })).toEqual({ calls: 1, costCny: 0, exact: false })
  })

  it('builds the usage table with peak/off-peak split totals', () => {
    const model = usageTableModel({
      'deepseek-flash': exactRow({ peakIn: 1_000_000, calls: 1 }),
    })
    expect(model.allSplitsKnown).toBe(true)
    expect(model.totalPeakTokens).toBe(1_000_000)
    expect(model.totalOffPeakTokens).toBe(0)
    expect(model.totalPeakCost).toBeCloseTo(2, 10)
    expect(model.totalOffPeakCost).toBeCloseTo(0, 10)
    expect(model.rows[0].breakdown.totalCostCny).toBeCloseTo(2, 10)
    expect(usageTableModel({ 'deepseek-flash': legacyRow() }).allSplitsKnown).toBe(false)
  })

  it('aggregates history across days and models and reports budget state', () => {
    const yesterday = dayKey(Date.now() - 86_400_000)
    const usage = {
      [dayKey()]: { 'deepseek-flash': exactRow() },
      [yesterday]: { 'deepseek-flash': exactRow({ calls: 1 }) },
    }
    const history = usageHistoryModel(usage, 7)
    expect(history.daily).toHaveLength(7)
    expect(history.summary.tokens).toBe(2_000_000)
    expect(history.summary.calls).toBe(3)
    expect(history.byModel['deepseek-flash'].calls).toBe(3)
    expect(history.byModel['deepseek-flash'].in).toBe(2_000_000)
    expect(history.maxTokens).toBe(1_000_000)
    expect(budgetMeterModel(usage, 0, 80)).toMatchObject({ state: 'disabled', text: '预算提醒已关闭' })
    expect(budgetMeterModel(usage, 10, 80)).toMatchObject({ state: 'ok', ratio: 20, text: '本月预算使用 20%' })
    expect(budgetMeterModel(usage, 1, 80)).toMatchObject({ state: 'over' })
    expect(budgetMeterModel({ [dayKey()]: { 'deepseek-flash': legacyRow() } }, 10, 80)).toMatchObject({ state: 'unknown', text: '历史峰闲数据不完整，无法判断预算' })
  })
})

describe('balance model', () => {
  it('normalizes wallet info, links and empty balances', () => {
    const rich = readBalanceState(walletBalance)
    expect(rich).toMatchObject({ pending: false, signedOut: false, error: null, balanceOk: true, sym: '¥', empty: false })
    expect(rich.info).toEqual(walletBalance.balance)
    expect(rich.links).toEqual(walletBalance.links)
    expect(readBalanceState({ ok: true, balance: { currency: 'CNY', total: '0' } })).toMatchObject({ empty: true })
    expect(readBalanceState({ ok: true, balance: { currency: 'USD', total: '2' } })).toMatchObject({ sym: 'USD ', empty: false })
  })

  it('maps account status flags, badges and retry notices', () => {
    expect(readBalanceState({ ok: false, accountPending: true, accountSignedOut: true })).toMatchObject({ pending: true, signedOut: true })
    expect(accountBadgeState({ ok: false, accountPending: true })).toBe('pending')
    expect(accountBadgeState({ ok: false, accountSignedOut: true })).toBe('signed-out')
    expect(accountBadgeState({ ok: false, accountSignedOut: true, accountError: 'boom' })).toBe('signed-out')
    expect(accountBadgeState({ ok: false, accountError: 'boom' })).toBe('error')
    expect(accountBadgeState({ ok: false, accountError: '' })).toBeNull()

    expect(accountNotices({ ok: false, accountPending: true }, 'popover')).toEqual([
      { tone: 'muted', text: '账号余额加载中，稍后自动重试；当前显示本机费用估算。' },
    ])
    expect(accountNotices({ ok: false, accountPending: true }, 'panel')).toEqual([
      { tone: 'muted', text: '账号余额加载中，稍后自动重试。' },
    ])
    expect(accountNotices({ ok: false, accountSignedOut: true, accountUnavailable: true }, 'popover')).toEqual([
      { tone: 'muted', text: 'DSH 账号未登录；请到 设置 → 账号与余额 登录，登录后自动显示官方余额。当前显示本机费用估算。' },
      { tone: 'muted', text: '当前环境没有 DSH 账号余额服务；当前显示本机费用估算。' },
    ])
    expect(accountNotices({ ok: false, accountError: 'boom' }, 'popover')).toEqual([
      { tone: 'error', text: '账号余额读取失败：boom' },
    ])
    expect(accountNotices({ ok: false, accountError: 'boom' }, 'panel')).toEqual([
      { tone: 'error', text: '账号余额读取失败：boom，请点「刷新余额」重试。' },
    ])
  })

  it('builds the header pill text and retry titles', () => {
    const today = { 'deepseek-flash': exactRow() }
    expect(balancePillModel(null, {})).toEqual({ text: '额度…', title: undefined, calls: 0 })
    expect(balancePillModel({ ok: false, accountPending: true }, today)).toMatchObject({
      text: '额度…',
      title: '账号余额加载中，稍后自动重试',
    })
    expect(balancePillModel({ ok: false, accountSignedOut: true }, today)).toMatchObject({
      text: '≈¥1.00',
      title: 'DSH 账号未登录；登录后显示官方余额，当前为本机费用估算',
    })
    expect(balancePillModel({ ok: false, accountUnavailable: true }, today)).toMatchObject({
      title: '当前环境没有 DSH 账号余额服务，当前为本机费用估算',
    })
    expect(balancePillModel({ ok: false, accountError: 'fetch failed' }, today)).toMatchObject({
      text: '≈¥1.00',
      title: '账号余额读取失败：fetch failed（当前为本机费用估算）',
    })
    expect(balancePillModel({ ok: false }, today)).toMatchObject({ title: expect.stringContaining('按本机 token 用量与官方价目表折算的估算值') })
    const inexact = balancePillModel({ ok: false }, { 'deepseek-flash': legacyRow() })
    expect(inexact.text).toBe('≈¥0.00（不精确）')
    expect(inexact.title).toContain('部分旧用量缺少峰闲时拆分，未计入费用合计，估算不精确')
    expect(balancePillModel(walletBalance, today)).toEqual({ text: '¥12.34', title: undefined, calls: 2 })
    expect(balancePillModel({ ok: true, balance: { currency: 'USD', total: '2' } }, {})).toMatchObject({ text: '2 USD' })
  })
})

describe('HeaderBalanceView', () => {
  it('renders loading, official, estimate and retry states and toggles', () => {
    const onToggle = vi.fn()
    const props = {
      balance: null as Record<string, unknown> | null,
      usageToday: {} as Record<string, UsageRow>,
      open: false,
      onToggle,
    }
    const view = track(mount(React.createElement(HeaderBalanceView, props)))
    const button = view.container.querySelector<HTMLButtonElement>('button')!
    expect(button.textContent).toContain('额度…')
    expect(button.children[1].getAttribute('title')).toBeNull()
    expect(view.container.querySelector('.vx-balance-today')).toBeNull()
    act(() => { button.click() })
    expect(onToggle).toHaveBeenCalledWith(button)

    view.rerender(React.createElement(HeaderBalanceView, {
      ...props,
      balance: walletBalance,
      usageToday: { 'deepseek-flash': exactRow() },
    }))
    expect(view.container.textContent).toContain('¥12.34')
    expect(view.container.querySelector('.vx-balance-today')?.textContent).toBe('今日 2 次')
    expect(view.container.querySelector('button')!.title).toBe('点击打开面板')

    view.rerender(React.createElement(HeaderBalanceView, {
      ...props,
      open: true,
      balance: { ok: false, accountPending: true },
      usageToday: { 'deepseek-flash': exactRow() },
    }))
    expect(view.container.querySelector('button')!.className).toContain('vx-balance-open')
    expect(view.container.querySelector('button')!.title).toBe('再次点击收起面板')
    expect(view.container.textContent).toContain('额度…')
    expect(view.container.querySelectorAll('button > *')[1].getAttribute('title')).toBe('账号余额加载中，稍后自动重试')

    view.rerender(React.createElement(HeaderBalanceView, {
      ...props,
      balance: { ok: false, accountError: 'fetch failed' },
      usageToday: { 'deepseek-flash': legacyRow() },
    }))
    expect(view.container.textContent).toContain('≈¥0.00（不精确）')
    expect(view.container.querySelectorAll('button > *')[1].getAttribute('title')).toBe('账号余额读取失败：fetch failed（当前为本机费用估算）')
  })
})

describe('BalanceSummaryView', () => {
  it('renders official wallet, exact usage, table and budget', () => {
    const view = track(mount(React.createElement(BalanceSummaryView, {
      usage: usageFor(exactRow()),
      balance: walletBalance,
      monthlyBudgetCny: 10,
      budgetWarningPercent: 80,
    })))
    expect(view.container.textContent).toContain('可用额度')
    expect(view.container.querySelector('.vx-balance-totals')?.textContent).toBe('¥12.34')
    expect(view.container.textContent).toContain('赠送 ¥5 · 充值 ¥7.34 · 来源：DSH 账号')
    const links = Array.from(view.container.querySelectorAll<HTMLAnchorElement>('a.vx-link'))
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['用量明细', 'https://example.test/usage'],
      ['充值', 'https://example.test/topup'],
    ])
    expect(view.container.textContent).toContain('1,000,000 token · 2 次调用 · 估算 ¥1.0000')
    expect(view.container.textContent).not.toContain('（不精确）')
    const rows = view.container.querySelectorAll('.vx-table tbody tr')
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain('deepseek-flash')
    expect(rows[0].textContent).toContain('1.0000')
    expect(view.container.textContent).not.toContain('DeepSeek 官方价目')
    expect(view.container.textContent).toContain('本月预算使用 10%')
    expect(view.container.querySelector('.vx-budget-track')?.getAttribute('aria-valuenow')).toBe('10')
    expect(view.container.textContent).toContain('用量来自本机会话记录')
  })

  it('shows inexact usage, loading/failure/signed-out notices and empty states', () => {
    const view = track(mount(React.createElement(BalanceSummaryView, {
      usage: usageFor(legacyRow()),
      balance: { ok: false, accountPending: true },
      monthlyBudgetCny: 0,
      budgetWarningPercent: 80,
    })))
    expect(view.container.textContent).toContain('估算 ¥0.0000（不精确）')
    expect(view.container.textContent).toContain('部分旧用量缺少峰闲时拆分，费用合计未计入；请先扫描今日会话日志。')
    expect(view.container.textContent).toContain('账号余额加载中，稍后自动重试；当前显示本机费用估算。')
    expect(view.container.textContent).not.toContain('可用额度')
    expect(view.container.querySelector('.vx-table tbody tr td:last-child')?.textContent).toBe('—')
    expect(view.container.textContent).toContain('预算提醒已关闭')

    view.rerender(React.createElement(BalanceSummaryView, {
      usage: usageFor(legacyRow()),
      balance: { ok: false, accountError: 'boom' },
      monthlyBudgetCny: 10,
      budgetWarningPercent: 80,
    }))
    expect(view.container.querySelector('.vx-error')?.textContent).toBe('账号余额读取失败：boom')
    expect(view.container.textContent).toContain('历史峰闲数据不完整，无法判断预算')

    view.rerender(React.createElement(BalanceSummaryView, {
      usage: {},
      balance: { ok: true, balance: { currency: 'CNY', total: '0', granted: '0', toppedUp: '0' } },
      monthlyBudgetCny: 10,
      budgetWarningPercent: 80,
    }))
    expect(view.container.textContent).toContain('余额不足，充值后即可继续使用。')
    expect(view.container.textContent).toContain('今日暂无 token 用量记录；会话产生用量后会自动累计，也可点「扫描日志」从本机会话补算。')
  })
})

describe('UsageTableView', () => {
  it('renders exact rows, peak/off-peak totals and pricing footer', () => {
    const view = track(mount(React.createElement(UsageTableView, { usage: usageFor(exactRow()) })))
    const cells = Array.from(view.container.querySelectorAll('.vx-table tbody td')).map((cell) => cell.textContent)
    expect(cells).toEqual(['deepseek-flash', '1,000,000', '0', '0', '2', '1.0000'])
    expect(view.container.textContent).toContain('峰时 token 0 · 空闲 token 1,000,000 · 峰时费用 ¥0.0000 · 空闲费用 ¥1.0000')
    expect(view.container.textContent).toContain('DeepSeek 官方价目')
  })

  it('flags legacy rows, hides the footer when compact and shows the empty state', () => {
    const view = track(mount(React.createElement(UsageTableView, { usage: usageFor(legacyRow()) })))
    expect(view.container.querySelector('.vx-table tbody tr td:last-child')?.textContent).toBe('—')
    expect(view.container.querySelector('.vx-table tbody tr td:last-child')?.getAttribute('title')).toBe('旧用量缺少峰闲时拆分，请先扫描今日会话日志')
    expect(view.container.textContent).toContain('部分旧用量缺少峰闲时拆分，费用暂不估算；请先扫描今日会话日志。')

    view.rerender(React.createElement(UsageTableView, { usage: usageFor(legacyRow()), compact: true }))
    expect(view.container.textContent).not.toContain('DeepSeek 官方价目')
    expect(view.container.textContent).not.toContain('部分旧用量缺少峰闲时拆分，费用暂不估算')

    view.rerender(React.createElement(UsageTableView, { usage: {} }))
    expect(view.container.textContent).toBe('今日暂无 token 用量记录')
  })
})

describe('UsageHistoryView', () => {
  const base = {
    usage: usageFor(exactRow()),
    usageRange: 7 as const,
    monthlyBudgetCny: 10,
    budgetWarningPercent: 80,
    onRangeChange: vi.fn(),
    onExportCsv: vi.fn(),
    onBudgetChange: vi.fn(),
    onWarningChange: vi.fn(),
    onSave: vi.fn(),
  }

  it('renders summary, daily bars, model table and budget meter', () => {
    const view = track(mount(React.createElement(UsageHistoryView, base)))
    expect(view.container.textContent).toContain('1,000,000 token · 2 次调用 · ¥1.0000')
    expect(view.container.querySelectorAll('.vx-bar-track')).toHaveLength(7)
    expect(view.container.querySelector('.vx-table tbody tr')?.textContent).toContain('deepseek-flash')
    expect(view.container.textContent).toContain('本月预算使用 10%')
    expect(view.container.querySelector('.vx-budget-fill')).not.toBeNull()
  })

  it('wires range, CSV, budget and warning inputs', () => {
    const props = { ...base }
    const view = track(mount(React.createElement(UsageHistoryView, props)))
    act(() => { radioByText(view.container, '30 天').click() })
    expect(props.onRangeChange).toHaveBeenCalledWith(30)
    act(() => { buttonByText(view.container, 'CSV').click() })
    expect(props.onExportCsv).toHaveBeenCalledTimes(1)

    const inputs = view.container.querySelectorAll<HTMLInputElement>('input[type="number"]')
    expect(inputs).toHaveLength(2)
    act(() => { typeInto(inputs[0], '25') })
    expect(props.onBudgetChange).toHaveBeenCalledWith(25)
    act(() => { typeInto(inputs[0], '-5') })
    expect(props.onBudgetChange).toHaveBeenLastCalledWith(0)
    act(() => { typeInto(inputs[1], '150') })
    expect(props.onWarningChange).toHaveBeenLastCalledWith(100)
    act(() => { typeInto(inputs[1], '0') })
    expect(props.onWarningChange).toHaveBeenLastCalledWith(80)
    act(() => { inputs[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
    expect(props.onSave).toHaveBeenCalledTimes(1)
  })

  it('reports inexact history and unknown budget', () => {
    const view = track(mount(React.createElement(UsageHistoryView, {
      ...base,
      usage: usageFor(legacyRow()),
    })))
    expect(view.container.textContent).toContain('费用不精确')
    expect(view.container.textContent).toContain('历史峰闲数据不完整，无法判断预算')
    expect(view.container.querySelector('.vx-table tbody tr td:last-child')?.textContent).toBe('—')
  })
})

describe('BalancePopoverView', () => {
  it('renders the shell, summary and footer actions', () => {
    const props = {
      open: true,
      anchor: { current: null },
      maxHeight: 480,
      scanning: false,
      summary: React.createElement('div', { className: 'summary-test' }, '摘要'),
      onClose: vi.fn(),
      onRefresh: vi.fn(),
      onScan: vi.fn(),
      onOpenUsage: vi.fn(),
    }
    const view = track(mount(React.createElement(BalancePopoverView, props)))
    expect(view.container.querySelector('.vx-balance-pop .vx-pop-head')?.textContent).toContain('额度与用量')
    expect(view.container.querySelector('.summary-test')?.textContent).toBe('摘要')
    act(() => { buttonByText(view.container, '刷新').click() })
    expect(props.onRefresh).toHaveBeenCalledTimes(1)
    act(() => { buttonByText(view.container, '扫描日志').click() })
    expect(props.onScan).toHaveBeenCalledTimes(1)
    act(() => { buttonByText(view.container, '完整用量').click() })
    expect(props.onOpenUsage).toHaveBeenCalledTimes(1)
    act(() => { view.container.querySelector<HTMLButtonElement>('button[aria-label="关闭额度面板"]')!.click() })
    expect(props.onClose).toHaveBeenCalledTimes(1)

    view.rerender(React.createElement(BalancePopoverView, { ...props, scanning: true }))
    const scan = buttonByText(view.container, '扫描中…')
    expect(scan.disabled).toBe(true)
    expect(scan.querySelector('.vx-icon-spin')).not.toBeNull()
  })
})

describe('BalancePanelView', () => {
  const base = {
    balance: null as Record<string, unknown> | null,
    balanceUpdatedAt: null as number | null,
    scanning: false,
    onRefreshBalance: vi.fn(),
    onScan: vi.fn(),
    usageHistory: React.createElement('div', { className: 'history-test' }, '趋势'),
    usageTable: React.createElement('div', { className: 'table-test' }, '明细'),
  }

  it('wires refresh/scan, scanning state and updated time', () => {
    const props = { ...base }
    const view = track(mount(React.createElement(BalancePanelView, props)))
    expect(view.container.textContent).toContain('点「刷新余额」读取 DSH 账号余额。')
    expect(view.container.textContent).toContain('尚未读取账号余额')
    expect(view.container.querySelector('.history-test')).not.toBeNull()
    expect(view.container.querySelector('.table-test')).not.toBeNull()
    act(() => { buttonByText(view.container, '刷新余额').click() })
    expect(props.onRefreshBalance).toHaveBeenCalledTimes(1)
    act(() => { buttonByText(view.container, '扫描今日日志').click() })
    expect(props.onScan).toHaveBeenCalledTimes(1)

    const updatedAt = new Date('2026-01-02T03:04:05').getTime()
    view.rerender(React.createElement(BalancePanelView, { ...props, scanning: true, balanceUpdatedAt: updatedAt, balance: walletBalance }))
    expect(buttonByText(view.container, '扫描中…').disabled).toBe(true)
    expect(view.container.textContent).toContain(`更新于 ${new Date(updatedAt).toLocaleTimeString('zh-CN')}`)
    expect(view.container.textContent).toContain('可用额度 ¥12.34')
    expect(view.container.textContent).toContain('赠送 ¥5 · 充值 ¥7.34')
    expect(view.container.textContent).toContain('余额来源：DSH 账号余额（与「设置 → 账号与余额」一致）')
    expect(Array.from(view.container.querySelectorAll('a.vx-link')).map((link) => link.textContent)).toEqual(['用量明细', '充值'])
  })

  it('shows badges, account notices and empty wallet hints', () => {
    const view = track(mount(React.createElement(BalancePanelView, {
      ...base,
      balance: { ok: false, accountPending: true },
    })))
    expect(view.container.querySelector('.vx-badge')?.textContent).toBe('账号余额加载中')
    expect(view.container.textContent).toContain('账号余额加载中，稍后自动重试。')

    view.rerender(React.createElement(BalancePanelView, {
      ...base,
      balance: { ok: false, accountError: 'boom' },
    }))
    expect(view.container.querySelector('.vx-badge')?.textContent).toBe('余额读取失败')
    expect(view.container.querySelector('.vx-error')?.textContent).toBe('账号余额读取失败：boom，请点「刷新余额」重试。')

    view.rerender(React.createElement(BalancePanelView, {
      ...base,
      balance: { ok: false, accountSignedOut: true },
    }))
    expect(view.container.querySelector('.vx-badge')?.textContent).toBe('账号未登录')
    expect(view.container.textContent).toContain('DSH 账号未登录；请到「设置 → 账号与余额」登录，登录后这里会自动显示官方余额。')

    view.rerender(React.createElement(BalancePanelView, {
      ...base,
      balance: { ok: true, balance: { currency: 'CNY', total: '0.00', granted: '0', toppedUp: '0' } },
    }))
    expect(view.container.textContent).toContain('可用额度 ¥0.00')
    expect(view.container.textContent).toContain('余额不足，充值后即可继续使用。')
  })
})
