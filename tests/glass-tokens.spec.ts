/**
 * Unit tests for the glass token set: what "glass is on" installs on the host,
 * which fills the surface scanner may recognise, and the ambient / noise
 * recipes.
 * @module @alexpeng/dsh-custom-plugin/tests/glass-tokens
 */

import { describe, expect, it } from 'vitest'
import { BACKDROP_ALPHA_BASE, BACKDROP_ALPHA_LAYER1, BACKDROP_ALPHA_SIDEBAR, BACKDROP_ALPHA_SIDEBAR_LIQUID } from '../src/client/palette.ts'
import {
  ambientBackground,
  GLASS_ALPHA,
  GLASS_TOKEN_OF,
  glassFillColors,
  glassTokenSet,
  noiseDataUrl,
  parseRgba,
  type GlassSurfaceKey,
} from '../src/client/glass/glass-tokens.ts'

const family = { base: '#e8edf2', tab: '#d4dde6', darkBase: '#1b1f26', darkTab: '#22262d' }

describe('glass token set', () => {
  it('installs nothing while glass is off', () => {
    expect(glassTokenSet({ mode: 'off', family: null, backdrop: false, hostSurfaces: true })).toBeNull()
  })

  it('lowers every host fill to a translucent alpha of its own colour', () => {
    const set = glassTokenSet({ mode: 'frost', family: null, backdrop: false, hostSurfaces: true })
    expect(set).not.toBeNull()
    for (const key of Object.keys(GLASS_TOKEN_OF) as GlassSurfaceKey[]) {
      const entry = set?.[GLASS_TOKEN_OF[key]]
      expect(entry, key).toBeDefined()
      const light = parseRgba(entry?.light ?? '')
      const dark = parseRgba(entry?.dark ?? '')
      expect(light, key).not.toBeNull()
      expect(dark, key).not.toBeNull()
      // A fill at ~1.0 alpha is the bug this whole change exists to remove.
      expect(light?.a ?? 1, key).toBeLessThan(0.9)
      expect(dark?.a ?? 1, key).toBeLessThan(0.9)
      expect(light?.a ?? 0, key).toBeGreaterThan(0.2)
    }
  })

  it('keeps liquid clearer than frost on every floating surface', () => {
    const frost = glassTokenSet({ mode: 'frost', family: null, backdrop: false, hostSurfaces: true })
    const liquid = glassTokenSet({ mode: 'liquid', family: null, backdrop: false, hostSurfaces: true })
    const content: GlassSurfaceKey[] = ['base', 'layer1', 'sidebar']
    for (const key of Object.keys(GLASS_TOKEN_OF) as GlassSurfaceKey[]) {
      if (content.includes(key)) continue
      const a = parseRgba(frost?.[GLASS_TOKEN_OF[key]].light ?? '')?.a ?? 0
      const b = parseRgba(liquid?.[GLASS_TOKEN_OF[key]].light ?? '')?.a ?? 0
      expect(b, key).toBeLessThan(a)
      expect(b, key).toBeCloseTo(GLASS_ALPHA.liquid[key], 5)
    }
  })

  it('touches only the three content tokens when host surfaces are excluded', () => {
    const set = glassTokenSet({ mode: 'frost', family: null, backdrop: false, hostSurfaces: false })
    expect(Object.keys(set ?? {}).sort()).toEqual([
      '--dsw-alias-bg-base',
      '--dsw-alias-bg-layer-1',
      '--dsw-specific-sidebar-fill',
    ])
    expect(set?.['--dsw-mask-blur']).toBeUndefined()
  })

  it('keeps the calibrated backdrop alphas on the stacked content tokens and single-layer translucent chrome in liquid', () => {
    // The shell stacks base + layer1, so their product is the transmission of
    // whatever is behind the page. The sidebar token is the only chrome layer
    // (titlebar pseudo + sidebar root; frame/sidebar column are cleared), so it
    // stays translucent to let the page animation show through.
    for (const backdrop of [false, true]) {
      const set = glassTokenSet({ mode: 'liquid', family: null, backdrop, hostSurfaces: true })
      expect(parseRgba(set?.['--dsw-alias-bg-base'].light ?? '')?.a).toBe(BACKDROP_ALPHA_BASE)
      expect(parseRgba(set?.['--dsw-alias-bg-layer-1'].light ?? '')?.a).toBe(BACKDROP_ALPHA_LAYER1)
      const sidebar = parseRgba(set?.['--dsw-specific-sidebar-fill'].light ?? '')
      expect(sidebar?.a).toBe(BACKDROP_ALPHA_SIDEBAR_LIQUID)
      expect(sidebar?.r).toBe(0xf9)
      expect(parseRgba(set?.['--dsw-specific-sidebar-fill'].dark ?? '')?.r).toBe(0x1b)
      expect(parseRgba(set?.['--dsw-specific-sidebar-fill'].dark ?? '')?.a).toBe(BACKDROP_ALPHA_SIDEBAR)
      // The floating surfaces keep the material alpha even over a renderer.
      expect(parseRgba(set?.['--dsw-alias-bg-layer-2'].light ?? '')?.a).toBe(GLASS_ALPHA.liquid.layer2)
    }
    // Frost keeps the translucent sidebar fill it shipped with.
    const frost = glassTokenSet({ mode: 'frost', family: null, backdrop: true, hostSurfaces: true })
    expect(parseRgba(frost?.['--dsw-specific-sidebar-fill'].light ?? '')?.a).toBe(BACKDROP_ALPHA_SIDEBAR)
  })

  it('tints the liquid sidebar chrome to the selected palette canvas (no seam, still translucent)', () => {
    const liquid = glassTokenSet({ mode: 'liquid', family, backdrop: false, hostSurfaces: true })
    const sidebar = parseRgba(liquid?.['--dsw-specific-sidebar-fill'].light ?? '')
    const base = parseRgba(liquid?.['--dsw-alias-bg-base'].light ?? '')
    // Translucent chrome uses the same RGB as the palette canvas/base token.
    expect(sidebar?.a).toBe(BACKDROP_ALPHA_SIDEBAR_LIQUID)
    expect(sidebar?.r).toBe(base?.r)
    expect(sidebar?.g).toBe(base?.g)
    expect(sidebar?.b).toBe(base?.b)
    expect(sidebar?.r).toBe(0xe8)
    // Dark chrome follows the dark canvas ramp (not the neutral host grey).
    expect(parseRgba(liquid?.['--dsw-specific-sidebar-fill'].dark ?? '')?.r).toBeLessThan(60)
    // Neutral default still uses the host chrome colour.
    const neutral = glassTokenSet({ mode: 'liquid', family: null, backdrop: false, hostSurfaces: true })
    expect(parseRgba(neutral?.['--dsw-specific-sidebar-fill'].light ?? '')?.r).toBe(0xf9)
  })

  it('tints the content tokens with the palette family and keeps its dark ramp', () => {
    const set = glassTokenSet({ mode: 'frost', family, backdrop: false, hostSurfaces: true })
    expect(parseRgba(set?.['--dsw-alias-bg-base'].light ?? '')?.r).toBe(0xe8)
    expect(parseRgba(set?.['--dsw-alias-bg-base'].dark ?? '')?.r).toBe(0x1b)
    expect(parseRgba(set?.['--dsw-specific-sidebar-fill'].light ?? '')?.r).toBe(0xd4)
  })

  it('opens the mask blur only when host surfaces join, and keeps liquid lighter', () => {
    const withHost = glassTokenSet({ mode: 'frost', family: null, backdrop: false, hostSurfaces: true })
    expect(withHost?.['--dsw-mask-blur'].light).toContain('blur(16px)')
    // The settings panel itself is now clear; a 16px mask blur behind it
    // stacks into fog, so liquid only softens the page a little.
    const liquid = glassTokenSet({ mode: 'liquid', family: null, backdrop: false, hostSurfaces: true })
    expect(liquid?.['--dsw-mask-blur'].light).toContain('blur(2px)')
  })

  it('overrides the host official menu/popover/composer tokens only in liquid', () => {
    const frost = glassTokenSet({ mode: 'frost', family: null, backdrop: false, hostSurfaces: true })
    const liquid = glassTokenSet({ mode: 'liquid', family: null, backdrop: false, hostSurfaces: true })
    expect(frost?.['--dsw-menu-surface-fill']).toBeDefined()
    // Frost keeps the host's original menu blur/specific-menu tokens.
    expect(frost?.['--dsw-menu-backdrop-filter']).toBeUndefined()
    expect(frost?.['--dsw-specific-menu']).toBeUndefined()
    expect(liquid?.['--dsw-specific-menu']).toEqual(liquid?.['--dsw-menu-surface-fill'])
    expect(liquid?.['--dsw-menu-backdrop-filter'].light).toBe('blur(6px) saturate(1.20) brightness(1.01)')
    expect(liquid?.['--dsw-menu-backdrop-filter'].dark).toBe('blur(6px) saturate(1.20) brightness(1.02)')
    expect(glassTokenSet({ mode: 'liquid', family: null, backdrop: false, hostSurfaces: false })?.['--dsw-specific-menu']).toBeUndefined()
  })
})

