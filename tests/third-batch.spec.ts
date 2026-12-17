import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { accountClientVersion, enqueuePendingUsage, packageVersion, PENDING_USAGE_LIMIT } from '../src/index.ts'

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8')) as Record<string, unknown>
}

describe('runtime package version and pending usage bound', () => {
  it('reads the fallback account client version from package.json instead of a stale literal', async () => {
    const pkg = await readJson('../package.json')
    expect(packageVersion()).toBe(pkg.version)
    const previous = process.env.DSH_CLIENT_VERSION
    try {
      delete process.env.DSH_CLIENT_VERSION
      expect(accountClientVersion()).toBe(pkg.version)
      process.env.DSH_CLIENT_VERSION = '9.9.9-test'
      expect(accountClientVersion()).toBe('9.9.9-test')
    } finally {
      if (previous === undefined) delete process.env.DSH_CLIENT_VERSION
      else process.env.DSH_CLIENT_VERSION = previous
    }
  })

  it('caps pending usage and drops the oldest events on overflow', () => {
    const queue: number[] = []
    const dropped: number[] = []
    for (let i = 0; i < PENDING_USAGE_LIMIT + 5; i++) enqueuePendingUsage(queue, i, (n) => dropped.push(n))
    expect(queue).toHaveLength(PENDING_USAGE_LIMIT)
    expect(queue[0]).toBe(5)
    expect(queue[queue.length - 1]).toBe(PENDING_USAGE_LIMIT + 4)
    expect(dropped.reduce((a, b) => a + b, 0)).toBe(5)

    const small: string[] = []
    const events: number[] = []
    enqueuePendingUsage(small, 'a', (n) => events.push(n), 2)
    enqueuePendingUsage(small, 'b', (n) => events.push(n), 2)
    enqueuePendingUsage(small, 'c', (n) => events.push(n), 2)
    expect(small).toEqual(['b', 'c'])
    expect(events).toEqual([1])
  })
})
