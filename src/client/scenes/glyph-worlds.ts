/**
 * Thirteen distinct monochrome glyph simulations for the character tier.
 *
 * Each preset owns a different algorithm and visual language; none is another
 * preset with different parameters:
 *
 *  - reef        wave-interference caustics
 *  - night       sparse drifting starfield
 *  - turtle      expanding concentric ripples
 *  - manta       divergence-free current streamlines
 *  - dolphin     travelling swell contour lines
 *  - seahorse    swaying vertical kelp ribbons
 *  - hammerhead  breathing dot lattice
 *  - tang        flowing ribbon school
 *  - koi         orbiting Lissajous trails (dark only)
 *  - starlings   boids murmuration (dark only)
 *  - fireflies   wandering pulse field (dark only)
 *  - city        skyline outline with slow window lights (dark only)
 *  - servers     rack rails with sequential indicator pulses (dark only)
 *
 * Shared math (deterministic hash / divergence-free ocean current) comes from
 * `ascii-things/rendering` (MIT) so the motion stays deterministic and smooth;
 * all glyphs are drawn through the shared monochrome palette at a fixed ΔL.
 * @module @alexpeng/dsh-custom-plugin/client/scenes/glyph-worlds
 */

import { current, hash3 } from 'ascii-things/rendering'
import type { GlyphFrame, GlyphPresetId, GlyphWorld } from './glyph-runtime.ts'

const TAU = Math.PI * 2

function makeRng(seed: number): () => number {
  let state = (seed >>> 0) || 1
  return (): number => {
    state = (state + 0x6D2B79F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

/** Smooth 3D value noise over the deterministic `hash3` lattice. */
function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  const fx = smooth(x - ix)
  const fy = smooth(y - iy)
  const fz = smooth(z - iz)
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
  const corner = (dx: number, dy: number, dz: number): number => hash3(ix + dx, iy + dy, iz + dz)
  const x00 = lerp(corner(0, 0, 0), corner(1, 0, 0), fx)
  const x10 = lerp(corner(0, 1, 0), corner(1, 1, 0), fx)
  const x01 = lerp(corner(0, 0, 1), corner(1, 0, 1), fx)
  const x11 = lerp(corner(0, 1, 1), corner(1, 1, 1), fx)
  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz)
}

function rampGlyph(value: number): string {
  if (value > 0.84) return '#'
  if (value > 0.66) return '*'
  if (value > 0.46) return '+'
  if (value > 0.26) return ':'
  return '.'
}

/** Fade a particle in and out over its lifetime so respawns never pop. */
function lifeFade(age: number, life: number, edge = 0.16): number {
  const edgeTime = Math.max(0.001, life * edge)
  return Math.max(0, Math.min(1, Math.min(age / edgeTime, (life - age) / edgeTime)))
}

function edgeFade(u: number, width = 0.06): number {
  return Math.max(0, Math.min(1, Math.min(u / width, (1 - u) / width)))
}

// ── 1. reef: drifting wave-interference caustics ─────────────────────────────
function reefWorld(): GlyphWorld {
  return {
    rate: 0.55,
    draw(f: GlyphFrame): void {
      const { cols, rows, cellW, cellH, time } = f
      for (let row = 0; row < rows; row++) {
        const y = (row + 0.5) * cellH
        for (let col = 0; col < cols; col++) {
          const x = (col + 0.5) * cellW
          const a = Math.sin(x * 0.0085 + time * 0.21)
          const b = Math.sin(y * 0.014 - time * 0.16)
          const c = Math.sin((x + y) * 0.0055 + time * 0.11)
          const d = Math.sin((x - y) * 0.0072 - time * 0.13)
          const v = (a + b + c + d + 4) / 8
          if (v <= 0.55) continue
          const k = (v - 0.55) / 0.45
          f.put(col, row, rampGlyph(k), Math.min(4, Math.floor(k * 5)))
        }
      }
    },
  }
}

// ── 2. night: sparse drifting starfield ──────────────────────────────────────
interface Star { x: number; y: number; depth: number; phase: number; twinkle: number; sway: number }

function nightWorld(): GlyphWorld {
  const rng = makeRng(101)
  const stars: Star[] = Array.from({ length: 150 }, () => ({
    x: rng(),
    y: rng(),
    depth: 0.3 + rng() * 0.7,
    phase: rng() * TAU,
    twinkle: 0.45 + rng() * 0.8,
    sway: (rng() - 0.5) * 0.008,
  }))
  return {
    rate: 0.5,
    step(f: GlyphFrame, dt: number): void {
      for (const star of stars) {
        star.y -= (0.008 + star.depth * 0.02) * dt
        star.x += (star.sway + Math.sin(f.time * 0.12 + star.phase) * 0.0015) * dt
        if (star.y < -0.03) { star.y += 1.06; star.x = rng() }
        if (star.x < -0.03) star.x += 1.06
        if (star.x > 1.03) star.x -= 1.06
      }
    },
    draw(f: GlyphFrame): void {
      const { cols, rows, time } = f
      for (const star of stars) {
        const glow = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(time * star.twinkle + star.phase * 3))
        const level = Math.min(4, Math.round(star.depth * glow * 5))
        if (level <= 0) continue
        const col = Math.floor(star.x * cols)
        const row = Math.floor(star.y * rows)
        f.put(col, row, star.depth < 0.45 ? '.' : star.depth < 0.75 ? '+' : '*', level)
      }
    },
  }
}

