/**
 * Unit tests for the usage ledger helpers (day key, peak window, aggregation).
 * @module @alexpeng/dsh-custom-plugin/tests/usage
 */

import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { aggregateDayUsage, dayKey, isPeakHour, normalizeUsageMap, ownValue, pruneUsage } from '../src/shared/usage.ts'

/** Timestamp whose Beijing (UTC+8) wall clock reads the given fields, so tests
 * are independent of the host timezone. */
function T(year: number, month: number, day: number, hour: number, minute = 0): number {
  return Date.UTC(year, month - 1, day, hour - 8, minute, 0, 0)
}

function requestContext(seq: number, time: number, model: string): SessionEvent {
  return { type: 'request/context', seq, time, data: { model } } as never
}

function usageEvent(seq: number, time: number, usage: { inputTokens?: number, outputTokens?: number, cacheReadTokens?: number, cacheWriteTokens?: number }): SessionEvent {
  return {
    type: 'assistant/message',
    seq,
    time,
    data: {
      turn: 1,
      step: 1,
      message: { id: `a${seq}`, role: 'assistant', content: [], source: { kind: 'model' } },
      usage,
    },
  } as never
}

describe('isPeakHour', () => {
  it('matches the Beijing 9-12 / 14-18 windows with half-open bounds', () => {
    expect(isPeakHour(T(2026, 8, 21, 9))).toBe(true)
    expect(isPeakHour(T(2026, 8, 21, 11, 59))).toBe(true)
    expect(isPeakHour(T(2026, 8, 21, 12))).toBe(false)
    expect(isPeakHour(T(2026, 8, 21, 13, 59))).toBe(false)
    expect(isPeakHour(T(2026, 8, 21, 14))).toBe(true)
    expect(isPeakHour(T(2026, 8, 21, 17, 59))).toBe(true)
    expect(isPeakHour(T(2026, 8, 21, 18))).toBe(false)
  })

  it('uses Beijing time regardless of the host timezone', () => {
    // 2026-08-21 01:00 UTC == 09:00 Beijing: peak even where the local clock reads 01:00.
    expect(isPeakHour(Date.UTC(2026, 7, 21, 1, 0))).toBe(true)
    // 2026-08-21 10:00 UTC == 18:00 Beijing: off-peak even where the local clock reads 10:00.
    expect(isPeakHour(Date.UTC(2026, 7, 21, 10, 0))).toBe(false)
  })

  it('treats all weekend hours as off-peak', () => {
    expect(isPeakHour(T(2026, 8, 22, 10))).toBe(false) // Saturday
    expect(isPeakHour(T(2026, 8, 23, 15))).toBe(false) // Sunday
    expect(isPeakHour(T(2026, 8, 24, 10))).toBe(true) // Monday
  })

  it('treats Chinese statutory holidays as off-peak all day', () => {
    expect(isPeakHour(T(2026, 2, 17, 10))).toBe(false) // Spring Festival, Tuesday
    expect(isPeakHour(T(2026, 10, 5, 10))).toBe(false) // National Day, Monday
    expect(isPeakHour(T(2027, 2, 8, 10))).toBe(false) // Spring Festival 2027, Monday
    expect(isPeakHour(T(2027, 6, 9, 10))).toBe(false) // Dragon Boat 2027, Wednesday
    expect(isPeakHour(T(2026, 10, 8, 10))).toBe(true) // Thursday after the holiday
    expect(isPeakHour(T(2026, 8, 21, 10))).toBe(true) // normal Friday
  })

  it('buckets days on the Beijing calendar', () => {
    // 2026-08-20 16:30 UTC == 2026-08-21 00:30 Beijing.
    expect(dayKey(Date.UTC(2026, 7, 20, 16, 30))).toBe('2026-08-21')
  })
})

