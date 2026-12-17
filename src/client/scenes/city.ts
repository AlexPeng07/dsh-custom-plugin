import { createCity } from 'ascii-things/city'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createCity(canvas, options as Parameters<typeof createCity>[1])
}
