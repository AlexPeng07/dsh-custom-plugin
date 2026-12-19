import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveGlassMode } from '../src/client/glass/glass-tokens.ts'
import { ROOT_CLASS, ROOT_CLASS_CLEANUP_ORDER } from '../src/client/shared/root-classes.ts'
import {
  canPollTimeline,
  nextBalanceRetry,
  planSearchRequest,
  shouldApplyTimelineResponse,
  shouldFetchFinalTurns,
  summarizeExportResult,
} from '../src/client/ui/flow-model.ts'

describe('resolveGlassMode', () => {
  it('keeps liquid as a material even when url filters are unsupported', () => {
    // The engine degrades to the liquid body (clear fill + highlight) without
    // displacement; it never falls back to frost.
    expect(resolveGlassMode(true, 'liquid')).toBe('liquid')
    expect(resolveGlassMode(true, 'frost')).toBe('frost')
    expect(resolveGlassMode(true, undefined)).toBe('frost')
    expect(resolveGlassMode(false, 'liquid')).toBe('off')
  })
})

describe('balance retry policy', () => {
  it('retries transient failures at 8s then 30s and stops after three attempts', () => {
    const pending = { ok: false, accountPending: true }
    expect(nextBalanceRetry(pending, 0)).toEqual({ retries: 1, delayMs: 8000 })
    expect(nextBalanceRetry(pending, 1)).toEqual({ retries: 2, delayMs: 30000 })
    expect(nextBalanceRetry(pending, 2)).toEqual({ retries: 3, delayMs: 30000 })
    expect(nextBalanceRetry(pending, 3)).toEqual({ retries: 3, delayMs: null })
  })

  it('does not retry non-account or non-failed results', () => {
    expect(nextBalanceRetry({ ok: true }, 0)).toEqual({ retries: 0, delayMs: null })
    expect(nextBalanceRetry({ ok: false }, 0)).toEqual({ retries: 0, delayMs: null })
    expect(nextBalanceRetry({ ok: false, accountError: 'fetch failed' }, 1)).toEqual({ retries: 2, delayMs: 30000 })
  })
})

describe('timeline polling guards', () => {
  it('accepts only the latest response for the still-open session', () => {
    const base = { requestedSessionId: 's1', currentSessionId: 's1', requestSerial: 2, latestSerial: 2, disposed: false }
    expect(shouldApplyTimelineResponse(base)).toBe(true)
    expect(shouldApplyTimelineResponse({ ...base, currentSessionId: 's2' })).toBe(false)
    expect(shouldApplyTimelineResponse({ ...base, latestSerial: 3 })).toBe(false)
    expect(shouldApplyTimelineResponse({ ...base, disposed: true })).toBe(false)
  })

  it('skips polling when hidden, in flight or without a session', () => {
    expect(canPollTimeline({ inFlight: false, hidden: false, sessionId: 's1' })).toBe(true)
    expect(canPollTimeline({ inFlight: true, hidden: false, sessionId: 's1' })).toBe(false)
    expect(canPollTimeline({ inFlight: false, hidden: true, sessionId: 's1' })).toBe(false)
    expect(canPollTimeline({ inFlight: false, hidden: false, sessionId: null })).toBe(false)
    expect(shouldFetchFinalTurns(false, 's1', 's1')).toBe(true)
    expect(shouldFetchFinalTurns(true, 's1', 's1')).toBe(false)
    expect(shouldFetchFinalTurns(false, 's2', 's1')).toBe(false)
  })
})

describe('search request plan', () => {
  it('plans idle, error, remote and current searches consistently', () => {
    expect(planSearchRequest({ query: '  ', scope: 'current', sessionId: 's1', remoteAvailable: true })).toEqual({ kind: 'idle' })
    expect(planSearchRequest({ query: 'x', scope: 'current', sessionId: null, remoteAvailable: true })).toEqual({ kind: 'error', reason: 'no-session' })
    expect(planSearchRequest({ query: 'x', scope: 'all', sessionId: 's1', remoteAvailable: false })).toEqual({ kind: 'error', reason: 'search-unavailable' })
    expect(planSearchRequest({ query: '  hi ', scope: 'all', sessionId: null, remoteAvailable: true })).toEqual({ kind: 'remote', query: 'hi' })
    expect(planSearchRequest({ query: ' hi ', scope: 'current', sessionId: 's1', remoteAvailable: true })).toEqual({ kind: 'current', query: 'hi', sessionId: 's1' })
  })
})

describe('export result summary', () => {
  it('measures successful content and keeps the failure message', () => {
    expect(summarizeExportResult({ ok: true, content: 'hello', fileName: 'a.md', mime: 'text/markdown' }, (text) => text.length * 2))
      .toEqual({ ok: true, fileName: 'a.md', bytes: 10 })
    expect(summarizeExportResult({ ok: false, error: 'boom' }, (text) => text.length)).toEqual({ ok: false, error: 'boom' })
    expect(summarizeExportResult({ ok: false }, (text) => text.length)).toEqual({ ok: false, error: '导出失败' })
  })
})

describe('root class names', () => {
  it('shares one definition with the entry disposer cleanup order', () => {
    expect(ROOT_CLASS).toEqual({
      dark: 'vx-dark',
      light: 'vx-light',
      glassOn: 'vx-glass-on',
      glassOff: 'vx-glass-off',
      liquid: 'vx-liquid',
      bgLive: 'vx-bg-live',
    })
    expect(ROOT_CLASS_CLEANUP_ORDER).toEqual(['vx-glass-on', 'vx-liquid', 'vx-bg-live', 'vx-glass-off', 'vx-dark', 'vx-light'])
    const custom = readFileSync(new URL('../src/client/custom.tsx', import.meta.url), 'utf8')
    expect(custom).toContain('ROOT_CLASS_CLEANUP_ORDER')
  })
})

describe('client wiring for fourth batch', () => {
  it('uses capability-resolved liquid classes on both document roots and observer anti-scroll', () => {
    const source = readFileSync(new URL('../src/client/custom.tsx', import.meta.url), 'utf8')
      + '\n' + readFileSync(new URL('../src/client/appearance/painter.ts', import.meta.url), 'utf8')
      + '\n' + readFileSync(new URL('../src/client/appearance/controller.ts', import.meta.url), 'utf8')
      + '\n' + readFileSync(new URL('../src/client/glass/glass-coordination.ts', import.meta.url), 'utf8')
    expect(source).toContain('resolveGlassMode(glassOn, cfg.glassMode)')
    expect(source).toContain('resolveGlassMode(glassOn, glassMode)')
    expect(source).toContain("from '../anti-scroll.ts'")
    expect(source).not.toContain("const liquid = useSSelector((state) => state.cfg.glass === true && state.cfg.glassMode === 'liquid')")
  })
})