describe('aggregateDayUsage', () => {
  it('keeps only the scanned day across a midnight-crossing session', () => {
    const events = [
      requestContext(1, T(2026, 8, 20, 23, 0), 'deepseek-v4-flash'),
      usageEvent(2, T(2026, 8, 20, 23, 30), { inputTokens: 100, outputTokens: 50 }),
      usageEvent(3, T(2026, 8, 21, 0, 30), { inputTokens: 200, outputTokens: 20 }),
    ]
    const day = aggregateDayUsage(events, dayKey(T(2026, 8, 21, 12)))
    expect(day['deepseek-v4-flash'].in).toBe(200)
    expect(day['deepseek-v4-flash'].out).toBe(20)
    expect(day['deepseek-v4-flash'].calls).toBe(1)
  })

  it('splits peak and off-peak volume per counter', () => {
    const events = [
      requestContext(1, T(2026, 8, 21, 8, 0), 'deepseek-v4-pro'),
      usageEvent(2, T(2026, 8, 21, 10, 0), { inputTokens: 1000, outputTokens: 100, cacheWriteTokens: 40 }),
      usageEvent(3, T(2026, 8, 21, 20, 0), { inputTokens: 3000, outputTokens: 300, cacheReadTokens: 500 }),
    ]
    const row = aggregateDayUsage(events, dayKey(T(2026, 8, 21, 12)))['deepseek-v4-pro']
    expect(row.in).toBe(4000)
    expect(row.calls).toBe(2)
    expect(row.peakIn).toBe(1000)
    expect(row.peakOut).toBe(100)
    expect(row.peakCacheW).toBe(40)
    expect(row.peakCacheIn ?? 0).toBe(0)
  })

  it('keeps usage rows for prototype-chain model names without touching Object.prototype', () => {
    for (const model of ['__proto__', 'constructor', 'toString']) {
      const time = T(2026, 8, 21, 15, 0)
      const day = aggregateDayUsage([
        requestContext(1, time, model),
        usageEvent(2, time, { inputTokens: 7, outputTokens: 3 }),
      ], dayKey(time))
      expect(Object.prototype.hasOwnProperty.call(day, model)).toBe(true)
      expect(day[model].in).toBe(7)
      expect(day[model].out).toBe(3)
      expect(day[model].calls).toBe(1)
    }
    expect((Object.prototype as unknown as Record<string, unknown>).in).toBeUndefined()
    expect((Object.prototype as unknown as Record<string, unknown>).calls).toBeUndefined()
    expect(({}) instanceof Object).toBe(true)
  })

  it('falls back to the unknown model without a request/context', () => {
    const day = aggregateDayUsage([usageEvent(1, T(2026, 8, 21, 15, 0), { inputTokens: 5 })], dayKey(T(2026, 8, 21, 15)))
    expect(day.unknown.calls).toBe(1)
    expect(day.unknown.in).toBe(5)
  })

  it('uses the fallback model when usage precedes request/context', () => {
    const day = aggregateDayUsage([usageEvent(1, T(2026, 8, 21, 15, 0), { inputTokens: 5 })], dayKey(T(2026, 8, 21, 15)), 'deepseek-flash')
    expect(day['deepseek-flash'].calls).toBe(1)
    expect(day['deepseek-flash'].in).toBe(5)
    expect(day.unknown).toBeUndefined()
  })
})

describe('normalizeUsageMap', () => {
  it('drops malformed days/rows and coerces counters instead of carrying them into folds', () => {
    // JSON.parse keeps `__proto__` as an own key, which a plain object literal
    // cannot express (it would set the prototype instead).
    const raw = JSON.parse(`{
      "2026-08-21": {
        "deepseek-flash": { "in": 10, "out": "12", "cacheIn": -1, "cacheW": null, "reason": 3, "calls": 2, "peakIn": 4, "peakSplitKnown": false },
        "broken": "not-a-row",
        "__proto__": { "in": 99 },
        "constructor": { "in": 11 },
        "toString": { "in": 12 }
      },
      "not-a-day": { "deepseek-flash": { "in": 1 } },
      "2026-08-22": null
    }`)
    const usage = normalizeUsageMap(raw)
    expect(Object.keys(usage)).toEqual(['2026-08-21'])
    expect(usage['2026-08-21']['deepseek-flash']).toMatchObject({
      in: 10, out: 0, cacheIn: 0, cacheW: 0, reason: 3, calls: 2, peakIn: 4, peakSplitKnown: false,
    })
    expect(usage['2026-08-21'].broken).toBeUndefined()
    expect(Object.prototype.hasOwnProperty.call(usage['2026-08-21'], '__proto__')).toBe(true)
    expect(ownValue(usage['2026-08-21'], '__proto__')?.in).toBe(99)
    expect(ownValue(usage['2026-08-21'], 'constructor')?.in).toBe(11)
    expect(ownValue(usage['2026-08-21'], 'toString')?.in).toBe(12)
    expect((Object.prototype as unknown as Record<string, unknown>).in).toBeUndefined()
    expect(({}) instanceof Object).toBe(true)
    // Re-serializing own prototype-named rows stays lossless.
    const roundTrip = normalizeUsageMap(JSON.parse(JSON.stringify(usage)))
    expect(ownValue(roundTrip['2026-08-21'], '__proto__')?.in).toBe(99)
    expect(ownValue(roundTrip['2026-08-21'], 'constructor')?.in).toBe(11)
    expect(ownValue(roundTrip['2026-08-21'], 'toString')?.in).toBe(12)
  })

  it('returns an empty ledger for non-object input', () => {
    expect(normalizeUsageMap(null)).toEqual({})
    expect(normalizeUsageMap([])).toEqual({})
    expect(normalizeUsageMap('garbage')).toEqual({})
  })
})

describe('pruneUsage', () => {
  it('keeps the configured Beijing-day window and removes malformed/expired buckets', () => {
    const now = T(2026, 8, 24, 12)
    const dayMs = 86_400_000
    const usage = {
      [dayKey(now)]: {},
      [dayKey(now - 89 * dayMs)]: {},
      [dayKey(now - 90 * dayMs)]: {},
      '2026-02-30': {},
      malformed: {},
    }
    expect(pruneUsage(usage, now, 90)).toBe(3)
    expect(usage[dayKey(now)]).toEqual({})
    expect(usage[dayKey(now - 89 * dayMs)]).toEqual({})
    expect(usage[dayKey(now - 90 * dayMs)]).toBeUndefined()
    expect(usage['2026-02-30']).toBeUndefined()
    expect(usage.malformed).toBeUndefined()
  })
})
