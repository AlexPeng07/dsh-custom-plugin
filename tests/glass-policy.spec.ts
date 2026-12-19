/**
 * Unit tests for the extracted glass material policy and appearance plan.
 */
import { describe, expect, it } from 'vitest'
import { appearanceTokenKey } from '../src/client/palette.ts'
import {
  GLASS_MAX_ACTIVE_PIXELS,
  GLASS_MAX_LIQUID_SURFACES,
  lensActiveKind,
  lensEligible,
  lensExcludedKind,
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

  it('keeps liquid blur low: 2px on small surfaces, 0px on a large sheet', () => {
    expect(liquidBlurForArea(400_000)).toBe(2)
    expect(liquidBlurForArea(400_001)).toBe(0)
    expect(liquidFilterChain('vx-lg-1', 2)).toBe('url(#vx-lg-1) blur(2px) saturate(1.8) brightness(1.06)')
    expect(liquidFilterChain('vx-lg-1', 0)).toBe('url(#vx-lg-1) blur(0px) saturate(1.8) brightness(1.06)')
  })

  it('excludes persistent shells and only lets the input take an active lens', () => {
    expect(lensExcludedKind('surface')).toBe(true)
    expect(lensExcludedKind('sidebar')).toBe(true)
    expect(lensExcludedKind('panel')).toBe(true)
    expect(lensExcludedKind('composer')).toBe(true)
    expect(lensExcludedKind('card')).toBe(false)
    expect(lensExcludedKind('input')).toBe(false)
    expect(lensExcludedKind(null)).toBe(false)
    expect(lensActiveKind('input')).toBe(true)
    expect(lensActiveKind('card')).toBe(false)
    expect(lensActiveKind('dialog')).toBe(false)
    expect(lensActiveKind(null)).toBe(false)
  })

  it('grants the lens only to floating surfaces and the hovered/focused input', () => {
    const base = {
      liquid: true, displacement: true, floating: true, active: false,
      blocked: false, nested: false, overlaps: false, kind: 'card', area: 10_000, claimedCount: 0,
    }
    expect(lensEligible(base)).toBe(true)
    expect(lensEligible({ ...base, liquid: false })).toBe(false)
    expect(lensEligible({ ...base, displacement: false })).toBe(false)
    expect(lensEligible({ ...base, blocked: true })).toBe(false)
    expect(lensEligible({ ...base, nested: true })).toBe(false)
    expect(lensEligible({ ...base, overlaps: true })).toBe(false)
    expect(lensEligible({ ...base, area: 1_200_001 })).toBe(false)
    expect(lensEligible({ ...base, claimedCount: GLASS_MAX_LIQUID_SURFACES })).toBe(false)
    // Persistent shells never lens, even if floating flags were mis-set.
    expect(lensEligible({ ...base, kind: 'surface' })).toBe(false)
    expect(lensEligible({ ...base, kind: 'sidebar' })).toBe(false)
    expect(lensEligible({ ...base, kind: 'panel' })).toBe(false)
    // Raised cards never take a lens, hovered/focused or not.
    const card = { ...base, floating: false, kind: 'card', active: false }
    expect(lensEligible(card)).toBe(false)
    expect(lensEligible({ ...card, active: true })).toBe(false)
    // The input is the measured exception: hover/focus lenses up to the cap.
    const input = { ...card, kind: 'input' }
    expect(lensEligible(input)).toBe(false)
    expect(lensEligible({ ...input, active: true })).toBe(true)
    expect(lensEligible({ ...input, active: true, area: GLASS_MAX_ACTIVE_PIXELS })).toBe(true)
    expect(lensEligible({ ...input, active: true, area: GLASS_MAX_ACTIVE_PIXELS + 1 })).toBe(false)
    // Other non-floating kinds never take the hover lens.
    expect(lensEligible({ ...card, kind: 'dialog', active: true })).toBe(false)
  })

  it('observes geometry only for potential lens candidates and labels the surface mode', () => {
    const base = { liquid: true, displacement: true, floating: true, blocked: false, nested: false, kind: 'card' }
    expect(watchesGeometry(base)).toBe(true)
    expect(watchesGeometry({ ...base, displacement: false })).toBe(false)
    expect(watchesGeometry({ ...base, kind: 'surface' })).toBe(false)
    expect(watchesGeometry({ ...base, kind: 'sidebar' })).toBe(false)
    expect(watchesGeometry({ ...base, kind: 'panel' })).toBe(false)
    expect(watchesGeometry({ ...base, blocked: true })).toBe(false)
    expect(watchesGeometry({ ...base, liquid: false })).toBe(false)
    // Cards are raised glass with no lens, so their geometry is not observed.
    expect(watchesGeometry({ ...base, floating: false, kind: 'card' })).toBe(false)
    // The input is the only non-floating lens candidate.
    expect(watchesGeometry({ ...base, floating: false, kind: 'input' })).toBe(true)
    expect(surfaceMode(false, false)).toBe('frost')
    expect(surfaceMode(true, true)).toBe('liquid')
    expect(surfaceMode(true, false)).toBe('liquid-body')
  })
})