// ── 3. turtle: expanding concentric ripples ──────────────────────────────────
const RIPPLE_SOURCES: ReadonlyArray<readonly [number, number, number]> = [
  [0.26, 0.36, 0.0],
  [0.74, 0.58, 0.37],
  [0.48, 0.2, 0.71],
]

function turtleWorld(): GlyphWorld {
  return {
    rate: 0.55,
    draw(f: GlyphFrame): void {
      const { cols, rows, width, height, cellW, cellH, time } = f
      const maxR = Math.hypot(width, height) * 0.62
      for (let row = 0; row < rows; row++) {
        const y = (row + 0.5) * cellH
        for (let col = 0; col < cols; col++) {
          const x = (col + 0.5) * cellW
          let value = 0
          for (const [sx, sy, offset] of RIPPLE_SOURCES) {
            const phase = (time * 0.055 + offset) % 1
            const radius = phase * maxR
            const d = Math.hypot(x - sx * width, y - sy * height)
            const band = Math.exp(-(((d - radius) / (maxR * 0.048)) ** 2))
            value += band * Math.sin(Math.PI * phase)
          }
          if (value <= 0.1) continue
          const k = Math.min(1, (value - 0.1) / 0.72)
          f.put(col, row, rampGlyph(k), Math.min(4, Math.floor(k * 4.6)))
        }
      }
    },
  }
}

// ── 4. manta: divergence-free current streamlines ────────────────────────────
interface Mote {
  x: number
  y: number
  age: number
  life: number
  trail: number[]
  glyph: string
  sample: number
}

function mantaWorld(): GlyphWorld {
  const rng = makeRng(211)
  const motes: Mote[] = []
  const flow = { x: 0, y: 0 }
  function spawn(mote: Mote): void {
    mote.x = 0.08 + rng() * 0.84
    mote.y = 0.08 + rng() * 0.84
    mote.age = 0
    mote.life = 6 + rng() * 5
    mote.trail = []
    mote.glyph = '~'
    mote.sample = 0
  }
  for (let i = 0; i < 200; i++) {
    const mote: Mote = { x: 0, y: 0, age: 0, life: 0, trail: [], glyph: '~', sample: 0 }
    spawn(mote)
    mote.age = rng() * mote.life
    motes.push(mote)
  }
  return {
    rate: 0.7,
    step(f: GlyphFrame, dt: number): void {
      for (const mote of motes) {
        mote.age += dt
        if (mote.age >= mote.life || mote.x < -0.05 || mote.x > 1.05 || mote.y < -0.05 || mote.y > 1.05) {
          spawn(mote)
          continue
        }
        current(mote.x * 6.5, mote.y * 6.5, f.time * 0.45, flow)
        const mag = Math.hypot(flow.x, flow.y) || 1
        const vx = flow.x / mag
        const vy = flow.y / mag
        mote.x += vx * 0.22 * dt
        mote.y += vy * 0.22 * dt
        mote.glyph = Math.abs(vx) > Math.abs(vy) * 1.4 ? (vx > 0 ? '>' : '<')
          : Math.abs(vy) > Math.abs(vx) * 1.4 ? (vy > 0 ? 'v' : '^')
            : (vx * vy > 0 ? '\\' : '/')
        mote.sample += dt
        if (mote.sample >= 0.035) {
          mote.sample = 0
          mote.trail.unshift(mote.x, mote.y)
          if (mote.trail.length > 28) mote.trail.length = 28
        }
      }
    },
    draw(f: GlyphFrame): void {
      const { cols, rows } = f
      for (const mote of motes) {
        const fade = lifeFade(mote.age, mote.life)
        if (fade <= 0.02) continue
        const points = mote.trail.length / 2
        for (let i = 0; i < points; i++) {
          const x = mote.trail[i * 2] ?? mote.x
          const y = mote.trail[i * 2 + 1] ?? mote.y
          const trailFade = 1 - i / Math.max(1, points)
          const level = Math.round(trailFade * fade * 4.2)
          if (level <= 0) continue
          f.put(Math.floor(x * cols), Math.floor(y * rows), i === 0 ? mote.glyph : '~', Math.min(4, level))
        }
      }
    },
  }
}

