/**
 * Invariant tests for the page-background layer skeleton: the layer is off
 * unless `bgFx` is enabled, the 2D-canvas gate is a real gate, the node is
 * created at most once, and unmount leaves nothing behind. The DOM is faked
 * structurally because vitest runs in a node environment and the module
 * deliberately touches only a handful of DOM operations.
 * @module @alexpeng/dsh-custom-plugin/tests/bg-layer
 */

import { describe, expect, it } from 'vitest'
import { BG_LAYER_ID, BG_VEIL_ID, applyBgVeil, bgLayerTint, decideBgFxLayer, decideBgLayer, ensureBgVeil, mountBgLayer, setBgVeilBase, setBgVeilLook, swapBgRenderer, unmountBgLayer, type BgLayerDocLike, type BgLayerElementLike } from '../src/client/bg-layer.ts'
import { DARK_CANVAS_LIGHTNESS, toDarkRamp } from '../src/client/palette.ts'

interface FakeElement extends BgLayerElementLike {
  attrs: Map<string, string>
  props: Map<string, string>
  children: FakeElement[]
  removed: boolean
}

interface FakeDoc extends BgLayerDocLike {
  nodes: FakeElement[]
}

function fakeElement(): FakeElement {
  const el: FakeElement = {
    id: '',
    className: '',
    clientWidth: 1440,
    clientHeight: 900,
    attrs: new Map<string, string>(),
    props: new Map<string, string>(),
    children: [],
    removed: false,
    setAttribute(name: string, value: string) { el.attrs.set(name, value) },
    getAttribute(name: string) { return el.attrs.get(name) ?? null },
    appendChild(node: unknown) { el.children.push(node as FakeElement); return node },
    style: {
      setProperty(name: string, value: string) { el.props.set(name, value) },
      getPropertyValue(name: string) { return el.props.get(name) ?? '' },
    },
    remove() { el.removed = true },
  }
  return el
}

function fakeDoc(): FakeDoc {
  const nodes: FakeElement[] = []
  const find = (node: FakeElement, id: string): FakeElement | null => {
    if (node.id === id && !node.removed) return node
    for (const child of node.children) {
      const hit = find(child, id)
      if (hit !== null) return hit
    }
    return null
  }
  return {
    nodes,
    body: { appendChild(node: BgLayerElementLike) { nodes.push(node as FakeElement); return node } },
    createElement() { return fakeElement() },
    getElementById(id: string) {
      for (const node of nodes) {
        const hit = find(node, id)
        if (hit !== null) return hit
      }
      return null
    },
  }
}

const CAPS = { canvas2d: true, reducedMotion: false, hidden: false }

describe('decideBgLayer', () => {
  it('is off unless bgFx is enabled, even when every capability is present', () => {
    expect(decideBgLayer(false, CAPS)).toEqual({ mount: false, reason: 'disabled' })
  })

  it('does not mount without a 2D canvas context — the body tint is the documented fallback', () => {
    expect(decideBgLayer(true, { ...CAPS, canvas2d: false })).toEqual({ mount: false, reason: 'no-canvas' })
  })

  it('animates only when motion is allowed', () => {
    expect(decideBgLayer(true, CAPS)).toEqual({ mount: true, motion: 'animated' })
  })

  it('records reduced motion as static so the renderer draws one frame and no rAF', () => {
    expect(decideBgLayer(true, { ...CAPS, reducedMotion: true })).toEqual({ mount: true, motion: 'static' })
  })

  it('pauses while the document is hidden, even with reduced motion', () => {
    expect(decideBgLayer(true, { ...CAPS, hidden: true })).toEqual({ mount: true, motion: 'paused' })
  })
})

