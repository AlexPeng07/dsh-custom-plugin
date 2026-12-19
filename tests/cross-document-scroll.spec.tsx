// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { PromptItem } from '../src/protocol.ts'
import { CommandPalette } from '../src/client/features/command-palette.tsx'
import { createSearchWiring } from '../src/client/features/search-wiring.tsx'
import type { SessionListLike, WorkspaceListLike } from '../src/client/features/session-hooks.ts'
import type { PluginStore, StoreActions } from '../src/client/features/runtime.ts'

const sessionState: SessionListLike = {
  ids: ['s1'],
  byId: { s1: { id: 's1', displayTitle: '会话一' } },
  phase: 'ready',
}
const workspaceState: WorkspaceListLike = {
  items: [{ workspaceId: 'w1', title: '工作区一' }],
  state: 'idle',
}
const useSessions: SnapshotSelectorHook<SessionListLike> = (selector) => selector(sessionState)
const useWorkspaces: SnapshotSelectorHook<WorkspaceListLike> = (selector) => selector(workspaceState)

let roots: Root[] = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  for (const root of roots) act(() => { root.unmount() })
  roots = []
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('cross-document scroll targets', () => {
  it('scrolls the active command item in the palette owner document', () => {
    const iframe = document.createElement('iframe')
    document.body.appendChild(iframe)
    const ownerDoc = iframe.contentDocument
    const ownerWindow = ownerDoc?.defaultView ?? null
    if (ownerDoc === null || ownerWindow === null) throw new Error('iframe document unavailable')
    const scrollSpy = vi.fn()
    ;(ownerWindow.HTMLElement.prototype as unknown as { scrollIntoView: typeof scrollSpy }).scrollIntoView = scrollSpy
    const container = ownerDoc.createElement('div')
    ownerDoc.body.appendChild(container)
    const root = createRoot(container)
    roots.push(root)
    const prompts: PromptItem[] = [{ id: 'p1', name: '周报', text: '写周报', tags: [], favorite: false, useCount: 0 }]
    act(() => {
      root.render(React.createElement(CommandPalette, {
        open: true,
        sessionId: 's1',
        prompts,
        hasInsertDraft: true,
        useSessions,
        useWorkspaces,
        getRemote: () => undefined,
        onClose: () => {},
        onOpenSettings: () => {},
        onExport: () => {},
        onInsertPrompt: () => {},
        onOpenSession: () => {},
        onOpenWorkspace: () => {},
      }))
    })
    expect(ownerDoc.getElementById('vx-cmd-0')).not.toBeNull()
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' })
  })

  it('scrolls the active search row in the search tab owner document', async () => {
    const fetchMock = vi.fn(async () => ({
      status: 200,
      json: async () => ({
        ok: true,
        items: [
          { sessionId: 's1', seq: 1, anchorSeq: 1, kind: 'user', time: 1, snippet: 'first' },
          { sessionId: 's1', seq: 2, anchorSeq: 2, kind: 'assistant', time: 2, snippet: 'second' },
        ],
        hasMore: false,
        source: 'scan',
      }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    const iframe = document.createElement('iframe')
    document.body.appendChild(iframe)
    const ownerDoc = iframe.contentDocument
    const ownerWindow = ownerDoc?.defaultView ?? null
    if (ownerDoc === null || ownerWindow === null) throw new Error('iframe document unavailable')
    const container = ownerDoc.createElement('div')
    ownerDoc.body.appendChild(container)
    const store = { S: { sessionId: 's1' } } as unknown as PluginStore
    const actions = { toast: vi.fn() } as unknown as StoreActions
    const { SearchTab } = createSearchWiring({
      ctx: { get: () => undefined } as unknown as Context,
      store,
      actions,
      sessionRemote: () => undefined,
      openSessionItem: vi.fn(),
      scrollToSeq: vi.fn(),
    })
    const root = createRoot(container)
    roots.push(root)
    act(() => { root.render(React.createElement(SearchTab)) })
    const input = container.querySelector<HTMLInputElement>('input[role="combobox"]')
    if (input === null) throw new Error('search input missing')
    const setter = Object.getOwnPropertyDescriptor(ownerWindow.HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, 'abc')
    act(() => { input.dispatchEvent(new ownerWindow.Event('input', { bubbles: true })) })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)) })
    expect(container.querySelectorAll('[role="option"]')).toHaveLength(2)
    const row = ownerDoc.getElementById('vx-search-row-1')
    if (row === null) throw new Error('second search row missing')
    const scrollSpy = vi.fn()
    ;(row as unknown as { scrollIntoView: typeof scrollSpy }).scrollIntoView = scrollSpy
    act(() => {
      input.dispatchEvent(new ownerWindow.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    })
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' })
  })
})
