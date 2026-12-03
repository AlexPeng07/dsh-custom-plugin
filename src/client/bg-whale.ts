/**
 * `whale`: a large ASCII whale that crosses the page, with a spout and bubbles.
 *
 * The scene has three layers:
 *   1. a very faint sea — drifting value-noise water plus two long swell lines
 *      that roll across the lower and middle bands of the page;
 *   2. one whale, rasterised once from a hand-tuned outline into a cell mask
 *      (a shader-like silhouette with a character ramp inside: dark rim, mid
 *      spine, light belly, a hole for the eye and a darker mouth line), swimming
 *      leftwards with a slow bob and a tail that beats;
 *   3. particles — a spout above the blowhole every few seconds, a bubble trail
 *      behind the tail, and a few bubbles where the user clicks.
 *
 * Every cell of the whale is marked in `emphasis`, so the calm zone may thin it
 * but never erase it: a recognisable picture is the whole point of the preset,
 * and the 0.15 floor would leave a ghost. The sea and the automatic bubbles
 * are *not* marked — only the whale and the bubbles the user just caused keep
 * the `EFFECT_FOCUS_FLOOR` strength inside the reading column.
 *
 * The pointer is felt, not obeyed: inside a 14-cell radius the whale speeds up
 * a little and banks away vertically; a click inside 18 cells startles it (a
 * short burst of speed plus a spout). Nothing here allocates per frame — the
 * mask is module-level, the particle pool is fixed, the per-column swell scratch
 * grows only with the grid.
 * @module @alexpeng/dsh-custom-plugin/client/bg-whale
 */

import { hash2, shade, valueNoise, type AsciiInput, type AsciiPiece } from './bg-field.ts'

/** Overlay slots (see `OVERLAY_GLYPHS` in bg-field). */
const GLYPH_BUBBLE = 13
const GLYPH_TICK = 17
const GLYPH_DOT = 16

/** Mask-space size of the whale in grid cells. The cells are ~1.9× taller
 * than wide, so 50×12 cells reads back as a ~3:1 silhouette on screen. */
export const WHALE_ART_W = 50
export const WHALE_ART_H = 12

/** Cells/s at the preset's speed 1. A whale should read as slow; the boost
 * from the pointer is what makes it feel alive. */
const WHALE_SPEED = 2.1

/** Vertical bob amplitude in rows and its angular rate. */
const WHALE_BOB = 1.2
const WHALE_BOB_RATE = 0.42

/** Tail beat: cells of travel at the tip and its rate. */
const WHALE_TAIL_SWING = 2
const WHALE_TAIL_RATE = 2.6

/** Pointer radii, in cells. */
const NOTICE_RADIUS = 14
const STARTLE_RADIUS = 18

/** Spout schedule: the first one lands 2 s after mount, then every 8–13 s. */
const FIRST_BLOW = 2
const BLOW_MIN = 8
const BLOW_MAX = 13
const SPRAY_COUNT = 20

/** Spout launch speed and gravity, rows/s and rows/s². A spout has to climb a
 * few rows to read as water rather than as a spark above the head. */
const SPRAY_LAUNCH = 8.0
const SPRAY_LIFT = 3.0
const SPRAY_GRAVITY = 6.5

/** Bubble trail behind the tail, one particle per this many seconds. */
const TRAIL_INTERVAL = 1.1
const TRAIL_COUNT = 1

/** Fixed particle pool: a spout is 9, a click adds 4, the trail adds 1 at a
 * time, so 64 slots outlive any realistic burst even with a long life. */
const PARTICLE_MAX = 64

/** Whale outline in mask coordinates (x right, y down), head at the left.
 * Hand-tuned: blunt head, long back, narrow peduncle, two flukes. */
const BODY: ReadonlyArray<readonly [number, number]> = [
  [1.2, 4.0], [2.0, 2.6], [4.0, 1.6], [8.0, 0.9], [15.0, 0.6], [24.0, 0.8], [31.0, 1.5], [35.0, 2.3],
  [37.2, 2.9], [44.5, 0.3], [46.5, 0.7], [42.2, 3.4], [38.4, 4.2],
  [46.5, 8.0], [43.8, 8.9], [37.0, 5.4], [34.0, 6.1],
  [28.0, 7.3], [20.0, 8.3], [12.0, 8.1], [7.0, 7.3],
  [3.0, 6.4], [1.0, 5.4],
]

/** Pectoral fin, a separate polygon so its rim is outlined too. */
const FIN: ReadonlyArray<readonly [number, number]> = [[14.5, 7.4], [18.5, 11.0], [25.0, 8.0]]

