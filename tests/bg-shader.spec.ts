import { describe, expect, it } from 'vitest'
import { BG_FX_SHADER_STYLES } from '../src/protocol.ts'
import {
  DEFAULT_SHADER,
  SHADER_MAX_PIXELS,
  SHADER_STYLES,
  attachContextLoss,
  mixHex,
  resolveShaderDpr,
  resolveShaderSpec,
  resolveShaderStyle,
  SHADER_NOISE_STYLES,
  SHADER_QUALITY_LEVELS,
  shaderPalette,
  shaderQualityMinPixelRatio,
  shaderUniformsFor,
  type ShaderDocLike,
  type ShaderHostLike,
} from '../src/client/bg-shader.ts'
import { isDarkSurface } from '../src/client/palette.ts'

describe('shader preset registry', () => {
  it('keeps protocol ids and style specs in sync', () => {
    expect(Object.keys(SHADER_STYLES).sort()).toEqual([...BG_FX_SHADER_STYLES].sort())
    expect(DEFAULT_SHADER).toBe('mesh')
  })

  it('pins the styles that carry the shared noise sampler', () => {
    expect([...SHADER_NOISE_STYLES].sort()).toEqual(['grain', 'smoke', 'warp'])
  })

  it('resolves known ids and falls back to mesh for stale values', () => {
    expect(resolveShaderStyle('smoke')).toBe('smoke')
    expect(resolveShaderStyle('warp')).toBe('warp')
    expect(resolveShaderStyle('dither')).toBe('dither')
    expect(resolveShaderStyle('grain')).toBe('grain')
    expect(resolveShaderStyle('neuro')).toBe('neuro')
    expect(resolveShaderStyle('liquid')).toBe('mesh')
    expect(resolveShaderStyle('sharks')).toBe('mesh')
    expect(resolveShaderStyle(undefined)).toBe('mesh')
    for (const removed of ['rays', 'swirl', 'metaballs', 'voronoi', 'spiral']) {
      expect(resolveShaderStyle(removed), removed).toBe('mesh')
    }
  })

  it('ships defaults inside every declared range', () => {
    for (const [id, spec] of Object.entries(SHADER_STYLES)) {
      expect(spec.speed, id).toBeGreaterThanOrEqual(spec.ranges.speed.min)
      expect(spec.speed, id).toBeLessThanOrEqual(spec.ranges.speed.max)
      expect(spec.intensity, id).toBeGreaterThanOrEqual(spec.ranges.intensity.min)
      expect(spec.intensity, id).toBeLessThanOrEqual(spec.ranges.intensity.max)
      expect(spec.opacity, id).toBeGreaterThanOrEqual(spec.ranges.opacity.min)
      expect(spec.opacity, id).toBeLessThanOrEqual(spec.ranges.opacity.max)
    }
  })
})

describe('resolveShaderSpec', () => {
  it('clamps overrides into the style ranges and keeps the defaults', () => {
    expect(resolveShaderSpec('mesh', {})).toEqual({ speed: 0.5, intensity: 0.5, opacity: 0.36, strength: 0.62 })
    expect(resolveShaderSpec('mesh', { speed: 99 }).speed).toBe(1.0)
    expect(resolveShaderSpec('mesh', { intensity: -4 }).intensity).toBe(0.1)
    expect(resolveShaderSpec('mesh', { opacity: 0 }).opacity).toBe(0.06)
    expect(resolveShaderSpec('mesh', { speed: Number.NaN }).speed).toBe(0.5)
  })

  it('ships every style default on its range midpoint', () => {
    for (const [id, spec] of Object.entries(SHADER_STYLES)) {
      for (const key of ['speed', 'intensity', 'opacity'] as const) {
        const range = spec.ranges[key]
        expect(spec[key], `${id}.${key}`).toBeCloseTo((range.min + range.max) / 2, 6)
      }
    }
  })
})

describe('shader adaptive DPR and pixel budgets', () => {
  it('keeps pixel budgets in physical pixels and scales the minimum pixel ratio with DPR', () => {
    expect(SHADER_QUALITY_LEVELS.map((level) => level.maxPixels)).toEqual([4_000_000, 2_000_000, 1_000_000, 500_000])
    for (const dpr of [1, 1.5, 2]) {
      const win = { devicePixelRatio: dpr }
      const capped = Math.min(2, Math.max(1, dpr))
      expect(shaderQualityMinPixelRatio(0, win)).toBe(capped)
      expect(shaderQualityMinPixelRatio(1, win)).toBe(Math.min(capped, 0.75))
      expect(shaderQualityMinPixelRatio(2, win)).toBe(Math.min(capped, 0.5))
      expect(shaderQualityMinPixelRatio(3, win)).toBe(Math.min(capped, 0.35))
    }
  })
})

