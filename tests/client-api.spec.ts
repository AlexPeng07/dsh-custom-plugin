/** Regression tests for ordered browser state saves and request failure paths. */

import { describe, expect, it, vi } from 'vitest'
import { apiBalanceGet, apiExportRun, apiStateGet, apiStateSave } from '../src/client/api.ts'

describe('apiStateSave', () => {
  it('sends complete state snapshots in invocation order', async () => {
    let release!: () => void
    const firstStarted = new Promise<void>((resolve) => { release = resolve })
    const bodies: Array<Record<string, unknown>> = []
    const fetchSpy = vi.fn(async (_input: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
      if (bodies.length === 1) await firstStarted
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const first = apiStateSave({ cfg: { bg: '第一版' } })
      await Promise.resolve()
      const second = apiStateSave({ cfg: { bg: '第二版' } })
      await Promise.resolve()
      expect(bodies).toHaveLength(1)
      release()
      await expect(Promise.all([first, second])).resolves.toEqual([{ ok: true }, { ok: true }])
      expect(bodies.map((body) => (body.cfg as Record<string, unknown>).bg)).toEqual(['第一版', '第二版'])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('aborts a stalled request after the 20 second timeout and returns an error envelope', async () => {
    vi.useFakeTimers()
    let fetchSignal: AbortSignal | undefined
    const fetchSpy = vi.fn((_input: unknown, init?: RequestInit) => {
      fetchSignal = init?.signal ?? undefined
      return new Promise<Response>((_resolve, reject) => {
        fetchSignal?.addEventListener('abort', () => { reject(new Error('request aborted')) }, { once: true })
      })
    })
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const pending = apiBalanceGet()
      await Promise.resolve()
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(fetchSignal?.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(19_999)
      expect(fetchSignal?.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await expect(pending).resolves.toEqual({ ok: false, error: 'request aborted' })
      expect(fetchSignal?.aborted).toBe(true)
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('propagates an external AbortSignal both before and during the request', async () => {
    const signals: Array<AbortSignal | undefined> = []
    const fetchSpy = vi.fn((_input: unknown, init?: RequestInit) => {
      const signal = init?.signal ?? undefined
      signals.push(signal)
      return new Promise<Response>((_resolve, reject) => {
        if (signal?.aborted === true) {
          reject(new Error('already aborted'))
          return
        }
        signal?.addEventListener('abort', () => { reject(new Error('external abort')) }, { once: true })
      })
    })
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const preAborted = new AbortController()
      preAborted.abort()
      const first = await apiExportRun('s1', 'markdown', preAborted.signal)
      expect(first).toEqual({ ok: false, error: 'already aborted' })
      expect(signals[0]?.aborted).toBe(true)

      const controller = new AbortController()
      const pending = apiExportRun('s1', 'markdown', controller.signal)
      await Promise.resolve()
      expect(fetchSpy).toHaveBeenCalledTimes(2)
      expect(signals[1]?.aborted).toBe(false)
      controller.abort()
      await expect(pending).resolves.toEqual({ ok: false, error: 'external abort' })
      expect(signals[1]?.aborted).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('turns a non-JSON response body into an error envelope instead of throwing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>payload too large</html>', {
      status: 413,
      headers: { 'content-type': 'text/html' },
    })))
    try {
      await expect(apiStateGet()).resolves.toEqual({ ok: false, error: 'HTTP 413 非 JSON 响应' })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