// ── 5. dolphin: travelling swell contour lines ───────────────────────────────
function dolphinWorld(): GlyphWorld {
  const lines = Array.from({ length: 7 }, (_, i) => ({
    base: 0.14 + i * 0.12,
    amp: 0.036 + 0.012 * Math.sin(i * 1.7),
    cycles: 1.25 + i * 0.26,
    phase: i * 1.3,
    speed: 0.18 + i * 0.025,
  }))
  return {
    rate: 0.5,
    draw(f: GlyphFrame): void {
      const { cols, rows, time } = f
      for (const line of lines) {
        for (let col = 0; col < cols; col++) {
          const u = (col + 0.5) / cols
          const theta = u * TAU * line.cycles + line.phase + time * line.speed
          const yNorm = line.base + line.amp * Math.sin(theta) + line.amp * 0.32 * Math.sin(theta * 2.1 - time * 0.11)
          if (yNorm < 0.02 || yNorm > 0.98) continue
          const slope = Math.cos(theta) * line.amp * line.cycles * 8
          const glyph = slope > 0.2 ? '\\' : slope < -0.2 ? '/' : '~'
          const level = slope > 0.2 || slope < -0.2 ? 4 : 3
          f.put(col, Math.floor(yNorm * rows), glyph, level)
        }
      }
    },
  }
}

// ── 6. seahorse: swaying vertical kelp ribbons ───────────────────────────────
interface Ribbon { x: number; phase: number; height: number; amp: number; speed: number }

function seahorseWorld(): GlyphWorld {
  const rng = makeRng(307)
  const ribbons: Ribbon[] = Array.from({ length: 7 }, (_, i) => ({
    x: (i + 0.5) / 7 + (rng() - 0.5) * 0.04,
    phase: rng() * TAU,
    height: 0.48 + rng() * 0.38,
    amp: 0.012 + rng() * 0.014,
    speed: 0.34 + rng() * 0.16,
  }))
  return {
    rate: 0.5,
    draw(f: GlyphFrame): void {
      const { cols, rows, time } = f
      for (const ribbon of ribbons) {
        const span = Math.max(6, Math.floor(ribbon.height * rows))
        for (let j = 0; j < span; j++) {
          const t = j / span
          const row = rows - 1 - j
          const sway = Math.sin(time * ribbon.speed + t * 3.4 + ribbon.phase) * ribbon.amp * t * cols * 2.2
            + Math.sin(time * 0.23 + t * 1.7 + ribbon.phase * 2) * ribbon.amp * t * cols * 0.7
          const slope = Math.cos(time * ribbon.speed + t * 3.4 + ribbon.phase) * ribbon.amp * cols * 2.2 * 0.7
          const col = Math.round(ribbon.x * cols + sway)
          const glyph = slope > 0.2 ? '/' : slope < -0.2 ? '\\' : '|'
          const level = Math.max(1, Math.min(3, Math.round((1 - t * 0.5) * 3)))
          f.put(col, row, glyph, level)
        }
      }
    },
  }
}

