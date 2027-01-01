/**
 * Shared canvas runtime for the monochrome glyph scenes.
 *
 * The eight former lagoon paintings and the five dark ambient scenes used to
 * delegate to `ascii-things`' shared `createLagoon` / ambient renderers, which
 * are full-colour and (for the ambient set) paint a hard-coded dark backdrop.
 * This runtime draws them instead as palette-driven ink scenes: an opaque
 * white/black canvas composited `multiply` / `screen` by `bg-scene.ts`, with
 * the glyph colour derived from the surface lightness at a fixed ΔL through
 * `scenePalette`. Each preset owns a distinct simulation in `glyph-worlds.ts`.
 *
 * The lifecycle mirrors the ascii-things handle (`setOptions`, `resize`,
 * `pause`, `resume`, `destroy`) so `bg-scene.ts` needs no special cases. DPR is
 * capped by the preset's `maxDpr`; motion pauses while the document is hidden
 * and the wrapper pauses/resumes on the plugin's `data-vx-bg-motion` state.
 * @module @alexpeng/dsh-custom-plugin/client/scenes/glyph-runtime
 */

import type { Palette } from 'ascii-things'

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return value < min ? min : value > max ? max : value
}

/** The monochrome glyph simulations owned by this runtime. */
export type GlyphPresetId =
  | 'reef' | 'night' | 'turtle' | 'manta' | 'dolphin' | 'seahorse' | 'hammerhead' | 'tang'
  | 'koi' | 'starlings' | 'fireflies' | 'city' | 'servers'

/** Frame state handed to a world. Positions are grid cells, `time` is seconds
 * already scaled by the scene speed, `dt` is the scaled step (clamped). */
export interface GlyphFrame {
  readonly ctx: CanvasRenderingContext2D
  readonly cols: number
  readonly rows: number
  readonly width: number
  readonly height: number
  readonly cellW: number
  readonly cellH: number
  readonly time: number
  readonly dt: number
  readonly palette: Palette
  readonly inkRgb: readonly [number, number, number]
  /** Per-level glyph alpha, dimmest to strongest, already scaled by strength. */
  readonly levels: readonly number[]
  put(col: number, row: number, glyph: string, level: number): void
}

/** One distinct scene algorithm. `rate` scales time relative to the slider. */
export interface GlyphWorld {
  readonly rate: number
  init?(frame: GlyphFrame): void
  resize?(frame: GlyphFrame): void
  step?(frame: GlyphFrame, dt: number): void
  draw(frame: GlyphFrame): void
}

/** Runtime options mirrored from the `SceneEngine` options contract. */
export interface GlyphRuntimeOptions {
  readonly speed?: number
  readonly columns?: number
  readonly maxDpr?: number
  readonly palette?: Palette
  readonly seed?: number
  readonly fontFamily?: string
  readonly paused?: boolean
}

/** Handle shape consumed by `bg-scene.ts` (same as ascii-things engines). */
export interface GlyphEngineHandle {
  setOptions(options: Record<string, unknown>): void
  resize(): void
  pause(): void
  resume(): void
  destroy(): void
}

const RAMP = ['.', ':', '+', '*', '#'] as const

function parseAlpha(color: string, fallback: number): number {
  const match = /rgba?\([^)]*,\s*([0-9.]+)\s*\)$/.exec(color.trim())
  if (match !== null) {
    const value = Number(match[1])
    if (Number.isFinite(value)) return value
  }
  return fallback
}

function buildLevels(palette: Palette): number[] {
  const fallback = [0.2, 0.3, 0.42, 0.56, 0.74]
  return fallback.map((alpha, index) => {
    const raw = Array.isArray(palette.fish) ? palette.fish[index] : undefined
    return clamp(typeof raw === 'string' ? parseAlpha(raw, alpha) : alpha, 0.02, 0.95)
  })
}

