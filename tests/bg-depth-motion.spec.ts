import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG, type CustomPluginConfig } from '../src/protocol.ts'
import {
  LIGHT_AMBIENT_ALPHA_SCALE,
  SCENE_PRESETS,
  createSceneBackdrop,
  scenePalette,
  type ScenePreset,
} from '../src/client/bg-scene.ts'
import { PALETTE, inkFor } from '../src/client/palette.ts'
import { hexToRgb } from '../src/client/shared/color.ts'
import { createBgRuntime } from '../src/client/bg-runtime.ts'
import {
  GLYPH_DEPTH_LAYERS,
  createGlyphEngine,
  glyphDepthForRow,
  type GlyphFrame,
  type GlyphWorld,
} from '../src/client/scenes/glyph-runtime.ts'

const LIGHT_TINTS = ['#f8f9fb', ...PALETTE.map((entry) => entry[1])]
const BODY_TEXT: [number, number, number] = [15, 17, 21]

function channelToLinear(value: number): number {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(rgb: readonly [number, number, number]): number {
  return 0.2126 * channelToLinear(rgb[0]) + 0.7152 * channelToLinear(rgb[1]) + 0.0722 * channelToLinear(rgb[2])
}

function contrastRatio(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const l1 = relativeLuminance(a)
  const l2 = relativeLuminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function parseFishAlpha(color: string): number {
  return Number(color.slice(color.lastIndexOf(',') + 1, -1))
}

/** Worst-case body-text contrast over the composited light page: strongest
 * glyph level on the near depth band at the given strength and layer opacity,
 * across the neutral surface and every palette family. */
function worstLightContrast(alphaScale: number, strength: number, opacity: number): { ratio: number; tint: string } {
  let worst = { ratio: Infinity, tint: '' }
  for (const tint of LIGHT_TINTS) {
    const palette = scenePalette(tint, false, strength)
    const ink = palette.edge
    const alpha = Math.min(1, parseFishAlpha(palette.fish[4]) * alphaScale)
    // Opaque white canvas with one ink glyph, then multiply over the page tint
    // at the wrapper opacity.
    const canvas = [0, 1, 2].map((i) => 255 * (1 - alpha) + ink[i] * alpha)
    const surface = hexToRgb(tint)
    const background = [0, 1, 2].map((i) => surface[i] * (1 - opacity + opacity * canvas[i] / 255)) as [number, number, number]
    const ratio = contrastRatio(BODY_TEXT, background)
    if (ratio < worst.ratio) worst = { ratio, tint }
  }
  return worst
}

function fakeCanvas(calls?: Array<{ alpha: number; font: string }>) {
  const ctx = {
    globalAlpha: 1,
    font: '',
    fillStyle: '',
    textAlign: '',
    textBaseline: '',
    setTransform() {},
    fillRect() {},
    fillText() {
      calls?.push({ alpha: this.globalAlpha, font: this.font })
    },
  }
  const canvas = {
    width: 0,
    height: 0,
    clientWidth: 1280,
    clientHeight: 822,
    style: {} as Record<string, string>,
    getContext() { return ctx },
    addEventListener() {},
    removeEventListener() {},
    remove() {},
  }
  return canvas
}

describe('夜色 light variant contrast gate', () => {
  it('keeps the fixed-ΔL ink with no decorative colour on every light surface', () => {
    for (const tint of LIGHT_TINTS) {
      const expected = hexToRgb(inkFor(tint, false, 1))
      const standard = scenePalette(tint, false, 0.62)
      const strong = scenePalette(tint, false, 0.9)
      expect(standard.edge, tint).toEqual(expected)
      expect(strong.edge, tint).toEqual(expected)
      for (const color of [...standard.fish, ...strong.fish]) {
        expect(color.startsWith(`rgba(${expected[0]}, ${expected[1]}, ${expected[2]},`), `${tint} ${color}`).toBe(true)
      }
    }
    expect(LIGHT_AMBIENT_ALPHA_SCALE).toBeGreaterThan(0.5)
    expect(LIGHT_AMBIENT_ALPHA_SCALE).toBeLessThanOrEqual(1)
  })

  it('never lowers worst-case body contrast below the ink baseline and keeps default ≥ 7:1', () => {
    const baseline = worstLightContrast(1, 0.62, 0.36)
    const after = worstLightContrast(LIGHT_AMBIENT_ALPHA_SCALE, 0.62, 0.36)
    expect(baseline.ratio).toBeGreaterThanOrEqual(7)
    expect(after.ratio).toBeGreaterThanOrEqual(7)
    expect(after.ratio).toBeGreaterThanOrEqual(baseline.ratio)

    for (const strength of [0.45, 0.62, 0.9]) {
      for (const opacity of [0.06, 0.36, 0.66]) {
        const base = worstLightContrast(1, strength, opacity)
        const variant = worstLightContrast(LIGHT_AMBIENT_ALPHA_SCALE, strength, opacity)
        expect(variant.ratio, `strength ${strength} opacity ${opacity}`).toBeGreaterThanOrEqual(base.ratio)
      }
    }
  })

  it('keeps the 夜色 presets on their own ids in both themes', () => {
    for (const id of ['koi', 'starlings', 'fireflies', 'city', 'servers'] as ScenePreset[]) {
      expect(SCENE_PRESETS[id].kind).toBe('ambient')
    }
  })
})

describe('light glyph three-layer depth', () => {
  it('orders depth bands from far to near with increasing alpha and glyph size', () => {
    expect(GLYPH_DEPTH_LAYERS).toHaveLength(3)
    for (let i = 1; i < GLYPH_DEPTH_LAYERS.length; i++) {
      expect(GLYPH_DEPTH_LAYERS[i].alpha).toBeGreaterThan(GLYPH_DEPTH_LAYERS[i - 1].alpha)
      expect(GLYPH_DEPTH_LAYERS[i].fontScale).toBeGreaterThan(GLYPH_DEPTH_LAYERS[i - 1].fontScale)
    }
    expect(GLYPH_DEPTH_LAYERS[2].alpha).toBeLessThanOrEqual(1)
    expect(glyphDepthForRow(0, 40)).toBe(0)
    expect(glyphDepthForRow(20, 40)).toBe(1)
    expect(glyphDepthForRow(39, 40)).toBe(2)
    let last = 0
    for (let row = 0; row < 40; row++) {
      const band = glyphDepthForRow(row, 40)
      expect(band).toBeGreaterThanOrEqual(last)
      last = band
    }
  })

  it('applies three ink tones and scales only on light surfaces, not dark', () => {
    const lightCalls: Array<{ alpha: number; font: string }> = []
    const lightCanvas = fakeCanvas(lightCalls)
    const drawRows: GlyphWorld = {
      rate: 1,
      draw(f: GlyphFrame) {
        for (const row of [0, Math.floor(f.rows / 2), f.rows - 1]) {
          f.put(0, row, '#', 4)
        }
      },
    }
    const engine = createGlyphEngine(
      lightCanvas as never,
      { paused: true, palette: scenePalette('#f8f9fb', false, 0.62), lightAlphaScale: LIGHT_AMBIENT_ALPHA_SCALE },
      drawRows,
    )
    expect(lightCalls).toHaveLength(3)
    const [far, mid, near] = lightCalls
    expect(far.alpha).toBeLessThan(mid.alpha)
    expect(mid.alpha).toBeLessThan(near.alpha)
    const fontPx = (font: string): number => Number(/600 (\d+)px/.exec(font)?.[1] ?? 0)
    expect(fontPx(far.font)).toBeLessThan(fontPx(mid.font))
    expect(fontPx(mid.font)).toBeLessThan(fontPx(near.font))
    engine.destroy()

    const darkCalls: Array<{ alpha: number; font: string }> = []
    const darkCanvas = fakeCanvas(darkCalls)
    const darkEngine = createGlyphEngine(
      darkCanvas as never,
      { paused: true, palette: scenePalette('#14161b', true, 0.62), lightAlphaScale: LIGHT_AMBIENT_ALPHA_SCALE },
      drawRows,
    )
    expect(darkCalls).toHaveLength(3)
    expect(darkCalls[0].alpha).toBe(darkCalls[2].alpha)
    expect(darkCalls[0].font).toBe(darkCalls[2].font)
    // The light-mode ambient alpha scale never touches the dark palette.
    const darkPalette = scenePalette('#14161b', true, 0.62)
    expect(darkCalls[2].alpha).toBeCloseTo(parseFishAlpha(darkPalette.fish[4]), 5)
    darkEngine.destroy()
  })
})

describe('glyph speed normalization across refresh rates', () => {
  const previousRaf = globalThis.requestAnimationFrame
  const previousCancel = globalThis.cancelAnimationFrame
  afterEach(() => {
    globalThis.requestAnimationFrame = previousRaf
    globalThis.cancelAnimationFrame = previousCancel
  })

  function runAtHz(hz: number): number {
    const queue = new Map<number, FrameRequestCallback>()
    let nextId = 1
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextId++
      queue.set(id, cb)
      return id
    }) as typeof requestAnimationFrame
    globalThis.cancelAnimationFrame = ((id: number) => { queue.delete(id) }) as typeof cancelAnimationFrame
    let elapsed = 0
    const world: GlyphWorld = {
      rate: 1,
      draw(f: GlyphFrame) { elapsed = f.time },
    }
    const engine = createGlyphEngine(fakeCanvas() as never, { speed: 0.5, palette: scenePalette('#f8f9fb', false, 0.62) }, world)
    const stepMs = 1000 / hz
    let ts = 1000
    for (let i = 0; i < hz; i++) {
      const entry = queue.entries().next()
      if (entry.done) break
      const [id, cb] = entry.value
      queue.delete(id)
      ts += stepMs
      cb(ts)
    }
    engine.destroy()
    return elapsed
  }

  it('advances the same amount of scene time per second at 60Hz and 120Hz', () => {
    const at60 = runAtHz(60)
    const at120 = runAtHz(120)
    expect(at60).toBeGreaterThan(0.45)
    expect(at60).toBeLessThan(0.55)
    expect(at120).toBeGreaterThan(0.45)
    expect(at120).toBeLessThan(0.55)
    expect(Math.abs(at60 - at120)).toBeLessThan(0.02)
  })
})

