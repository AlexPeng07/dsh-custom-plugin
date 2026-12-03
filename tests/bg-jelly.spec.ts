/**
 * `jelly`: the rising jellyfish piece. The bell mask is baked at module load
 * and the piece is a pure function of time plus an injected input, so every
 * assertion here runs without a DOM.
 * @module @alexpeng/dsh-custom-plugin/tests/bg-jelly
 */

import { describe, expect, it } from 'vitest'
import { CHARSET, createJellyPiece as reexported } from '../src/client/bg-ascii.ts'
import { buildJellyBell, createJellyPiece, JELLY_BELL_CELLS, JELLY_BELL_H, JELLY_BELL_W } from '../src/client/bg-jelly.ts'
import type { AsciiInput } from '../src/client/bg-field.ts'

const COLS = 140
const ROWS = 44
const LEVELS = CHARSET.blocks.length

function render(
  piece: ReturnType<typeof createJellyPiece>,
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

describe('jelly bell mask', () => {
  it('rasterises a dome inside the declared bell box', () => {
    expect(JELLY_BELL_CELLS.length).toBeGreaterThan(100)
    for (const cell of JELLY_BELL_CELLS) {
      expect(cell.dx).toBeGreaterThanOrEqual(0)
      expect(cell.dx).toBeLessThan(JELLY_BELL_W)
      expect(cell.dy).toBeGreaterThanOrEqual(0)
      expect(cell.dy).toBeLessThan(JELLY_BELL_H)
      expect(cell.level).toBeGreaterThanOrEqual(4)
      expect(cell.level).toBeLessThanOrEqual(9)
    }
  })

  it('draws tonal rings and a skirt row', () => {
    // The rim is one step darker than the interior, and the bottom row carries
    // the wavy skirt: that contrast is what draws the bell.
    expect(JELLY_BELL_CELLS.filter((cell) => cell.level === 9).length).toBeGreaterThan(20)
    expect(JELLY_BELL_CELLS.filter((cell) => cell.level === 4).length).toBeGreaterThan(0)
    expect(JELLY_BELL_CELLS.filter((cell) => cell.skirt).length).toBeGreaterThan(8)
  })

  it('is deterministic across builds', () => {
    expect(buildJellyBell()).toEqual(JELLY_BELL_CELLS)
  })
})

/** Step one piece through its own clock at the renderer's cadence: the piece
 * clamps each step to 0.1 s, so a single jump would not move it. */
function step(piece: ReturnType<typeof createJellyPiece>, from: number, to: number): void {
  for (let t = from; t <= to + 1e-9; t += 0.1) render(piece, t)
}

describe('createJellyPiece', () => {
  it('is deterministic for the same seed and time', () => {
    const a = createJellyPiece(LEVELS, false)
    const b = createJellyPiece(LEVELS, false)
    step(a, 0, 6)
    step(b, 0, 6)
    const fa = render(a, 6)
    const fb = render(b, 6)
    expect(Array.from(fa.levels)).toEqual(Array.from(fb.levels))
    expect(Array.from(fa.overlay)).toEqual(Array.from(fb.overlay))
  })

  it('keeps every level inside the ramp at both grid extremes', () => {
    for (const [cols, rows] of [[1, 1], [1, 96], [240, 1], [240, 96]]) {
      const piece = createJellyPiece(LEVELS, false)
      const levels = new Uint8Array(cols * rows)
      const emphasis = new Uint8Array(cols * rows)
      const overlay = new Uint8Array(cols * rows)
      for (const t of [0, 2.4, 12345.6]) {
        piece(t, levels, cols, rows, undefined, emphasis, overlay)
        for (const value of levels) expect(value).toBeLessThan(LEVELS)
      }
    }
  })

  it('paints the bell and tendrils and marks them as emphasis', () => {
    const piece = createJellyPiece(LEVELS, false)
    step(piece, 0, 6)
    const frame = render(piece, 6)
    expect(count(frame.emphasis)).toBeGreaterThanOrEqual(150)
    // Tendrils and the skirt carry overlay direction marks.
    expect(count(frame.overlay)).toBeGreaterThan(10)
    expect(count(frame.levels)).toBeGreaterThan(count(frame.emphasis))
  })

  it('rises through the frame and re-enters from below', () => {
    const piece = createJellyPiece(LEVELS, false)
    step(piece, 0, 6)
    const early = render(piece, 6)
    step(piece, 6.1, 10)
    const later = render(piece, 10)
    expect(Array.from(early.levels)).not.toEqual(Array.from(later.levels))
    // Long enough to leave the top and wrap: the frame must stay valid and
    // the animal must be visible again.
    step(piece, 10.1, 70)
    const wrapped = render(piece, 70)
    expect(count(wrapped.levels)).toBeGreaterThan(0)
  })

  it('lights a spark ring where the user clicks near the bell', () => {
    const piece = createJellyPiece(LEVELS, false)
    step(piece, 0, 6)
    render(piece, 6, inputAt(99, 37))
    const calm = render(piece, 6.1, inputAt(99, 37))
    const poked = render(piece, 6.1, inputAt(99, 37, { pulseId: 1, pulseX: 99, pulseY: 37 }))
    expect(count(poked.overlay)).toBeGreaterThan(count(calm.overlay))
  })

  it('keeps the public re-export pointing at the same factory', () => {
    expect(reexported).toBe(createJellyPiece)
  })
})
