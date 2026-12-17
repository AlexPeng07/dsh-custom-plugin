import { createJellyfish } from 'ascii-things/jellyfish'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createJellyfish(canvas, options as Parameters<typeof createJellyfish>[1])
}
