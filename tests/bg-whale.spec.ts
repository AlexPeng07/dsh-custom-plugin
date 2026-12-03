/**
 * `whale`: the ASCII whale piece. The mask is baked at module load and the
 * piece is a pure function of time plus an injected input, so every assertion
 * runs without a DOM.
 * @module @alexpeng/dsh-custom-plugin/tests/bg-whale
 */

import { describe, expect, it } from 'vitest'
import { CHARSET, createWhalePiece as reexported } from '../src/client/bg-ascii.ts'
import { buildWhaleCells, createWhalePiece, WHALE_ART_H, WHALE_ART_W, WHALE_CELLS } from '../src/client/bg-whale.ts'
import type { AsciiInput } from '../src/client/bg-field.ts'

const COLS = 140
const ROWS = 44
const LEVELS = CHARSET.blocks.length

function render(
  piece: ReturnType<typeof createWhalePiece>,
  t: number,
  input?: AsciiInput,
): { levels: Uint8Array; emphasis: Uint8Array; overlay: Uint8Array } {
  const levels = new Uint8Array(COLS * ROWS)
  const emphasis = new Uint8Array(COLS * ROWS)
  const overlay = new Uint8Array(COLS * ROWS)
  piece(t, levels, COLS, ROWS, input, emphasis, overlay)
  return { levels, emphasis, overlay }
}

function count(buffer: Uint8Array): number {
  let n = 0
  for (const value of buffer) if (value !== 0) n++
  return n
}

function inputAt(x: number, y: number, overrides: Partial<AsciiInput> = {}): AsciiInput {
  return {
    x,
    y,
    active: true,
    down: false,
    vx: 0,
    vy: 0,
    pulseId: 0,
    pulseX: 0,
    pulseY: 0,
    ...overrides,
  }
}

describe('whale mask', () => {
  it('rasterises a solid animal inside the declared art box', () => {
    expect(WHALE_CELLS.length).toBeGreaterThan(200)
    for (const cell of WHALE_CELLS) {
      expect(cell.dx).toBeGreaterThanOrEqual(0)
      expect(cell.dx).toBeLessThan(WHALE_ART_W)
      expect(cell.dy).toBeGreaterThanOrEqual(0)
      expect(cell.dy).toBeLessThan(WHALE_ART_H)
      expect(cell.level).toBeGreaterThanOrEqual(0)
      expect(cell.level).toBeLessThanOrEqual(9)
    }
  })

  it('carves an eye and a mouth and gives the tail a beat weight', () => {
    expect(WHALE_CELLS.some((cell) => cell.hole === 1)).toBe(true)
    expect(WHALE_CELLS.some((cell) => cell.hole === 2)).toBe(true)
    expect(WHALE_CELLS.some((cell) => cell.wag > 0.5)).toBe(true)
    // The rim is the darkest ramp step, the interior is lighter: that contrast
    // is what draws the silhouette without an overlay pass.
    expect(WHALE_CELLS.filter((cell) => cell.level === 9).length).toBeGreaterThan(40)
  })

  it('is deterministic across builds', () => {
    expect(buildWhaleCells()).toEqual(WHALE_CELLS)
  })
})

describe('createWhalePiece', () => {
  it('is deterministic for the same seed and time', () => {
    const a = createWhalePiece(LEVELS, false)
    const b = createWhalePiece(LEVELS, false)
    const fa = render(a, 0.6)
    const fb = render(b, 0.6)
    expect(Array.from(fa.levels)).toEqual(Array.from(fb.levels))
    expect(Array.from(fa.overlay)).toEqual(Array.from(fb.overlay))
  })

  it('keeps every level inside the ramp at both grid extremes', () => {
    for (const [cols, rows] of [[1, 1], [1, 96], [240, 1], [240, 96]]) {
      const piece = createWhalePiece(LEVELS, false)
      const levels = new Uint8Array(cols * rows)
      const emphasis = new Uint8Array(cols * rows)
      const overlay = new Uint8Array(cols * rows)
      for (const t of [0, 2.4, 12345.6]) {
        piece(t, levels, cols, rows, undefined, emphasis, overlay)
        for (const value of levels) expect(value).toBeLessThan(LEVELS)
      }
    }
  })

  it('paints the whale and marks it as emphasis', () => {
    const piece = createWhalePiece(LEVELS, false)
    const frame = render(piece, 0.6)
    // The mask is >200 cells; the whale is what keeps the picture visible in
    // the calm zone, so its cells must all be marked.
    expect(count(frame.emphasis)).toBeGreaterThanOrEqual(200)
    // The sea carries some ink of its own, so the frame is not just the whale.
    expect(count(frame.levels)).toBeGreaterThan(count(frame.emphasis))
  })

  it('swims: the frame moves over time and the tail beats', () => {
    const piece = createWhalePiece(LEVELS, false)
    const a = render(piece, 0.6)
    const b = render(piece, 3.4)
    expect(Array.from(a.levels)).not.toEqual(Array.from(b.levels))
    // The tail swing changes cells even across one beat period while the body
    // translation stays small; comparing the full frame would hide that.
    const c = render(piece, 3.4 + Math.PI / 2.6)
    expect(Array.from(b.levels)).not.toEqual(Array.from(c.levels))
  })

  it('spouts above the blowhole a couple of seconds after mount', () => {
    const piece = createWhalePiece(LEVELS, false)
    render(piece, 0)
    const before = render(piece, 1.2)
    const after = render(piece, 2.4)
    expect(count(after.overlay)).toBeGreaterThan(count(before.overlay))
  })

  it('answers a click near the whale with a spout and speed', () => {
    const calm = createWhalePiece(LEVELS, false)
    const poked = createWhalePiece(LEVELS, false)
    // Warm both pieces so the click edge is not a first sighting.
    render(calm, 0.5, inputAt(90, 22))
    render(poked, 0.5, inputAt(90, 22))
    const calmFrame = render(calm, 0.6, inputAt(90, 22))
    const pokedFrame = render(poked, 0.6, inputAt(90, 22, { pulseId: 1, pulseX: 90, pulseY: 22 }))
    expect(count(pokedFrame.overlay)).toBeGreaterThan(count(calmFrame.overlay))
    // The startle outlives the click: one second later the whale has moved
    // further than the calm copy of itself.
    for (let t = 0.7; t <= 1.5; t += 0.1) {
      render(calm, t, inputAt(90, 22))
      render(poked, t, inputAt(90, 22))
    }
    const calmEnd = render(calm, 1.6)
    const pokedEnd = render(poked, 1.6)
    expect(Array.from(calmEnd.levels)).not.toEqual(Array.from(pokedEnd.levels))
  })

  it('keeps the public re-export pointing at the same factory', () => {
    expect(reexported).toBe(createWhalePiece)
  })
})