// ── 7. hammerhead: breathing dot lattice ─────────────────────────────────────
function hammerheadWorld(): GlyphWorld {
  return {
    rate: 0.5,
    draw(f: GlyphFrame): void {
      const { cols, rows, time } = f
      for (let row = 1; row < rows - 1; row += 2) {
        for (let col = 1; col < cols - 1; col += 2) {
          const a = Math.sin(time * 0.42 + col * 0.17 + row * 0.28)
          const b = Math.cos(time * 0.19 + col * 0.07 - row * 0.13)
          const v = 0.5 + 0.5 * a * b
          if (v <= 0.2) continue
          const k = (v - 0.2) / 0.8
          f.put(col, row, rampGlyph(k), Math.min(4, Math.floor(k * 4.4)))
        }
      }
    },
  }
}

// ── 8. tang: flowing ribbon school ───────────────────────────────────────────
function tangWorld(): GlyphWorld {
  return {
    rate: 0.7,
    draw(f: GlyphFrame): void {
      const { cols, rows, time } = f
      const center = 0.5 + 0.12 * Math.sin(time * 0.17) + 0.05 * Math.sin(time * 0.29 + 1)
      const count = Math.min(220, Math.max(120, Math.round(cols * 1.2)))
      for (let i = 0; i < count; i++) {
        const u = (i / count + time * 0.016) % 1
        const fade = edgeFade(u, 0.08)
        if (fade <= 0.02) continue
        const xNorm = 0.02 + u * 0.96
        const yNorm = center
          + 0.1 * Math.sin(u * TAU * 2 + time * 0.45)
          + 0.032 * Math.sin(u * TAU * 5 - time * 0.28)
          + 0.018 * Math.sin(i * 1.3)
        const slope = 0.1 * TAU * 2 * Math.cos(u * TAU * 2 + time * 0.45) / 0.96
          + 0.032 * TAU * 5 * Math.cos(u * TAU * 5 - time * 0.28) / 0.96
        const glyph = slope > 0.5 ? '\\' : slope < -0.5 ? '/' : '>'
        f.put(Math.floor(xNorm * cols), Math.floor(yNorm * rows), glyph, Math.round(2.4 + fade * 1.6))
      }
    },
  }
}

// ── 9. koi: orbiting Lissajous trails (dark only) ────────────────────────────
interface Koi { cx: number; cy: number; rx: number; ry: number; speed: number; phase: number; wobble: number }

function koiWorld(): GlyphWorld {
  const rng = makeRng(409)
  const koi: Koi[] = Array.from({ length: 8 }, () => ({
    cx: 0.22 + rng() * 0.56,
    cy: 0.24 + rng() * 0.5,
    rx: 0.1 + rng() * 0.17,
    ry: 0.07 + rng() * 0.13,
    speed: (0.12 + rng() * 0.1) * (rng() < 0.5 ? -1 : 1),
    phase: rng() * TAU,
    wobble: 1.4 + rng() * 1.2,
  }))
  function point(target: Koi, angle: number): [number, number] {
    const x = target.cx + target.rx * Math.cos(angle) + 0.025 * Math.sin(angle * target.wobble + target.phase)
    const y = target.cy + target.ry * Math.sin(angle) + 0.02 * Math.cos(angle * 1.7)
    return [x, y]
  }
  return {
    rate: 0.55,
    draw(f: GlyphFrame): void {
      const { cols, rows, time } = f
      for (const target of koi) {
        for (let step = 18; step >= 0; step--) {
          const angle = target.phase + (time - step * 0.14) * target.speed
          const [x, y] = point(target, angle)
          if (x < 0.02 || x > 0.98 || y < 0.02 || y > 0.98) continue
          const [px, py] = point(target, angle - target.speed * 0.14)
          const dx = x - px
          const dy = y - py
          const glyph = step === 0
            ? (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '>' : '<') : (dy > 0 ? 'v' : '^'))
            : '~'
          const level = Math.max(1, Math.min(4, Math.round((1 - step / 19) * 4)))
          f.put(Math.floor(x * cols), Math.floor(y * rows), glyph, level)
        }
      }
    },
  }
}

// ── 10. starlings: boids murmuration (dark only) ─────────────────────────────
interface Bird { x: number; y: number; vx: number; vy: number }