/** The eye is a hole in the silhouette; the sea behind it shows through. It is
 * deliberately wider than it is tall (2×2 cells on the shipped grid) and sits
 * inside a darker ring: a one-cell hole reads as a ramp gap, not as an eye. */
const EYE = { x: 6.6, y: 3.4, rx: 1.25, ry: 1.15, ringRx: 2.35, ringRy: 2.0 }

/** Mouth: a short gap just above the lower rim, drawn as a hole (level 0 in the
 * paint loop) so it reads as a light smile against the dark body instead of a
 * ramp band that blends into the belly. */
const MOUTH: ReadonlyArray<readonly [number, number]> = [[1.8, 6.1], [7.0, 7.15]]
const MOUTH_WIDTH = 0.5

/** Cells of the body that belong to the tail, 0..1, for the beat offset. */
function tailWeight(dx: number): number {
  if (dx < 36) return 0
  const t = (dx - 36) / 9
  return t > 1 ? 1 : t
}

type Point = readonly [number, number]

function inside(poly: ReadonlyArray<Point>, x: number, y: number): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

function distSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax
  const vy = by - ay
  const wx = px - ax
  const wy = py - ay
  const len2 = vx * vx + vy * vy
  let t = len2 > 0 ? (wx * vx + wy * vy) / len2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const dx = px - (ax + vx * t)
  const dy = py - (ay + vy * t)
  return Math.sqrt(dx * dx + dy * dy)
}

function mouthDistance(x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY
  for (let i = 0; i < MOUTH.length - 1; i++) {
    const d = distSegment(x, y, MOUTH[i][0], MOUTH[i][1], MOUTH[i + 1][0], MOUTH[i + 1][1])
    if (d < best) best = d
  }
  return best
}

/** One baked whale cell: offset from the mask origin, ramp level (0–9, mapped
 * to the live ramp length at paint time), hole kind (0 none, 1 eye, 2 mouth)
 * and tail weight. */
export interface WhaleCell {
  readonly dx: number
  readonly dy: number
  readonly level: number
  readonly hole: 0 | 1 | 2
  readonly wag: number
}

/**
 * Rasterise the whale outline into cells. Runs once at module load: the rim is
 * one step darker than the interior (and the interior darkens toward the
 * spine), which is what draws the silhouette through the ramp alone, so a
 * ~260-cell whale costs one blit per cell and no overlay pass at all.
 */
export function buildWhaleCells(): WhaleCell[] {
  const cells: WhaleCell[] = []
  for (let row = 0; row < WHALE_ART_H; row++) {
    for (let col = 0; col < WHALE_ART_W; col++) {
      const x = col + 0.5
      const y = row + 0.5
      const body = inside(BODY, x, y)
      const fin = inside(FIN, x, y)
      if (!body && !fin) continue
      const ex = (x - EYE.x) / EYE.rx
      const ey = (y - EYE.y) / EYE.ry
      if (ex * ex + ey * ey < 1) {
        cells.push({ dx: col, dy: row, level: 0, hole: 1, wag: 0 })
        continue
      }
      // Mouth before rim: the line hugs the lower rim, so a rim-first order
      // would turn every mouth cell into outline instead of a hole.
      if (!fin && mouthDistance(x, y) < MOUTH_WIDTH) {
        cells.push({ dx: col, dy: row, level: 0, hole: 2, wag: tailWeight(col) })
        continue
      }
      // Rim: any 8-neighbour centre outside both polygons. The centre check is
      // enough at one-cell resolution and keeps this pass to ~600 cells total.
      let rim = false
      for (let oy = -1; oy <= 1 && !rim; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue
          if (!inside(BODY, x + ox, y + oy) && !inside(FIN, x + ox, y + oy)) {
            rim = true
            break
          }
        }
      }
      let level: number
      if (rim) level = 9
      else if (fin) level = 6
      else {
        // Depth from the spine (the back ridge sits near y 2.2): the body
        // lightens toward the belly instead of reading as one flat block.
        const depth = 1 - Math.min(1, Math.abs(y - 2.2) / 4.0)
        level = depth > 0.7 ? 8 : depth > 0.45 ? 7 : depth > 0.2 ? 6 : 5
        // A sparse one-step lightening inside each band breaks the horizontal
        // stripe into dither: four solid bands read as a striped cloth, a
        // speckled one reads as shading.
        if (hash2(col * 7 + 3, row * 11 + 5) > 0.82) level -= 1
      }
      // The eye ring: one darker step around the hole draws the gaze.
      const rx = (x - EYE.x) / EYE.ringRx
      const ry = (y - EYE.y) / EYE.ringRy
      if (!rim && rx * rx + ry * ry < 1) level = 9
      cells.push({ dx: col, dy: row, level, hole: 0, wag: tailWeight(col) })
    }
  }
  return cells
}