describe('glass fill colours', () => {
  it('reports every fill the set installed, per theme', () => {
    const set = glassTokenSet({ mode: 'frost', family: null, backdrop: false, hostSurfaces: true })
    const light = glassFillColors(set, false)
    const dark = glassFillColors(set, true)
    expect(light.length).toBe(Object.keys(GLASS_TOKEN_OF).length)
    expect(dark.length).toBe(light.length)
    expect(light.every((c) => c.a < 0.985)).toBe(true)
    expect(light[0]).not.toEqual(dark[0])

    // Liquid's single-layer sidebar chrome is translucent too, so every fill in
    // the set is both discoverable by the scanner and safe to back-filter.
    const liquid = glassTokenSet({ mode: 'liquid', family: null, backdrop: false, hostSurfaces: true })
    const liquidLight = glassFillColors(liquid, false)
    expect(liquidLight.length).toBe(Object.keys(GLASS_TOKEN_OF).length)
    expect(liquidLight.every((c) => c.a < 0.985)).toBe(true)
  })

  it('reports nothing when glass is off', () => {
    expect(glassFillColors(null, false)).toEqual([])
  })
})

describe('parseRgba', () => {
  it('reads the shapes this module emits', () => {
    expect(parseRgba('rgba(255,255,255,0.62)')).toEqual({ r: 255, g: 255, b: 255, a: 0.62 })
    expect(parseRgba('rgb(12, 34, 56)')).toEqual({ r: 12, g: 34, b: 56, a: 1 })
    expect(parseRgba('rgba(255 255 255 / 0.5)')).toEqual({ r: 255, g: 255, b: 255, a: 0.5 })
    expect(parseRgba('not-a-colour')).toBeNull()
  })
})

describe('ambient and noise recipes', () => {
  it('paints six soft colour fields over the page tint', () => {
    const light = ambientBackground('#f8f9fb', false)
    expect(light.match(/radial-gradient/g)).toHaveLength(6)
    expect(light.endsWith('linear-gradient(180deg, #f8f9fb, #f8f9fb)')).toBe(true)
    const dark = ambientBackground('#0f1117', true)
    expect(dark).not.toBe(light)
    expect(dark.endsWith('linear-gradient(180deg, #0f1117, #0f1117)')).toBe(true)
  })

  it('ships a monochrome fractal-noise grain as a data URL', () => {
    const url = noiseDataUrl()
    expect(url.startsWith('url("data:image/svg+xml,')).toBe(true)
    expect(decodeURIComponent(url)).toContain('feTurbulence')
  })
})