describe('scene backdrop cross-fade and focus pause', () => {
  const previousRaf = globalThis.requestAnimationFrame
  const previousCancel = globalThis.cancelAnimationFrame
  afterEach(() => {
    globalThis.requestAnimationFrame = previousRaf
    globalThis.cancelAnimationFrame = previousCancel
  })

  function makeSceneHarness() {
    const host = {
      style: {} as Record<string, string>,
      children: [] as Array<{ remove(): void }>,
      appendChild(node: { remove(): void }) {
        this.children.push(node)
        return node
      },
    }
    const makeCanvas = () => {
      const canvas = {
        width: 0,
        height: 0,
        clientWidth: 1280,
        clientHeight: 822,
        style: {} as Record<string, string>,
        getContext() { return {} },
        toDataURL() { return '' },
        remove() {
          const index = host.children.indexOf(canvas)
          if (index >= 0) host.children.splice(index, 1)
        },
      }
      return canvas
    }
    const doc = { createElement: () => makeCanvas() }
    const engines: Array<{ canvas: unknown; paused: number; resumed: number; destroyed: number }> = []
    const loader = {
      cached() { return undefined },
      async load(preset: ScenePreset) {
        return {
          preset,
          fallback: false,
          module: {
            create(canvas: unknown) {
              const record = { canvas, paused: 0, resumed: 0, destroyed: 0 }
              engines.push(record)
              return {
                setOptions() {},
                resize() {},
                pause() { record.paused++ },
                resume() { record.resumed++ },
                destroy() { record.destroyed++ },
              }
            },
          },
        }
      },
    }
    return { host, doc, engines, loader }
  }

  it('keeps the old canvas alive during the 200ms cross-fade, then destroys it', async () => {
    const queue = new Map<number, FrameRequestCallback>()
    let nextId = 1
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextId++
      queue.set(id, cb)
      return id
    }) as typeof requestAnimationFrame
    globalThis.cancelAnimationFrame = ((id: number) => { queue.delete(id) }) as typeof cancelAnimationFrame

    const { host, doc, engines, loader } = makeSceneHarness()
    const backdrop = createSceneBackdrop({
      doc: doc as never,
      host: host as never,
      preset: 'sharks',
      params: {},
      tint: '#f8f9fb',
      dark: false,
      loader: loader as never,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(engines).toHaveLength(1)
    expect(host.children).toHaveLength(1)

    backdrop.setPreset('reef')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(engines).toHaveLength(2)
    expect(host.children).toHaveLength(2)
    expect(engines[0].destroyed).toBe(0)

    const pump = (ts: number): void => {
      const pending = [...queue.entries()]
      queue.clear()
      for (const [, cb] of pending) cb(ts)
    }
    pump(1000)
    expect(engines[0].destroyed).toBe(0)
    pump(1100)
    expect(engines[0].destroyed).toBe(0)
    expect(host.children).toHaveLength(2)
    pump(1200)
    expect(engines[0].destroyed).toBe(1)
    expect(host.children).toHaveLength(1)
    expect(host.children[0]).toBe(engines[1].canvas)
    backdrop.destroy()
  })

  it('crossfades a scene canvas in over 200ms when replacing the shader tier', async () => {
    const queue = new Map<number, FrameRequestCallback>()
    let nextId = 1
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextId++
      queue.set(id, cb)
      return id
    }) as typeof requestAnimationFrame
    globalThis.cancelAnimationFrame = ((id: number) => { queue.delete(id) }) as typeof cancelAnimationFrame
    const { host, doc, loader } = makeSceneHarness()
    const backdrop = createSceneBackdrop({
      doc: doc as never,
      host: host as never,
      preset: 'reef',
      params: {},
      tint: '#f8f9fb',
      dark: false,
      loader: loader as never,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    let done = 0
    backdrop.crossfadeIn(() => { done++ })
    const canvas = host.children[0] as unknown as { style: Record<string, string> }
    expect(canvas.style.opacity).toBe('0')
    const pump = (ts: number): void => {
      const pending = [...queue.entries()]
      queue.clear()
      for (const [, cb] of pending) cb(ts)
    }
    pump(1000)
    pump(1100)
    expect(done).toBe(0)
    expect(Number(canvas.style.opacity)).toBeGreaterThan(0)
    expect(Number(canvas.style.opacity)).toBeLessThan(0.36)
    pump(1200)
    expect(done).toBe(1)
    expect(Number(canvas.style.opacity)).toBeCloseTo(0.36, 5)
    backdrop.destroy()
  })

  it('pauses on window blur, resumes on focus and detaches listeners on destroy', async () => {
    const { host, doc, engines, loader } = makeSceneHarness()
    const listeners = new Map<string, () => void>()
    const win = {
      addEventListener(type: string, listener: () => void) { listeners.set(type, listener) },
      removeEventListener(type: string) { listeners.delete(type) },
    }
    const backdrop = createSceneBackdrop({
      doc: doc as never,
      win,
      host: host as never,
      preset: 'reef',
      params: {},
      tint: '#f8f9fb',
      dark: false,
      loader: loader as never,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(engines).toHaveLength(1)
    expect(listeners.has('blur')).toBe(true)
    expect(listeners.has('focus')).toBe(true)
    const pausedBefore = engines[0].paused
    listeners.get('blur')?.()
    expect(engines[0].paused).toBe(pausedBefore + 1)
    listeners.get('focus')?.()
    expect(engines[0].resumed).toBeGreaterThan(0)
    backdrop.destroy()
    expect(listeners.size).toBe(0)
  })
})

describe('background runtime idle warmup', () => {
  function cfg(overrides: Partial<CustomPluginConfig> = {}): CustomPluginConfig {
    return { ...DEFAULT_CONFIG, ...overrides }
  }

  it('does not warm at construction or when the background is off', () => {
    const warm = vi.fn()
    const schedule = vi.fn(() => vi.fn())
    const runtime = createBgRuntime({
      readCfg: () => cfg({ bgFx: 'none' }),
      isDark: () => false,
      reportDiag: () => {},
      announce: () => {},
      requestRepaint: () => {},
      scheduleIdle: schedule,
      warmScene: warm,
    })
    expect(schedule).not.toHaveBeenCalled()
    runtime.prefetch({ bgFx: 'none', bgFxPreset: 'koi', bgAsciiPreset: 'koi', bgShaderPreset: 'mesh' })
    expect(schedule).not.toHaveBeenCalled()
    expect(warm).not.toHaveBeenCalled()
    runtime.dispose()
  })

  it('defers the scene chunk to idle and re-checks the live config before loading', () => {
    let live = cfg({ bgFx: 'ascii', bgFxPreset: 'koi', bgAsciiPreset: 'koi' })
    let scheduled: (() => void) | null = null
    const cancel = vi.fn()
    const warm = vi.fn()
    const runtime = createBgRuntime({
      readCfg: () => live,
      isDark: () => false,
      reportDiag: () => {},
      announce: () => {},
      requestRepaint: () => {},
      scheduleIdle: (task) => { scheduled = task; return cancel },
      warmScene: warm,
    })
    runtime.prefetch({ bgFx: 'ascii', bgFxPreset: 'koi', bgAsciiPreset: 'koi', bgShaderPreset: 'mesh' })
    expect(scheduled).not.toBeNull()
    expect(warm).not.toHaveBeenCalled()
    scheduled!()
    expect(warm).toHaveBeenCalledWith('koi')

    // Turned off before idle ran: the deferred task must not load a chunk.
    scheduled = null
    warm.mockClear()
    runtime.prefetch({ bgFx: 'ascii', bgFxPreset: 'reef', bgAsciiPreset: 'reef', bgShaderPreset: 'mesh' })
    live = cfg({ bgFx: 'none' })
    scheduled!()
    expect(warm).not.toHaveBeenCalled()

    // A newer prefetch cancels the pending idle task; dispose cancels too.
    live = cfg({ bgFx: 'ascii', bgFxPreset: 'koi', bgAsciiPreset: 'koi' })
    runtime.prefetch({ bgFx: 'ascii', bgFxPreset: 'koi', bgAsciiPreset: 'koi', bgShaderPreset: 'mesh' })
    const pending = scheduled as (() => void) | null
    runtime.prefetch({ bgFx: 'ascii', bgFxPreset: 'koi', bgAsciiPreset: 'koi', bgShaderPreset: 'mesh' })
    expect(cancel).toHaveBeenCalledTimes(1)
    runtime.dispose()
    expect(cancel).toHaveBeenCalledTimes(2)
    pending?.()
    expect(warm).not.toHaveBeenCalled()
  })
})
