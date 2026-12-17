/**
 * Pure usage aggregation helpers shared by the balance, history and export
 * views. Kept DOM-free so the cost summaries stay unit-testable.
 * @module @alexpeng/dsh-custom-plugin/client/features/usage-model
 */

import type { UsageRow } from '../../protocol.ts'
import { createUsageRow, dayKey, mergeUsageRow } from '../../usage.ts'
import { budgetState, summarizeUsage } from '../../productivity.ts'
import { summarizeUsageCost, usageCostBreakdown, type UsageCostBreakdown } from '../../pricing.ts'

export type UsageMapLike = Record<string, Record<string, UsageRow>>

export type BudgetState = ReturnType<typeof budgetState>

export const formatTokenCount = (value: number): string => Math.round(value).toLocaleString('zh-CN')

export interface DayUsageSummary {
  models: string[]
  calls: number
  tokens: number
  costCny: number
  exact: boolean
}

/** Today's per-model totals used by the header pill and summary card. */
export function summarizeDayUsage(day: Record<string, UsageRow>): DayUsageSummary {
  const models = Object.keys(day)
  const calls = models.reduce((n, model) => n + (day[model].calls ?? 0), 0)
  const tokens = models.reduce((n, model) => n + (day[model].in ?? 0) + (day[model].out ?? 0) + (day[model].cacheIn ?? 0) + (day[model].cacheW ?? 0), 0)
  const todayCost = summarizeUsageCost(models.map((model) => [model, day[model]] as const))
  return { models, calls, tokens, costCny: todayCost.costCny, exact: todayCost.exact }
}

/** Header pill only needs calls plus the exact/inexact estimate. */
export function summarizeHeaderUsage(usageToday: Record<string, UsageRow>): { calls: number; costCny: number; exact: boolean } {
  const calls = Object.keys(usageToday).reduce((n, k) => n + (usageToday[k].calls ?? 0), 0)
  const todayCost = summarizeUsageCost(Object.entries(usageToday))
  return { calls, costCny: todayCost.costCny, exact: todayCost.exact }
}

export interface UsageTableRow {
  model: string
  row: UsageRow
  breakdown: UsageCostBreakdown
}

export interface UsageTableModel {
  rows: UsageTableRow[]
  allSplitsKnown: boolean
  totalPeakTokens: number
  totalOffPeakTokens: number
  totalPeakCost: number
  totalOffPeakCost: number
}

export function usageTableModel(day: Record<string, UsageRow>): UsageTableModel {
  const models = Object.keys(day)
  const rows = models.map((model) => ({ model, row: day[model], breakdown: usageCostBreakdown(day[model], model) }))
  return {
    rows,
    allSplitsKnown: rows.every((item) => item.breakdown.exact),
    totalPeakTokens: rows.reduce((sum, item) => sum + item.breakdown.peakTokens, 0),
    totalOffPeakTokens: rows.reduce((sum, item) => sum + item.breakdown.offPeakTokens, 0),
    totalPeakCost: rows.reduce((sum, item) => sum + item.breakdown.peakCostCny, 0),
    totalOffPeakCost: rows.reduce((sum, item) => sum + item.breakdown.offPeakCostCny, 0),
  }
}

export function recentDayKeys(count: number): string[] {
  const keys: string[] = []
  for (let i = count - 1; i >= 0; i--) keys.push(dayKey(Date.now() - i * 86_400_000))
  return keys
}

export interface UsageHistoryModel {
  summary: ReturnType<typeof summarizeUsage>
  daily: Array<ReturnType<typeof summarizeUsage> & { day: string }>
  maxTokens: number
  byModel: Record<string, UsageRow>
}

export function usageHistoryModel(usage: UsageMapLike, usageRange: 7 | 30 | 90): UsageHistoryModel {
  const keys = recentDayKeys(usageRange)
  const selected = new Set(keys)
  const summary = summarizeUsage(usage, selected)
  const daily = keys.map((day) => ({ day, ...summarizeUsage(usage, new Set([day])) }))
  const maxTokens = Math.max(1, ...daily.map((row) => row.tokens))
  const byModel: Record<string, UsageRow> = Object.create(null) as Record<string, UsageRow>
  for (const day of keys) {
    for (const [model, row] of Object.entries(usage[day] ?? {})) {
      const target = byModel[model] ?? (byModel[model] = createUsageRow())
      mergeUsageRow(target, row)
    }
  }
  return { summary, daily, maxTokens, byModel }
}

export interface BudgetMeterModel {
  ratio: number
  state: BudgetState
  text: string
}

export function budgetMeterModel(usage: UsageMapLike, budget: number, warning: number): BudgetMeterModel {
  const prefix = dayKey().slice(0, 7) + '-'
  const days = new Set(Object.keys(usage).filter((day) => day.startsWith(prefix)))
  const month = summarizeUsage(usage, days)
  const ratio = budget > 0 && month.exact ? month.costCny / budget * 100 : 0
  const state = budgetState(month, budget, warning)
  const text = state === 'disabled'
    ? '预算提醒已关闭'
    : state === 'unknown'
      ? '历史峰闲数据不完整，无法判断预算'
      : state === 'over'
        ? `已超出月预算（${ratio.toFixed(0)}%）`
        : state === 'warning'
          ? `已达到月预算 ${ratio.toFixed(0)}%`
          : `本月预算使用 ${ratio.toFixed(0)}%`
  return { ratio, state, text }
}
