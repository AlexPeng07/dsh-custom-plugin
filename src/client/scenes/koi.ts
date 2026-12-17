import { createKoi } from 'ascii-things/koi'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createKoi(canvas, options as Parameters<typeof createKoi>[1])
}
