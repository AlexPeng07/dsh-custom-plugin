import { createRobots } from 'ascii-things/robots'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createRobots(canvas, options as Parameters<typeof createRobots>[1])
}
