/**
 * Timeline data and anchor controller extracted from the client entry: session
 * scope tracking, turn fetching/reuse, throttled diagnostics and the scroll-to-
 * message reveal used by search results.
 * @module @alexpeng/dsh-custom-plugin/client/features/timeline-controller
 */

import * as React from 'react'
import { apiTimelineGet } from '../api.ts'
import { reuseTimelineItems } from '../timeline-diff.ts'
import { shouldApplyTimelineResponse } from '../ui/flow-model.ts'
import type { PluginLifecycle, PluginStore, StoreActions } from './runtime.ts'

export interface TimelineControllerDeps {
  readonly store: PluginStore
  readonly lifecycle: PluginLifecycle
  readonly reportDiag: (message: string) => void
  readonly actions: StoreActions
}

export interface TimelineController {
  fetchTurns(sessionId: string): Promise<void>
  scrollToSeq(seq: number): void
  useViewedSession(props: { sessionId?: string | null }): void
}

export function createTimelineController(deps: TimelineControllerDeps): TimelineController {
  const { S, setS } = deps.store
  const { toast } = deps.actions
  const lifecycle = deps.lifecycle
  const reportDiag = deps.reportDiag

  // ================= timeline data (turn chips + search reveal) =================
  let turnsRequestSerial = 0
  const diagAtByKey = new Map<string, number>()
  function diagThrottled(message: string): void {
    // Throttle per diagnostic kind — but a kind is not a reading. Keying on the
    // first word let an unchanged reading swallow a changed one five seconds
    // later, which once read as "broken" when it was a transition nobody could
    // see. Twenty-four characters carry the counts of every throttled line we
    // emit, so identical repeats dedup while a change of reading gets through.
    const key = message.slice(0, 24)
    const now = Date.now()
    const at = diagAtByKey.get(key)
    if (at !== undefined && now - at < 5000) return
    // Session-scoped keys make this map grow with every session viewed; a
    // bounded ring is enough for a throttle table.
    if (diagAtByKey.size > 200) diagAtByKey.clear()
    diagAtByKey.set(key, now)
    reportDiag(message)
  }
  async function fetchTurns(sessionId: string): Promise<void> {
    const requestSerial = ++turnsRequestSerial
    try {
      const result = await apiTimelineGet(sessionId)
      // A slower fetch for a previously open session must not paint its turns
      // onto the newly opened one's rows.
      // The serial also protects the same session from an older polling result
      // arriving after a newer one.
      if (!shouldApplyTimelineResponse({
        requestedSessionId: sessionId,
        currentSessionId: S.sessionId,
        requestSerial,
        latestSerial: turnsRequestSerial,
        disposed: lifecycle.disposed,
      })) return
      if (result.ok === true) {
        const items = result.items ?? []
        const previous = S.turns !== null && S.turns.sessionId === sessionId ? S.turns : null
        // Reuse unchanged item objects: every turn-tail row subscribes to its
        // own item, so a poll that only appends one turn must not re-render
        // the other 399.
        const diff = reuseTimelineItems(previous?.items ?? null, previous !== null ? S.turnsBySeq : null, items)
        if (!diff.changed) return
        S.turns = { sessionId, items: diff.items }
        S.turnsBySeq = diff.bySeq
        S.turnsByTurn = diff.byTurn
        setS({ turns: S.turns, turnsBySeq: diff.bySeq, turnsByTurn: diff.byTurn })
        diagThrottled('timeline ' + items.length + ' items ' + sessionId.slice(0, 24))
      } else {
        diagThrottled('timeline failed: ' + String(result.error ?? 'unknown'))
      }
    } catch (error) {
      diagThrottled('timeline fetch error: ' + String((error as Error)?.message ?? error))
    }
  }
  function findScrollerFrom(el: HTMLElement): HTMLElement | null {
    const w = typeof window !== 'undefined' ? window : null
    if (w === null) return null
    let node = el.parentElement
    while (node !== null) {
      try {
        const cs = w.getComputedStyle(node)
        if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') return node
      } catch { /* style read failed */ }
      node = node.parentElement
    }
    return null
  }
  /** Resolve the real chat scrollport: query the shell's
   * semantic attribute directly instead of walking up from turnTail anchors
   * (the turnTail chain seat may be taken by another plugin, leaving no
   * anchors at all). ChatView itself resolves the same attribute, so this is
   * the shell's stable contract; the anchor walk stays only as a fallback. */
  function resolveScroller(): HTMLElement | null {
    const d = typeof document !== 'undefined' ? document : null
    if (d === null) return null
    try {
      const host = d.querySelector('[data-conversation-scroll]')
      if (host instanceof HTMLElement && host.isConnected) return host
    } catch { /* selector unsupported */ }
    for (const anchor of S.anchors.values()) {
      if (anchor === undefined || anchor.el === undefined) continue
      try {
        const host = anchor.el.closest('[data-conversation-scroll]') as HTMLElement | null
        if (host !== null) return host
      } catch { /* selector unsupported */ }
      const found = findScrollerFrom(anchor.el)
      if (found !== null) return found
    }
    return null
  }
  /** Scroll the rendered message row for `seq` to the viewport center. The
   * element comes from the turnTail anchor map (our own chips register it);
   * the scrollport is resolved at call time from the shell's semantic
   * attribute, with scrollIntoView as the fallback. */
  function scrollToSeq(seq: number): void {
    const el = S.anchors.get(seq)?.el ?? null
    if (el === null) {
      toast('该消息尚未渲染，请稍后重试', 'error')
      return
    }
    const scroller = resolveScroller()
    let done = false
    if (scroller !== null) {
      try {
        const er = el.getBoundingClientRect()
        const sr = scroller.getBoundingClientRect()
        const floor = Math.max(0, (scroller.scrollHeight ?? 0) - (scroller.clientHeight ?? 0))
        const target = (scroller.scrollTop ?? 0) + (er.top + er.height / 2) - (sr.top + sr.height / 2)
        scroller.scrollTop = Math.max(0, Math.min(floor, target))
        done = true
      } catch { /* rect read failed */ }
    }
    if (!done) {
      try { el.scrollIntoView({ behavior: 'auto', block: 'center' }) } catch { try { el.scrollIntoView(true) } catch { /* scroll unavailable */ } }
    }
  }

  /**
   * Follow the Session the conversation is showing. The 0.1.7 session list
   * snapshot dropped its `current` field — view selection moved to the
   * Workspace browser — so the plugin reads the identity off the standard
   * `sessionId` prop that every session-scoped slot entry receives.
   *
   * Several entries carry it at once (two header actions, the utilities entry,
   * the input bridge, and one tail entry per turn), and a turn-level entry can
   * unmount while the same Session stays open. Only the LAST mounted holder may
   * clear the identity, otherwise the rail would go blank under the surviving
   * entries, whose props never change and so never re-run their effect.
   *
   * A holder that reports no session id claims nothing at all: it must not
   * count toward the holders, because one entry flipping to null while the
   * others still carry the session would otherwise wipe the identity they are
   * still rendering — and their effects never re-run to restore it.
   */
  let sessionScopeHolders = 0
  function useViewedSession(props: { sessionId?: string | null }): void {
    const id = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : null
    React.useEffect(() => {
      if (id === null) return
      sessionScopeHolders++
      if (S.sessionId !== id) {
        S.anchors.clear()
        setS({ sessionId: id, turns: null, turnsBySeq: null, turnsByTurn: null })
        void fetchTurns(id)
      }
      return () => {
        sessionScopeHolders--
        // Clearing the identity has to clear everything loaded under it, maps
        // included: a stale anchor element would let a search jump land on a
        // node the next session never rendered.
        if (sessionScopeHolders === 0 && S.sessionId === id) {
          S.anchors.clear()
          setS({ sessionId: null, turns: null, turnsBySeq: null, turnsByTurn: null })
        }
      }
    }, [id])
  }

  return { fetchTurns, scrollToSeq, useViewedSession }
}