describe('planGlassAppearance', () => {
  it('plans the glass-off material without tokens or engine fills', () => {
    const plan = planGlassAppearance({ mode: 'off', glassOn: false, bg: '雾蓝', dark: false, backdrop: false, displacement: true })
    expect(plan.tokens).toBeNull()
    expect(plan.hostGlass).toBe(false)
    expect(plan.ambient).toEqual({ mount: false, base: '#E8EDF2', dark: false })
    expect(plan.engine).toEqual({ liquid: false, displacement: true, fills: [], dark: false, hostSurfaces: false })
    expect(plan.tokenKey).toBe(appearanceTokenKey('雾蓝', 'off', false) + '|host:0')
  })

  it('mounts the ambient layer only while glass is on without a page renderer', () => {
    const withBg = planGlassAppearance({ mode: 'frost', glassOn: true, bg: '天青灰', dark: true, backdrop: true, displacement: true })
    expect(withBg.ambient.mount).toBe(false)
    expect(withBg.ambient.base).toBe('#1c1e21')
    const withoutBg = planGlassAppearance({ mode: 'frost', glassOn: true, bg: '天青灰', dark: false, backdrop: false, displacement: true })
    expect(withoutBg.ambient.mount).toBe(true)
  })

  it('separates frost and liquid engine options and fills', () => {
    const frost = planGlassAppearance({ mode: 'frost', glassOn: true, bg: '雾蓝', dark: false, backdrop: false, displacement: true })
    const liquid = planGlassAppearance({ mode: 'liquid', glassOn: true, bg: '雾蓝', dark: false, backdrop: false, displacement: true })
    expect(frost.engine.liquid).toBe(false)
    expect(liquid.engine.liquid).toBe(true)
    expect(frost.engine.fills.length).toBeGreaterThan(0)
    expect(liquid.engine.fills.length).toBe(frost.engine.fills.length)
    expect(frost.tokenKey).not.toBe(liquid.tokenKey)
    expect(frost.tokenKey.endsWith('|host:1')).toBe(true)
  })

  it('covers host surfaces whenever the single glass switch is on', () => {
    // There is no separate global-glass toggle: glass on always installs the
    // host token set and the host-surface scanner.
    const plan = planGlassAppearance({ mode: 'liquid', glassOn: true, bg: 'default', dark: false, backdrop: false, displacement: false })
    expect(plan.hostGlass).toBe(true)
    expect(plan.engine.hostSurfaces).toBe(true)
    expect(plan.engine.fills.length).toBeGreaterThan(0)
    expect(plan.engine.displacement).toBe(false)
    expect(plan.tokenKey.endsWith('|host:1')).toBe(true)
  })
})
