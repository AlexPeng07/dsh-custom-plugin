import { describe, expect, it } from 'vitest'
import { BG_FX_ASCII_PRESETS, BG_FX_SHADER_STYLES } from '../src/protocol.ts'
import {
  BG_OPACITY_DEFAULT,
  DEFAULT_SCENE,
  SCENE_FONT_FAMILY,
  SCENE_PRESETS,
  createSceneBackdrop,
  resolveScenePreset,
  resolveSceneSpec,
  sameSceneResolved,
  sceneLook,
  sceneMotion,
  scenePalette,
  scenePresetForTheme,
  sceneSetOptionsPatch,
  sceneVeilBase,
  sceneVeilLook,
  type SceneHostLike,
} from '../src/client/bg-scene.ts'
import { inkFor } from '../src/client/palette.ts'

const GLYPH_SCENES = [
  'reef', 'night', 'turtle', 'manta', 'dolphin', 'seahorse', 'hammerhead',
  'koi', 'starlings', 'fireflies', 'city', 'servers',
] as const
const ASCII_INK_SCENES = ['sharks'] as const

describe('scene preset registry', () => {
  it('keeps protocol ids and renderer specs in sync', () => {
    expect(Object.keys(SCENE_PRESETS).sort()).toEqual([...BG_FX_ASCII_PRESETS].sort())
    expect(SCENE_PRESETS[DEFAULT_SCENE].kind).toBe('ink')
  })

  it('resolves known ids and falls back to sharks for stale values', () => {
    expect(resolveScenePreset('reef')).toBe('reef')
    expect(resolveScenePreset('turtle')).toBe('turtle')
    expect(resolveScenePreset('koi')).toBe('koi')
    expect(resolveScenePreset('jellyfish')).toBe('sharks')
    expect(resolveScenePreset('robots')).toBe('sharks')
    expect(resolveScenePreset('dog')).toBe('sharks')
    expect(resolveScenePreset('tang')).toBe('sharks')
    expect(resolveScenePreset('ocean')).toBe('sharks')
    expect(resolveScenePreset(undefined)).toBe('sharks')
  })

  it('ships 13 monochrome scenes: 8 ink, 5 ambient, all rendering in both themes', () => {
    const kinds = Object.values(SCENE_PRESETS).map((spec) => spec.kind)
    expect(kinds.filter((kind) => kind === 'ink')).toHaveLength(8)
    expect(kinds.filter((kind) => kind === 'ambient')).toHaveLength(5)
    for (const id of GLYPH_SCENES) expect(SCENE_PRESETS[id].kind, id).toBeDefined()
    for (const id of ['koi', 'starlings', 'fireflies', 'city', 'servers'] as const) {
      expect(SCENE_PRESETS[id].kind).toBe('ambient')
      expect('theme' in SCENE_PRESETS[id]).toBe(false)
    }
  })

  it('keeps the authored DPR caps: 2× ascii ink, 1.5× glyph simulations', () => {
    for (const id of ASCII_INK_SCENES) expect(SCENE_PRESETS[id].maxDpr, id).toBe(2)
    for (const id of GLYPH_SCENES) expect(SCENE_PRESETS[id].maxDpr, id).toBe(1.5)
  })

  it('keeps every preset (including the 夜色 group) in light mode without falling back', () => {
    for (const id of GLYPH_SCENES) {
      expect(scenePresetForTheme(id, false)).toBe(id)
      expect(scenePresetForTheme(id, true)).toBe(id)
    }
    expect(scenePresetForTheme('sharks', false)).toBe('sharks')
    expect(scenePresetForTheme('sharks', true)).toBe('sharks')
  })

  it('ships every default exactly on its range midpoint and inside the range', () => {
    for (const [id, spec] of Object.entries(SCENE_PRESETS)) {
      for (const key of ['density', 'speed', 'opacity'] as const) {
        const range = spec.ranges[key]
        const value = spec[key]
        expect(value, `${id}.${key}`).toBeGreaterThanOrEqual(range.min)
        expect(value, `${id}.${key}`).toBeLessThanOrEqual(range.max)
        expect(value, `${id}.${key}`).toBeCloseTo((range.min + range.max) / 2, 6)
      }
      expect(spec.opacity, id).toBe(BG_OPACITY_DEFAULT)
      expect(spec.columns, id).toBeGreaterThan(0)
    }
  })

  it('uses the unified lower concentration on every preset', () => {
    expect(BG_OPACITY_DEFAULT).toBe(0.36)
    for (const spec of Object.values(SCENE_PRESETS)) {
      expect(spec.ranges.opacity.min).toBe(0.06)
      expect(spec.ranges.opacity.max).toBe(0.66)
    }
  })
})

