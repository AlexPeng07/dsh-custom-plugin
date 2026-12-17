import { createSharks } from 'ascii-things/sharks'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createSharks(canvas, options as Parameters<typeof createSharks>[1])
}
