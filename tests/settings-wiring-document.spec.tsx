// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initialStoreState, type PluginStore, type StoreState } from '../src/client/features/runtime.ts'
import { createSettingsWiring } from '../src/client/features/settings-wiring.tsx'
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

const Empty = (): null => null

let roots: Root[] = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const root of roots) act(() => { root.unmount() })
  roots = []
  document.body.innerHTML = ''
})

describe('settings wiring scroll reset', () => {
  it('resets the scroll container in the page owner document when the settings sheet renders in a separate document', () => {
    const { store, setS } = createTestStore()
    setS({ cfg: { ...store.S.cfg, glass: false } })
    const sections = {
      appearance: Empty,
      folders: Empty,
      prompts: Empty,
      search: Empty,
      export: Empty,
      mermaid: Empty,
      tools: Empty,
      usage: Empty,
      backup: Empty,
      about: Empty,
    }
    const overlays = {
      AskModal: Empty,
      ConfirmModal: Empty,
      TemplateModal: Empty,
      MermaidModal: Empty,
      BatchModal: Empty,
      CommandPalette: Empty,
      Toasts: Empty,
    }
    const { SettingsPage } = createSettingsWiring({ store, sections, overlays })

    const iframe = document.createElement('iframe')
    document.body.appendChild(iframe)
    const ownerDoc = iframe.contentDocument
    if (ownerDoc === null) throw new Error('iframe document unavailable')
    const scroll = ownerDoc.createElement('div')
    scroll.style.overflowY = 'auto'
    const container = ownerDoc.createElement('div')
    scroll.appendChild(container)
    ownerDoc.body.appendChild(scroll)

    const root = createRoot(container)
    roots.push(root)
    act(() => { root.render(React.createElement(SettingsPage, {})) })
    expect(container.ownerDocument).not.toBe(document)
    expect(document.getElementById('vx-settings-page')).toBeNull()
    expect(ownerDoc.getElementById('vx-settings-page')).not.toBeNull()

    scroll.scrollTop = 120
    const promptsNav = Array.from(container.querySelectorAll<HTMLButtonElement>('.vx-settings-nav-item'))
      .find((button) => (button.textContent ?? '').trim() === '提示词')
    if (promptsNav === undefined) throw new Error('prompts nav item missing')
    act(() => { promptsNav.click() })
    expect(scroll.scrollTop).toBe(0)
  })
})
