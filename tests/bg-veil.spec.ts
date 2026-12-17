// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { bgFocusRectFor, measureContentZone, sameBgVeilRect } from '../src/client/features/bg-veil.ts'

function setViewport(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
}

function setRect(el: Element, left: number, top: number, width: number, height: number): void {
  const rect = {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => rect })
}

afterEach(() => {
  document.body.innerHTML = ''
  setViewport(1024, 768)
})

describe('measureContentZone', () => {
  it('returns the centre column between the sidebar and the chat column', () => {
    setViewport(1280, 822)
    document.body.innerHTML = '<div id="frame"><div id="side"></div><div id="center"><div id="composer" role="textbox"></div></div></div>'
    const frame = document.getElementById('frame')!
    const side = document.getElementById('side')!
    const center = document.getElementById('center')!
    const composer = document.getElementById('composer')!
    setRect(frame, 0, 0, 1280, 822)
    setRect(side, 0, 0, 280, 822)
    setRect(center, 280, 0, 1000, 822)
    setRect(composer, 420, 700, 708, 64)

    const zone = measureContentZone(document, window)
    expect(zone?.element).toBe(center)
    expect(zone?.rect).toEqual({ x: 280, y: 0, w: 1000, h: 822 })
  })

  it('falls back to the full viewport when there is no side column', () => {
    setViewport(1280, 822)
    document.body.innerHTML = '<div id="frame"><div id="center"><div id="composer" role="textbox"></div></div></div>'
    const frame = document.getElementById('frame')!
    const center = document.getElementById('center')!
    const composer = document.getElementById('composer')!
    setRect(frame, 0, 0, 1280, 822)
    setRect(center, 0, 0, 1280, 822)
    setRect(composer, 286, 700, 708, 64)

    const zone = measureContentZone(document, window)
    expect(zone?.element).toBe(document.documentElement)
    expect(zone?.rect).toEqual({ x: 0, y: 0, w: 1280, h: 822 })
  })

  it('ignores narrow or off-viewport textboxes and returns null without one', () => {
    setViewport(1280, 822)
    document.body.innerHTML = '<div role="textbox" id="narrow"></div>'
    setRect(document.getElementById('narrow')!, 10, 10, 120, 32)
    expect(measureContentZone(document, window)).toBeNull()

    document.body.innerHTML = '<div id="frame"><div id="center"><div role="textbox" id="composer"></div></div></div>'
    const composer = document.getElementById('composer')!
    setRect(composer, 420, 850, 708, 64)
    expect(measureContentZone(document, window)).toBeNull()
  })
})

describe('veil rect helpers', () => {
  it('compares rects with sub-pixel tolerance', () => {
    const base = { x: 1, y: 2, w: 300, h: 200 }
    expect(sameBgVeilRect(base, { x: 1.005, y: 2, w: 300, h: 200 })).toBe(true)
    expect(sameBgVeilRect(base, { x: 1.02, y: 2, w: 300, h: 200 })).toBe(false)
    expect(sameBgVeilRect(base, null)).toBe(false)
    expect(sameBgVeilRect(null, null)).toBe(true)
  })

  it('maps the document element to the viewport and elements to their box', () => {
    setViewport(1280, 822)
    expect(bgFocusRectFor(document.documentElement, document, window)).toEqual({ x: 0, y: 0, w: 1280, h: 822 })
    const node = document.createElement('div')
    document.body.appendChild(node)
    setRect(node, 280, 10, 1000, 800)
    expect(bgFocusRectFor(node, document, window)).toEqual({ x: 280, y: 10, w: 1000, h: 800 })
  })
})
