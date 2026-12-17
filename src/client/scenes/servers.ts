import { createServers } from 'ascii-things/servers'

export function create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown {
  return createServers(canvas, options as Parameters<typeof createServers>[1])
}
