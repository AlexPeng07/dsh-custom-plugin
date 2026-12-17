// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWeatherFx } from '../src/client/features/weather-fx.ts'

interface RecordedCtx {
  ctx: CanvasRenderingContext2D
  fills: string[]
  strokes: string[]
  arcs: number
  lines: number
  ellipses: number
  petals: number
  clears: number
}

function fakeCtx(): RecordedCtx {
  const recorded: RecordedCtx = {
    ctx: null as unknown as CanvasRenderingContext2D,
    fills: [],
    strokes: [],
    arcs: 0,
    lines: 0,
    ellipses: 0,
    petals: 0,
    clears: 0,
  }
  const state: Record<string, unknown> = {}
  const ctx = {
    get fillStyle() { return state.fillStyle },
    set fillStyle(value: unknown) { state.fillStyle = value; recorded.fills.push(String(value)) },
    get strokeStyle() { return state.strokeStyle },
    set strokeStyle(value: unknown) { state.strokeStyle = value; recorded.strokes.push(String(value)) },
    get lineWidth() { return state.lineWidth },
    set lineWidth(value: unknown) { state.lineWidth = value },
    get lineCap() { return state.lineCap },
    set lineCap(value: unknown) { state.lineCap = value },
    get globalAlpha() { return state.globalAlpha },
    set globalAlpha(value: unknown) { state.globalAlpha = value },
    clearRect: () => { recorded.clears++ },
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    beginPath: () => {},
    moveTo: () => {},
    bezierCurveTo: () => { recorded.petals++ },
    closePath: () => {},
    arc: () => { recorded.arcs++ },
    ellipse: () => { recorded.ellipses++ },
    drawImage: () => {},
    fill: () => {},
    stroke: () => {},
    lineTo: () => { recorded.lines++ },
  }
  recorded.ctx = ctx as unknown as CanvasRenderingContext2D
  return recorded
}

function fakeCanvas(width = 400, height = 300): HTMLCanvasElement {
  return { clientWidth: width, clientHeight: height, width, height } as unknown as HTMLCanvasElement
}

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('weather FX engine', () => {
  it('draws snow particles with light/dark palettes and clears every frame', () => {
    const fx = createWeatherFx()
    const cvs = fakeCanvas()
    const dark = fakeCtx()
    fx.init('snow', 400, 300)
    fx.frame(dark.ctx, cvs, 'snow', 100, false)
    expect(dark.clears).toBe(1)
    expect(dark.arcs).toBe(240)
    expect(dark.fills.some((fill) => fill.startsWith('rgba(255,255,255,'))).toBe(true)

    const light = fakeCtx()
    fx.frame(light.ctx, cvs, 'snow', 120, true)
    expect(light.arcs).toBe(240)
    expect(light.fills.some((fill) => fill.startsWith('rgba(125,146,170,'))).toBe(true)
  })

  it('draws rain streaks, splashes and resets particle field when canvas resizes', () => {
    const fx = createWeatherFx()
    const cvs = fakeCanvas()
    fx.init('rain', 400, 300)
    const dark = fakeCtx()
    for (let i = 0; i < 10; i++) fx.frame(dark.ctx, cvs, 'rain', i * 16, false)
    expect(dark.clears).toBe(10)
    expect(dark.lines).toBeGreaterThan(0)
    expect(dark.strokes.some((stroke) => stroke.startsWith('rgba(180,200,220,'))).toBe(true)

    const resized = fakeCanvas(200, 100)
    const next = fakeCtx()
    fx.frame(next.ctx, resized, 'rain', 200, false)
    expect(resized.width).toBe(200)
    expect(resized.height).toBe(100)
    expect(next.lines).toBeGreaterThan(0)
  })

  it('draws sakura petals with vector fallback and wipes the frame for none', () => {
    const fx = createWeatherFx()
    const cvs = fakeCanvas()
    fx.init('sakura', 400, 300)
    const dark = fakeCtx()
    fx.frame(dark.ctx, cvs, 'sakura', 100, false)
    expect(dark.petals).toBeGreaterThan(0)
    expect(dark.fills.some((fill) => fill.startsWith('hsla(340, 45%, 90%, 0.8)'))).toBe(true)

    const light = fakeCtx()
    fx.frame(light.ctx, cvs, 'sakura', 100, true)
    expect(light.fills.some((fill) => fill.startsWith('hsla(340, 60%, 72%, 0.9)'))).toBe(true)

    const none = fakeCtx()
    fx.init('none', 400, 300)
    fx.frame(none.ctx, cvs, 'none', 100, false)
    expect(none.clears).toBe(1)
    expect(none.arcs).toBe(0)
    expect(none.lines).toBe(0)
  })

  it('skips drawing when the canvas is not laid out', () => {
    const fx = createWeatherFx()
    fx.init('snow', 0, 0)
    const recorded = fakeCtx()
    fx.frame(recorded.ctx, fakeCanvas(0, 0), 'snow', 0, false)
    expect(recorded.clears).toBe(0)
    expect(recorded.arcs).toBe(0)
  })
})