describe('decideBgFxLayer', () => {
  const SHADER = { canvas2d: true, webgl: true, reducedMotion: false, hidden: false }

  it('keeps the disabled and no-canvas gates', () => {
    expect(decideBgFxLayer('none', SHADER)).toEqual({ mount: false, reason: 'disabled' })
    expect(decideBgFxLayer('ascii', { ...SHADER, canvas2d: false })).toEqual({ mount: false, reason: 'no-canvas' })
  })

  it('mounts the shader tier when WebGL2 is available', () => {
    expect(decideBgFxLayer('shader', SHADER)).toMatchObject({ mount: true, tier: 'shader' })
  })

  it('falls back to ASCII when WebGL is missing but 2D is available, so the user still gets a layer', () => {
    expect(decideBgFxLayer('shader', { ...SHADER, webgl: false })).toMatchObject({ mount: true, tier: 'ascii' })
  })

  it('does not mount when neither context exists', () => {
    expect(decideBgFxLayer('shader', { ...SHADER, webgl: false, canvas2d: false })).toEqual({ mount: false, reason: 'no-canvas' })
  })

  it('carries motion through the tier decision', () => {
    expect(decideBgFxLayer('shader', { ...SHADER, reducedMotion: true })).toMatchObject({ tier: 'shader', motion: 'static' })
    expect(decideBgFxLayer('shader', { ...SHADER, hidden: true })).toMatchObject({ tier: 'shader', motion: 'paused' })
  })
})

describe('swapBgRenderer', () => {
  it('builds the replacement before destroying the old renderer', () => {
    const order: string[] = []
    const current = { destroy() { order.push('destroy-old') } }
    const next = swapBgRenderer(current, () => {
      order.push('build-new')
      return { destroy() { order.push('destroy-new') } }
    })
    expect(order).toEqual(['build-new', 'destroy-old'])
    expect(next).not.toBe(current)
  })

  it('keeps the current renderer when the build fails', () => {
    const current = { destroy: () => { throw new Error('must not be called') } }
    expect(swapBgRenderer(current, () => null)).toBe(current)
  })

  it('returns the new renderer when there was nothing mounted', () => {
    const next = { destroy() {} }
    expect(swapBgRenderer(null, () => next)).toBe(next)
  })
})

describe('mountBgLayer / unmountBgLayer', () => {
  it('creates one decorative layer on body with the motion attribute and tint', () => {
    const doc = fakeDoc()
    const el = mountBgLayer(doc, { mount: true, motion: 'animated' }, '#e9ebee') as FakeElement
    expect(doc.nodes).toHaveLength(1)
    expect(el.id).toBe(BG_LAYER_ID)
    expect(el.className).toBe('vx-bg')
    expect(el.attrs.get('aria-hidden')).toBe('true')
    expect(el.attrs.get('data-vx-bg-motion')).toBe('animated')
    expect(el.props.get('--vx-bg-tint')).toBe('#e9ebee')
  })

  it('is idempotent: a repaint updates the existing node instead of duplicating it', () => {
    const doc = fakeDoc()
    mountBgLayer(doc, { mount: true, motion: 'animated' }, '#e9ebee')
    mountBgLayer(doc, { mount: true, motion: 'static' }, '#0f1117')
    expect(doc.nodes).toHaveLength(1)
    expect(doc.nodes[0].attrs.get('data-vx-bg-motion')).toBe('static')
    expect(doc.nodes[0].props.get('--vx-bg-tint')).toBe('#0f1117')
  })

  it('publishes the scene veil base and tolerates a missing layer', () => {
    const doc = fakeDoc()
    expect(() => setBgVeilBase(doc, '#c9c2cc')).not.toThrow()
    mountBgLayer(doc, { mount: true, motion: 'animated' }, '#1c1e21')
    setBgVeilBase(doc, '#c9c2cc')
    expect(doc.nodes[0].props.get('--vx-veil-base')).toBe('#c9c2cc')
  })

  it('writes the per-family veil recipe onto the veil itself', () => {
    const doc = fakeDoc()
    mountBgLayer(doc, { mount: true, motion: 'animated' }, '#1c1e21')
    setBgVeilLook(doc, { alpha: '28%', blur: '8px', feather: '28px' })
    const veil = doc.getElementById(BG_VEIL_ID) as FakeElement
    expect(veil).not.toBeNull()
    expect(veil.props.get('--vx-veil-alpha')).toBe('28%')
    expect(veil.props.get('--vx-veil-blur')).toBe('8px')
    expect(veil.props.get('--vx-veil-feather')).toBe('28px')
  })

  it('removes the node on unmount and stays a no-op afterwards', () => {
    const doc = fakeDoc()
    const el = mountBgLayer(doc, { mount: true, motion: 'animated' }, '#e9ebee') as FakeElement
    unmountBgLayer(doc)
    expect(el.removed).toBe(true)
    expect(doc.getElementById(BG_LAYER_ID)).toBeNull()
    expect(() => unmountBgLayer(doc)).not.toThrow()
  })

  it('tolerates a fresh page where the layer never existed', () => {
    const doc = fakeDoc()
    expect(() => unmountBgLayer(doc)).not.toThrow()
  })
})

