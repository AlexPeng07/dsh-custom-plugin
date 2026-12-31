/**
 * Unit tests for host surface discovery: the computed-colour parser, the fill
 * matcher and the geometry classifier. The DOM walk itself needs a document and
 * is covered by the live verification, not here.
 * @module @alexpeng/dsh-custom-plugin/tests/host-surfaces
 */

import { describe, expect, it } from 'vitest'
import { HOST_COMPOSER_SEAT_SELECTOR, HOST_COMPOSER_SELECTOR, HOST_STRUCTURAL_SHELL_SELECTOR, PLUGIN_SURFACE_MANIFEST, classifyContainer, dropNestedSurfaces, keepsHostSurface, matchesFill, parseCssColor, suppressesDescendants, type HostGlassKind } from '../src/client/glass/host-surfaces.ts'

const viewport = { width: 1280, height: 800 }

describe('parseCssColor', () => {
  it('reads every shape Chromium returns for a computed background', () => {
    expect(parseCssColor('rgb(255, 255, 255)')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseCssColor('rgba(255, 255, 255, 0.62)')).toEqual({ r: 255, g: 255, b: 255, a: 0.62 })
    expect(parseCssColor('rgba(255 255 255 / 0.62)')).toEqual({ r: 255, g: 255, b: 255, a: 0.62 })
    expect(parseCssColor('color(srgb 1 1 1 / 0.5)')).toEqual({ r: 255, g: 255, b: 255, a: 0.5 })
    // Percent channels and a percent alpha, as Chromium emits for color-mix().
    expect(parseCssColor('color(srgb 100% 100% 100% / 62%)')).toEqual({ r: 255, g: 255, b: 255, a: 0.62 })
    expect(parseCssColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 })
  })

  it('reports unknown colour spaces as unknown instead of guessing', () => {
    expect(parseCssColor('oklch(0.5 0.1 200)')).toBeNull()
    expect(parseCssColor('')).toBeNull()
    expect(parseCssColor('none')).toBeNull()
  })
})

describe('matchesFill', () => {
  const fills = [{ r: 255, g: 255, b: 255, a: 0.62 }, { r: 249, g: 250, b: 251, a: 0.6 }]

  it('accepts a computed colour that equals an installed fill', () => {
    expect(matchesFill({ r: 255, g: 255, b: 255, a: 0.62 }, fills)).toBe(true)
    expect(matchesFill({ r: 254, g: 255, b: 255, a: 0.62 }, fills)).toBe(true)
  })

  it('rejects an opaque fill and a different alpha', () => {
    expect(matchesFill({ r: 255, g: 255, b: 255, a: 1 }, fills)).toBe(false)
    expect(matchesFill({ r: 255, g: 255, b: 255, a: 0.5 }, fills)).toBe(false)
    expect(matchesFill({ r: 20, g: 20, b: 20, a: 0.62 }, fills)).toBe(false)
  })
})

describe('keepsHostSurface', () => {
  it('leaves a host surface that ships its own blur alone in both materials', () => {
    // The official host material (menu/popover/composer tokens) already owns
    // the filter; tagging it would stack a second filter layer.
    expect(keepsHostSurface(false, false, 'blur(40px) saturate(150%)')).toBe(false)
    expect(keepsHostSurface(false, true, 'blur(40px) saturate(150%)')).toBe(false)
    expect(keepsHostSurface(false, false, 'none')).toBe(true)
    expect(keepsHostSurface(false, true, 'none')).toBe(true)
    expect(keepsHostSurface(false, false, '')).toBe(true)
  })

  it('never drops a surface it already tagged, even though that tag supplies the blur', () => {
    // The regression: after tagging, the element's computed backdrop-filter is
    // our own blur, so a re-scan used to classify it as host-provided and
    // untag it 250 ms later (live Desktop 0.2.2-rc.5).
    expect(keepsHostSurface(true, false, 'blur(30px) saturate(1.4)')).toBe(true)
    expect(keepsHostSurface(true, true, 'blur(30px) saturate(1.4)')).toBe(true)
  })

  it('re-evaluates an already tagged surface when the material switches liquid -> frost', () => {
    expect(keepsHostSurface(true, false, 'blur(40px) saturate(150%)', true)).toBe(false)
    expect(keepsHostSurface(true, false, 'none', true)).toBe(true)
    expect(keepsHostSurface(true, true, 'blur(40px)', true)).toBe(false)
  })
})

