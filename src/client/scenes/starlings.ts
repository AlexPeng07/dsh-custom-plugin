import { createStarlings } from 'ascii-things/starlings'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createStarlings(canvas, options as Parameters<typeof createStarlings>[1])
}