function starlingsWorld(): GlyphWorld {
  const rng = makeRng(503)
  const birds: Bird[] = Array.from({ length: 110 }, () => ({
    x: 0.2 + rng() * 0.6,
    y: 0.25 + rng() * 0.5,
    vx: (rng() - 0.5) * 0.08,
    vy: (rng() - 0.5) * 0.08,
  }))
  return {
    rate: 0.65,
    step(f: GlyphFrame, dt: number): void {
      const targetX = 0.5 + 0.2 * Math.sin(f.time * 0.21)
      const targetY = 0.46 + 0.14 * Math.sin(f.time * 0.27 + 1)
      for (const bird of birds) {
        let ax = 0
        let ay = 0
        let alignX = 0
        let alignY = 0
        let count = 0
        for (const other of birds) {
          if (other === bird) continue
          const dx = other.x - bird.x
          const dy = other.y - bird.y
          const d2 = dx * dx + dy * dy
          if (d2 > 0.022) continue
          count++
          alignX += other.vx
          alignY += other.vy
          ax += dx
          ay += dy
          if (d2 < 0.0016 && d2 > 1e-8) {
            const inv = 1 / Math.sqrt(d2)
            ax -= dx * inv * 0.02
            ay -= dy * inv * 0.02
          }
        }
        if (count > 0) {
          ax = ax / count + (alignX / count - bird.vx) * 0.7
          ay = ay / count + (alignY / count - bird.vy) * 0.7
        }
        ax += (targetX - bird.x) * 0.5
        ay += (targetY - bird.y) * 0.5
        bird.vx += ax * dt * 3.2
        bird.vy += ay * dt * 3.2
        const speed = Math.hypot(bird.vx, bird.vy) || 1
        const desired = 0.07 + 0.02 * Math.sin(f.time * 0.4 + bird.x * 9)
        bird.vx = bird.vx / speed * desired
        bird.vy = bird.vy / speed * desired
        bird.x += bird.vx * dt * 4.2
        bird.y += bird.vy * dt * 4.2
        bird.x = Math.max(0.03, Math.min(0.97, bird.x))
        bird.y = Math.max(0.03, Math.min(0.97, bird.y))
      }
    },
    draw(f: GlyphFrame): void {
      const { cols, rows } = f
      for (const bird of birds) {
        const vx = bird.vx
        const vy = bird.vy
        const glyph = Math.abs(vx) > Math.abs(vy) * 1.3 ? (vx > 0 ? '>' : '<')
          : Math.abs(vy) > Math.abs(vx) * 1.3 ? (vy > 0 ? 'v' : '^')
            : (vx * vy > 0 ? '\\' : '/')
        f.put(Math.floor(bird.x * cols), Math.floor(bird.y * rows), glyph, 3)
      }
    },
  }
}

// ── 11. fireflies: wandering pulse field (dark only) ─────────────────────────
interface Fly { x: number; y: number; phase: number; rate: number; radius: number }

function firefliesWorld(): GlyphWorld {
  const rng = makeRng(601)
  const flies: Fly[] = Array.from({ length: 92 }, () => ({
    x: 0.08 + rng() * 0.84,
    y: 0.28 + rng() * 0.62,
    phase: rng() * TAU,
    rate: 0.55 + rng() * 0.45,
    radius: 0.025 + rng() * 0.035,
  }))
  return {
    rate: 0.5,
    step(f: GlyphFrame, dt: number): void {
      for (const fly of flies) {
        const angle = noise3(fly.x * 2.4, fly.y * 2.4, f.time * 0.14) * TAU * 2
        fly.x += Math.cos(angle) * fly.radius * 0.25 * dt
        fly.y += Math.sin(angle) * fly.radius * 0.2 * dt
        if (fly.x < 0.05) fly.x += 0.02 * dt
        if (fly.x > 0.95) fly.x -= 0.02 * dt
        if (fly.y < 0.22) fly.y += 0.02 * dt
        if (fly.y > 0.94) fly.y -= 0.02 * dt
      }
    },
    draw(f: GlyphFrame): void {
      const { cols, rows, time } = f
      for (const fly of flies) {
        const pulse = 0.5 + 0.5 * Math.sin(time * fly.rate * 1.7 + fly.phase)
        const glow = pulse * pulse
        const level = Math.min(4, Math.round(glow * 4.6))
        if (level <= 0) continue
        f.put(Math.floor(fly.x * cols), Math.floor(fly.y * rows), glow > 0.55 ? '+' : '.', level)
      }
    },
  }
}