describe('bg veil', () => {
  it('creates one rectangular veil inside the layer and applies the content rect', () => {
    const doc = fakeDoc()
    mountBgLayer(doc, { mount: true, motion: 'animated' }, '#e9ebee')
    applyBgVeil(doc, { x: 280, y: 0, w: 1000, h: 822 }, true)
    const veil = doc.getElementById(BG_VEIL_ID) as FakeElement
    expect(veil).not.toBeNull()
    expect(veil.className).toBe('vx-bg-veil')
    expect(veil.attrs.get('aria-hidden')).toBe('true')
    expect(veil.props.get('left')).toBe('280px')
    expect(veil.props.get('top')).toBe('0px')
    expect(veil.props.get('width')).toBe('1000px')
    expect(veil.props.get('height')).toBe('822px')
    expect(veil.props.get('opacity')).toBe('1')
  })

  it('reuses the veil and hides it when the content zone is off', () => {
    const doc = fakeDoc()
    mountBgLayer(doc, { mount: true, motion: 'animated' }, '#e9ebee')
    applyBgVeil(doc, { x: 280, y: 0, w: 1000, h: 822 }, true)
    applyBgVeil(doc, { x: 56, y: 0, w: 1224, h: 822 }, true)
    const veil = doc.getElementById(BG_VEIL_ID) as FakeElement
    expect(veil.props.get('left')).toBe('56px')
    applyBgVeil(doc, null, false)
    expect(veil.props.get('opacity')).toBe('0')
  })

  it('does nothing before the background layer exists', () => {
    const doc = fakeDoc()
    expect(ensureBgVeil(doc)).toBeNull()
    expect(() => applyBgVeil(doc, { x: 0, y: 0, w: 100, h: 100 }, true)).not.toThrow()
    expect(doc.getElementById(BG_VEIL_ID)).toBeNull()
  })
})

describe('bgLayerTint', () => {
  it('uses the selected palette family in light mode', () => {
    expect(bgLayerTint('雾蓝', false)).toBe('#E8EDF2')
  })

  it('derives the same family onto the dark ramp in dark mode', () => {
    expect(bgLayerTint('雾蓝', true)).toBe(toDarkRamp('#E8EDF2', DARK_CANVAS_LIGHTNESS))
  })

  it('falls back to the shell base fill for "default" and unknown names', () => {
    // The neutral tint is the shell's own base fill (`#f8f9fb`): the backdrop
    // token set paints that fill at a low alpha over this canvas, so any other
    // tint shifts the whole page instead of only showing ink.
    expect(bgLayerTint('default', false)).toBe('#f8f9fb')
    expect(bgLayerTint('default', true)).toBe('#0f1117')
    expect(bgLayerTint('no-such-family', false)).toBe('#f8f9fb')
    expect(bgLayerTint('no-such-family', true)).toBe('#0f1117')
  })
})
