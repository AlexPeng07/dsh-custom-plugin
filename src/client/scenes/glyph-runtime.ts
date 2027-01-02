/**
 * Shared canvas runtime for the monochrome glyph scenes.
 *
 * The seven former lagoon ids and the five dark ambient scenes used to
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
  | 'reef' | 'night' | 'turtle' | 'manta' | 'dolphin' | 'seahorse' | 'hammerhead'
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
  /** True when the page surface is dark (ink is light on a black canvas). */
  readonly dark: boolean
  readonly inkRgb: readonly [number, number, number]
  /** Per-level glyph alpha, dimmest to strongest, already scaled by strength. */
  readonly levels: readonly number[]
  /** Place one glyph. `layer` overrides the automatic light-mode depth band. */
  put(col: number, row: number, glyph: string, level: number, layer?: number): void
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
  /** Light-mode ambient variant: scales all glyph alphas (≤1) without
   * changing the fixed-ΔL ink colour. Defaults to 1. */
  readonly lightAlphaScale?: number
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

/** Three depth bands used on light surfaces. Far glyphs are smaller and
 * lighter, near glyphs larger and darker; every tone is the same fixed-ΔL ink
 * with a different alpha, so no decorative colour is introduced. Dark mode
 * keeps the original single-layer look. */
export const GLYPH_DEPTH_LAYERS = [
  { alpha: 0.48, fontScale: 0.74 },
  { alpha: 0.74, fontScale: 0.90 },
  { alpha: 1, fontScale: 1.08 },
] as const

/** Map a grid row to its nearest depth band index: top rows are far, bottom
 * rows near. Kept for callers that need the discrete band. */
export function glyphDepthForRow(row: number, rows: number): number {
  const t = rows <= 1 ? 0.5 : clamp(row / (rows - 1), 0, 1)
  return t < 0.36 ? 0 : t < 0.70 ? 1 : 2
}

function smoothDepth(t: number): number {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

/** Continuous depth tone/size for a row. The three authored bands stay as
 * anchors at the top (far), middle (mid) and bottom (near) of the grid; rows
 * in between interpolate smoothly so there is no hard horizontal seam where
 * glyph alpha or size would jump. */
export function glyphDepthAt(row: number, rows: number): { alpha: number; fontScale: number } {
  const t = rows <= 1 ? 0.5 : clamp(row / (rows - 1), 0, 1)
  const [far, mid, near] = GLYPH_DEPTH_LAYERS
  if (t <= 0.5) {
    const k = smoothDepth(t / 0.5)
    return {
      alpha: far.alpha + (mid.alpha - far.alpha) * k,
      fontScale: far.fontScale + (mid.fontScale - far.fontScale) * k,
    }
  }
  const k = smoothDepth((t - 0.5) / 0.5)
  return {
    alpha: mid.alpha + (near.alpha - mid.alpha) * k,
    fontScale: mid.fontScale + (near.fontScale - mid.fontScale) * k,
  }
}

function parseAlpha(color: string, fallback: number): number {
  const match = /rgba?\([^)]*,\s*([0-9.]+)\s*\)$/.exec(color.trim())
  if (match !== null) {
    const value = Number(match[1])
    if (Number.isFinite(value)) return value
  }
  return fallback
}