/** The baked mask, shared by every instance (it never changes). */
export const WHALE_CELLS: readonly WhaleCell[] = buildWhaleCells()

/** Cells per sea look: three broken swell lines plus a faint noise wash. The
 * lines are gated in four-cell runs, so they read as water scrolling past
 * instead of as a ruler-straight dashed rule. */
const SEA_BANDS = 3

interface SeaScratch {
  wave: Float32Array
  open: Uint8Array
  cols: number
}

function makeSeaScratch(): SeaScratch {
  return { wave: new Float32Array(0), open: new Uint8Array(0), cols: 0 }
}

function ensureSeaScratch(scratch: SeaScratch, cols: number): void {
  if (scratch.cols >= cols) return
  scratch.wave = new Float32Array(cols * SEA_BANDS)
  scratch.open = new Uint8Array(cols * SEA_BANDS)
  scratch.cols = cols
}

/** One particle: position in cells, velocity in cells/s, birth and life in the
 * piece's own (speed-scaled) time. Kind 0 = bubble, 1 = spout. Birth and life
 * are Float64: `t` is a double, and a Float32-rounded birth makes the first
 * frame's age a few 1e-8 *negative*, which the age gate would read as "not
 * born yet" and silently skip. */
interface ParticlePool {
  x: Float32Array
  y: Float32Array
  vx: Float32Array
  vy: Float32Array
  born: Float64Array
  life: Float64Array
  kind: Uint8Array
  count: number
  next: number
}

function makeParticles(): ParticlePool {
  return {
    x: new Float32Array(PARTICLE_MAX),
    y: new Float32Array(PARTICLE_MAX),
    vx: new Float32Array(PARTICLE_MAX),
    vy: new Float32Array(PARTICLE_MAX),
    born: new Float64Array(PARTICLE_MAX),
    life: new Float64Array(PARTICLE_MAX),
    kind: new Uint8Array(PARTICLE_MAX),
    count: 0,
    next: 0,
  }
}

/**
 * Create the whale piece. The returned function owns the whale position, the
 * particle pool and the sea scratch; all three are reused for the piece's
 * lifetime and reset only when the grid changes.
 */
