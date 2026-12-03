/**
 * `jelly`: a jellyfish rising slowly through the page.
 *
 * The animal is three layers:
 *   1. a bell rasterised once from a half-ellipse at module load — concentric
 *      tonal rings (rim level 9 down to a translucent level 4 centre) with a
 *      wavy skirt on the bottom row;
 *   2. six parametric tendrils hanging from the skirt, each with its own
 *      phase, amplitude and length drawn as `| / \ ~` direction marks with a
 *      faint ramp cell underneath;
 *   3. drifting plankton (sparse level 1–2 dots that wrap vertically) and click
 *      sparks (short-lived overlay points that spread out from the pointer).
 *
 * The bell pulses at 1.15 rad/s: the whole animal bobs one row and the
 * tendrils shorten on the contraction, which is what makes it read as
 * swimming rather than floating. The pointer is felt: inside 12 cells the
 * jellyfish rises faster and contracts; a click adds a stronger contraction
 * and lights a ring of sparks at the click.
 *
 * Every bell and tendril cell is marked for emphasis, and the preset carries
 * `emphasisFull` (bg-ascii spec flag), so the animal keeps its own ink inside
 * the calm zone instead of fading to the 0.65 floor — the same contract the
 * whale uses. Plankton stays masked like any texture. Nothing allocates per
 * frame: the bell is module-level, the spark pool is fixed, and the plankton
 * positions are hashes of their index.
 * @module @alexpeng/dsh-custom-plugin/client/bg-jelly
 */

import { hash2, shade, type AsciiInput, type AsciiPiece } from './bg-field.ts'

/** Overlay slots (see `OVERLAY_GLYPHS` in bg-field). */
const GLYPH_PIPE = 7
const GLYPH_SLASH = 4
const GLYPH_BACKSLASH = 2
const GLYPH_TILDE = 8
const GLYPH_SPARK = 12
const GLYPH_BUBBLE = 13
const GLYPH_DOT = 16

/** Bell size in grid cells; the tendrils add ~15 rows below it. */
export const JELLY_BELL_W = 24
export const JELLY_BELL_H = 8

/** Tendrils: count, longest length and where they start along the skirt. */
const TENDRILS = 6
const TENDRIL_MAX = 16

/** Rise speed in cells/s on the preset's own clock. */
const RISE_SPEED = 1.5

/** Pulse angular rate and the fraction of the tendril length it retracts. */
const PULSE_RATE = 1.15
const PULSE_RETRACT = 0.16

/** Pointer radii in cells. */
const NOTICE_RADIUS = 12
const STARTLE_RADIUS = 16

/** Click sparks: fixed pool, golden-angle spread. */
const SPARK_MAX = 32
const SPARK_COUNT = 9
const SPARK_LIFE = 0.95

/** Plankton: a fixed count of drifting dots, hashed into place. */
const PLANKTON = 26

/** Bell centre and radii in mask coordinates. The mask only keeps the upper
 * half of the ellipse: the flat bottom is the skirt the tendrils hang from. */
const BELL_CX = (JELLY_BELL_W - 1) / 2
const BELL_CY = JELLY_BELL_H - 0.5
const BELL_RX = JELLY_BELL_W / 2 - 0.5
const BELL_RY = JELLY_BELL_H - 0.6

/** One baked bell cell: offset from the bell's top-left, ramp level and
 * whether it sits on the wavy skirt. */
export interface JellyBellCell {
  readonly dx: number
  readonly dy: number
  readonly level: number
  readonly skirt: boolean
}

/**
 * Rasterise the bell. Runs once at module load. The tonal rings are what give
 * the bell its dome: the rim is the darkest step, the interior steps down ring
 * by ring, and the very centre stays translucent (level 4).
 */
export function buildJellyBell(): JellyBellCell[] {
  const cells: JellyBellCell[] = []
  for (let row = 0; row < JELLY_BELL_H; row++) {
    for (let col = 0; col < JELLY_BELL_W; col++) {
      const x = col + 0.5
      const y = row + 0.5
      const nx = (x - BELL_CX) / BELL_RX
      const ny = (y - BELL_CY) / BELL_RY
      const r = Math.sqrt(nx * nx + ny * ny)
      if (r > 1 || y > BELL_CY) continue
      let level: number
      if (r > 0.9) level = 9
      else if (r > 0.72) level = 8
      else if (r > 0.52) level = 7
      else if (r > 0.3) level = 6
      else level = 5
      // The very centre is the bell's translucent core.
      if (r < 0.18) level = 4
      const skirt = row === JELLY_BELL_H - 1
      cells.push({ dx: col, dy: row, level, skirt })
    }
  }
  return cells
}

/** The baked bell, shared by every instance. */
export const JELLY_BELL_CELLS: readonly JellyBellCell[] = buildJellyBell()

/** One click spark: position, velocity, birth and life on the piece clock. */
interface SparkPool {
  x: Float32Array
  y: Float32Array
  vx: Float32Array
  vy: Float32Array
  born: Float64Array
  life: Float64Array
  count: number
  next: number
}

