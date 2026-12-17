import { createFireflies } from 'ascii-things/fireflies'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createFireflies(canvas, options as Parameters<typeof createFireflies>[1])
}
