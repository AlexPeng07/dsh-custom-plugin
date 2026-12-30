// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyDocumentTheme, Dialog, ToastStack, usePresence } from '../src/client/ui/overlays.tsx'

function fakeDoc(): { doc: Document; classes: Set<string> } {
  const classes = new Set<string>()
  const doc = {
    documentElement: {
      classList: {
        toggle(name: string, on: boolean) {
          if (on) classes.add(name)
          else classes.delete(name)
        },
      },
    },
  } as unknown as Document
  return { doc, classes }
}

describe('applyDocumentTheme', () => {
  it('mirrors the plugin theme onto the document that owns a floating surface', () => {
    const { doc, classes } = fakeDoc()
    applyDocumentTheme(doc, true)
    expect(classes.has('vx-dark')).toBe(true)
    expect(classes.has('vx-light')).toBe(false)
    applyDocumentTheme(doc, false)
    expect(classes.has('vx-dark')).toBe(false)
    expect(classes.has('vx-light')).toBe(true)
  })

  it('is a no-op when the surface has no owner document', () => {
    expect(() => applyDocumentTheme(null, true)).not.toThrow()
    expect(() => applyDocumentTheme(undefined, false)).not.toThrow()
  })
})

function useStubRects(): () => void {
  const original = HTMLElement.prototype.getClientRects
  HTMLElement.prototype.getClientRects = function getClientRects() {
    return [{
      x: 0, y: 0, width: 20, height: 20, top: 0, left: 0, right: 20, bottom: 20,
      toJSON() { return this },
    }] as unknown as DOMRectList
  }
  return () => { HTMLElement.prototype.getClientRects = original }
}

function mount(render: () => React.ReactElement): { container: HTMLDivElement; root: Root; rerender: (next: React.ReactElement) => void } {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(render()) })
  return {
    container,
    root,
    rerender: (next: React.ReactElement) => { act(() => { root.render(next) }) },
  }
}

describe('Dialog interaction contract', () => {
  let restoreRects: () => void
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    restoreRects = useStubRects()
  })
  afterEach(() => {
    restoreRects()
    document.body.innerHTML = ''
  })

  it('traps Tab focus and closes on Escape', () => {
    const onClose = vi.fn()
    const view = mount(() => React.createElement(Dialog, { open: true, onClose, title: '确认' },
      React.createElement('button', { id: 'body-a' }, 'A'),
      React.createElement('button', { id: 'body-b' }, 'B'),
    ))
    const focusables = Array.from(view.container.querySelectorAll<HTMLElement>('button'))
    expect(focusables.length).toBeGreaterThanOrEqual(2)
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    expect(document.activeElement).toBe(first)

    last.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(first)

    first.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(last)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(onClose).toHaveBeenCalledTimes(1)
    act(() => { view.root.unmount() })
  })
})

function PresenceProbe({ open }: { open: boolean }): React.ReactElement | null {
  const { mounted, state, onAnimationEnd } = usePresence(open, 160)
  if (!mounted) return null
  return React.createElement('div', { id: 'presence', 'data-state': state, onAnimationEnd }, 'shown')
}

describe('usePresence and ToastStack exit timers', () => {
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('keeps usePresence mounted through the exit window, then unmounts on the fallback timer', () => {
    const view = mount(() => React.createElement(PresenceProbe, { open: true }))
    expect(view.container.querySelector('#presence')?.getAttribute('data-state')).toBe('open')
    view.rerender(React.createElement(PresenceProbe, { open: false }))
    const node = view.container.querySelector('#presence')
    expect(node?.getAttribute('data-state')).toBe('closed')
    act(() => { vi.advanceTimersByTime(399) })
    expect(view.container.querySelector('#presence')).not.toBeNull()
    act(() => { vi.advanceTimersByTime(1) })
    expect(view.container.querySelector('#presence')).toBeNull()
    act(() => { view.root.unmount() })
  })

  // jsdom exposes no AnimationEvent, so React 18 registers the prefixed event
  // name there; a real browser uses `animationend`. Dispatch both so the test
  // exercises the handler under either mapping.
  const fireAnimationEnd = (node: Element | null): void => {
    if (node === null) return
    node.dispatchEvent(new Event('animationend', { bubbles: true }))
    node.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }))
  }

  it('unmounts as soon as the exit animationend fires, ignoring bubbled child animations', () => {
    const view = mount(() => React.createElement(PresenceProbe, { open: true }))
    // The opening animation's animationend must not unmount the surface.
    act(() => { fireAnimationEnd(view.container.querySelector('#presence')) })
    expect(view.container.querySelector('#presence')).not.toBeNull()
    view.rerender(React.createElement(PresenceProbe, { open: false }))
    act(() => { fireAnimationEnd(view.container.querySelector('#presence')) })
    expect(view.container.querySelector('#presence')).toBeNull()
    act(() => { view.root.unmount() })
  })

  it('keeps dismissed toasts mounted until their exit animation ends', () => {
    const onDismiss = vi.fn()
    const first = { id: 1, text: '已保存', kind: 'info', action: null }
    const view = mount(() => React.createElement(ToastStack, { items: [first], onDismiss }))
    expect(view.container.querySelectorAll('.vx-toast')).toHaveLength(1)
    view.rerender(React.createElement(ToastStack, { items: [], onDismiss }))
    const leaving = view.container.querySelector('.vx-toast')
    expect(leaving?.getAttribute('data-state')).toBe('closed')
    act(() => { vi.advanceTimersByTime(399) })
    expect(view.container.querySelectorAll('.vx-toast')).toHaveLength(1)
    act(() => { vi.advanceTimersByTime(1) })
    expect(view.container.querySelectorAll('.vx-toast')).toHaveLength(0)
    act(() => { view.root.unmount() })
  })

  it('removes a leaving toast on its exit animationend before the fallback timer', () => {
    const onDismiss = vi.fn()
    const first = { id: 1, text: '已保存', kind: 'info', action: null }
    const view = mount(() => React.createElement(ToastStack, { items: [first], onDismiss }))
    view.rerender(React.createElement(ToastStack, { items: [], onDismiss }))
    act(() => { fireAnimationEnd(view.container.querySelector('.vx-toast')) })
    expect(view.container.querySelectorAll('.vx-toast')).toHaveLength(0)
    act(() => { view.root.unmount() })
  })
})