function buildLevels(palette: Palette, lightAlphaScale = 1): number[] {
  const fallback = [0.2, 0.3, 0.42, 0.56, 0.74]
  const scale = palette.dark ? 1 : clamp(lightAlphaScale, 0.2, 1)
  return fallback.map((alpha, index) => {
    const raw = Array.isArray(palette.fish) ? palette.fish[index] : undefined
    const base = clamp(typeof raw === 'string' ? parseAlpha(raw, alpha) : alpha, 0.02, 0.95)
    return clamp(base * scale, 0.02, 0.95)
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
  let columns = Math.max(40, Math.min(240, Math.round(options.columns ?? 120)))
  let maxDpr = Math.max(1, Math.min(2, options.maxDpr ?? 1.5))
  let palette: Palette = options.palette ?? ({
    name: 'dsh', dark: false, background: '#ffffff', grid: 'rgba(0,0,0,0)',
    fish: ['rgba(0,0,0,0.2)', 'rgba(0,0,0,0.3)', 'rgba(0,0,0,0.42)', 'rgba(0,0,0,0.56)', 'rgba(0,0,0,0.74)'],
    wake: [0, 0, 0], heat: [0, 0, 0], heatHot: [0, 0, 0], accents: [], eye: '#000',
    mark: [0, 0, 0], textOnBody: '#fff', textOnBodyAlt: '#fff', edge: [0, 0, 0],
  } as Palette)
  const fontFamily = options.fontFamily ?? 'ui-monospace, Menlo, monospace'
  let lightAlphaScale = typeof options.lightAlphaScale === 'number' && Number.isFinite(options.lightAlphaScale)
    ? clamp(options.lightAlphaScale, 0.2, 1)
    : 1
  let levels = buildLevels(palette, lightAlphaScale)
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
  let lastFont = ''
  let rowAlpha: number[] = []
  let rowFont: string[] = []
  let paused = options.paused === true
  let destroyed = false
  let initialized = false
  let drawn = false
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
    dark: boolean
    inkRgb: readonly [number, number, number]
    levels: readonly number[]
    put(col: number, row: number, glyph: string, level: number, layer?: number): void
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
    dark: palette.dark,
    inkRgb,
    levels,
    put(col: number, row: number, glyph: string, level: number, layer?: number): void {
      if (col < 0 || row < 0 || col >= cols || row >= rows) return
      const index = Math.max(0, Math.min(levels.length - 1, Math.round(level)))
      if (palette.dark) {
        ctx.globalAlpha = levels[index]
      } else {
        let alpha: number
        let font: string
        if (typeof layer === 'number' && Number.isFinite(layer)) {
          const band = GLYPH_DEPTH_LAYERS[clamp(Math.round(layer), 0, 2)]
          alpha = band.alpha
          font = `600 ${Math.max(7, Math.round(cellH * 0.72 * band.fontScale))}px ${fontFamily}`
        } else {
          const depth = glyphDepthAt(row, rows)
          alpha = rowAlpha[row] ?? depth.alpha
          font = rowFont[row] ?? `600 ${Math.max(7, Math.round(cellH * 0.72 * depth.fontScale))}px ${fontFamily}`
        }
        ctx.globalAlpha = clamp(levels[index] * alpha, 0.01, 1)
        if (font !== lastFont) {
          ctx.font = font
          lastFont = font
        }
      }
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
    rowAlpha = new Array(rows)
    rowFont = new Array(rows)
    for (let row = 0; row < rows; row++) {
      const depth = glyphDepthAt(row, rows)
      rowAlpha[row] = depth.alpha
      rowFont[row] = `600 ${Math.max(7, Math.round(cellH * 0.72 * depth.fontScale))}px ${fontFamily}`
    }
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.font = `600 ${Math.max(7, Math.round(cellH * 0.72))}px ${fontFamily}`
    lastFont = ''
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
    drawn = true
    const step = Math.min(0.05, Math.max(0, dt))
    const scaled = step * speed * world.rate
    time += scaled
    frame.time = time
    frame.dt = scaled
    ctx.globalAlpha = 1
    ctx.fillStyle = palette.background
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = `rgb(${inkRgb[0]}, ${inkRgb[1]}, ${inkRgb[2]})`
    lastFont = ''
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
      if (typeof next.columns === 'number' && Number.isFinite(next.columns)) columns = Math.max(40, Math.min(240, Math.round(next.columns)))
      if (typeof next.maxDpr === 'number' && Number.isFinite(next.maxDpr)) maxDpr = Math.max(1, Math.min(2, next.maxDpr))
      if (typeof next.fontFamily === 'string' && next.fontFamily.trim() !== '') { /* fixed at mount; keeps font load stable */ }
      if (typeof next.lightAlphaScale === 'number' && Number.isFinite(next.lightAlphaScale)) {
        lightAlphaScale = clamp(next.lightAlphaScale, 0.2, 1)
      }
      if (next.palette !== undefined && next.palette !== null) {
        palette = next.palette as Palette
        levels = buildLevels(palette, lightAlphaScale)
        frame.palette = palette
        frame.dark = palette.dark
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
      // Pausing before the first rAF (reduced motion / hidden tab / blur) must
      // still leave a painted still frame instead of an empty canvas.
      if (!drawn) drawFrame(0)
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
