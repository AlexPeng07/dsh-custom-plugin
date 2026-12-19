/**
 * Unit tests for the per-surface liquid-glass filter: the size-adaptive
 * geometry, the deterministic filter id, the displacement map and the markup
 * of the single achromatic displacement pass.
 * @module @alexpeng/dsh-custom-plugin/tests/glass-filter
 */

import { describe, expect, it } from 'vitest'
import {
  buildLiquidFilterMarkup,
  buildLiquidMap,
  liquidFilterId,
  liquidGeometry,
  liquidMapSize,
  LIQUID_BASE_BEVEL,
  LIQUID_BASE_SHIFT,
  LIQUID_FLOATING_BEVEL,
  LIQUID_FLOATING_SHIFT,
  LIQUID_MAP_MAX_PIXELS,
  type LiquidCanvasLike,
} from '../src/client/glass/liquid-filter.ts'

interface FakeCanvas extends LiquidCanvasLike {
  image: { data: Uint8ClampedArray } | null
}

function fakeCanvas(): FakeCanvas {
  const canvas: FakeCanvas = {
    width: 0,
    height: 0,
    image: null,
    getContext(id: '2d') {
      if (id !== '2d') return null
      return {
        createImageData(width: number, height: number) {
          canvas.image = { data: new Uint8ClampedArray(width * height * 4) }
          return canvas.image
        },
        putImageData() { /* the caller already wrote into `image` */ },
      }
    },
    toDataURL() { return 'data:image/png;base64,AAAA' },
  }
  return canvas
}

describe('liquid geometry', () => {
  it('uses the material-spec lens geometry: base 6/2, floating 8/4', () => {
    const base = liquidGeometry(380, 300, 16, 'base')
    const floating = liquidGeometry(380, 300, 16, 'floating')
    expect(base.bevel).toBe(LIQUID_BASE_BEVEL)
    expect(base.scale).toBe(LIQUID_BASE_SHIFT * 4)
    expect(floating.bevel).toBe(LIQUID_FLOATING_BEVEL)
    expect(floating.scale).toBe(LIQUID_FLOATING_SHIFT * 4)
  })

  it('clamps the radius to half the shorter side and never returns a tiny box', () => {
    const tiny = liquidGeometry(2, 2, 40)
    expect(tiny.width).toBe(8)
    expect(tiny.height).toBe(8)
    expect(tiny.radius).toBeLessThanOrEqual(4)
  })

  it('lands the outermost displacement on the spec shift (4px floating, 2px base)', () => {
    expect(liquidGeometry(380, 300, 16).scale / 4).toBe(LIQUID_FLOATING_SHIFT)
    expect(liquidGeometry(380, 300, 16, 'base').scale / 4).toBe(LIQUID_BASE_SHIFT)
  })
})

describe('liquid filter id', () => {
  it('is deterministic per geometry and separates different geometries', () => {
    const a = liquidGeometry(380, 300, 16)
    const b = liquidGeometry(380, 300, 16)
    const c = liquidGeometry(381, 300, 16)
    expect(liquidFilterId(a)).toBe(liquidFilterId(b))
    expect(liquidFilterId(a)).not.toBe(liquidFilterId(c))
    expect(liquidFilterId(a)).toMatch(/^vx-lg-/)
  })
})

describe('liquid displacement map', () => {
  it('keeps the middle neutral, bends the rim and never writes a transparent pixel', () => {
    const g = liquidGeometry(120, 90, 14)
    const canvas = fakeCanvas()
    const href = buildLiquidMap(g, canvas)
    expect(href).toBe('data:image/png;base64,AAAA')
    const image = canvas.image
    expect(image).not.toBeNull()
    const data = image?.data ?? new Uint8ClampedArray(0)
    const at = (x: number, y: number): [number, number, number, number] => {
      const i = (y * canvas.width + x) * 4
      return [data[i], data[i + 1], data[i + 2], data[i + 3]]
    }
    // Centre: no displacement at all.
    const centre = at(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2))
    expect(centre[0]).toBe(128)
    expect(centre[1]).toBe(128)
    // Left edge: the x normal points outwards (below 128), the y normal is flat.
    const left = at(0, Math.floor(canvas.height / 2))
    expect(left[0]).toBeLessThan(128)
    expect(Math.abs(left[1] - 128)).toBeLessThanOrEqual(2)
    // Every pixel keeps alpha 255 — Chromium premultiplies transparent PNGs to
    // zeros, which turns the map into a plain shift instead of a lens.
    for (let i = 3; i < data.length; i += 4) expect(data[i]).toBe(255)
  })

  it('samples large surfaces below their pixel size', () => {
    const big = liquidGeometry(1600, 1200, 24)
    const size = liquidMapSize(big)
    expect(size.scale).toBeLessThan(1)
    expect(size.width * size.height).toBeLessThanOrEqual(LIQUID_MAP_MAX_PIXELS + 1)
    const small = liquidMapSize(liquidGeometry(320, 200, 12))
    expect(small.scale).toBe(1)
  })
})

describe('liquid filter markup', () => {
  it('displaces the backdrop once, achromatically, and outputs only the result', () => {
    const g = liquidGeometry(380, 300, 16)
    const markup = buildLiquidFilterMarkup('vx-lg-test', g, 'data:image/png;base64,AAAA')
    expect(markup).toContain('<filter id="vx-lg-test"')
    expect(markup).toContain('filterUnits="userSpaceOnUse"')
    expect(markup).toContain('primitiveUnits="userSpaceOnUse"')
    expect(markup).toContain('color-interpolation-filters="sRGB"')
    expect(markup).toContain(`width="${g.width}" height="${g.height}"`)
    expect(markup).toContain('preserveAspectRatio="none"')
    // One displacement pass: a channel split showed up as a coloured fringe on
    // card edges, so the filter must stay achromatic.
    const scales = Array.from(markup.matchAll(/scale="([0-9.]+)"/g)).map((m) => Number(m[1]))
    expect(scales).toEqual([g.scale])
    expect(markup.match(/<feDisplacementMap/g)).toHaveLength(1)
    expect(markup.match(/<feColorMatrix/g)).toBeNull()
    expect(markup).not.toContain('<feBlend')
    // Only the softened result is merged; the map itself never reaches output.
    expect(markup).toContain('<feMerge><feMergeNode in="soft"/></feMerge>')
    expect(markup).not.toContain('feMergeNode in="map"')
  })
})
