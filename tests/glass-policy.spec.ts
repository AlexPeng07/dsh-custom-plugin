/**
 * Unit tests for the extracted glass material policy and appearance plan.
 */
import { PLUGIN_SURFACE_MANIFEST } from '../src/client/glass/host-surfaces.ts'
import { describe, expect, it } from 'vitest'
import { appearanceTokenKey } from '../src/client/palette.ts'
import {
  GLASS_MAX_LIQUID_SURFACES,
  lensEligible,
  lensExcludedKind,
  liquidBlurForArea,
  liquidFilterChain,
  pluginSurfacePolicy,
  pluginSurfaceRole,
  rimPseudoFor,
  surfaceMode,
  watchesGeometry,
} from '../src/client/glass/glass-policy.ts'
import { planGlassAppearance } from '../src/client/glass/glass-apply.ts'
import { glassDocumentKey } from '../src/client/appearance/painter.ts'

describe('glass policy', () => {
  it('chooses the rim pseudo-element only for positioned surfaces with a free pseudo', () => {
    expect(rimPseudoFor(false, true, true)).toBe('none')
    expect(rimPseudoFor(true, true, true)).toBe('after')
    expect(rimPseudoFor(true, false, true)).toBe('before')
    expect(rimPseudoFor(true, false, false)).toBe('none')
  })

  it('keeps floating lens blur at 6px and shares the floating optical signature', () => {
    expect(liquidBlurForArea(400_000)).toBe(6)
    expect(liquidBlurForArea(400_001)).toBe(6)
    expect(liquidFilterChain('vx-lg-1', 6)).toBe('url(#vx-lg-1) blur(6px) saturate(1.20) brightness(1.01)')
    expect(liquidFilterChain('vx-lg-1', 6, true)).toBe('url(#vx-lg-1) blur(6px) saturate(1.20) brightness(1.02)')
  })

  it('excludes persistent shells and the composer; cards/inputs never lens', () => {
    expect(lensExcludedKind('surface')).toBe(true)
    expect(lensExcludedKind('sidebar')).toBe(true)
    expect(lensExcludedKind('panel')).toBe(true)
    expect(lensExcludedKind('composer')).toBe(true)
    expect(lensExcludedKind('card')).toBe(false)
    expect(lensExcludedKind('input')).toBe(false)
    expect(lensExcludedKind(null)).toBe(false)
  })

  it('grants the lens only to floating surfaces', () => {
    const base = {
      liquid: true, displacement: true, floating: true,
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
    // Raised cards/inputs never take a lens.
    expect(lensEligible({ ...base, floating: false, kind: 'card' })).toBe(false)
    expect(lensEligible({ ...base, floating: false, kind: 'input' })).toBe(false)
    expect(lensEligible({ ...base, floating: false, kind: 'composer' })).toBe(false)
  })

  it('observes geometry only for floating lens candidates and labels the surface mode', () => {
    const base = { liquid: true, displacement: true, floating: true, blocked: false, nested: false, kind: 'card' }
    expect(watchesGeometry(base)).toBe(true)
    expect(watchesGeometry({ ...base, displacement: false })).toBe(false)
    expect(watchesGeometry({ ...base, kind: 'surface' })).toBe(false)
    expect(watchesGeometry({ ...base, kind: 'sidebar' })).toBe(false)
    expect(watchesGeometry({ ...base, kind: 'panel' })).toBe(false)
    expect(watchesGeometry({ ...base, blocked: true })).toBe(false)
    expect(watchesGeometry({ ...base, liquid: false })).toBe(false)
    // Cards/inputs are raised static material with no lens.
    expect(watchesGeometry({ ...base, floating: false, kind: 'card' })).toBe(false)
    expect(watchesGeometry({ ...base, floating: false, kind: 'input' })).toBe(false)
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

  it('keeps the glass document key stable for background-only repaints and moves with material inputs', () => {
    const baseInput = { mode: 'liquid' as const, glassOn: true, bg: 'default', dark: false, backdrop: true, displacement: true }
    const base = planGlassAppearance(baseInput)
    expect(glassDocumentKey(base)).toBe(glassDocumentKey(planGlassAppearance({ ...baseInput })))
    expect(glassDocumentKey(base)).not.toBe(glassDocumentKey(planGlassAppearance({ ...baseInput, mode: 'frost' })))
    expect(glassDocumentKey(base)).not.toBe(glassDocumentKey(planGlassAppearance({ ...baseInput, dark: true })))
    expect(glassDocumentKey(base)).not.toBe(glassDocumentKey(planGlassAppearance({ ...baseInput, backdrop: false })))
    expect(glassDocumentKey(base)).not.toBe(glassDocumentKey(planGlassAppearance({ ...baseInput, bg: '雾蓝' })))
    expect(glassDocumentKey(base)).not.toBe(glassDocumentKey(planGlassAppearance({ ...baseInput, glassOn: false })))
  })
})

describe('plugin surface manifest policy', () => {
  it('classifies every manifest entry into a material role', () => {
    const roles = Object.fromEntries(PLUGIN_SURFACE_MANIFEST.map((entry) => [entry.id, pluginSurfaceRole(entry.id)]))
    expect(roles['settings-sheet']).toBe('base')
    expect(roles['composer']).toBe('raised')
    expect(roles['settings-card']).toBe('raised')
    expect(roles['small-button']).toBe('raised')
    expect(roles['inline-button']).toBe('flat')
    expect(roles['input']).toBe('raised')
    expect(roles['raised-card']).toBe('raised')
    expect(roles['popover']).toBe('floating')
    expect(roles['dialog']).toBe('floating')
    expect(roles['toast']).toBe('floating')
    expect(roles['row']).toBe('flat')
    expect(roles['row-action']).toBe('flat')
    expect(roles['table']).toBe('flat')
    expect(roles['empty']).toBe('flat')
  })

  it('keeps the composer on the host menu token, raised cards unfiltered and rows flat', () => {
    const composer = pluginSurfacePolicy('composer')
    expect(composer).toMatchObject({ role: 'raised', fill: 'host-menu', backdrop: 'host-token', lens: false, rim: 'directional', pointerHighlight: true })
    for (const kind of ['settings-card', 'small-button', 'input', 'raised-card'] as const) {
      const policy = pluginSurfacePolicy(kind)
      expect(policy.role).toBe('raised')
      expect(policy.backdrop).toBe('none')
      expect(policy.lens).toBe(false)
      expect(policy.rim).not.toBe('none')
    }
    expect(pluginSurfacePolicy('small-button')).toMatchObject({ fill: 'button', rim: 'static' })
    expect(pluginSurfacePolicy('input')).toMatchObject({ fill: 'raised', rim: 'inset' })
    expect(pluginSurfacePolicy('raised-card')).toMatchObject({ fill: 'raised', rim: 'static' })
    for (const kind of ['row', 'row-action', 'table', 'empty', 'inline-button'] as const) {
      expect(pluginSurfacePolicy(kind)).toMatchObject({ role: 'flat', fill: 'none', backdrop: 'none', lens: false, rim: 'none', pointerHighlight: false })
    }
    expect(pluginSurfacePolicy('popover')).toMatchObject({ role: 'floating', backdrop: 'floating', lens: true, rim: 'directional', pointerHighlight: true })
  })
})