describe('mixHex / shaderPalette', () => {
  it('mixes two hex colours', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mixHex('#123456', '#123456', 0.8)).toBe('#123456')
  })

  it('keeps the page tint as the background and derives ink from the theme', () => {
    const light = shaderPalette('#e9ebee', false, 0.62)
    expect(light.back).toBe('#e9ebee')
    expect(isDarkSurface(light.ink)).toBe(true)
    const dark = shaderPalette('#14161b', true, 0.62)
    expect(dark.back).toBe('#14161b')
    // On a dark theme the ink is lighter than the surface, but still dark in
    // absolute terms — compare the two luminances instead of reusing the
    // surface threshold.
    const luma = (hex: string): number => {
      const value = Number.parseInt(hex.slice(1), 16)
      return 0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255)
    }
    expect(luma(dark.ink)).toBeGreaterThan(luma(dark.back) + 8)
  })

  it('moves the field colours further from the tint as strength grows', () => {
    const soft = shaderPalette('#e9ebee', false, 0.45)
    const strong = shaderPalette('#e9ebee', false, 0.9)
    const luma = (hex: string): number => {
      const value = Number.parseInt(hex.slice(1), 16)
      return 0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255)
    }
    expect(strong.deep).not.toBe(soft.deep)
    expect(luma(strong.deep)).toBeLessThan(luma(soft.deep))
    expect(luma(strong.deep)).toBeGreaterThan(luma(strong.ink))
  })

  it('keeps the same fixed-ΔL ink across strengths', () => {
    expect(shaderPalette('#e9ebee', false, 0.45).ink).toBe(shaderPalette('#e9ebee', false, 0.9).ink)
    expect(shaderPalette('#14161b', true, 0.45).ink).toBe(shaderPalette('#14161b', true, 0.9).ink)
  })
})

describe('shaderUniformsFor', () => {
  const palette = shaderPalette('#e9ebee', false, 0.62)

  it('uses the right colour count per shader', () => {
    expect((shaderUniformsFor('mesh', palette, 0.5).u_colors as unknown[]).length).toBe(4)
    expect((shaderUniformsFor('smoke', palette, 0.5).u_colors as unknown[]).length).toBe(3)
    expect((shaderUniformsFor('grain', palette, 0.5).u_colors as unknown[]).length).toBe(4)
    expect((shaderUniformsFor('warp', palette, 0.5).u_colors as unknown[]).length).toBe(4)
  })

  it('maps the intensity knob onto each shader parameter', () => {
    const mid = shaderUniformsFor('dither', palette, 0.5)
    const strong = shaderUniformsFor('dither', palette, 1)
    expect(Number(strong.u_pxSize)).toBeGreaterThan(Number(mid.u_pxSize))
    expect(Number(shaderUniformsFor('mesh', palette, 1).u_distortion))
      .toBeGreaterThan(Number(shaderUniformsFor('mesh', palette, 0.2).u_distortion))
    expect(Number(shaderUniformsFor('smoke', palette, 1).u_thickness))
      .toBeGreaterThan(Number(shaderUniformsFor('smoke', palette, 0.2).u_thickness))
  })

  it('maps the intensity knob onto warp and neuro', () => {
    expect(Number(shaderUniformsFor('warp', palette, 1).u_distortion))
      .toBeGreaterThan(Number(shaderUniformsFor('warp', palette, 0.2).u_distortion))
    expect(Number(shaderUniformsFor('neuro', palette, 1).u_contrast))
      .toBeGreaterThan(Number(shaderUniformsFor('neuro', palette, 0.2).u_contrast))
  })

  it('sets the tint as the dither background and the ink as the foreground', () => {
    const uniforms = shaderUniformsFor('dither', palette, 0.5)
    expect(uniforms.u_colorBack).toEqual([233 / 255, 235 / 255, 238 / 255, 1])
    expect(uniforms.u_colorFront).toBeDefined()
  })
})

describe('createShaderBackdrop without WebGL2', () => {
  it('returns null instead of throwing so the caller falls back to the character tier', () => {
    const host = {
      clientWidth: 1280,
      clientHeight: 822,
      getAttribute() { return 'animated' },
      appendChild() { return null },
      style: { getPropertyValue() { return '#e9ebee' } },
    } as unknown as ShaderHostLike
    const doc = {
      createElement() {
        return {
          clientWidth: 1280,
          clientHeight: 822,
          style: {},
          remove() {},
        }
      },
    } as unknown as ShaderDocLike
    // Import lazily so the shader module (and Paper Shaders) load once.
    return import('../src/client/bg-shader.ts').then(({ createShaderBackdrop }) => {
      expect(createShaderBackdrop({ doc, win: {}, host, style: 'mesh' })).toBeNull()
    })
  })
})

describe('DPR and context loss', () => {
  it('clamps the renderer DPR to the device ratio, never above 2', () => {
    expect(resolveShaderDpr({ devicePixelRatio: 1 })).toBe(1)
    expect(resolveShaderDpr({ devicePixelRatio: 1.25 })).toBe(1.25)
    expect(resolveShaderDpr({ devicePixelRatio: 3 })).toBe(2)
    expect(resolveShaderDpr({ devicePixelRatio: Number.NaN })).toBe(1)
    expect(resolveShaderDpr({})).toBe(1)
    expect(SHADER_MAX_PIXELS).toBe(4_000_000)
  })

  it('reports a lost context once, prevents auto-restore, and detaches cleanly', () => {
    const target = new EventTarget()
    let calls = 0
    const detach = attachContextLoss(target, () => { calls++ })
    const first = new Event('webglcontextlost', { cancelable: true })
    target.dispatchEvent(first)
    expect(first.defaultPrevented).toBe(true)
    target.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    expect(calls).toBe(1)
    detach()
    target.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    expect(calls).toBe(1)
  })
})