// ── 12. city: skyline outline with slow window lights (dark only) ────────────
interface Building { x: number; width: number; height: number; windows: Array<{ dx: number; dy: number; phase: number; speed: number }> }

function cityWorld(): GlyphWorld {
  const rng = makeRng(701)
  const buildings: Building[] = []
  let cursor = 0.02
  while (cursor < 0.93) {
    const width = 0.035 + rng() * 0.055
    const height = 0.16 + rng() * 0.34
    const windows: Building['windows'] = []
    const rowsCount = Math.floor(height * 18)
    for (let row = 1; row < rowsCount; row++) {
      for (let dx = 0; dx < 3; dx++) {
        if (rng() > 0.38) continue
        windows.push({ dx: dx / 3, dy: row / Math.max(1, rowsCount), phase: rng() * TAU, speed: 0.3 + rng() * 0.35 })
      }
    }
    buildings.push({ x: cursor, width, height, windows })
    cursor += width + 0.008 + rng() * 0.014
  }
  return {
    rate: 0.45,
    draw(f: GlyphFrame): void {
      const { cols, rows, time } = f
      const ground = rows - 2
      for (let col = 0; col < cols; col++) f.put(col, ground, '-', 1)
      for (const building of buildings) {
        const left = Math.floor(building.x * cols)
        const right = Math.max(left + 1, Math.floor((building.x + building.width) * cols))
        const top = Math.max(1, Math.floor((1 - building.height) * (rows - 2)))
        for (let col = left; col <= right && col < cols; col++) f.put(col, top, '-', 2)
        for (let row = top; row <= ground; row++) {
          f.put(left, row, '|', 1)
          if (right < cols) f.put(right, row, '|', 1)
        }
        for (const win of building.windows) {
          const brightness = 0.5 + 0.5 * Math.sin(time * win.speed + win.phase)
          if (brightness < 0.35) continue
          const col = Math.floor((building.x + win.dx * building.width) * cols)
          const row = Math.floor(top + win.dy * (ground - top))
          const level = Math.min(3, Math.round(brightness * 3.2))
          f.put(col, row, brightness > 0.72 ? '+' : '.', level)
        }
      }
    },
  }
}

// ── 13. servers: rack rails with sequential indicator pulses (dark only) ─────
function serversWorld(): GlyphWorld {
  return {
    rate: 0.45,
    draw(f: GlyphFrame): void {
      const { cols, rows, time } = f
      const racks = 6
      for (let rack = 0; rack < racks; rack++) {
        const left = Math.floor((rack + 0.5) / racks * cols) - 3
        const right = left + 7
        for (let row = 1; row < rows - 1; row++) {
          f.put(left, row, '|', 1)
          f.put(right, row, '|', 1)
        }
        for (let row = 2; row < rows - 2; row += 2) {
          for (let offset = 1; offset <= 2; offset++) {
            const col = left + offset * 2 + 1
            const pulse = 0.5 + 0.5 * Math.sin(time * 0.62 + rack * 0.55 + row * 0.22 + offset * 1.4)
            if (pulse < 0.42) continue
            const level = Math.min(3, Math.round((pulse - 0.42) / 0.58 * 3.4))
            f.put(col, row, pulse > 0.78 ? '+' : '.', level)
          }
        }
      }
    },
  }
}

const WORLDS: Record<GlyphPresetId, () => GlyphWorld> = {
  reef: reefWorld,
  night: nightWorld,
  turtle: turtleWorld,
  manta: mantaWorld,
  dolphin: dolphinWorld,
  seahorse: seahorseWorld,
  hammerhead: hammerheadWorld,
  tang: tangWorld,
  koi: koiWorld,
  starlings: starlingsWorld,
  fireflies: firefliesWorld,
  city: cityWorld,
  servers: serversWorld,
}

export function createWorld(id: GlyphPresetId): GlyphWorld {
  return WORLDS[id]()
}