describe('resolveSceneSpec', () => {
  it('maps density onto the authored column count and clamps every knob', () => {
    const base = resolveSceneSpec('sharks', {})
    expect(base.columns).toBe(150)
    expect(resolveSceneSpec('sharks', { density: 0.325 }).columns).toBe(75)
    expect(resolveSceneSpec('sharks', { density: 99 }).columns).toBe(231)
    expect(resolveSceneSpec('sharks', { speed: 99 }).speed).toBe(1.6)
    expect(resolveSceneSpec('sharks', { opacity: 0 }).opacity).toBe(0.06)
  })

  it('scales the glyph scenes from their own density default', () => {
    expect(resolveSceneSpec('reef', {}).columns).toBe(100)
    expect(resolveSceneSpec('reef', { density: 0.25 }).columns).toBe(50)
    expect(resolveSceneSpec('reef', { density: 0.8 }).columns).toBe(160)
  })

  it('keeps the authored defaults for the ink and ambient families', () => {
    expect(resolveSceneSpec('sharks', {}).opacity).toBe(0.36)
    const reef = resolveSceneSpec('reef', {})
    expect(reef.speed).toBe(0.5)
    expect(reef.opacity).toBe(0.36)
    const koi = resolveSceneSpec('koi', {})
    expect(koi.speed).toBe(0.5)
    expect(koi.opacity).toBe(0.36)
  })

  it('clamps legacy overrides from the old wider ranges into the new ranges', () => {
    expect(resolveSceneSpec('sharks', { opacity: 0.7 }).opacity).toBe(0.66)
    expect(resolveSceneSpec('sharks', { opacity: 1 }).opacity).toBe(0.66)
    expect(resolveSceneSpec('reef', { speed: 1.2 }).speed).toBe(1.0)
    expect(resolveSceneSpec('reef', { density: 0.95 }).columns).toBe(160)
    expect(resolveSceneSpec('koi', { opacity: 0.85 }).opacity).toBe(0.66)
  })
})

describe('scene option patches', () => {
  const base = resolveSceneSpec('sharks', {})
  const palette = scenePalette('#e9ebee', false, 0.62)

  it('detects identical resolved states', () => {
    expect(sameSceneResolved(base, { ...base })).toBe(true)
    expect(sameSceneResolved(base, { ...base, opacity: 0.2 })).toBe(false)
  })

  it('only sends the palette when the ink strength changes', () => {
    const faster = { ...base, speed: base.speed + 0.1 }
    expect(sceneSetOptionsPatch(base, faster, 'ink', palette)).toEqual({
      speed: faster.speed,
      columns: base.columns,
    })
    const stronger = { ...base, strength: base.strength + 0.1 }
    expect(sceneSetOptionsPatch(base, stronger, 'ink', palette)).toHaveProperty('palette', palette)
    expect(sceneSetOptionsPatch(base, stronger, 'ambient', palette)).toHaveProperty('palette', palette)
    expect(sceneSetOptionsPatch(base, { ...base }, 'ink', palette)).toBeNull()
  })
})

