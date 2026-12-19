/**
 * Session-facing host capabilities: log reading (with the observeSession
 * fallback), timeline extraction, export packaging and conversation search.
 * Pure flattening/export builders stay in `extract.ts`; this module owns the
 * `sessionQuery` and attachment reader calls.
 * @module @alexpeng/dsh-custom-plugin/session-service
 */

import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { SessionEventSearchRequest, SessionLogSnapshot, SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import { buildExportRows, buildMarkdown, buildPdfHtml, eventSearchText, extractTurns, searchKindOf, snippetAround } from './extract.ts'
import type { ConversationSearchItem, ConversationSearchKind, ConversationSearchResult, TimelineItem } from './protocol.ts'
import { dayKey } from './shared/usage.ts'

export interface SessionServiceOptions {
  readonly sessionQuery: SessionQueryEngine
  /** Optional attachment store used to embed images into PDF exports. */
  readonly attachments?: AttachmentStore | undefined
}

/** Wraps `sessionQuery` for timeline, export and search. */
export class SessionService {
  private readonly sessionQuery: SessionQueryEngine
  private readonly attachments: AttachmentStore | undefined

  constructor(options: SessionServiceOptions) {
    this.sessionQuery = options.sessionQuery
    this.attachments = options.attachments
  }

  /** Read one complete session log snapshot. `readSession` replay-validates
   * through a snapshot-mode constructor that rejects any seeded (forked or
   * resumed) session whose log outgrew its seed boundary — newer dsh builds
   * then fail every read with "seeded session constructor seed must equal its
   * inherited prefix". `observeSession` serves the same log through its
   * live/restore paths without that constructor, so fall back to it before
   * surfacing the error. */
  async readLog(sessionId: string): Promise<SessionLogSnapshot> {
    const id = sessionId as SessionId
    try {
      return await this.sessionQuery.readSession(id)
    } catch (error) {
      // The guard stays on purpose: a host without this observation API must
      // still surface readSession's own error, not a TypeError about a method.
      const { observeSession } = this.sessionQuery
      if (typeof observeSession !== 'function') throw error
      const lease = await observeSession.call(this.sessionQuery, id, { projectionMode: 'none' })
      const events = [...lease.events]
      const disposeSymbol = (Symbol as { dispose?: symbol }).dispose
      if (disposeSymbol !== undefined) {
        const dispose = (lease as unknown as Record<symbol, unknown>)[disposeSymbol]
        if (typeof dispose === 'function') (dispose as () => void).call(lease)
      }
      return { session: lease.header, events } as unknown as SessionLogSnapshot
    }
  }

  /** Timeline nodes for one session, capped to the 400-node tail. The tail cap
   * bounds the payload (each item carries up to 4k of preview text); 400 keeps
   * dots available when the GUI deep-loads history. */
  async timelineGet(sessionId: string): Promise<{ ok: true; sessionId: string; items: TimelineItem[] } | { ok: false; error: string }> {
    try {
      const snapshot = await this.readLog(sessionId)
      return { ok: true, sessionId, items: extractTurns(snapshot.events).slice(-400) }
    } catch (error) {
      return { ok: false, error: String((error as Error)?.message ?? error) }
    }
  }

  /** Export one session as JSON / Markdown / print-ready HTML. */
  async exportRun(sessionId: string, format: string): Promise<{ ok: true; content: string; fileName: string; mime: string } | { ok: false; error: string }> {
    let snapshot
    try {
      snapshot = await this.readLog(sessionId)
    } catch (error) {
      return { ok: false, error: `读取会话失败: ${String((error as Error)?.message ?? error)}` }
    }
    let title = ''
    try {
      const titleSnapshot = await this.sessionQuery.readTitle(sessionId as SessionId)
      if (titleSnapshot !== undefined) title = String((titleSnapshot as { title?: unknown }).title ?? '')
    } catch {
      title = ''
    }
    const readImage = this.attachments !== undefined
      ? (ref: Parameters<AttachmentStore['readImage']>[0]) => this.attachments!.readImage(ref)
      : undefined
    try {
      const rows = await buildExportRows(snapshot, format === 'pdf' ? 'pdf' : format === 'json' ? 'json' : 'markdown', readImage)
      const stamp = `${dayKey()}-${String(Date.now() % 86400000)}`
      if (format === 'json') {
        const messages = rows.map((row) => {
          if (row.kind === 'user') {
            return { role: 'user', content: row.text, images: (row.images ?? []).map((image) => ({ name: image.name, mediaType: image.mediaType, width: image.width, height: image.height, bytes: image.bytes })) }
          }
          if (row.kind === 'assistant') return { role: 'assistant', content: row.text }
          if (row.kind === 'tool-call') return { role: 'tool', name: row.toolName, arguments: row.toolArgs, content: '' }
          if (row.kind === 'tool-result') return { role: 'tool', name: row.toolName ?? '', content: row.text }
          return { role: 'system', content: row.text }
        })
        const doc = {
          meta: {
            exporter: 'dsh-custom-plugin',
            version: 1,
            id: sessionId,
            title,
            createdAt: snapshot.session.createdAt ?? null,
            cwd: snapshot.session.cwd ?? null,
            exportedAt: new Date().toISOString(),
            count: messages.length,
          },
          messages,
        }
        return { ok: true, content: JSON.stringify(doc, null, 2), fileName: `custom-conversation-${stamp}.json`, mime: 'application/json' }
      }
      if (format === 'markdown') {
        return { ok: true, content: buildMarkdown(rows, sessionId), fileName: `custom-conversation-${stamp}.md`, mime: 'text/markdown' }
      }
      if (format === 'pdf') {
        return { ok: true, content: buildPdfHtml(rows, sessionId), fileName: `custom-conversation-${stamp}.html`, mime: 'text/html' }
      }
      return { ok: false, error: 'unknown format' }
    } catch (error) {
      return { ok: false, error: `构建导出失败: ${String((error as Error)?.message ?? error)}` }
    }
  }

  /** Search one session and bind hits to a user-turn anchor.
   *
   * DSH's indexed event search is the preferred path, but its shipped web
   * profile composes `session-query-sqlite` with `openAt: never`, so the index
   * is absent by default and `searchEvents()` rejects. The full log is read for
   * the anchor map anyway, so a rejected index degrades to a literal scan of
   * that log instead of failing the whole feature. */
  async conversationSearch(sessionId: string, query: string, kinds: readonly ConversationSearchKind[]): Promise<{ ok: true } & ConversationSearchResult | { ok: false; error: string }> {
    const wanted = new Set(kinds.length > 0 ? kinds : ['user', 'assistant', 'tool'])
    const eventTypes: Array<SessionEvent['type']> = kinds.length > 0
      ? kinds.flatMap((kind): Array<SessionEvent['type']> =>
        kind === 'user' ? ['user/message'] : kind === 'assistant' ? ['assistant/message'] : ['tool/call', 'tool/result'])
      : []
    // Typed request, and a synchronous throw must degrade the same way a
    // rejection does: an engine without the index can fail on the call itself
    // rather than returning a rejected promise.
    const request: SessionEventSearchRequest = {
      sessionId: sessionId as SessionId,
      query,
      limit: 100,
      ...(eventTypes.length > 0 ? { filters: [{ kind: 'type', values: eventTypes }] } : {}),
    }
    const indexRead = Promise.resolve()
      .then(() => this.sessionQuery.searchEvents(request))
      .then((page) => page, () => null)
    let snapshot: SessionLogSnapshot
    let page: Awaited<typeof indexRead>
    try {
      const both = await Promise.all([this.readLog(sessionId), indexRead])
      snapshot = both[0]
      page = both[1]
    } catch (error) {
      return { ok: false, error: String((error as Error)?.message ?? error) }
    }
    const anchors = new Map<number, number>()
    let anchor: number | undefined
    for (const event of snapshot.events) {
      if (event.type === 'user/message') anchor = event.seq
      if (anchor !== undefined) anchors.set(event.seq, anchor)
    }
    const items: ConversationSearchItem[] = []
    if (page !== null) {
      for (const hit of page.items) {
        const kind = searchKindOf(hit.type)
        if (kind === null || !wanted.has(kind)) continue
        const anchorSeq = anchors.get(hit.seq)
        if (anchorSeq === undefined) continue
        items.push({ sessionId, seq: hit.seq, anchorSeq, kind, time: hit.time, snippet: hit.snippet.slice(0, 500) })
      }
      return { ok: true, items, hasMore: page.nextCursor !== undefined, source: 'index' }
    }
    const needle = query.toLowerCase()
    let truncated = false
    for (const event of snapshot.events) {
      const kind = searchKindOf(event.type)
      if (kind === null || !wanted.has(kind)) continue
      const anchorSeq = anchors.get(event.seq)
      if (anchorSeq === undefined) continue
      const text = eventSearchText(event)
      const at = text.toLowerCase().indexOf(needle)
      if (at < 0) continue
      // Fill to the cap, and only claim there is more once a match shows up
      // past it — a log with exactly 100 hits must not report hasMore.
      if (items.length >= 100) { truncated = true; break }
      items.push({ sessionId, seq: event.seq, anchorSeq, kind, time: event.time, snippet: snippetAround(text, at, needle.length, 500) })
    }
    return { ok: true, items, hasMore: truncated, source: 'scan' }
  }
}