function makeSparks(): SparkPool {
  return {
    x: new Float32Array(SPARK_MAX),
    y: new Float32Array(SPARK_MAX),
    vx: new Float32Array(SPARK_MAX),
    vy: new Float32Array(SPARK_MAX),
    born: new Float64Array(SPARK_MAX),
    life: new Float64Array(SPARK_MAX),
    count: 0,
    next: 0,
  }
}

/**
 * Create the jellyfish piece. The returned function owns the bell position, the
 * contraction state, the spark pool and the plankton hashes; all of it is
 * reused for the piece's lifetime and reset only when the grid changes.
 */
export function createJellyPiece(levels: number, dither: boolean): AsciiPiece {
  const last = Math.max(0, levels - 1)
  // Bell levels are authored on the 0–9 scale; map them onto the live ramp.
  const levelMap = new Uint8Array(10)
  for (let k = 0; k < 10; k++) levelMap[k] = Math.round((k / 9) * last)

  const sparks = makeSparks()
  let cols = 0
  let rows = 0
  let anchorX = Number.NaN
  let anchorY = 0
  let driftPhase = 0
  let lastT = Number.NaN
  let boost = 0
  let contract = 0
  let pulseSeen = -1
  let arrivals = 0

  function clamp(value: number, lo: number, hi: number): number {
    return value < lo ? lo : value > hi ? hi : value
  }

  function resetGrid(nextCols: number, nextRows: number): void {
    cols = nextCols
    rows = nextRows
    // Enter just below the bottom edge: the top of the bell is already visible
    // on the first frame, so switching to the preset shows the animal rising
    // into the page instead of an empty screen for several seconds.
    anchorX = cols * 0.62
    anchorY = rows - 2
    driftPhase = 0.4
    lastT = Number.NaN
    boost = 0
    contract = 0
    pulseSeen = -1
    arrivals = 0
    sparks.count = 0
    sparks.next = 0
  }

  function spawnSpark(x: number, y: number, vx: number, vy: number, born: number, life: number): void {
    const i = sparks.next
    sparks.x[i] = x
    sparks.y[i] = y
    sparks.vx[i] = vx
    sparks.vy[i] = vy
    sparks.born[i] = born
    sparks.life[i] = life
    sparks.next = (i + 1) % SPARK_MAX
    if (sparks.count < SPARK_MAX) sparks.count++
  }

  /** A ring of sparks around the click; the bell contracts when it is close. */
  function clickSparks(t: number, x: number, y: number, near: boolean): void {
    for (let k = 0; k < SPARK_COUNT; k++) {
      const angle = (k / SPARK_COUNT) * Math.PI * 2 + hash2(k + sparks.next, 7) * 0.6
      const speed = 0.8 + hash2(k + sparks.next, 11) * 1.0
      spawnSpark(
        x + Math.cos(angle) * 0.8,
        y + Math.sin(angle) * 0.6,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed * 0.7,
        t,
        SPARK_LIFE * (0.7 + hash2(k + sparks.next, 13) * 0.5),
      )
    }
    if (near) {
      contract = 1
      boost = Math.max(boost, 1.5)
    }
  }

  return (t, out, nextCols, nextRows, input, emphasis, overlay) => {
    if (nextCols !== cols || nextRows !== rows || !Number.isFinite(anchorX)) resetGrid(nextCols, nextRows)
    const dt = Number.isFinite(lastT) ? Math.min(0.1, Math.max(0, t - lastT)) : 0
    lastT = t

    // ---- plankton --------------------------------------------------------
    // Deterministic drift: each dot's base position and speed are hashes of its
    // index, so no storage is needed and a resize re-scatters for free.
    let i = 0
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++, i++) {
        let v = 0
        // A very sparse wash of deep-sea motes, plus the plankton ring.
        if (hash2(col * 3 + 1, row * 5 + 3) > 0.987) v = 0.12
        shade(out, i, v, levels, dither, row, col)
      }
    }
    for (let p = 0; p < PLANKTON; p++) {
      const baseX = hash2(p * 5 + 1, 17) * cols
      const speed = 0.12 + hash2(p * 5 + 2, 23) * 0.25
      const baseY = hash2(p * 5 + 3, 29) * (rows + 8)
      const y = baseY - t * speed
      const wrapped = ((y % (rows + 8)) + rows + 8) % (rows + 8) - 4
      const twinkle = 0.5 + 0.5 * Math.sin(t * 0.9 + p * 1.7)
      const col = Math.round(baseX + Math.sin(t * 0.2 + p) * 1.2)
      const row = Math.round(wrapped)
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue
      const idx = row * cols + col
      const lv = twinkle > 0.72 ? levelMap[2] : levelMap[1]
      if (lv > out[idx]) out[idx] = lv
    }

    // ---- pointer ---------------------------------------------------------
    let boostTarget = 0
    let contractTarget = 0
    if (input !== undefined) {
      if (input.active) {
        const hx = anchorX + BELL_CX
        const hy = anchorY + BELL_CY
        const dx = input.x - hx
        const dy = input.y - hy
        const d = Math.sqrt(dx * dx + dy * dy)
        const near = d < NOTICE_RADIUS ? 1 - d / NOTICE_RADIUS : 0
        if (near > 0) {
          boostTarget = near * 1.1
          contractTarget = near * 0.85
        }
      }
      if (pulseSeen < 0) pulseSeen = input.pulseId
      else if (input.pulseId !== pulseSeen) {
        pulseSeen = input.pulseId
        const dx = input.pulseX - (anchorX + BELL_CX)
        const dy = input.pulseY - (anchorY + BELL_CY)
        clickSparks(t, input.pulseX, input.pulseY, dx * dx + dy * dy < STARTLE_RADIUS * STARTLE_RADIUS)
      }
    }
    if (dt > 0) {
      const ease = 1 - Math.exp(-dt * 3)
      boost += (boostTarget - boost) * ease
      boost *= Math.exp(-dt / 1.8)
      contract += (contractTarget - contract) * ease
      contract *= Math.exp(-dt / 0.6)
      anchorY -= dt * RISE_SPEED * (1 + boost)
    }

    // Re-enter from below once the tendrils have cleared the top edge.
    if (anchorY + JELLY_BELL_H + TENDRIL_MAX < -2) {
      arrivals++
      anchorY = rows + 4 + hash2(arrivals, 5) * 6
      anchorX = cols * (0.12 + hash2(arrivals, 9) * 0.66)
      boost = 0
      contract = 0
    }

    // ---- bell ------------------------------------------------------------
    const pulse = Math.sin(t * PULSE_RATE)
    const bob = Math.round(pulse)
    const shrink = Math.round(contract)
    const bx = Math.round(anchorX + Math.sin(t * 0.22 + driftPhase) * 2.2)
    const by = Math.round(anchorY + bob - shrink)
    for (let k = 0; k < JELLY_BELL_CELLS.length; k++) {
      const cell = JELLY_BELL_CELLS[k]
      const col = bx + cell.dx
      const row = by + cell.dy
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue
      const idx = row * cols + col
      const lv = levelMap[cell.level]
      if (lv > out[idx]) out[idx] = lv
      if (cell.skirt && overlay !== undefined && (cell.dx & 1) === 0) overlay[idx] = GLYPH_TILDE
      if (emphasis !== undefined) emphasis[idx] = 1
    }

    // ---- tendrils --------------------------------------------------------
    const skirtRow = by + JELLY_BELL_H - 1
    for (let d = 0; d < TENDRILS; d++) {
      const baseX = 3 + d * 3.6
      const phase = hash2(d * 5 + 1, 7) * 6.283
      const amp = 1.0 + hash2(d * 5 + 2, 11) * 1.0
      const len = Math.round(
        (10 + hash2(d * 5 + 3, 13) * 6) * (1 - contract * PULSE_RETRACT) * (1 + pulse * 0.05),
      )
      let prevOff = Math.sin(t * 1.3 + phase) * amp * 0.12
      for (let k = 0; k < len; k++) {
        const off = Math.sin(t * 1.3 + phase + k * 0.42) * amp * (k / len) * 3.0
        const delta = off - prevOff
        prevOff = off
        const col = Math.round(bx + baseX + off)
        const row = skirtRow + k + 1
        if (col < 0 || col >= cols || row < 0 || row >= rows) continue
        const idx = row * cols + col
        const lv = levelMap[4]
        if (lv > out[idx]) out[idx] = lv
        if (overlay !== undefined) {
          const curl = k > len - 3 && hash2(d * 7 + k, 31) > 0.5
          if (curl) overlay[idx] = GLYPH_TILDE
          else overlay[idx] = Math.abs(delta) < 0.28 ? GLYPH_PIPE : delta > 0 ? GLYPH_BACKSLASH : GLYPH_SLASH
        }
        if (emphasis !== undefined) emphasis[idx] = 1
      }
    }

    // ---- sparks ----------------------------------------------------------
    for (let p = 0; p < sparks.count; p++) {
      const age = t - sparks.born[p]
      if (age < 0 || age >= sparks.life[p]) continue
      if (dt > 0) {
        sparks.x[p] += sparks.vx[p] * dt
        sparks.y[p] += sparks.vy[p] * dt
        sparks.vx[p] *= Math.exp(-dt * 1.8)
      }
      const col = Math.round(sparks.x[p])
      const row = Math.round(sparks.y[p])
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue
      const idx = row * cols + col
      const phase = age / sparks.life[p]
      const lv = phase < 0.4 ? levelMap[4] : phase < 0.75 ? levelMap[3] : levelMap[2]
      if (lv > out[idx]) out[idx] = lv
      if (overlay !== undefined) overlay[idx] = phase < 0.35 ? GLYPH_SPARK : phase < 0.7 ? GLYPH_BUBBLE : GLYPH_DOT
      if (emphasis !== undefined) emphasis[idx] = 1
    }
  }
}
