import { describe, expect, it } from 'vitest'
import { BG_FX_ASCII_PRESETS, BG_FX_SHADER_STYLES } from '../src/protocol.ts'
import {
  DEFAULT_SCENE,
  SCENE_PRESETS,
  buildSceneMask,
  resolveScenePreset,
  resolveSceneSpec,
  sameSceneResolved,
  sceneLook,
  sceneMotion,
  scenePalette,
  scenePresetForTheme,
  sceneSetOptionsPatch,
  type SceneDocLike,
  type SceneHostLike,
} from '../src/client/bg-scene.ts'

describe('scene preset registry', () => {
  it('keeps protocol ids and renderer specs in sync', () => {
    expect(Object.keys(SCENE_PRESETS).sort()).toEqual([...BG_FX_ASCII_PRESETS].sort())
    expect(SCENE_PRESETS[DEFAULT_SCENE].kind).toBe('ink')
  })

  it('resolves known ids and falls back to sharks for stale values', () => {
    expect(resolveScenePreset('reef')).toBe('reef')
    expect(resolveScenePreset('turtle')).toBe('turtle')
    expect(resolveScenePreset('koi')).toBe('koi')
    expect(resolveScenePreset('ocean')).toBe('sharks')
    expect(resolveScenePreset(undefined)).toBe('sharks')
  })

  it('ships 15 scenes: 2 ink, 8 lagoon, 5 dark ambient', () => {
    const kinds = Object.values(SCENE_PRESETS).map((spec) => spec.kind)
    expect(kinds.filter((kind) => kind === 'ink')).toHaveLength(2)
    expect(kinds.filter((kind) => kind === 'lagoon')).toHaveLength(8)
    expect(kinds.filter((kind) => kind === 'ambient')).toHaveLength(5)
    for (const id of ['koi', 'starlings', 'fireflies', 'city', 'servers'] as const) {
      expect(SCENE_PRESETS[id].theme).toBe('dark')
    }
  })

  it('keeps the authored DPR caps: 2× ink, 1.5× painted scenes', () => {
    expect(SCENE_PRESETS.sharks.maxDpr).toBe(2)
    expect(SCENE_PRESETS.jellyfish.maxDpr).toBe(2)
    expect(SCENE_PRESETS.reef.maxDpr).toBe(1.5)
    expect(SCENE_PRESETS.koi.maxDpr).toBe(1.5)
  })

  it('falls dark-only scenes back to sharks in light mode, without losing the choice', () => {
    expect(scenePresetForTheme('koi', false)).toBe('sharks')
    expect(scenePresetForTheme('koi', true)).toBe('koi')
    expect(scenePresetForTheme('reef', false)).toBe('reef')
    expect(scenePresetForTheme('sharks', false)).toBe('sharks')
  })

  it('ships defaults inside every declared range', () => {
    for (const [id, spec] of Object.entries(SCENE_PRESETS)) {
      expect(spec.speed, id).toBeGreaterThanOrEqual(spec.ranges.speed.min)
      expect(spec.speed, id).toBeLessThanOrEqual(spec.ranges.speed.max)
      expect(spec.opacity, id).toBeGreaterThanOrEqual(spec.ranges.opacity.min)
      expect(spec.opacity, id).toBeLessThanOrEqual(spec.ranges.opacity.max)
      expect(spec.columns, id).toBeGreaterThan(0)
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
    expect(resolveSceneSpec('sharks', { opacity: 0 }).opacity).toBe(0.1)
  })

  it('keeps the authored defaults for the ink and lagoon families', () => {
    const jelly = resolveSceneSpec('jellyfish', {})
    expect(jelly.opacity).toBe(0.82)
    const reef = resolveSceneSpec('reef', {})
    expect(reef.speed).toBe(0.55)
    expect(reef.opacity).toBe(0.55)
    const koi = resolveSceneSpec('koi', {})
    expect(koi.speed).toBe(0.6)
    expect(koi.opacity).toBe(0.8)
  })
})

describe('scene option patches', () => {
  const base = resolveSceneSpec('sharks', {})
  const palette = scenePalette('#e9ebee', false, 0.62)

  it('detects identical resolved states', () => {
    expect(sameSceneResolved(base, { ...base })).toBe(true)
    expect(sameSceneResolved(base, { ...base, opacity: 0.2 })).toBe(false)
  })

  it('only sends the palette when an ink scene strength changes', () => {
    const faster = { ...base, speed: base.speed + 0.1 }
    expect(sceneSetOptionsPatch(base, faster, 'ink', palette)).toEqual({
      speed: faster.speed,
      columns: base.columns,
    })
    const stronger = { ...base, strength: base.strength + 0.1 }
    expect(sceneSetOptionsPatch(base, stronger, 'ink', palette)).toHaveProperty('palette', palette)
    expect(sceneSetOptionsPatch(base, stronger, 'lagoon', palette)).not.toHaveProperty('palette')
    expect(sceneSetOptionsPatch(base, stronger, 'ambient', palette)).not.toHaveProperty('palette')
    expect(sceneSetOptionsPatch(base, { ...base }, 'ink', palette)).toBeNull()
  })
})

describe('sceneLook', () => {
  const ink = SCENE_PRESETS.sharks
  const lagoon = SCENE_PRESETS.reef
  const ambient = SCENE_PRESETS.koi

  it('keeps ink scenes theme-driven', () => {
    expect(sceneLook(ink, false, false, 0.7)).toEqual({ opacity: 0.7, blend: 'multiply', filter: 'none' })
    expect(sceneLook(ink, true, false, 0.7)).toEqual({ opacity: 0.7, blend: 'screen', filter: 'none' })
  })

  it('leaves lagoons in colour by default and duotones them on demand', () => {
    expect(sceneLook(lagoon, false, false, 0.55)).toEqual({ opacity: 0.55, blend: 'normal', filter: 'none' })
    expect(sceneLook(lagoon, false, true, 0.55)).toEqual({
      opacity: 0.55, blend: 'multiply', filter: 'grayscale(1) contrast(1.3)',
    })
    // Dark mode keeps the authored colour: inverting a light painting behind a
    // dark page turns its flat areas into a grey wash.
    expect(sceneLook(lagoon, true, true, 0.55)).toEqual({ opacity: 0.55, blend: 'normal', filter: 'none' })
  })

  it('composites ambient scenes normally', () => {
    expect(sceneLook(ambient, true, true, 0.8)).toEqual({ opacity: 0.8, blend: 'normal', filter: 'none' })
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

  it('scales the fish alphas with the strength choice', () => {
    const soft = scenePalette('#e9ebee', false, 0.45)
    const strong = scenePalette('#e9ebee', false, 0.9)
    const alphaOf = (color: string): number => Number(color.slice(color.lastIndexOf(',') + 1, -1))
    expect(alphaOf(strong.fish[4])).toBeGreaterThan(alphaOf(soft.fish[4]))
  })
})

describe('buildSceneMask', () => {
  it('writes the calm-zone floor inside the rect and full alpha outside', () => {
    const written: number[] = []
    let size = { w: 0, h: 0 }
    const doc = {
      createElement() {
        return {
          width: 0,
          height: 0,
          getContext() {
            return {
              createImageData(w: number, h: number) {
                size = { w, h }
                return { data: new Uint8ClampedArray(w * h * 4) }
              },
              putImageData(image: { data: Uint8ClampedArray }) {
                for (let i = 3; i < image.data.length; i += 4) written.push(image.data[i] / 255)
              },
            }
          },
          toDataURL() { return 'data:image/png;base64,x' },
        }
      },
    } as unknown as SceneDocLike
    const url = buildSceneMask(doc, { x: 400, y: 100, w: 700, h: 500 }, 1280, 822)
    expect(url).toBe('data:image/png;base64,x')
    expect(size.w).toBe(320)
    expect(size.h).toBe(206)
    // Cell (0,0) is outside the zone (top-left corner, >150 px away) → full.
    expect(written[0]).toBe(1)
    // A cell at the zone centre keeps the 0.15 floor.
    const cx = Math.floor(750 / 4)
    const cy = Math.floor(350 / 4)
    expect(written[cy * size.w + cx]).toBeCloseTo(0.15, 1)
  })

  it('returns null when the 2D context is unavailable', () => {
    const doc = {
      createElement() {
        return { width: 0, height: 0, getContext() { return null }, toDataURL() { return 'x' } }
      },
    } as unknown as SceneDocLike
    expect(buildSceneMask(doc, { x: 0, y: 0, w: 10, h: 10 }, 100, 100)).toBeNull()
  })
})

describe('shader tier ids', () => {
  it('keeps the shader registry and protocol in sync', async () => {
    const { SHADER_STYLES } = await import('../src/client/bg-shader.ts')
    expect(Object.keys(SHADER_STYLES).sort()).toEqual([...BG_FX_SHADER_STYLES].sort())
  })
})
