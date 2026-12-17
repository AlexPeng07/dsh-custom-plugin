import { createLagoon } from 'ascii-things/lagoon'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createLagoon(canvas, options as Parameters<typeof createLagoon>[1])
}
