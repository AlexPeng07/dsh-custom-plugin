import { createGlyphEngine } from './glyph-runtime.ts'
import { createWorld } from './glyph-worlds.ts'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createGlyphEngine(canvas, options, createWorld('hammerhead'))
}
