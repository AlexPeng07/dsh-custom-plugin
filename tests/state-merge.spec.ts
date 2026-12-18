/**
 * Unit tests for the pure three-way state merge extracted from `state.ts`.
 * The filesystem-level merge is covered by `state.spec.ts`; these pin the
 * section rules and usage arithmetic directly.
 */
import { describe, expect, it } from 'vitest'
import { mergeThreeWay } from '../src/state-merge.ts'
import { defaultState } from '../src/state-model.ts'
import type { UsageRow } from '../src/protocol.ts'

function row(values: Partial<UsageRow> = {}): UsageRow {
  return {
    in: 0,
    out: 0,
    cacheIn: 0,
    cacheW: 0,
    reason: 0,
    calls: 0,
    peakIn: 0,
    peakCacheIn: 0,
    peakCacheW: 0,
    peakOut: 0,
    peakSplitKnown: true,
    ...values,
  }
}

describe('mergeThreeWay', () => {
  it('adopts every external section when the local state is unchanged', () => {
    const state = defaultState()
    const base = defaultState()
    const theirs = {
      cfg: { antiScroll: true, monthlyBudgetCny: 50 },
      folders: [{ id: 'f1', name: '工作', children: [], sessionIds: ['s1'], workspaceIds: [], prompts: [] }],
      prompts: [{ id: 'p1', name: '模板', text: 'hello', tags: ['a', 'a'], favorite: true, useCount: 2 }],
      stars: { s1: { '3': true } },
      apiKey: 'sk-external',
      usage: { '2026-12-19': { 'deepseek-v4-flash': row({ in: 5, calls: 1 }) } },
    }
    mergeThreeWay(state, base, theirs)
    expect(state.cfg.antiScroll).toBe(true)
    expect(state.cfg.monthlyBudgetCny).toBe(50)
    expect(state.folders[0].id).toBe('f1')
    expect(state.prompts[0].tags).toEqual(['a'])
    expect(state.stars).toEqual({ s1: { '3': true } })
    expect(state.apiKey).toBe('sk-external')
    expect(state.usage['2026-12-19']['deepseek-v4-flash'].in).toBe(5)
  })

  it('keeps locally dirty sections and unions usage counters against the base', () => {
    const base = defaultState()
    base.usage['2026-12-19'] = { 'deepseek-v4-flash': row({ in: 10, out: 4, calls: 2 }) }
    const state = defaultState()
    state.cfg.antiScroll = true
    state.folders = [{ id: 'local', name: '本地', children: [], sessionIds: [], workspaceIds: [], prompts: [] }]
    state.prompts = [{ id: 'local', name: '本地', text: 'x' }]
    state.stars = { local: { '1': true } }
    state.apiKey = 'sk-local'
    state.usage = { '2026-12-19': { 'deepseek-v4-flash': row({ in: 14, out: 6, calls: 3 }) } }
    const theirs = {
      cfg: { antiScroll: false, monthlyBudgetCny: 99 },
      folders: [{ id: 'theirs', name: '外部', children: [], sessionIds: [], workspaceIds: [], prompts: [] }],
      prompts: [{ id: 'theirs', name: '外部', text: 'y' }],
      stars: { theirs: { '2': true } },
      apiKey: 'sk-theirs',
      usage: { '2026-12-19': { 'deepseek-v4-flash': row({ in: 13, out: 9, calls: 4 }) } },
    }
    mergeThreeWay(state, base, theirs)
    expect(state.cfg.antiScroll).toBe(true)
    expect(state.cfg.monthlyBudgetCny).toBe(0)
    expect(state.folders.map((item) => item.id)).toEqual(['local'])
    expect(state.prompts.map((item) => item.id)).toEqual(['local'])
    expect(state.stars).toEqual({ local: { '1': true } })
    expect(state.apiKey).toBe('sk-local')
    // theirs + ours − base per counter: 13 + 14 − 10 = 17, 9 + 6 − 4 = 11, 4 + 3 − 2 = 5
    const merged = state.usage['2026-12-19']['deepseek-v4-flash']
    expect(merged.in).toBe(17)
    expect(merged.out).toBe(11)
    expect(merged.calls).toBe(5)
  })

  it('clamps counters at zero and keeps an inexact split inexact', () => {
    const base = defaultState()
    base.usage['2026-12-19'] = { m: row({ in: 10, calls: 5, peakSplitKnown: true }) }
    const state = defaultState()
    state.usage = { '2026-12-19': { m: row({ in: 2, calls: 1, peakSplitKnown: false }) } }
    const theirs = {
      usage: { '2026-12-19': { m: row({ in: 3, calls: 1, peakSplitKnown: true }) } },
    }
    mergeThreeWay(state, base, theirs)
    const merged = state.usage['2026-12-19'].m
    expect(merged.in).toBe(0)
    expect(merged.calls).toBe(0)
    expect(merged.peakSplitKnown).toBe(false)
  })

  it('keeps local sections when the external document omits or corrupts them', () => {
    const state = defaultState()
    state.cfg.antiScroll = true
    state.folders = [{ id: 'local', name: '本地', children: [], sessionIds: [], workspaceIds: [], prompts: [] }]
    state.stars = { local: { '1': true } }
    state.usage = { '2026-12-19': { m: row({ in: 7, calls: 1 }) } }
    const base = defaultState()
    const diags: string[] = []
    mergeThreeWay(state, base, {
      cfg: [],
      folders: 'bad',
      prompts: {},
      stars: [],
      usage: [],
    }, (message) => diags.push(message))
    expect(state.cfg.antiScroll).toBe(true)
    expect(state.folders.map((item) => item.id)).toEqual(['local'])
    expect(state.stars).toEqual({ local: { '1': true } })
    expect(state.usage['2026-12-19'].m.in).toBe(7)
    expect(diags).toEqual([
      'external state cfg is invalid; kept local cfg',
      'external state folders are invalid; kept local folders',
      'external state prompts are invalid; kept local prompts',
      'external state stars fail the shape gate; kept local stars',
      'external state usage is invalid; kept local usage',
    ])

    const promptsBefore = [...state.prompts]
    mergeThreeWay(state, base, {})
    expect(state.cfg.antiScroll).toBe(true)
    expect(state.prompts).toEqual(promptsBefore)
  })
})