describe('sceneLook', () => {
  const ink = SCENE_PRESETS.sharks
  const ambient = SCENE_PRESETS.koi

  it('composites ink scenes multiply on light and screen on dark', () => {
    expect(sceneLook(ink, false, 0.36)).toEqual({ opacity: 0.36, blend: 'multiply', filter: 'none' })
    expect(sceneLook(ink, true, 0.36)).toEqual({ opacity: 0.36, blend: 'screen', filter: 'none' })
  })

  it('renders the ambient scenes in both themes with no colour filter', () => {
    expect(sceneLook(ambient, true, 0.36)).toEqual({ opacity: 0.36, blend: 'screen', filter: 'none' })
    expect(sceneLook(ambient, false, 0.36)).toEqual({ opacity: 0.36, blend: 'multiply', filter: 'none' })
  })

  it('never applies a brightness/exposure filter to the glyph layer', () => {
    for (const spec of Object.values(SCENE_PRESETS)) {
      expect(sceneLook(spec, true, 0.36).filter).toBe('none')
      expect(sceneLook(spec, false, 0.36).filter).toBe('none')
    }
  })
})

describe('veil base and recipe', () => {
  const tint = '#1c1e21'

  it('fills the veil with the page tint for every scene family', () => {
    expect(sceneVeilBase(SCENE_PRESETS.sharks, tint)).toBe(tint)
    expect(sceneVeilBase(SCENE_PRESETS.reef, tint)).toBe(tint)
    expect(sceneVeilBase(SCENE_PRESETS.koi, tint)).toBe(tint)
  })

  it('keeps a per-family dark veil recipe and no glyph blur', () => {
    expect(sceneVeilLook('ink', false)).toEqual({ alpha: '28%', blur: '0px', feather: '16px' })
    expect(sceneVeilLook('ambient', false)).toEqual({ alpha: '28%', blur: '0px', feather: '16px' })
    expect(sceneVeilLook('ambient', true)).toEqual({ alpha: '18%', blur: '0px', feather: '28px' })
    expect(sceneVeilLook('ink', true)).toEqual({ alpha: '34%', blur: '0px', feather: '24px' })
  })
})

describe('sceneMotion', () => {
  const host = (value?: string): SceneHostLike => ({
    appendChild() { return null },
    style: {},
    getAttribute() { return value ?? null },
  })

  it('reads the plugin motion attribute and defaults to animated', () => {
    expect(sceneMotion(host())).toBe('animated')
    expect(sceneMotion(host('static'))).toBe('static')
    expect(sceneMotion(host('paused'))).toBe('paused')
    expect(sceneMotion({ appendChild() { return null }, style: {} })).toBe('animated')
  })
})

describe('scenePalette', () => {
  it('renders light scenes as dark ink on a white canvas', () => {
    const palette = scenePalette('#e9ebee', false, 0.62)
    expect(palette.dark).toBe(false)
    expect(palette.background).toBe('#ffffff')
    expect(palette.grid).toBe('rgba(0,0,0,0)')
    expect(palette.fish).toHaveLength(5)
    for (const color of palette.fish) expect(color.startsWith('rgba(')).toBe(true)
  })

  it('renders dark scenes as light ink on a black canvas', () => {
    const palette = scenePalette('#14161b', true, 0.62)
    expect(palette.dark).toBe(true)
    expect(palette.background).toBe('#000000')
    const ink = palette.fish[4]
    const alpha = Number(ink.slice(ink.lastIndexOf(',') + 1, -1))
    expect(alpha).toBeGreaterThan(0.5)
  })

  it('derives the ink from the surface at the fixed per-theme ΔL', () => {
    const light = scenePalette('#e9ebee', false, 0.62)
    const expected = inkFor('#e9ebee', false, 1)
    const [r, g, b] = [1, 3, 5].map((index) => Number.parseInt(expected.slice(index, index + 2), 16))
    expect(light.fish[0]).toBe(`rgba(${r}, ${g}, ${b}, 0.2)`)
    expect(light.edge).toEqual([r, g, b])
    // Same fixed ΔL regardless of the preset/strength; strength only scales alpha.
    const strong = scenePalette('#e9ebee', false, 0.9)
    expect(strong.edge).toEqual(light.edge)
  })

  it('scales the fish alphas with the strength choice', () => {
    const soft = scenePalette('#e9ebee', false, 0.45)
    const strong = scenePalette('#e9ebee', false, 0.9)
    const alphaOf = (color: string): number => Number(color.slice(color.lastIndexOf(',') + 1, -1))
    expect(alphaOf(strong.fish[4])).toBeGreaterThan(alphaOf(soft.fish[4]))
  })
})

