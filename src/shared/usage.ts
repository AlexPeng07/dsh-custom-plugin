/**
 * Date helpers and aggregation for the token-usage ledger.
 * @module @alexpeng/dsh-custom-plugin/shared/usage
 */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { UsageMap, UsageRow } from '../protocol.ts'

/** One adapter-reported token accounting record (counters are disjoint). */
export interface UsageRecord {
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
}

/** China Standard Time offset: UTC+8, no DST, so fixed-offset arithmetic is
 * exact. The published peak/off-peak schedule and the ledger day buckets are
 * both defined on this clock, independent of the host's local timezone. */
const CST_OFFSET_MS = 8 * 3_600_000
const DAY_MS = 86_400_000

/** Number of Beijing calendar days retained in the local usage ledger. */
export const USAGE_RETENTION_DAYS = 90

interface CSTParts { year: number, month: number, day: number, hour: number, minute: number, weekday: number }

const PEAK_COUNTER_KEYS = ['peakIn', 'peakCacheIn', 'peakCacheW', 'peakOut'] as const
const COUNTER_KEYS = ['in', 'out', 'cacheIn', 'cacheW', 'reason', 'calls', ...PEAK_COUNTER_KEYS] as const

function isCounter(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function counterOf(value: unknown): number {
  return isCounter(value) ? value : 0
}

/** Read an own property without consulting the prototype chain. Model names
 *  like `constructor` or `toString` otherwise resolve to `Object.prototype`
 *  members when a row is absent. */
export function ownValue<T>(record: Record<string, T> | null | undefined, key: string): T | undefined {
  if (record === null || record === undefined) return undefined
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined
}

/** Define an own enumerable property. Safe for names such as `__proto__`
 *  where a plain assignment would mutate the prototype instead of adding a
 *  row. */
export function setOwnValue<T>(record: Record<string, T>, key: string, value: T): T {
  Object.defineProperty(record, key, { value, enumerable: true, writable: true, configurable: true })
  return value
}

/**
 * Rebuild a persisted usage ledger from untrusted JSON: keep day buckets and
 * model rows that are objects, coerce every counter to a finite non-negative
 * number, and keep prototype-named model keys as ordinary own properties. This
 * is the load-side counterpart of the browser shape gates; without it a
 * hand-edited or half-written document could make later folds throw (or
 * concatenate a string into a counter) while every save kept succeeding.
 */
export function normalizeUsageMap(raw: unknown): UsageMap {
  const out: UsageMap = {}
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [day, modelsRaw] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
    if (modelsRaw === null || typeof modelsRaw !== 'object' || Array.isArray(modelsRaw)) continue
    const clean: Record<string, UsageRow> = {}
    for (const [model, rowRaw] of Object.entries(modelsRaw as Record<string, unknown>)) {
      if (rowRaw === null || typeof rowRaw !== 'object' || Array.isArray(rowRaw)) continue
      const src = rowRaw as Record<string, unknown>
      const row = createUsageRow()
      for (const key of COUNTER_KEYS) (row as unknown as Record<string, number>)[key] = counterOf(ownValue(src, key))
      row.peakSplitKnown = ownValue(src, 'peakSplitKnown') !== false
      setOwnValue(clean, model, row)
    }
    if (Object.keys(clean).length > 0) setOwnValue(out, day, clean)
  }
  return out
}

/** Create a row whose peak/off-peak split is exact from its first event. */
export function createUsageRow(): UsageRow {
  return {
    in: 0,
    out: 0,
    cacheIn: 0,
    cacheW: 0,
    reason: 0,
    calls: 0,
    peakIn: 0,
    peakCacheIn: 0,
    peakCacheW: 0,
    peakOut: 0,
    peakSplitKnown: true,
  }
}

function hasAllPeakCounters(row: UsageRow): boolean {
  return PEAK_COUNTER_KEYS.every((key) => isCounter(row[key]))
}

/** Whether a row has enough persisted information for exact tariff math. */
export function hasKnownPeakSplit(row: UsageRow): boolean {
  if (!isCounter(row.in) || !isCounter(row.out) || !isCounter(row.cacheIn) || !isCounter(row.cacheW) || !isCounter(row.reason) || !isCounter(row.calls)) return false
  if (!hasAllPeakCounters(row)) return false
  if (row.peakIn! > row.in || row.peakCacheIn! > row.cacheIn || row.peakCacheW! > row.cacheW || row.peakOut! > row.out) return false
  return row.peakSplitKnown === true || row.peakSplitKnown === undefined
}

function ensurePeakCounters(row: UsageRow): void {
  const known = hasKnownPeakSplit(row)
  for (const key of PEAK_COUNTER_KEYS) if (!isCounter(row[key])) row[key] = 0
  row.peakSplitKnown = known
}

function cstParts(time: number): CSTParts {
  const d = new Date(time + CST_OFFSET_MS)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), weekday: d.getUTCDay() }
}

/** Beijing-time (UTC+8) day key `YYYY-MM-DD`. */
export function dayKey(time?: number): string {
  const p = cstParts(time === undefined ? Date.now() : time)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}

/** DeepSeek peak billing window: Beijing Monday-Friday 09:00-12:00 /
 * 14:00-18:00, excluding Chinese statutory holidays; all weekend hours and
 * holidays are off-peak. Evaluated on China Standard Time so the split matches
 * the published schedule on any host timezone. */
