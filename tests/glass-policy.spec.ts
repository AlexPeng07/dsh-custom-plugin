/**
 * Unit tests for the extracted glass material policy and appearance plan.
 */
import { describe, expect, it } from 'vitest'
import { appearanceTokenKey } from '../src/client/palette.ts'
import {
  GLASS_MAX_LIQUID_SURFACES,
  lensEligible,
  liquidBlurForArea,
  liquidFilterChain,
  rimPseudoFor,
  surfaceMode,
  watchesGeometry,
} from '../src/client/glass/glass-policy.ts'
import { planGlassAppearance } from '../src/client/glass/glass-apply.ts'

describe('glass policy', () => {
  it('chooses the rim pseudo-element only for positioned surfaces with a free pseudo', () => {
    expect(rimPseudoFor(false, true, true)).toBe('none')
    expect(rimPseudoFor(true, true, true)).toBe('after')
    expect(rimPseudoFor(true, false, true)).toBe('before')
    expect(rimPseudoFor(true, false, false)).toBe('none')
  })

  it('keeps the large-sheet lens blur light and the small floating blur legible', () => {
    expect(liquidBlurForArea(400_000)).toBe(10)
    expect(liquidBlurForArea(400_001)).toBe(2)
    expect(liquidFilterChain('vx-lg-1', 10)).toBe('url(#vx-lg-1) blur(10px) saturate(1.6) brightness(1.05)')
  })

  it('grants the lens only to floating, non-overlapping, non-nested candidates within budget', () => {
    const base = {
      liquid: true, floating: true, blocked: false, nested: false, overlaps: false,
      kind: 'card', area: 10_000, claimedCount: 0,
    }
    expect(lensEligible(base)).toBe(true)
    expect(lensEligible({ ...base, liquid: false })).toBe(false)
    expect(lensEligible({ ...base, floating: false })).toBe(false)
    expect(lensEligible({ ...base, blocked: true })).toBe(false)
    expect(lensEligible({ ...base, nested: true })).toBe(false)
    expect(lensEligible({ ...base, overlaps: true })).toBe(false)
    expect(lensEligible({ ...base, kind: 'surface' })).toBe(false)
    expect(lensEligible({ ...base, area: 1_200_001 })).toBe(false)
    expect(lensEligible({ ...base, claimedCount: GLASS_MAX_LIQUID_SURFACES })).toBe(false)
  })

  it('observes geometry only for lens candidates and labels the surface mode', () => {
    const base = { liquid: true, floating: true, blocked: false, nested: false, kind: 'card' }
    expect(watchesGeometry(base)).toBe(true)
    expect(watchesGeometry({ ...base, kind: 'surface' })).toBe(false)
    expect(watchesGeometry({ ...base, blocked: true })).toBe(false)
    expect(watchesGeometry({ ...base, liquid: false })).toBe(false)
    expect(surfaceMode(false, false)).toBe('frost')
    expect(surfaceMode(true, true)).toBe('liquid')
    expect(surfaceMode(true, false)).toBe('liquid-blur')
  })
})

describe('planGlassAppearance', () => {
  it('plans the glass-off material without tokens or engine fills', () => {
    const plan = planGlassAppearance({ mode: 'off', glassOn: false, globalGlass: true, bg: '雾蓝', dark: false, backdrop: false })
    expect(plan.tokens).toBeNull()
    expect(plan.hostGlass).toBe(false)
    expect(plan.ambient).toEqual({ mount: false, base: '#E8EDF2', dark: false })
    expect(plan.engine).toEqual({ liquid: false, fills: [], dark: false, hostSurfaces: false })
    expect(plan.tokenKey).toBe(appearanceTokenKey('雾蓝', 'off', false) + '|host:0')
  })

  it('mounts the ambient layer only while glass is on without a page renderer', () => {
    const withBg = planGlassAppearance({ mode: 'frost', glassOn: true, globalGlass: true, bg: '天青灰', dark: true, backdrop: true })
    expect(withBg.ambient.mount).toBe(false)
    expect(withBg.ambient.base).toBe('#1c1e21')
    const withoutBg = planGlassAppearance({ mode: 'frost', glassOn: true, globalGlass: true, bg: '天青灰', dark: false, backdrop: false })
    expect(withoutBg.ambient.mount).toBe(true)
  })

  it('separates frost and liquid engine options and fills', () => {
    const frost = planGlassAppearance({ mode: 'frost', glassOn: true, globalGlass: true, bg: '雾蓝', dark: false, backdrop: false })
    const liquid = planGlassAppearance({ mode: 'liquid', glassOn: true, globalGlass: true, bg: '雾蓝', dark: false, backdrop: false })
    expect(frost.engine.liquid).toBe(false)
    expect(liquid.engine.liquid).toBe(true)
    expect(frost.engine.fills.length).toBeGreaterThan(0)
    expect(liquid.engine.fills.length).toBe(frost.engine.fills.length)
    expect(frost.tokenKey).not.toBe(liquid.tokenKey)
    expect(frost.tokenKey.endsWith('|host:1')).toBe(true)
  })

  it('drops host surface fills and the host suffix when global glass is off', () => {
    const plan = planGlassAppearance({ mode: 'liquid', glassOn: true, globalGlass: false, bg: 'default', dark: false, backdrop: false })
    expect(plan.hostGlass).toBe(false)
    expect(plan.engine.fills).toEqual([])
    expect(plan.engine.hostSurfaces).toBe(false)
    expect(plan.tokenKey.endsWith('|host:0')).toBe(true)
  })
})