describe('shader tier ids', () => {
  it('keeps the shader registry and protocol in sync', async () => {
    const { SHADER_STYLES } = await import('../src/client/bg-shader.ts')
    expect(Object.keys(SHADER_STYLES).sort()).toEqual([...BG_FX_SHADER_STYLES].sort())
  })
})

describe('createSceneBackdrop engine options', () => {
  it('passes an explicit font family so document.fonts.load never receives 600 16px with an empty family', async () => {
    const captured: { options: Record<string, unknown> | null } = { options: null }
    const mkCanvas = () => ({
      width: 0,
      height: 0,
      clientWidth: 1280,
      clientHeight: 822,
      style: {} as Record<string, string>,
      getContext() { return {} },
      toDataURL() { return '' },
      remove() {},
    })
    const host = {
      style: {} as Record<string, string>,
      appendChild(node: unknown) { return node },
    }
    const doc = { createElement() { return mkCanvas() } }
    const loader = {
      cached() { return undefined },
      async load(preset: 'sharks') {
        return {
          preset,
          fallback: false,
          module: {
            create(_canvas: unknown, options: Record<string, unknown>) {
              captured.options = options
              return { setOptions() {}, resize() {}, pause() {}, resume() {}, destroy() {} }
            },
          },
        }
      },
    }
    const backdrop = createSceneBackdrop({
      doc: doc as never,
      host: host as never,
      preset: 'sharks',
      params: {},
      tint: '#ffffff',
      dark: false,
      loader: loader as never,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(captured.options).not.toBeNull()
    const fontFamily = captured.options?.fontFamily
    expect(fontFamily).toBe(SCENE_FONT_FAMILY)
    expect(typeof fontFamily).toBe('string')
    expect((fontFamily as string).trim().length).toBeGreaterThan(0)
    // The exact shorthand ascii-things hands to document.fonts.load must carry
    // a family: `font: 600 16px <family>` is invalid when <family> is empty.
    expect(`600 16px ${fontFamily as string}`).toMatch(/^600 16px\s+\S+/)
    expect(`600 16px ${fontFamily as string}`).not.toBe('600 16px ')
    backdrop.destroy()
  })
})

describe('createSceneBackdrop failure cleanup', () => {
  it('builds the engine before mounting and leaves no canvas/tint when the 2D context is unavailable', () => {
    const appended: unknown[] = []
    let removed = 0
    const style: Record<string, string> = {}
    const host = {
      style,
      appendChild(node: unknown) { appended.push(node); return node },
    }
    const canvas = {
      width: 0,
      height: 0,
      clientWidth: 0,
      clientHeight: 0,
      style: {} as Record<string, string>,
      getContext() { return null },
      toDataURL() { return '' },
      remove() { removed++ },
    }
    const doc = { createElement() { return canvas } }
    expect(() => createSceneBackdrop({
      doc: doc as never,
      host: host as never,
      preset: 'sharks',
      params: {},
      tint: '#ffffff',
      dark: false,
    })).toThrow()
    expect(appended).toHaveLength(0)
    expect(removed).toBeGreaterThanOrEqual(1)
    expect(style.background ?? '').toBe('')
  })
})
