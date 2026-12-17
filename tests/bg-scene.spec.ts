import { describe, expect, it } from 'vitest'
import { BG_FX_ASCII_PRESETS, BG_FX_SHADER_STYLES } from '../src/protocol.ts'
import {
  DARK_AMBIENT_BOOST,
  DARK_SCENE_TARGET_LUMA,
  DEFAULT_SCENE,
  SCENE_FONT_FAMILY,
  SCENE_PRESETS,
  createSceneBackdrop,
  resolveScenePreset,
  resolveSceneSpec,
  sameSceneResolved,
  sceneExposure,
  sceneLook,
  sceneMotion,
  scenePalette,
  scenePresetForTheme,
  sceneSetOptionsPatch,
  sceneVeilBase,
  sceneVeilLook,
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
    expect(resolveScenePreset('robots')).toBe('robots')
    expect(resolveScenePreset('dog')).toBe('dog')
    expect(resolveScenePreset('ocean')).toBe('sharks')
    expect(resolveScenePreset(undefined)).toBe('sharks')
  })

  it('ships 17 scenes: 4 ink, 8 lagoon, 5 dark ambient', () => {
    const kinds = Object.values(SCENE_PRESETS).map((spec) => spec.kind)
    expect(kinds.filter((kind) => kind === 'ink')).toHaveLength(4)
    expect(kinds.filter((kind) => kind === 'lagoon')).toHaveLength(8)
    expect(kinds.filter((kind) => kind === 'ambient')).toHaveLength(5)
    for (const id of ['koi', 'starlings', 'fireflies', 'city', 'servers'] as const) {
      expect(SCENE_PRESETS[id].theme).toBe('dark')
    }
  })

  it('keeps the authored DPR caps: 2× ink, 1.5× painted scenes', () => {
    expect(SCENE_PRESETS.sharks.maxDpr).toBe(2)
    expect(SCENE_PRESETS.jellyfish.maxDpr).toBe(2)
    expect(SCENE_PRESETS.robots.maxDpr).toBe(2)
    expect(SCENE_PRESETS.dog.maxDpr).toBe(2)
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

  it('ships a sampled veil base for every painted scene, and none for ink', () => {
    for (const [id, spec] of Object.entries(SCENE_PRESETS)) {
      if (spec.kind === 'ink') expect(spec.veilBase, id).toBeUndefined()
      else expect(spec.veilBase, id).toMatch(/^#[0-9a-f]{6}$/)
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

  it('brightens ambient scenes in dark so their lights survive', () => {
    expect(sceneLook(ambient, true, true, 0.8)).toEqual({
      opacity: 0.8, blend: 'normal', filter: `brightness(${DARK_AMBIENT_BOOST})`,
    })
    expect(sceneLook(ambient, false, true, 0.8).filter).toBe('none')
  })

  it('applies the dark exposure only to bright lagoons', () => {
    expect(sceneLook(lagoon, true, true, 0.55, 0.54).filter).toMatch(/^brightness\(0\.5/)
    expect(sceneLook(SCENE_PRESETS.night, true, true, 0.6, 1).filter).toBe('none')
    expect(sceneLook(ambient, true, true, 0.8, 0.5).filter).toBe(`brightness(${DARK_AMBIENT_BOOST})`)
    expect(sceneLook(lagoon, false, false, 0.55, 0.5).filter).toBe('none')
  })
})

describe('dark scene exposure and veil base', () => {
  const tint = '#1c1e21'
  const luma = (hex: string): number => {
    const value = parseInt(hex.slice(1), 16)
    return 0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255)
  }

  it('leaves ink, ambient, dark lagoons and light mode unexposed', () => {
    expect(sceneExposure(SCENE_PRESETS.sharks, tint, true, 0.7)).toBe(1)
    expect(sceneExposure(SCENE_PRESETS.koi, tint, true, 0.8)).toBe(1)
    expect(sceneExposure(SCENE_PRESETS.night, tint, true, 0.6)).toBe(1)
    expect(sceneExposure(SCENE_PRESETS.reef, tint, false, 0.55)).toBe(1)
  })

  it('dims a bright lagoon to the documented dark target', () => {
    const spec = SCENE_PRESETS.reef
    const opacity = 0.55
    const exposure = sceneExposure(spec, tint, true, opacity)
    expect(exposure).toBeGreaterThan(0.35)
    expect(exposure).toBeLessThan(1)
    const exposedBase = spec.veilBase as string
    const value = (hex: string): [number, number, number] => {
      const n = parseInt(hex.slice(1), 16)
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    }
    const [r, g, b] = value(exposedBase)
    const [tr, tg, tb] = value(tint)
    const mix = (c: number, t: number): number => Math.round(c * exposure * opacity + t * (1 - opacity))
    const visible = `#${[mix(r, tr), mix(g, tg), mix(b, tb)].map((v) => v.toString(16).padStart(2, '0')).join('')}`
    expect(Math.abs(luma(visible) - DARK_SCENE_TARGET_LUMA)).toBeLessThan(2)
  })

  it('fills the veil with the scene base, not the page tint', () => {
    expect(sceneVeilBase(SCENE_PRESETS.sharks, tint, true, 0.7)).toBe(tint)
    const reef = sceneVeilBase(SCENE_PRESETS.reef, tint, true, 0.55)
    expect(reef).not.toBe(tint)
    expect(luma(reef)).toBeGreaterThan(60)
    // The exposure has already pulled the painting down to the dark target, so
    // the veil fill must not spend its 44% on another darkening pass.
    expect(luma(reef)).toBeLessThan(95)
    const koi = sceneVeilBase(SCENE_PRESETS.koi, tint, true, 0.8)
    expect(koi).not.toBe(tint)
    // The ambient dark boost lifts the near-black base; it must stay in the
    // dark range, not turn into a light panel.
    expect(luma(koi)).toBeGreaterThan(30)
    expect(luma(koi)).toBeLessThan(40)
  })

  it('keeps a per-family dark veil recipe', () => {
    // Glyph and light scenes must not be blurred by the veil: a 3px backdrop
    // pass merges 8–14px glyphs into flat blobs (live Desktop bisect). Only
    // painted lagoons keep a small softening pass.
    expect(sceneVeilLook('ink', false)).toEqual({ alpha: '28%', blur: '0px', feather: '16px' })
    expect(sceneVeilLook('lagoon', false)).toEqual({ alpha: '28%', blur: '0px', feather: '16px' })
    expect(sceneVeilLook('ambient', true)).toEqual({ alpha: '18%', blur: '0px', feather: '28px' })
    expect(sceneVeilLook('ink', true)).toEqual({ alpha: '34%', blur: '0px', feather: '24px' })
    expect(sceneVeilLook('lagoon', true)).toEqual({ alpha: '40%', blur: '3px', feather: '28px' })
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
