/**
 * Settings search tab wiring extracted from the client entry: debounced
 * current-session search, cross-session remote search, keyboard navigation
 * and reveal-to-message scrolling.
 * @module @alexpeng/dsh-custom-plugin/client/features/search-wiring
 */

import * as React from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { ConversationSearchItem, ConversationSearchKind } from '../../protocol.ts'
import { apiConversationSearch } from '../api.ts'
import { CROSS_SEARCH_UNAVAILABLE, planSearchRequest, remoteErrorMessage } from '../ui/flow-model.ts'
import { nextSearchActive, SearchTabView, toggleSearchKind, type SearchTabRow } from './search-tab.tsx'
import type { SessionRemoteLike } from './host-navigation.ts'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface SearchWiringDeps {
  readonly ctx: Context
  readonly store: PluginStore
  readonly actions: StoreActions
  readonly sessionRemote: () => SessionRemoteLike | undefined
  readonly openSessionItem: (id: string) => void
  readonly scrollToSeq: (seq: number) => void
}

export interface SearchWiring {
  SearchTab(): React.ReactElement
}

export function createSearchWiring(deps: SearchWiringDeps): SearchWiring {
  const C = deps.ctx
  const { S } = deps.store
  const { toast } = deps.actions
  const sessionRemote = deps.sessionRemote
  const openSessionItem = deps.openSessionItem
  const scrollToSeq = deps.scrollToSeq

  async function revealSearchResult(item: ConversationSearchItem): Promise<void> {
    try {
      if (S.sessionId !== item.sessionId) { toast('搜索结果所属会话已切换，请重新搜索', 'error'); return }
      const expectedSessionId = item.sessionId
      const sessions = C.get('sessions') as { binding(id: string): { session: { loadOlder(): Promise<void>; getSnapshot(): { hasMore: boolean } } } | undefined } | undefined
      const face = sessions?.binding(expectedSessionId)?.session
      if (face === undefined) { toast('目标会话不可用', 'error'); return }
      const rendered = (): boolean => S.anchors.get(item.anchorSeq)?.el !== undefined
      for (let page = 0; !rendered() && face.getSnapshot().hasMore && page < 20; page++) {
        if (S.sessionId !== expectedSessionId) { toast('会话已切换，搜索结果已失效', 'error'); return }
        await face.loadOlder()
        await new Promise<void>((resolve) => setTimeout(resolve, 60))
      }
      if (S.sessionId !== expectedSessionId) { toast('会话已切换，搜索结果已失效', 'error'); return }
      if (!rendered()) { toast('结果所在消息尚未加载，请继续加载历史后重试', 'error'); return }
      scrollToSeq(item.anchorSeq)
    } catch (error) {
      toast('加载搜索结果失败: ' + String((error as Error)?.message ?? error), 'error')
    }
  }

  function SearchTab(): React.ReactElement {
    const inputRef = React.useRef<HTMLInputElement>(null)
    const [scope, setScope] = React.useState<'current' | 'all'>('current')
    const [query, setQuery] = React.useState('')
    const [kinds, setKinds] = React.useState<ConversationSearchKind[]>(['user', 'assistant', 'tool'])
    const [rows, setRows] = React.useState<SearchTabRow[]>([])
    const [status, setStatus] = React.useState<'idle' | 'loading' | 'done' | 'error'>('idle')
    const [error, setError] = React.useState('')
    const [hasMore, setHasMore] = React.useState(false)
    const [scanned, setScanned] = React.useState(false)
    const [active, setActive] = React.useState(0)
    React.useEffect(() => {
      const q = query.trim()
      if (q === '') { setRows([]); setStatus('idle'); setError(''); setHasMore(false); setScanned(false); return }
      const controller = new AbortController()
      const timer = setTimeout(() => {
        setStatus('loading')
        setError('')
        const remote = scope === 'all' ? sessionRemote() : undefined
        const plan = planSearchRequest({
          query: q,
          scope,
          sessionId: S.sessionId,
          remoteAvailable: scope !== 'all' || remote !== undefined,
        })
        if (plan.kind === 'idle') return
        if (plan.kind === 'error') {
          setRows([])
          setStatus('error')
          setError(plan.reason === 'search-unavailable' ? CROSS_SEARCH_UNAVAILABLE : '当前没有打开的会话')
          return
        }
        if (plan.kind === 'remote') {
          if (remote === undefined) {
            setRows([])
            setStatus('error')
            setError(CROSS_SEARCH_UNAVAILABLE)
            return
          }
          void remote.search({ query: plan.query }, controller.signal).then((result) => {
            if (controller.signal.aborted) return
            if (result.ok) {
              setRows(result.value.items.map((item, index) => ({ key: `r-${item.sessionId}-${index}`, sessionId: item.sessionId, snippet: item.snippet })))
              setStatus('done')
              setHasMore(false)
            } else {
              setRows([])
              setStatus('error')
              setError(remoteErrorMessage(result.error, CROSS_SEARCH_UNAVAILABLE))
            }
          }).catch(() => {
            if (!controller.signal.aborted) { setRows([]); setStatus('error'); setError(CROSS_SEARCH_UNAVAILABLE) }
          })
          return
        }
        void apiConversationSearch(plan.sessionId, plan.query, kinds, controller.signal).then((result) => {
          if (controller.signal.aborted) return
          if (!result.ok) { setRows([]); setStatus('error'); setError(result.error ?? '搜索不可用'); return }
          setRows(result.items.map((item) => ({ ...item, key: `${item.seq}-${item.kind}` })))
          setHasMore(result.hasMore)
          setScanned(result.source === 'scan')
          setStatus('done')
        }).catch(() => {
          if (!controller.signal.aborted) { setRows([]); setStatus('error'); setError('搜索失败') }
        })
      }, 250)
      return () => { clearTimeout(timer); controller.abort() }
    }, [query, kinds.join(','), scope, S.sessionId])
    React.useEffect(() => { setActive(0) }, [rows])
    React.useEffect(() => {
      const doc = inputRef.current?.ownerDocument ?? (typeof document !== 'undefined' ? document : null)
      const node = doc === null ? null : doc.getElementById(`vx-search-row-${active}`)
      if (node !== null) node.scrollIntoView({ block: 'nearest' })
    }, [active])
    const toggle = (kind: ConversationSearchKind): void => setKinds((old) => toggleSearchKind(old, kind))
    const openRow = (row: SearchTabRow): void => {
      if (scope === 'all' || row.anchorSeq === undefined) { openSessionItem(row.sessionId); return }
      void revealSearchResult(row as unknown as ConversationSearchItem)
    }
    const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
      if (event.key === 'ArrowDown') { event.preventDefault(); if (rows.length > 0) setActive((index) => nextSearchActive('ArrowDown', index, rows.length)) }
      else if (event.key === 'ArrowUp') { event.preventDefault(); if (rows.length > 0) setActive((index) => nextSearchActive('ArrowUp', index, rows.length)) }
      else if (event.key === 'Enter') {
        const row = rows[active]
        if (row !== undefined) { event.preventDefault(); openRow(row) }
      }
    }
    return React.createElement(SearchTabView, {
      scope,
      query,
      kinds,
      rows,
      status,
      error,
      hasMore,
      scanned,
      active,
      onScopeChange: (value) => setScope(value),
      onQueryChange: setQuery,
      onToggleKind: toggle,
      onKeyDown,
      onActiveChange: setActive,
      onOpenRow: openRow,
      inputRef,
    })
  }

  return { SearchTab }
}
