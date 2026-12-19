/** Unit tests for the DeepSeek cost-estimation helpers. */

import { describe, expect, it } from 'vitest'
import { DEEPSEEK_PRICING_CHECKED_ON, DEEPSEEK_PRICING_SOURCE_URL, estimateUsageCostCny, priceOf, summarizeUsageCost, usageCostBreakdown } from '../src/shared/pricing.ts'

const fullRow = {
  in: 1_000_000,
  out: 1_000_000,
  cacheIn: 1_000_000,
  cacheW: 1_000_000,
  reason: 100,
  calls: 1,
  peakSplitKnown: true,
}

describe('DeepSeek pricing', () => {
  it('exposes a traceable official pricing source and check date', () => {
    expect(DEEPSEEK_PRICING_SOURCE_URL).toContain('api-docs.deepseek.com')
    expect(DEEPSEEK_PRICING_CHECKED_ON).toBe('2026-11-14')
  })

  it('covers the current and legacy model names at the official peak rates', () => {
    expect(priceOf('deepseek-flash')).toEqual({ input: 2, cacheHit: 0.04, output: 8 })
    expect(priceOf('deepseek-v4-pro')).toEqual({ input: 9, cacheHit: 0.3, output: 27 })
    expect(priceOf('deepseek-pro')).toEqual(priceOf('deepseek-v4-pro'))
    expect(priceOf('deepseek-v4-flash-vision-exp')).toEqual(priceOf('deepseek-v4-flash'))
    expect(priceOf('deepseek-chat')).toEqual(priceOf('deepseek-v4-flash'))
    expect(priceOf('deepseek-v4.1-pro')).toEqual(priceOf('deepseek-v4-pro'))
    expect(priceOf('deepseek-v4.1-flash')).toEqual(priceOf('deepseek-v4-flash'))
    expect(priceOf('unknown-model')).toEqual(priceOf('deepseek-v4-flash'))
  })

  it('applies the half-price off-peak multiplier to every counter', () => {
    // All counters off-peak: (2 + 0.04 + 2 + 8) / 2 = 6.02.
    expect(estimateUsageCostCny(fullRow, 'deepseek-v4-flash')).toBeCloseTo(6.02, 8)
    // All counters peak: 2 + 0.04 + 2 + 8 = 12.04.
    const peak = usageCostBreakdown({ ...fullRow, peakIn: 1_000_000, peakCacheIn: 1_000_000, peakCacheW: 1_000_000, peakOut: 1_000_000 }, 'deepseek-v4-flash')
    expect(peak.exact).toBe(true)
    expect(peak.peakTokens).toBe(4_000_000)
    expect(peak.offPeakTokens).toBe(0)
    expect(peak.totalCostCny).toBeCloseTo(12.04, 8)
    // Pro peak: 9 + 0.3 + 9 + 27 = 45.3; off-peak is half.
    expect(usageCostBreakdown(fullRow, 'deepseek-v4-pro').totalCostCny).toBeCloseTo(22.65, 8)
  })

  it('marks pre-split rows as inexact instead of presenting a false tariff split', () => {
    const legacy = { ...fullRow }
    delete (legacy as { peakSplitKnown?: boolean }).peakSplitKnown
    const breakdown = usageCostBreakdown(legacy, 'deepseek-v4-flash')
    expect(breakdown.exact).toBe(false)
    expect(breakdown.totalCostCny).toBeCloseTo(6.02, 8)
  })

  it('summarizeUsageCost excludes inexact rows and reports the inaccuracy', () => {
    const exactRow = {
      ...fullRow,
      peakIn: 0, peakCacheIn: 0, peakCacheW: 0, peakOut: 0,
      offPeakIn: fullRow.in, offPeakCacheIn: fullRow.cacheIn, offPeakCacheW: fullRow.cacheW, offPeakOut: fullRow.out,
    }
    const legacy = { ...fullRow }
    delete (legacy as { peakSplitKnown?: boolean }).peakSplitKnown
    const summary = summarizeUsageCost([
      ['deepseek-v4-pro', exactRow],
      ['deepseek-v4-flash', legacy],
    ])
    expect(summary.exact).toBe(false)
    expect(summary.inexactRows).toBe(1)
    expect(summary.costCny).toBeCloseTo(usageCostBreakdown(exactRow, 'deepseek-v4-pro').totalCostCny, 10)
    expect(summarizeUsageCost([['deepseek-v4-pro', exactRow]])).toMatchObject({ exact: true, inexactRows: 0 })
  })

  it('does not trust an exact marker when peak counters are incomplete or impossible', () => {
    const incomplete = { ...fullRow, peakSplitKnown: true }
    expect(usageCostBreakdown(incomplete, 'deepseek-v4-flash').exact).toBe(false)
    const impossible = { ...fullRow, peakSplitKnown: true, peakIn: 2_000_000, peakCacheIn: 0, peakCacheW: 0, peakOut: 0 }
    expect(usageCostBreakdown(impossible, 'deepseek-v4-flash').exact).toBe(false)
  })

  it('prices prototype-named models without resolving Object.prototype members', () => {
    for (const model of ['__proto__', 'constructor', 'toString']) {
      const price = priceOf(model)
      expect(Number.isFinite(price.input)).toBe(true)
      expect(Number.isFinite(price.cacheHit)).toBe(true)
      expect(Number.isFinite(price.output)).toBe(true)
      const cost = estimateUsageCostCny(fullRow, model)
      expect(Number.isFinite(cost)).toBe(true)
    }
    expect(priceOf('constructor')).toEqual(priceOf('deepseek-v4-flash'))
    expect(priceOf('toString')).toEqual(priceOf('deepseek-v4-flash'))
  })
})