export function createWhalePiece(levels: number, dither: boolean): AsciiPiece {
  const last = Math.max(0, levels - 1)
  // Mask levels are authored on a 0–9 scale; the live ramp is the preset's own
  // (always 10 for `blocks`, but the map keeps the piece honest if that moves).
  const levelMap = new Uint8Array(10)
  for (let k = 0; k < 10; k++) levelMap[k] = Math.round((k / 9) * last)

  const sea = makeSeaScratch()
  const pool = makeParticles()
  let cols = 0
  let rows = 0
  let anchorX = Number.NaN
  let anchorY = 0
  let lastT = Number.NaN
  let boost = 0
  let dodge = 0
  let nextBlow = Number.NaN
  let blowSerial = 0
  let lastTrail = Number.NaN
  let pulseSeen = -1
  let arrivals = 0

  function clamp(value: number, lo: number, hi: number): number {
    return value < lo ? lo : value > hi ? hi : value
  }

  function resetGrid(nextCols: number, nextRows: number): void {
    cols = nextCols
    rows = nextRows
    anchorX = cols * 0.62
    anchorY = clamp(rows * 0.5 - WHALE_ART_H * 0.5, 0, Math.max(0, rows - WHALE_ART_H))
    lastT = Number.NaN
    boost = 0
    dodge = 0
    nextBlow = Number.NaN
    lastTrail = Number.NaN
    pulseSeen = -1
    arrivals = 0
    pool.count = 0
    pool.next = 0
  }

  function spawn(x: number, y: number, vx: number, vy: number, born: number, life: number, kind: number): void {
    const i = pool.next
    pool.x[i] = x
    pool.y[i] = y
    pool.vx[i] = vx
    pool.vy[i] = vy
    pool.born[i] = born
    pool.life[i] = life
    pool.kind[i] = kind
    pool.next = (i + 1) % PARTICLE_MAX
    if (pool.count < PARTICLE_MAX) pool.count++
  }

  /** Spout above the blowhole; the mouth of the spout follows the bob. */
  function blow(t: number): void {
    const originX = anchorX + 8
    const originY = anchorY + dodge + Math.sin(t * WHALE_BOB_RATE) * WHALE_BOB - 0.6
    for (let k = 0; k < SPRAY_COUNT; k++) {
      const s = hash2(blowSerial * 31 + k, 5)
      const r = hash2(blowSerial * 17 + k, 9)
      spawn(
        originX + (s - 0.5) * 1.8,
        originY,
        (s - 0.5) * 1.4,
        -(SPRAY_LAUNCH + r * SPRAY_LIFT),
        t,
        1.2 + hash2(blowSerial * 7 + k, 13) * 0.8,
        1,
      )
    }
    blowSerial++
  }

  function trailBubble(t: number): void {
    // The tail sits at mask x ~42–46; the bubble leaves just behind it.
    const s = hash2(blowSerial * 3 + 1, 41)
    spawn(anchorX + 44 + s * 2, anchorY + dodge + 5 + s * 1.5, 0.12 + s * 0.2, -(0.5 + s * 0.5), t, 2.4 + s * 1.6, 0)
  }

  function clickBubbles(t: number, x: number, y: number): void {
    for (let k = 0; k < 4; k++) {
      const s = hash2(blowSerial * 5 + k, 23)
      spawn(x + (s - 0.5) * 2.6, y + (s - 0.5) * 1.6, (s - 0.5) * 0.9, -(0.7 + s * 0.8), t, 1.2 + s * 1.0, 0)
    }
  }

  return (t, out, nextCols, nextRows, input, emphasis, overlay) => {
    if (nextCols !== cols || nextRows !== rows || !Number.isFinite(anchorX)) resetGrid(nextCols, nextRows)
    const dt = Number.isFinite(lastT) ? Math.min(0.1, Math.max(0, t - lastT)) : 0
    lastT = t
    if (!Number.isFinite(nextBlow)) nextBlow = t + FIRST_BLOW

    // ---- sea -------------------------------------------------------------
    ensureSeaScratch(sea, cols)
    for (let col = 0; col < cols; col++) {
      for (let k = 0; k < SEA_BANDS; k++) {
        const slot = k * cols + col
        // The phase is slow noise, the wobble is a sine around it: a band that
        // wanders instead of a uniform ripple train. Opens are gated per four
        // columns, so the crest disappears in gaps like real water.
        const phase = valueNoise(col * 0.03 + t * 0.05, 11 + k * 7) * 6.283
        sea.wave[slot] = Math.sin(col * 0.085 + phase + t * 0.32 + k) * (1.1 + k * 0.35)
        sea.open[slot] = hash2(col >> 2, 17 + k) > 0.56 ? 1 : 0
      }
    }
    const bandA = rows * 0.26
    const bandB = rows * 0.53
    const bandC = rows * 0.8
    let i = 0
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++, i++) {
        let v = 0
        // Water wash: low-frequency noise that occasionally crosses the
        // threshold, so the page carries a few soft patches instead of a
        // uniform dot grid.
        const n = valueNoise(col * 0.065 + t * 0.035, row * 0.11 + 7.7)
        if (n > 0.8) v = (n - 0.8) * 1.4
        const waveA = sea.wave[col]
        if (sea.open[col] === 1 && row > bandA + waveA - 0.6 && row < bandA + waveA + 0.6) v = Math.max(v, 0.2)
        const waveB = sea.wave[cols + col]
        if (sea.open[cols + col] === 1 && row > bandB + waveB - 0.65 && row < bandB + waveB + 0.65) v = Math.max(v, 0.3)
        const waveC = sea.wave[cols * 2 + col]
        if (sea.open[cols * 2 + col] === 1 && row > bandC + waveC - 0.7 && row < bandC + waveC + 0.7) v = Math.max(v, 0.24)
        shade(out, i, v, levels, dither, row, col)
      }
    }

    // ---- pointer ---------------------------------------------------------
    let boostTarget = 0
    let dodgeTarget = 0
    if (input !== undefined) {
      if (input.active) {
        const hx = anchorX + 8
        const hy = anchorY + 4 + Math.sin(t * WHALE_BOB_RATE) * WHALE_BOB
        const dx = input.x - hx
        const dy = input.y - hy
        const d = Math.sqrt(dx * dx + dy * dy)
        const near = d < NOTICE_RADIUS ? 1 - d / NOTICE_RADIUS : 0
        if (near > 0) {
          boostTarget = near * 1.6
          dodgeTarget = (dy >= 0 ? 1 : -1) * near * 2.2
        }
      }
      if (pulseSeen < 0) pulseSeen = input.pulseId
      else if (input.pulseId !== pulseSeen) {
        pulseSeen = input.pulseId
        clickBubbles(t, input.pulseX, input.pulseY)
        const dx = input.pulseX - (anchorX + 8)
        const dy = input.pulseY - (anchorY + 4)
        if (dx * dx + dy * dy < STARTLE_RADIUS * STARTLE_RADIUS) {
          boost = Math.max(boost, 2.4)
          // A startle near the whale always blows once: the answer to a click
          // must be the whale's, even if the automatic timer just fired.
          blow(t)
          nextBlow = t + BLOW_MIN + hash2(blowSerial, 31) * (BLOW_MAX - BLOW_MIN)
        }
      }
    }
    if (dt > 0) {
      const ease = 1 - Math.exp(-dt * 2.5)
      boost += (boostTarget - boost) * ease
      dodge += (dodgeTarget - dodge) * ease
      boost *= Math.exp(-dt / 2.2)
      anchorX -= dt * WHALE_SPEED * (1 + boost)
    }

    // Swim back in from the right once the tail has cleared the left edge; the
    // new entry depth is hashed so the whale does not trace one fixed lane.
    if (anchorX + WHALE_ART_W < -2) {
      arrivals++
      anchorX = cols + 2 + hash2(arrivals, 3) * 5
      anchorY = clamp(
        rows * (0.16 + hash2(arrivals, 7) * 0.5) - WHALE_ART_H * 0.5,
        0,
        Math.max(0, rows - WHALE_ART_H),
      )
      boost = 0
      dodge = 0
    }

    // ---- whale -----------------------------------------------------------
    const bob = Math.round(Math.sin(t * WHALE_BOB_RATE) * WHALE_BOB)
    const ax = Math.round(anchorX)
    const ay = Math.round(anchorY + dodge + bob)
    const tailWave = Math.sin(t * WHALE_TAIL_RATE)
    for (let k = 0; k < WHALE_CELLS.length; k++) {
      const cell = WHALE_CELLS[k]
      const col = ax + cell.dx
      if (col < 0 || col >= cols) continue
      let row = ay + cell.dy
      if (cell.wag > 0) row += Math.round(tailWave * cell.wag * WHALE_TAIL_SWING)
      if (row < 0 || row >= rows) continue
      const idx = row * cols + col
      if (cell.hole !== 0) {
        // Eye and mouth are holes: clear whatever the sea painted there so the
        // surface colour reads as the feature instead of a lit cell.
        out[idx] = 0
        continue
      }
      const lv = levelMap[cell.level]
      if (lv > out[idx]) out[idx] = lv
      if (emphasis !== undefined) emphasis[idx] = 1
    }

    // ---- spout schedule and trail ---------------------------------------
    if (t >= nextBlow) {
      blow(t)
      nextBlow = t + BLOW_MIN + hash2(blowSerial, 31) * (BLOW_MAX - BLOW_MIN)
    }
    if (!Number.isFinite(lastTrail)) lastTrail = t
    if (t - lastTrail >= TRAIL_INTERVAL) {
      lastTrail = t
      for (let k = 0; k < TRAIL_COUNT; k++) trailBubble(t)
    }

    // ---- particles -------------------------------------------------------
    for (let p = 0; p < pool.count; p++) {
      const age = t - pool.born[p]
      if (age < 0 || age >= pool.life[p]) continue
      if (dt > 0) {
        if (pool.kind[p] === 1) {
          pool.vy[p] += SPRAY_GRAVITY * dt
        } else {
          pool.vx[p] += Math.sin(t * 1.3 + p) * 0.12 * dt
        }
        pool.x[p] += pool.vx[p] * dt
        pool.y[p] += pool.vy[p] * dt
      }
      const col = Math.round(pool.x[p])
      const row = Math.round(pool.y[p])
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue
      const idx = row * cols + col
      const kind = pool.kind[p]
      const lv = kind === 1 ? (age < pool.life[p] * 0.45 ? levelMap[9] : levelMap[7]) : levelMap[5]
      if (lv > out[idx]) out[idx] = lv
      if (overlay !== undefined) {
        if (kind === 1) overlay[idx] = age < 0.3 ? GLYPH_TICK : age < pool.life[p] * 0.6 ? GLYPH_BUBBLE : GLYPH_DOT
        else overlay[idx] = GLYPH_BUBBLE
      }
      if (emphasis !== undefined) emphasis[idx] = 1
    }
  }
}
