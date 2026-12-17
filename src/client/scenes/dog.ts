import { createDog } from 'ascii-things/dog'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createDog(canvas, options as Parameters<typeof createDog>[1])
}