describe('nested surface suppression', () => {
  it('lets the filter-free persistent shells keep the cards and inputs inside them', () => {
    // The frame, sidebar and panel carry no backdrop-filter in either
    // material, so a card/input inside them is a separate glass surface and
    // must stay discoverable (cards take a lens on hover/focus).
    expect(suppressesDescendants('surface')).toBe(false)
    expect(suppressesDescendants('sidebar')).toBe(false)
    expect(suppressesDescendants('panel')).toBe(false)
    expect(suppressesDescendants('card')).toBe(true)
    expect(suppressesDescendants('dialog')).toBe(true)
    expect(suppressesDescendants('menu')).toBe(true)
  })

  it('keeps a card inside a panel and still drops a card inside a card', () => {
    const frame = {} as Element
    const sidebar = {} as Element
    const panel = {} as Element
    const card = {} as Element
    const nested = {} as Element
    const nodes = new Map<Element, { kind: HostGlassKind; floating: boolean }>([
      [frame, { kind: 'surface', floating: false }],
      [sidebar, { kind: 'sidebar', floating: false }],
      [panel, { kind: 'panel', floating: false }],
      [card, { kind: 'card', floating: false }],
      [nested, { kind: 'card', floating: false }],
    ])
    const parents = new Map<Element, Element | null>([
      [frame, null], [sidebar, frame], [panel, frame], [card, panel], [nested, card],
    ])
    dropNestedSurfaces(nodes, (el) => parents.get(el) ?? null)
    expect(nodes.has(frame)).toBe(true)
    expect(nodes.has(sidebar)).toBe(true)
    expect(nodes.has(panel)).toBe(true)
    expect(nodes.has(card)).toBe(true)
    expect(nodes.has(nested)).toBe(false)
  })

  it('drops a non-floating surface nested inside a floating panel', () => {
    const dialog = {} as Element
    const card = {} as Element
    const nodes = new Map<Element, { kind: HostGlassKind; floating: boolean }>([
      [dialog, { kind: 'panel', floating: true }],
      [card, { kind: 'sidebar', floating: false }],
    ])
    const parents = new Map<Element, Element | null>([[dialog, null], [card, dialog]])
    dropNestedSurfaces(nodes, (el) => parents.get(el) ?? null)
    expect(nodes.has(dialog)).toBe(true)
    expect(nodes.has(card)).toBe(false)
  })
})

describe('classifyContainer', () => {
  it('names the shell frame, the sidebar and a large panel', () => {
    expect(classifyContainer({ width: 1280, height: 800 }, viewport, false)).toBe('surface')
    expect(classifyContainer({ width: 260, height: 760 }, viewport, false)).toBe('sidebar')
    expect(classifyContainer({ width: 900, height: 700 }, viewport, false)).toBe('panel')
    // With the sidebar collapsed the centre panel spans 95.6% of the viewport;
    // it is still a panel, not a second full-window frame.
    expect(classifyContainer({ width: 1224, height: 822 }, { width: 1280, height: 822 }, false)).toBe('panel')
  })

  it('falls back to input and card for the smaller surfaces', () => {
    expect(classifyContainer({ width: 720, height: 120 }, viewport, true)).toBe('input')
    expect(classifyContainer({ width: 320, height: 180 }, viewport, false)).toBe('card')
  })

  it('ignores anything too small to be a surface', () => {
    expect(classifyContainer({ width: 40, height: 30 }, viewport, false)).toBeNull()
    expect(classifyContainer({ width: 0, height: 0 }, viewport, false)).toBeNull()
  })
})

describe('plugin surface manifest and host anchors', () => {
  it('keeps the composer card and seat as distinct host anchors', () => {
    expect(HOST_COMPOSER_SELECTOR).toBe('[data-composer-card]')
    expect(HOST_COMPOSER_SEAT_SELECTOR).toBe('[data-composer-seat]')
    expect(HOST_STRUCTURAL_SHELL_SELECTOR).toContain(HOST_COMPOSER_SEAT_SELECTOR)
    expect(PLUGIN_SURFACE_MANIFEST.some((entry) => entry.id === 'composer' && entry.selector.includes("data-vx-glass='composer'"))).toBe(true)
  })

  it('lists every plugin-owned surface family exactly once', () => {
    const ids = PLUGIN_SURFACE_MANIFEST.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ['settings-sheet', 'settings-card', 'composer', 'popover', 'dialog', 'toast', 'small-button', 'inline-button', 'input', 'raised-card', 'row', 'row-action', 'table', 'empty'] as const) {
      expect(ids).toContain(id)
    }
    const small = PLUGIN_SURFACE_MANIFEST.find((entry) => entry.id === 'small-button')?.selector ?? ''
    for (const cls of ['.vx-foot-btn', '.vx-button-secondary']) expect(small).toContain(cls)
    const inline = PLUGIN_SURFACE_MANIFEST.find((entry) => entry.id === 'inline-button')?.selector ?? ''
    for (const cls of ['.vx-header-btn', '.vx-balance-text', '.vx-chip', '.vx-mmd-btn', '.vx-mmd-live', '.md-code-block button']) expect(inline).toContain(cls)
    expect(small).not.toContain('.vx-header-btn')
    expect(small).not.toContain('.vx-balance-text')
    expect(small).not.toContain('.vx-chip')
    expect(small).not.toContain('.vx-mmd-btn')
  })
})