/**
 * Create the runtime for one preset. The world factory is injected by
 * `glyph-worlds.ts` so each preset stays a distinct algorithm while sharing
 * the grid, font, DPR and lifecycle plumbing.
 */
export function createGlyphEngine(
  canvas: HTMLCanvasElement,
  options: GlyphRuntimeOptions,
  world: GlyphWorld,
): GlyphEngineHandle {
  const rawCtx = canvas.getContext('2d', { alpha: false })
  if (rawCtx === null) throw new Error('2d canvas context unavailable')
  const ctx: CanvasRenderingContext2D = rawCtx as CanvasRenderingContext2D

  let speed = clamp(typeof options.speed === 'number' && Number.isFinite(options.speed) ? options.speed : 0.5, 0, 2)
  let columns = Math.max(60, Math.min(240, Math.round(options.columns ?? 120)))
  let maxDpr = Math.max(1, Math.min(2, options.maxDpr ?? 1.5))
  let palette: Palette = options.palette ?? ({
    name: 'dsh', dark: false, background: '#ffffff', grid: 'rgba(0,0,0,0)',
    fish: ['rgba(0,0,0,0.2)', 'rgba(0,0,0,0.3)', 'rgba(0,0,0,0.42)', 'rgba(0,0,0,0.56)', 'rgba(0,0,0,0.74)'],
    wake: [0, 0, 0], heat: [0, 0, 0], heatHot: [0, 0, 0], accents: [], eye: '#000',
    mark: [0, 0, 0], textOnBody: '#fff', textOnBodyAlt: '#fff', edge: [0, 0, 0],
  } as Palette)
  const fontFamily = options.fontFamily ?? 'ui-monospace, Menlo, monospace'
  let levels = buildLevels(palette)
  let inkRgb: [number, number, number] = Array.isArray(palette.edge) ? [palette.edge[0], palette.edge[1], palette.edge[2]] : [0, 0, 0]
  let width = 0
  let height = 0
  let cellW = 8
  let cellH = 12
  let cols = 0
  let rows = 0
  let time = 0
  let lastTs = 0
  let raf: number | null = null
  let paused = options.paused === true
  let destroyed = false
  let initialized = false
  let observer: ResizeObserver | null = null

  const frame: {
    ctx: CanvasRenderingContext2D
    cols: number
    rows: number
    width: number
    height: number
    cellW: number
    cellH: number
    time: number
    dt: number
    palette: Palette
    inkRgb: readonly [number, number, number]
    levels: readonly number[]
    put(col: number, row: number, glyph: string, level: number): void
  } = {
    ctx,
    cols: 0,
    rows: 0,
    width: 0,
    height: 0,
    cellW: 8,
    cellH: 12,
    time: 0,
    dt: 0,
    palette,
    inkRgb,
    levels,
    put(col: number, row: number, glyph: string, level: number): void {
      if (col < 0 || row < 0 || col >= cols || row >= rows) return
      const index = Math.max(0, Math.min(levels.length - 1, Math.round(level)))
      ctx.globalAlpha = levels[index]
      ctx.fillText(glyph, col * cellW + cellW * 0.5, row * cellH + cellH * 0.5)
    },
  }

  function applyGrid(): void {
    const cssW = Math.max(1, Math.round(canvas.clientWidth || width || 1280))
    const cssH = Math.max(1, Math.round(canvas.clientHeight || height || 822))
    const dpr = Math.min(maxDpr, typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1)
    width = cssW
    height = cssH
    const nextCols = Math.max(40, Math.min(240, columns))
    const nextCellW = width / nextCols
    const nextCellH = Math.max(6, nextCellW * 1.55)
    const nextRows = Math.max(8, Math.ceil(height / nextCellH))
    const changed = nextCols !== cols || nextRows !== rows || width !== frame.width || height !== frame.height
    cols = nextCols
    rows = nextRows
    cellW = nextCellW
    cellH = nextCellH
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.font = `600 ${Math.max(7, Math.round(cellH * 0.72))}px ${fontFamily}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = `rgb(${inkRgb[0]}, ${inkRgb[1]}, ${inkRgb[2]})`
    frame.cols = cols
    frame.rows = rows
    frame.width = width
    frame.height = height
    frame.cellW = cellW
    frame.cellH = cellH
    if (!initialized) {
      initialized = true
      world.init?.(frame)
    } else if (changed) {
      world.resize?.(frame)
    }
  }

  function drawFrame(dt: number): void {
    const step = Math.min(0.05, Math.max(0, dt))
    const scaled = step * speed * world.rate
    time += scaled
    frame.time = time
    frame.dt = scaled
    ctx.globalAlpha = 1
    ctx.fillStyle = palette.background
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = `rgb(${inkRgb[0]}, ${inkRgb[1]}, ${inkRgb[2]})`
    world.step?.(frame, scaled)
    world.draw(frame)
    ctx.globalAlpha = 1
  }

  function tick(ts: number): void {
    raf = null
    if (destroyed || paused) return
    if (typeof document !== 'undefined' && document.hidden) {
      lastTs = ts
      schedule()
      return
    }
    const dt = lastTs === 0 ? 1 / 60 : (ts - lastTs) / 1000
    lastTs = ts
    drawFrame(dt)
    schedule()
  }

  function schedule(): void {
    if (destroyed || paused || raf !== null) return
    if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(tick)
    else raf = setTimeout(() => { raf = null; tick((lastTs || 0) + 16) }, 16) as unknown as number
  }

  function cancel(): void {
    if (raf === null) return
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
    else clearTimeout(raf)
    raf = null
  }

  const onVisibility = (): void => {
    if (destroyed) return
    if (typeof document !== 'undefined' && document.hidden) {
      cancel()
      return
    }
    lastTs = 0
    schedule()
  }

  function observeResize(): void {
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(() => { if (!destroyed) resize() })
      observer.observe(canvas)
    }
    if (typeof window !== 'undefined') window.addEventListener('resize', resize)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
  }

  function resize(): void {
    if (destroyed) return
    applyGrid()
    if (!paused && raf === null) drawFrame(0)
  }

  applyGrid()
  observeResize()
  if (paused) drawFrame(0)
  else schedule()

  return {
    setOptions(next: Record<string, unknown>): void {
      if (destroyed) return
      if (typeof next.speed === 'number' && Number.isFinite(next.speed)) speed = clamp(next.speed, 0, 2)
      if (typeof next.columns === 'number' && Number.isFinite(next.columns)) columns = Math.max(60, Math.min(240, Math.round(next.columns)))
      if (typeof next.maxDpr === 'number' && Number.isFinite(next.maxDpr)) maxDpr = Math.max(1, Math.min(2, next.maxDpr))
      if (typeof next.fontFamily === 'string' && next.fontFamily.trim() !== '') { /* fixed at mount; keeps font load stable */ }
      if (next.palette !== undefined && next.palette !== null) {
        palette = next.palette as Palette
        levels = buildLevels(palette)
        frame.palette = palette
        frame.levels = levels
        const edge = palette.edge
        if (Array.isArray(edge)) inkRgb = [edge[0], edge[1], edge[2]]
        frame.inkRgb = inkRgb
        ctx.fillStyle = `rgb(${inkRgb[0]}, ${inkRgb[1]}, ${inkRgb[2]})`
      }
      applyGrid()
    },
    resize,
    pause(): void {
      if (destroyed || paused) return
      paused = true
      cancel()
    },
    resume(): void {
      if (destroyed || !paused) return
      paused = false
      lastTs = 0
      schedule()
    },
    destroy(): void {
      if (destroyed) return
      destroyed = true
      cancel()
      observer?.disconnect()
      observer = null
      if (typeof window !== 'undefined') window.removeEventListener('resize', resize)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    },
  }
}

export { RAMP }