export function isPeakHour(time: number): boolean {
  const { hour, weekday } = cstParts(time)
  const inWindow = weekday >= 1 && weekday <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18))
  return inWindow && !isStatutoryHoliday(time)
}

/** Chinese statutory holiday ranges (inclusive), checked 2026-11-14 against
 * the State Council notices: 2026 (published 2025-11-04) and 2027 (published
 * 2026-11-05). Weekends are already off-peak; these ranges add the weekday
 * days inside each holiday. Extend this table when the next notice ships —
 * a missing year would charge its weekday holidays at the peak rate. */
const STATUTORY_HOLIDAYS: ReadonlyArray<readonly [string, string]> = [
  // 2026
  ['2026-01-01', '2026-01-03'],
  ['2026-02-15', '2026-02-23'],
  ['2026-04-04', '2026-04-06'],
  ['2026-05-01', '2026-05-05'],
  ['2026-06-19', '2026-06-21'],
  ['2026-09-25', '2026-09-27'],
  ['2026-10-01', '2026-10-07'],
  // 2027 (端午/中秋 are single Wednesdays, no makeup days)
  ['2027-01-01', '2027-01-03'],
  ['2027-02-05', '2027-02-13'],
  ['2027-04-03', '2027-04-05'],
  ['2027-05-01', '2027-05-05'],
  ['2027-06-09', '2027-06-09'],
  ['2027-09-15', '2027-09-15'],
  ['2027-10-01', '2027-10-07'],
]

/** Whether the Beijing calendar day is a Chinese statutory holiday. */
export function isStatutoryHoliday(time: number): boolean {
  const key = dayKey(time)
  return STATUTORY_HOLIDAYS.some(([start, end]) => key >= start && key <= end)
}

/** Remove malformed or expired day buckets from the persisted usage ledger. */
export function pruneUsage(usage: UsageMap, now: number = Date.now(), retentionDays: number = USAGE_RETENTION_DAYS): number {
  const keepDays = Math.max(1, Math.floor(retentionDays))
  const cutoff = dayKey(now - (keepDays - 1) * DAY_MS)
  let removed = 0
  for (const key of Object.keys(usage)) {
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(key)
      && (() => {
        const parsed = new Date(`${key}T00:00:00.000Z`)
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === key
      })()
    if (!valid || key < cutoff) {
      delete usage[key]
      removed++
    }
  }
  return removed
}

/** Fold one usage record into a ledger row, tracking the peak-hour portion. */
export function foldUsageRecord(row: UsageRow, usage: UsageRecord, peak: boolean): void {
  ensurePeakCounters(row)
  row.in += usage.inputTokens ?? 0
  row.out += usage.outputTokens ?? 0
  row.cacheIn += usage.cacheReadTokens ?? 0
  row.cacheW += usage.cacheWriteTokens ?? 0
  row.reason += usage.reasoningTokens ?? 0
  row.calls += 1
  if (peak) {
    row.peakIn = (row.peakIn ?? 0) + (usage.inputTokens ?? 0)
    row.peakCacheIn = (row.peakCacheIn ?? 0) + (usage.cacheReadTokens ?? 0)
    row.peakCacheW = (row.peakCacheW ?? 0) + (usage.cacheWriteTokens ?? 0)
    row.peakOut = (row.peakOut ?? 0) + (usage.outputTokens ?? 0)
  }
}

/** Merge one aggregated row into a target row (scan folds per-session rows). */
export function mergeUsageRow(target: UsageRow, source: UsageRow): void {
  const targetKnown = hasKnownPeakSplit(target)
  const sourceKnown = hasKnownPeakSplit(source)
  ensurePeakCounters(target)
  target.in += source.in
  target.out += source.out
  target.cacheIn += source.cacheIn
  target.cacheW += source.cacheW
  target.reason += source.reason
  target.calls += source.calls
  target.peakIn = (target.peakIn ?? 0) + (source.peakIn ?? 0)
  target.peakCacheIn = (target.peakCacheIn ?? 0) + (source.peakCacheIn ?? 0)
  target.peakCacheW = (target.peakCacheW ?? 0) + (source.peakCacheW ?? 0)
  target.peakOut = (target.peakOut ?? 0) + (source.peakOut ?? 0)
  target.peakSplitKnown = targetKnown && sourceKnown
}

/** Replay a session log and aggregate one day's per-model usage rows.
 * `request/context` events anywhere in the log keep the model tracking in
 * order; only `assistant/message` usage events whose own timestamp falls on
 * `day` are folded, so a session crossing midnight contributes exactly the
 * events it produced that day. `fallbackModel` covers logs whose first usage
 * event precedes any `request/context` (the live fold has the same rule). */
export function aggregateDayUsage(events: readonly SessionEvent[], day: string, fallbackModel: string | null = null): Record<string, UsageRow> {
  const agg: Record<string, UsageRow> = {}
  let model: string | null = fallbackModel
  for (const event of events) {
    if (event === undefined || event === null) continue
    if (event.type === 'request/context') {
      model = event.data.model ?? null
    } else if (event.type === 'assistant/message' && event.data.usage !== undefined && dayKey(event.time) === day) {
      const key = model ?? 'unknown'
      const row = ownValue(agg, key) ?? setOwnValue(agg, key, createUsageRow())
      foldUsageRecord(row, event.data.usage, isPeakHour(event.time))
    }
  }
  return agg
}
