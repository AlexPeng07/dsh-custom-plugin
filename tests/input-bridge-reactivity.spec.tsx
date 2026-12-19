// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { PromptItem } from '../src/protocol.ts'
import { initialStoreState, type PluginStore, type StoreState } from '../src/client/features/runtime.ts'
import { createInputBridgeWiring } from '../src/client/features/input-bridge-wiring.tsx'
import { createCommandPaletteWiring } from '../src/client/features/command-palette-wiring.tsx'
import type { SessionListLike, WorkspaceListLike } from '../src/client/features/session-hooks.ts'

function createTestStore(): { store: PluginStore; setS: (patch: Partial<StoreState>) => void } {
  const S = initialStoreState()
  let listeners: Array<() => void> = []
  function shallowEqual<T extends object>(a: T, b: T): boolean {
    if (a === b) return true
    const keys = Object.keys(a)
    if (keys.length !== Object.keys(b).length) return false
    return keys.every((key) => Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
  }
  function setS(patch: Partial<StoreState>): void {
    Object.assign(S, patch)
    for (const listener of listeners.slice()) listener()
  }
  function useSSelector<T>(selector: (state: StoreState) => T, equal: (a: T, b: T) => boolean = Object.is): T {
    const [, force] = React.useReducer((x: number) => x + 1, 0)
    const selectorRef = React.useRef(selector)
    selectorRef.current = selector
    const equalRef = React.useRef(equal)
    equalRef.current = equal
    const current = selector(S)
    const currentRef = React.useRef(current)
    currentRef.current = current
    React.useEffect(() => {
      const listener = (): void => {
        const next = selectorRef.current(S)
        if (!equalRef.current(currentRef.current, next)) {
          currentRef.current = next
          force()
        }
      }
      listeners.push(listener)
      listener()
      return () => { listeners = listeners.filter((item) => item !== listener) }
    }, [])
    return current
  }
  const EMPTY_SESSION: SessionListLike = { ids: [], byId: {}, phase: 'pending' }
  const EMPTY_WORKSPACE: WorkspaceListLike = { items: [], state: 'idle' }
  const store: PluginStore = {
    S,
    setS,
    shallowEqual,
    useSSelector,
    useBridgedSessions: (selector, equal) => useSSelector((state) => selector(state.sessionIndex ?? EMPTY_SESSION), equal),
    useBridgedWorkspaces: (selector, equal) => useSSelector((state) => selector(state.workspaceIndex ?? EMPTY_WORKSPACE), equal),
  }
  return { store, setS }
}

let roots: Root[] = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  for (const root of roots) act(() => { root.unmount() })
  roots = []
  document.body.innerHTML = ''
})

describe('input bridge / command palette insertDraft reactivity', () => {
  it('updates hasInsertDraft when the bridge mounts or unmounts while the palette stays open', () => {
    const { store, setS } = createTestStore()
    const prompts: PromptItem[] = [{ id: 'p1', name: '周报', text: '写周报', tags: [], favorite: false, useCount: 0 }]
    setS({ commandOpen: true, prompts })

    const { InputBridge } = createInputBridgeWiring({ store, useViewedSession: () => {} })
    const { CommandPalette } = createCommandPaletteWiring({
      store,
      sessionRemote: () => undefined,
      openHostSettings: () => {},
      runExport: async () => ({ ok: true }),
      insertPrompt: () => {},
      openSessionItem: () => {},
      openWorkspaceItem: async () => {},
    })
    const sessionsState: SessionListLike = { ids: [], byId: {}, phase: 'ready' }
    const workspacesState: WorkspaceListLike = { items: [], state: 'idle' }
    const useSessions: SnapshotSelectorHook<SessionListLike> = (selector) => selector(sessionsState)
    const useWorkspaces: SnapshotSelectorHook<WorkspaceListLike> = (selector) => selector(workspacesState)

    function Harness(props: { bridge: boolean }): React.ReactElement {
      return React.createElement(React.Fragment, null,
        React.createElement(CommandPalette, { useSessions, useWorkspaces }),
        props.bridge
          ? React.createElement(InputBridge, { input: { draft: '' }, inputActions: { setDraft: () => {} } })
          : null,
      )
    }

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push(root)
    act(() => { root.render(React.createElement(Harness, { bridge: false })) })
    const promptItem = (): HTMLButtonElement => {
      const item = Array.from(container.querySelectorAll<HTMLButtonElement>('.vx-command-item'))
        .find((button) => (button.textContent ?? '').includes('周报'))
      if (item === undefined) throw new Error('prompt command not rendered')
      return item
    }
    expect(promptItem().disabled).toBe(true)

    act(() => { root.render(React.createElement(Harness, { bridge: true })) })
    expect(promptItem().disabled).toBe(false)

    act(() => { root.render(React.createElement(Harness, { bridge: false })) })
    expect(promptItem().disabled).toBe(true)
  })

  it('keeps prompt availability while the closing palette is still running its exit animation', () => {
    const { store, setS } = createTestStore()
    const prompts: PromptItem[] = [{ id: 'p1', name: '周报', text: '写周报', tags: [], favorite: false, useCount: 0 }]
    setS({ commandOpen: true, prompts })

    const { InputBridge } = createInputBridgeWiring({ store, useViewedSession: () => {} })
    const { CommandPalette } = createCommandPaletteWiring({
      store,
      sessionRemote: () => undefined,
      openHostSettings: () => {},
      runExport: async () => ({ ok: true }),
      insertPrompt: () => {},
      openSessionItem: () => {},
      openWorkspaceItem: async () => {},
    })
    const sessionsState: SessionListLike = { ids: [], byId: {}, phase: 'ready' }
    const workspacesState: WorkspaceListLike = { items: [], state: 'idle' }
    const useSessions: SnapshotSelectorHook<SessionListLike> = (selector) => selector(sessionsState)
    const useWorkspaces: SnapshotSelectorHook<WorkspaceListLike> = (selector) => selector(workspacesState)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push(root)
    act(() => {
      root.render(React.createElement(React.Fragment, null,
        React.createElement(CommandPalette, { useSessions, useWorkspaces }),
        React.createElement(InputBridge, { input: { draft: '' }, inputActions: { setDraft: () => {} } }),
      ))
    })
    const promptItem = (): HTMLButtonElement => {
      const item = Array.from(container.querySelectorAll<HTMLButtonElement>('.vx-command-item'))
        .find((button) => (button.textContent ?? '').includes('周报'))
      if (item === undefined) throw new Error('prompt command not rendered')
      return item
    }
    expect(promptItem().disabled).toBe(false)

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('.vx-dialog')?.getAttribute('data-state')).toBe('closed')
    expect(promptItem().disabled).toBe(false)
  })
})
