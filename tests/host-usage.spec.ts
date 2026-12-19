/** Tests for bounded and de-duplicated usage-log scans. */

import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { CustomPluginHost } from '../src/host-service.ts'
import { defaultState } from '../src/state.ts'
import { dayKey } from '../src/shared/usage.ts'

function usageEvent(time: number, seq: number): SessionEvent {
  return {
    type: 'assistant/message',
    seq,
    time,
    data: {
      turn: 1,
      step: 1,
      message: { id: `a${seq}`, role: 'assistant', content: [], source: { kind: 'model' } },
      usage: { inputTokens: 10, outputTokens: 5 },
    },
  } as never
}

function requestContext(time: number): SessionEvent {
  return { type: 'request/context', seq: 1, time, data: { model: 'deepseek-v4-flash' } } as never
}

describe('CustomPluginHost.usageScan', () => {
  it('limits concurrent reads and shares one in-flight scan', async () => {
    const state = defaultState()
    const records = Array.from({ length: 9 }, (_, index) => ({ header: { id: `session-${index}` } }))
    let active = 0
    let maxActive = 0
    let reads = 0
    const time = Date.now()
    const sessionQuery = {
      listSessions: async () => records,
      readSession: async () => {
        reads++
        active++
        maxActive = Math.max(maxActive, active)
        await new Promise<void>((resolve) => setTimeout(resolve, 4))
        active--
        return { events: [requestContext(time), usageEvent(time, reads)] }
      },
    }
    const host = new CustomPluginHost({
      sessionQuery: sessionQuery as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => {},
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })

    const first = host.usageScan()
    const second = host.usageScan()
    const [left, right] = await Promise.all([first, second])

    expect(reads).toBe(records.length)
    expect(maxActive).toBeLessThanOrEqual(4)
    expect(left).toEqual(right)
    expect(left).toMatchObject({ ok: true, scannedSessions: records.length })
    expect(state.usage[dayKey(time)]['deepseek-v4-flash'].calls).toBe(records.length)
  })

  it('counts every actually scanned session, including ones with no usage today', async () => {
    const state = defaultState()
    const time = Date.now()
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'with-usage' } }, { header: { id: 'empty' } }],
      readSession: async (id: string) => ({
        events: id === 'with-usage' ? [requestContext(time), usageEvent(time, 1)] : [requestContext(time)],
      }),
    }
    const host = new CustomPluginHost({
      sessionQuery: sessionQuery as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => {},
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })
    const result = await host.usageScan()
    expect(result).toMatchObject({ ok: true, scannedSessions: 2 })
  })

  it('preserves the existing ledger when any session read fails', async () => {
    const state = defaultState()
    const time = Date.now()
    state.usage[dayKey(time)] = {
      'deepseek-v4-flash': { in: 999, out: 999, cacheIn: 0, cacheW: 0, reason: 0, calls: 99 },
    }
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'readable' } }, { header: { id: 'unreadable' } }],
      readSession: async (id: string) => {
        if (id === 'unreadable') throw new Error('unreadable')
        return { events: [requestContext(time), usageEvent(time, 1)] }
      },
    }
    const host = new CustomPluginHost({
      sessionQuery: sessionQuery as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => {},
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })

    const result = await host.usageScan()
    expect(result).toEqual({ ok: false, error: '部分会话读取失败，未覆盖现有用量，请稍后重试' })
    expect(state.usage[dayKey(time)]['deepseek-v4-flash'].calls).toBe(99)
  })

  it('preserves live usage that arrives while a replay is in flight', async () => {
    const state = defaultState()
    const time = Date.now()
    let started!: () => void
    const readStarted = new Promise<void>((resolve) => { started = resolve })
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'session-1' } }],
      readSession: async () => {
        started()
        await new Promise<void>((resolve) => setTimeout(resolve, 10))
        return { events: [requestContext(time), usageEvent(time, 1)] }
      },
    }
    const host = new CustomPluginHost({
      sessionQuery: sessionQuery as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => {},
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })
    host.rememberModel('live-session', 'deepseek-v4-flash')

    const scan = host.usageScan()
    await readStarted
    host.foldUsage('live-session', { inputTokens: 20, outputTokens: 5 }, time)
    const result = await scan

    expect(result).toEqual({ ok: false, error: '扫描期间产生了新用量，未覆盖现有用量，请稍后重试' })
    expect(state.usage[dayKey(time)]['deepseek-v4-flash'].in).toBe(20)
  })

  it('stops reading sessions once live usage invalidates the scan', async () => {
    const state = defaultState()
    const time = Date.now()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    let reads = 0
    const records = Array.from({ length: 9 }, (_, index) => ({ header: { id: `session-${index}` } }))
    const sessionQuery = {
      listSessions: async () => records,
      readSession: async () => {
        reads++
        // Every read parks: the four concurrency workers all sit on their
        // first session until the live event lands.
        await gate
        return { events: [requestContext(time), usageEvent(time, 1)] }
      },
    }
    const host = new CustomPluginHost({
      sessionQuery: sessionQuery as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => {},
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })
    host.rememberModel('live-session', 'deepseek-v4-flash')

    const scan = host.usageScan()
    await new Promise<void>((resolve) => setTimeout(resolve, 10))
    expect(reads).toBe(4)
    host.foldUsage('live-session', { inputTokens: 20, outputTokens: 5 }, time)
    release()
    const result = await scan

    expect(result).toEqual({ ok: false, error: '扫描期间产生了新用量，未覆盖现有用量，请稍后重试' })
    // The remaining five sessions are skipped by the per-item revision check
    // instead of being read and then discarded.
    expect(reads).toBe(4)
  })

  it('returns the replayed day so a scan crossing midnight cannot relabel it', async () => {
    const state = defaultState()
    const time = Date.now()
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'session-1' } }],
      readSession: async () => ({ events: [requestContext(time), usageEvent(time, 1)] }),
    }
    const host = new CustomPluginHost({
      sessionQuery: sessionQuery as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => {},
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })

    await expect(host.usageScan()).resolves.toMatchObject({ ok: true, day: dayKey(time) })
  })

  it('restores the previous ledger when the rebuilt usage cannot be persisted', async () => {
    const state = defaultState()
    const time = Date.now()
    state.usage[dayKey(time)] = { 'deepseek-v4-flash': { in: 99, out: 1, cacheIn: 0, cacheW: 0, reason: 0, calls: 1 } }
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'session-1' } }],
      readSession: async () => ({ events: [requestContext(time), usageEvent(time, 1)] }),
    }
    const host = new CustomPluginHost({
      sessionQuery: sessionQuery as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => { throw new Error('disk full') },
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })

    await expect(host.usageScan()).resolves.toEqual({ ok: false, error: expect.stringContaining('用量保存失败') })
    expect(state.usage[dayKey(time)]['deepseek-v4-flash'].in).toBe(99)
  })

  it('rolls back a failed scan by reference without deep-copying the usage ledger', async () => {
    const state = defaultState()
    const time = Date.now()
    const today = dayKey(time)
    const olderDay = '2026-01-02'
    const olderRow = { in: 7, out: 3, cacheIn: 0, cacheW: 0, reason: 0, calls: 2 }
    const olderModels = { 'deepseek-v4-flash': olderRow }
    const todayRow = { in: 99, out: 1, cacheIn: 0, cacheW: 0, reason: 0, calls: 1 }
    const todayModels = { 'deepseek-v4-flash': todayRow }
    state.usage[olderDay] = olderModels
    state.usage[today] = todayModels
    const previousUsage = state.usage
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'session-1' } }],
      readSession: async () => ({ events: [requestContext(time), usageEvent(time, 1)] }),
    }
    const host = new CustomPluginHost({
      sessionQuery: sessionQuery as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => { throw new Error('disk full') },
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })

    await expect(host.usageScan()).resolves.toEqual({ ok: false, error: expect.stringContaining('用量保存失败') })
    expect(state.usage).toBe(previousUsage)
    expect(state.usage[today]).toBe(todayModels)
    expect(state.usage[today]['deepseek-v4-flash']).toBe(todayRow)
    expect(state.usage[olderDay]).toBe(olderModels)
    expect(state.usage[olderDay]['deepseek-v4-flash']).toBe(olderRow)
    expect(state.usage[today]['deepseek-v4-flash'].in).toBe(99)
  })

  it('removes a newly created today bucket when the scan cannot be persisted', async () => {
    const state = defaultState()
    const time = Date.now()
    const today = dayKey(time)
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'session-1' } }],
      readSession: async () => ({ events: [requestContext(time), usageEvent(time, 1)] }),
    }
    const host = new CustomPluginHost({
      sessionQuery: sessionQuery as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => { throw new Error('disk full') },
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })

    await expect(host.usageScan()).resolves.toEqual({ ok: false, error: expect.stringContaining('用量保存失败') })
    expect(state.usage[today]).toBeUndefined()
  })

  it('attributes an early usage event to the last known model instead of unknown', () => {
    const state = defaultState()
    const time = Date.now()
    const host = new CustomPluginHost({
      sessionQuery: {} as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => {},
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })
    host.rememberModel('main-session', 'deepseek-v4-flash')
    // The title generator runs in its own session and emits usage before any
    // request/context of its own; it must not create a fake "unknown" row.
    host.foldUsage('title-session', { inputTokens: 3 }, time)
    expect(state.usage[dayKey(time)]['deepseek-v4-flash'].in).toBe(3)
    expect(state.usage[dayKey(time)].unknown).toBeUndefined()
  })

  it('folds usage for prototype-named models without losing rows or polluting Object.prototype', () => {
    const state = defaultState()
    const time = Date.now()
    const host = new CustomPluginHost({
      sessionQuery: {} as never,
      state,
      statePath: () => 'custom-plugin-state.json',
      saveNow: async () => {},
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })
    for (const model of ['__proto__', 'constructor', 'toString']) {
      host.rememberModel(`s-${model}`, model)
      host.foldUsage(`s-${model}`, { inputTokens: 4, outputTokens: 2 }, time)
    }
    const day = state.usage[dayKey(time)]
    for (const model of ['__proto__', 'constructor', 'toString']) {
      expect(Object.prototype.hasOwnProperty.call(day, model)).toBe(true)
      expect(day[model].in).toBe(4)
      expect(day[model].out).toBe(2)
      expect(day[model].calls).toBe(1)
    }
    expect((Object.prototype as unknown as Record<string, unknown>).in).toBeUndefined()
    expect((Object.prototype as unknown as Record<string, unknown>).calls).toBeUndefined()
  })
})
