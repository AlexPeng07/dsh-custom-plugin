/**
 * Behaviour tests for glass engine cleanup and material switching using a
 * compact fake DOM (vitest runs these modules in node).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  GLASS_FILTER_CACHE_SIZE,
  GLASS_RESIZE_SETTLE_MS,
  disposeGlassDocument,
  syncGlassDocument,
} from '../src/client/glass/glass-engine.ts'

class GlassStyle {
  readonly props = new Map<string, string>()
  getPropertyValue(name: string): string { return this.props.get(name) ?? '' }
  setProperty(name: string, value: string): void { this.props.set(name, value) }
  removeProperty(name: string): void { this.props.delete(name) }
}

class GlassElement {
  readonly nodeType = 1
  readonly attrs = new Map<string, string>()
  readonly classes = new Set<string>()
  readonly style = new GlassStyle()
  readonly children: GlassElement[] = []
  parentElement: GlassElement | null = null
  connected = false
  ownBackdrop = 'none'
  ownOpacity = '1'
  animationName = 'none'
  transitionDuration = '0s'
  readonly listeners = new Map<string, Array<() => void>>()
  backgroundColor = 'rgba(0, 0, 0, 0)'
  positioned = 'relative'
  rect = { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }
  innerHTML = ''
  firstElementChild: GlassElement | null = null
  private context: { createImageData(width: number, height: number): { data: Uint8ClampedArray }; putImageData(): void } | null = null

  constructor(readonly ownerDocument: GlassDocument, readonly tagName: string) {
    ownerDocument.all.push(this)
  }

  get id(): string { return this.attrs.get('id') ?? '' }

  get isConnected(): boolean { return this.connected }

  addClass(...names: string[]): this {
    for (const name of names) this.classes.add(name)
    return this
  }

  setRect(width: number, height: number, left = 0, top = 0): void {
    this.rect = { left, top, width, height, right: left + width, bottom: top + height }
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number; right: number; bottom: number } {
    return { ...this.rect }
  }

  getAttribute(name: string): string | null { return this.attrs.has(name) ? this.attrs.get(name)! : null }
  getAttributeNames(): string[] { return [...this.attrs.keys()] }
  hasAttribute(name: string): boolean { return this.attrs.has(name) }
  setAttribute(name: string, value: string): void { this.attrs.set(name, value) }
  removeAttribute(name: string): void { this.attrs.delete(name) }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const text = part.trim()
      if (text === '') return false
      for (const match of text.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
        if (!this.classes.has(match[1])) return false
      }
      for (const match of text.matchAll(/\[([^\]]+)\]/g)) {
        const attr = /^([A-Za-z0-9_-]+)(?:=['"]?([^'"\]]*)['"]?)?$/.exec(match[1])
        if (attr === null) return false
        if (!this.attrs.has(attr[1])) return false
        if (attr[2] !== undefined && this.attrs.get(attr[1]) !== attr[2]) return false
      }
      const tag = /^([A-Za-z][A-Za-z0-9-]*)/.exec(text)?.[1]
      if (tag !== undefined && this.tagName.toLowerCase() !== tag.toLowerCase()) return false
      return true
    })
  }

  closest(selector: string): GlassElement | null {
    let node: GlassElement | null = this
    while (node !== null) {
      if (node.matches(selector)) return node
      node = node.parentElement
    }
    return null
  }

  contains(other: GlassElement | null): boolean {
    let node = other
    while (node !== null) {
      if (node === this) return true
      node = node.parentElement
    }
    return false
  }

  appendChild(child: GlassElement): GlassElement {
    child.parentElement = this
    child.connected = true
    this.children.push(child)
    return child
  }

  addEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type)
    if (list === undefined) return
    const index = list.indexOf(listener)
    if (index >= 0) list.splice(index, 1)
  }

  dispatchEvent(type: string): void {
    for (const listener of Array.from(this.listeners.get(type) ?? [])) listener()
  }

  remove(): void {
    if (this.parentElement !== null) {
      const index = this.parentElement.children.indexOf(this)
      if (index >= 0) this.parentElement.children.splice(index, 1)
    }
    this.parentElement = null
    this.connected = false
  }

  querySelector(selector: string): GlassElement | null {
    const idMatch = /^\[id="([^"]+)"\]$/.exec(selector)
    if (idMatch !== null) {
      const queue = [...this.children]
      while (queue.length > 0) {
        const node = queue.shift()!
        if (node.getAttribute('id') === idMatch[1]) return node
        queue.push(...node.children)
      }
    }
    return null
  }

  // Minimal 2D canvas surface used by buildLiquidMap.
  getContext(): unknown {
    if (this.context === null) {
      this.context = {
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: () => {},
      }
    }
    return this.context
  }

  toDataURL(): string { return 'data:image/png;base64,fake' }
}

class GlassDocument {
  readonly all: GlassElement[] = []
  readonly documentElement = new GlassElement(this, 'html')
  readonly body: GlassElement
  hidden = false
  hitStack: GlassElement[] = []
  readonly listeners = new Map<string, unknown[]>()
  readonly defaultView: {
    innerWidth: number
    innerHeight: number
    getComputedStyle(el: GlassElement, pseudo?: string): Record<string, unknown>
    requestAnimationFrame(cb: () => void): number
    cancelAnimationFrame(id: number): void
  }

  constructor() {
    this.documentElement.connected = true
    this.body = new GlassElement(this, 'body')
    this.body.connected = true
    const view = {
      innerWidth: 1280,
      innerHeight: 800,
      getComputedStyle: (el: GlassElement, pseudo?: string): Record<string, unknown> => {
        if (pseudo !== undefined) return { content: 'none' }
        const tagged = el.hasAttribute('data-vx-glass') || el.hasAttribute('data-vx-glass-float')
        return {
          backdropFilter: tagged ? 'blur(30px) saturate(1.4)' : el.ownBackdrop,
          filter: 'none',
          opacity: el.ownOpacity,
          animationName: el.animationName,
          transitionDuration: el.transitionDuration,
          maskImage: 'none',
          clipPath: 'none',
          mixBlendMode: 'normal',
          willChange: 'auto',
          backgroundColor: el.backgroundColor,
          position: el.positioned,
          zIndex: 'auto',
          borderTopLeftRadius: '16px',
          content: 'none',
          getPropertyValue: (name: string): string => (name === '-webkit-mask-image' ? 'none' : ''),
        }
      },
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
    }
    this.defaultView = view
  }

  createElement(tagName: string): GlassElement {
    const el = new GlassElement(this, tagName)
    if (tagName === 'canvas') {
      Object.defineProperty(el, 'width', { value: 0, writable: true })
      Object.defineProperty(el, 'height', { value: 0, writable: true })
    }
    return el
  }

  createElementNS(_ns: string, tagName: string): GlassElement {
    const el = new GlassElement(this, tagName)
    if (tagName === 'svg') {
      Object.defineProperty(el, 'innerHTML', {
        get: () => '',
        set: (value: string) => {
          const id = /<filter[^>]+id="([^"]+)"/.exec(value)?.[1]
          if (id !== undefined) {
            const filter = new GlassElement(this, 'filter')
            filter.setAttribute('id', id)
            filter.connected = true
            el.firstElementChild = filter
          }
        },
      })
    }
    return el
  }

  getElementById(id: string): GlassElement | null {
    return this.all.find((el) => el.isConnected && el.getAttribute('id') === id) ?? null
  }

  querySelectorAll(selector: string): GlassElement[] {
    return this.all.filter((el) => el.isConnected && el.matches(selector))
  }

  querySelector(selector: string): GlassElement | null {
    return this.querySelectorAll(selector)[0] ?? null
  }

  elementsFromPoint(): GlassElement[] {
    return this.hitStack
  }

  addEventListener(type: string, listener: unknown): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: unknown): void {
    const list = this.listeners.get(type) ?? []
    this.listeners.set(type, list.filter((item) => item !== listener))
  }
}

const previousElement = (globalThis as { HTMLElement?: unknown }).HTMLElement
const previousDomElement = (globalThis as { Element?: unknown }).Element
const previousResizeObserver = (globalThis as { ResizeObserver?: unknown }).ResizeObserver
const previousMutationObserver = (globalThis as { MutationObserver?: unknown }).MutationObserver

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  ;(globalThis as { HTMLElement?: unknown }).HTMLElement = previousElement
  ;(globalThis as { Element?: unknown }).Element = previousDomElement
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = previousResizeObserver
  ;(globalThis as { MutationObserver?: unknown }).MutationObserver = previousMutationObserver
})

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  readonly observed = new Set<GlassElement>()
  constructor(readonly callback: () => void) { FakeResizeObserver.instances.push(this) }
  observe(el: GlassElement): void { this.observed.add(el) }
  unobserve(el: GlassElement): void { this.observed.delete(el) }
  disconnect(): void { this.observed.clear() }
  fire(): void { this.callback() }
}

class FakeMutationObserver {
  static instances: FakeMutationObserver[] = []
  readonly observed = new Set<GlassElement>()
  constructor(readonly callback: (records: unknown[]) => void) { FakeMutationObserver.instances.push(this) }
  observe(el: GlassElement): void { this.observed.add(el) }
  disconnect(): void { this.observed.clear() }
}

function setupHostAndPopover(doc: GlassDocument): { host: GlassElement; popover: GlassElement } {
  const host = new GlassElement(doc, 'div').addClass('host-card')
  host.ownBackdrop = 'none'
  host.backgroundColor = 'rgba(255, 255, 255, 0.62)'
  host.setRect(160, 120, 200, 200)
  doc.body.appendChild(host)
  const popover = new GlassElement(doc, 'div').addClass('vx-popover')
  popover.setRect(200, 160, 500, 300)
  doc.body.appendChild(popover)
  doc.hitStack = [host]
  return { host, popover }
}

const hostFills = [{ r: 255, g: 255, b: 255, a: 0.62 }]

function settleHealTimers(): void {
  vi.advanceTimersByTime(1400)
}

function installHTMLElement(): void {
  ;(globalThis as unknown as { HTMLElement: typeof GlassElement }).HTMLElement = GlassElement
}

describe('glass engine cleanup', () => {
  it('clears inline filter and mode attributes when a lensed surface collapses below 8px', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const surface = new GlassElement(doc, 'div').addClass('vx-popover')
    surface.setRect(200, 160, 100, 100)
    doc.body.appendChild(surface)
    doc.hitStack = [surface]
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)

    syncGlassDocument(doc as never, { liquid: true, fills: [], dark: false, hostSurfaces: false })
    expect(surface.style.getPropertyValue('backdrop-filter')).toContain('url(#')
    expect(surface.getAttribute('data-vx-glass-mode')).toBe('liquid')

    surface.setRect(4, 4, 100, 100)
    now.mockReturnValue(2000)
    syncGlassDocument(doc as never, { liquid: true, fills: [], dark: false, hostSurfaces: false })
    expect(surface.style.getPropertyValue('backdrop-filter')).toBe('')
    expect(surface.style.getPropertyValue('-webkit-backdrop-filter')).toBe('')
    expect(surface.hasAttribute('data-vx-glass-mode')).toBe(false)
    // The recent filter definition may stay in the LRU cache, but nothing may
    // reference it from an inline style.
    expect(surface.style.getPropertyValue('backdrop-filter')).not.toContain('url(#')
    expect((doc.getElementById('vx-glass-defs')?.children ?? []).length).toBeLessThanOrEqual(8)

    disposeGlassDocument(doc as never)
  })

  it('removes data-vx-glass-mode from plugin surfaces on dispose', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const surface = new GlassElement(doc, 'div').addClass('vx-popover')
    surface.setRect(200, 160, 100, 100)
    doc.body.appendChild(surface)
    vi.spyOn(Date, 'now').mockReturnValue(1000)

    syncGlassDocument(doc as never, { liquid: false, fills: [], dark: false, hostSurfaces: false })
    expect(surface.getAttribute('data-vx-glass-mode')).toBe('frost')

    disposeGlassDocument(doc as never)
    expect(surface.hasAttribute('data-vx-glass-mode')).toBe(false)
  })

  it('skips host surfaces whose id is in ignoreIds', () => {
    installHTMLElement()
    vi.spyOn(Date, 'now').mockReturnValue(1000)

    const ignoredDoc = new GlassDocument()
    const ignoredHost = new GlassElement(ignoredDoc, 'div').addClass('host-card')
    ignoredHost.setAttribute('id', 'page-bg')
    ignoredHost.ownBackdrop = 'none'
    ignoredHost.backgroundColor = 'rgba(255, 255, 255, 0.62)'
    ignoredHost.setRect(160, 120, 200, 200)
    ignoredDoc.body.appendChild(ignoredHost)
    ignoredDoc.hitStack = [ignoredHost]

    syncGlassDocument(ignoredDoc as never, {
      liquid: true,
      fills: hostFills,
      dark: false,
      hostSurfaces: true,
      ignoreIds: ['page-bg'],
    })
    expect(ignoredHost.hasAttribute('data-vx-glass')).toBe(false)
    disposeGlassDocument(ignoredDoc as never)

    // Without the ignore list the same node is discovered, so the assertion above
    // fails if the ignoreIds branch stops filtering.
    const controlDoc = new GlassDocument()
    const controlHost = new GlassElement(controlDoc, 'div').addClass('host-card')
    controlHost.setAttribute('id', 'page-bg')
    controlHost.ownBackdrop = 'none'
    controlHost.backgroundColor = 'rgba(255, 255, 255, 0.62)'
    controlHost.setRect(160, 120, 200, 200)
    controlDoc.body.appendChild(controlHost)
    controlDoc.hitStack = [controlHost]

    syncGlassDocument(controlDoc as never, {
      liquid: true,
      fills: hostFills,
      dark: false,
      hostSurfaces: true,
    })
    expect(controlHost.getAttribute('data-vx-glass')).toBe('card')
    disposeGlassDocument(controlDoc as never)
  })

  it('leaves a host surface with its own official blur untagged in both materials', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const host = new GlassElement(doc, 'div').addClass('host-card')
    host.ownBackdrop = 'blur(40px) saturate(150%)'
    host.backgroundColor = 'rgba(255, 255, 255, 0.62)'
    host.setRect(160, 120, 200, 200)
    doc.body.appendChild(host)
    doc.hitStack = [host]
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    const fills = [{ r: 255, g: 255, b: 255, a: 0.62 }]

    // Host-provided filter (menu/popover token material) is never tagged: the
    // token override already drives it and tagging would stack a second layer.
    syncGlassDocument(doc as never, { liquid: true, fills, dark: false, hostSurfaces: true })
    expect(host.hasAttribute('data-vx-glass')).toBe(false)
    syncGlassDocument(doc as never, { liquid: false, fills, dark: false, hostSurfaces: true })
    expect(host.hasAttribute('data-vx-glass')).toBe(false)
    expect(host.hasAttribute('data-vx-glass-mode')).toBe(false)
    disposeGlassDocument(doc as never)
  })

  it('tags a host surface without its own blur in both materials and keeps base shells filter-free', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const host = new GlassElement(doc, 'div').addClass('host-card')
    host.ownBackdrop = 'none'
    host.backgroundColor = 'rgba(255, 255, 255, 0.62)'
    host.setRect(160, 120, 200, 200)
    doc.body.appendChild(host)
    doc.hitStack = [host]
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    const fills = [{ r: 255, g: 255, b: 255, a: 0.62 }]

    syncGlassDocument(doc as never, { liquid: true, fills, dark: false, hostSurfaces: true })
    expect(host.getAttribute('data-vx-glass')).toBe('card')
    expect(host.getAttribute('data-vx-glass-mode')).toBe('liquid-body')
    syncGlassDocument(doc as never, { liquid: false, fills, dark: false, hostSurfaces: true })
    expect(host.getAttribute('data-vx-glass')).toBe('card')
    expect(host.getAttribute('data-vx-glass-mode')).toBe('frost')
    disposeGlassDocument(doc as never)
  })
})

describe('glass engine performance guards', () => {
  it('precomputes paint order once per surface before sorting', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    for (let i = 0; i < 4; i++) {
      const surface = new GlassElement(doc, 'div').addClass('vx-popover')
      surface.setRect(180, 140, 40 + i * 260, 120)
      doc.body.appendChild(surface)
    }
    let points = 0
    vi.spyOn(doc, 'elementsFromPoint').mockImplementation(() => {
      points++
      return []
    })
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    syncGlassDocument(doc as never, { liquid: true, fills: [], dark: false, hostSurfaces: false })
    expect(points).toBeLessThanOrEqual(4)
    disposeGlassDocument(doc as never)
  })

  it('merges computed-style reads during host scanning', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const { host } = setupHostAndPopover(doc)
    const styleSpy = vi.spyOn(doc.defaultView, 'getComputedStyle')
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    syncGlassDocument(doc as never, { liquid: true, fills: hostFills, dark: false, hostSurfaces: true })
    expect(host.getAttribute('data-vx-glass')).toBe('card')
    expect(styleSpy.mock.calls.length).toBeLessThan(25)
    disposeGlassDocument(doc as never)
  })

  it('only observes floating lens candidates for geometry changes', () => {
    installHTMLElement()
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver
    FakeResizeObserver.instances = []
    const doc = new GlassDocument()
    const { host, popover } = setupHostAndPopover(doc)
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    syncGlassDocument(doc as never, { liquid: true, fills: hostFills, dark: false, hostSurfaces: true })
    const observed = FakeResizeObserver.instances[0].observed
    expect(observed.has(popover)).toBe(true)
    // Cards are raised glass without a lens, so they are not observed.
    expect(observed.has(host)).toBe(false)
    disposeGlassDocument(doc as never)
  })

  it('ignores text-only mutations and skips scans while the document is hidden', () => {
    vi.useFakeTimers()
    installHTMLElement()
    ;(globalThis as { MutationObserver?: unknown }).MutationObserver = FakeMutationObserver
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver
    FakeMutationObserver.instances = []
    FakeResizeObserver.instances = []
    const doc = new GlassDocument()
    setupHostAndPopover(doc)
    syncGlassDocument(doc as never, { liquid: true, fills: hostFills, dark: false, hostSurfaces: true })
    const observer = FakeMutationObserver.instances[0]
    expect(observer).toBeDefined()
    const qsa = vi.spyOn(doc, 'querySelectorAll')

    observer.callback([
      { type: 'characterData', target: doc.body, addedNodes: [], removedNodes: [] },
      { type: 'childList', target: doc.body, addedNodes: [{ nodeType: 3 }], removedNodes: [] },
    ])
    vi.advanceTimersByTime(700)
    expect(qsa).not.toHaveBeenCalled()

    observer.callback([{ type: 'childList', target: doc.body, addedNodes: [{ nodeType: 1 }], removedNodes: [] }])
    vi.advanceTimersByTime(250)
    expect(qsa).toHaveBeenCalled()

    // Let the remaining host-grid row slices finish before testing stream coalescing.
    vi.advanceTimersByTime(250)
    qsa.mockClear()
    for (let i = 0; i < 4; i++) {
      observer.callback([{ type: 'childList', target: doc.body, addedNodes: [{ nodeType: 1 }], removedNodes: [] }])
    }
    vi.advanceTimersByTime(300)
    expect(qsa).not.toHaveBeenCalled()
    vi.advanceTimersByTime(300)
    expect(qsa).toHaveBeenCalled()

    qsa.mockClear()
    doc.hidden = true
    observer.callback([{ type: 'childList', target: doc.body, addedNodes: [{ nodeType: 1 }], removedNodes: [] }])
    vi.advanceTimersByTime(1000)
    expect(qsa).not.toHaveBeenCalled()
    disposeGlassDocument(doc as never)
  })

  it('scans a newly inserted plugin overlay on the next frame instead of waiting for the mutation throttle', () => {
    installHTMLElement()
    ;(globalThis as { MutationObserver?: unknown }).MutationObserver = FakeMutationObserver
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver
    FakeMutationObserver.instances = []
    FakeResizeObserver.instances = []
    const doc = new GlassDocument()
    const queued: Array<() => void> = []
    doc.defaultView.requestAnimationFrame = (cb: () => void): number => { queued.push(cb); return queued.length }
    doc.defaultView.cancelAnimationFrame = () => {}
    syncGlassDocument(doc as never, { liquid: true, fills: [], dark: false, hostSurfaces: false })
    const observer = FakeMutationObserver.instances[0]
    const popover = new GlassElement(doc, 'div').addClass('vx-popover')
    popover.setRect(200, 160, 100, 100)
    doc.body.appendChild(popover)
    doc.hitStack = [popover]
    observer.callback([{ type: 'childList', target: doc.body, addedNodes: [popover], removedNodes: [] }])
    // The throttled pass has not run yet, but the next-frame pass is queued.
    expect(popover.style.getPropertyValue('backdrop-filter')).toBe('')
    expect(queued.length).toBe(1)
    queued[0]!()
    expect(popover.style.getPropertyValue('backdrop-filter')).toContain('url(#')
    expect(popover.getAttribute('data-vx-glass-mode')).toBe('liquid')
    disposeGlassDocument(doc as never)
  })

  it('defers filter rebuilds during resize until settle and reuses cached filters', () => {
    vi.useFakeTimers()
    installHTMLElement()
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver
    FakeResizeObserver.instances = []
    const doc = new GlassDocument()
    const { popover } = setupHostAndPopover(doc)
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    syncGlassDocument(doc as never, { liquid: true, fills: hostFills, dark: false, hostSurfaces: true })
    settleHealTimers()
    const observer = FakeResizeObserver.instances[0]
    const filterId = (): string => /url\(#([^)]+)\)/.exec(popover.style.getPropertyValue('backdrop-filter'))?.[1] ?? ''
    const initialId = filterId()
    expect(initialId).not.toBe('')

    popover.setRect(260, 160, 500, 300)
    observer.fire()
    observer.fire()
    vi.advanceTimersByTime(GLASS_RESIZE_SETTLE_MS - 1)
    expect(filterId()).toBe(initialId)
    vi.advanceTimersByTime(1)
    const resizedId = filterId()
    expect(resizedId).not.toBe(initialId)
    const defs = doc.getElementById('vx-glass-defs')!
    expect(defs.children.map((child) => child.getAttribute('id'))).toContain(initialId)
    expect(defs.children.length).toBe(2)

    // Returning to a recent geometry reuses its cached filter definition.
    popover.setRect(200, 160, 500, 300)
    observer.fire()
    vi.advanceTimersByTime(GLASS_RESIZE_SETTLE_MS)
    expect(filterId()).toBe(initialId)
    expect(defs.children.length).toBe(2)

    for (let i = 0; i < 12; i++) {
      popover.setRect(210 + i, 160, 500, 300)
      observer.fire()
      vi.advanceTimersByTime(GLASS_RESIZE_SETTLE_MS)
    }
    expect(defs.children.length).toBeLessThanOrEqual(GLASS_FILTER_CACHE_SIZE)
    expect(filterId()).not.toBe('')
    disposeGlassDocument(doc as never)
  })

  it('never overrides a host inline backdrop-filter (Modal none) and skips its lens', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const modal = new GlassElement(doc, 'div')
    modal.setAttribute('role', 'dialog')
    modal.setRect(380, 188, 450, 317)
    modal.style.setProperty('backdrop-filter', 'none')
    doc.body.appendChild(modal)
    vi.spyOn(Date, 'now').mockReturnValue(1000)

    syncGlassDocument(doc as never, { liquid: true, displacement: true, fills: hostFills, dark: false, hostSurfaces: true })
    expect(modal.style.getPropertyValue('backdrop-filter')).toBe('none')
    expect(modal.style.getPropertyValue('backdrop-filter')).not.toContain('url(#')
    // Inline-filter host surfaces are left completely untouched: no tag, no
    // rim, no float, no mode.
    expect(modal.hasAttribute('data-vx-glass')).toBe(false)
    expect(modal.hasAttribute('data-vx-glass-rim')).toBe(false)
    expect(modal.hasAttribute('data-vx-glass-float')).toBe(false)
    expect(modal.hasAttribute('data-vx-glass-mode')).toBe(false)
    disposeGlassDocument(doc as never)
  })

  it('degrades to liquid-body without displacement support or under reduced motion', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const surface = new GlassElement(doc, 'div').addClass('vx-popover')
    surface.setRect(200, 160, 100, 100)
    doc.body.appendChild(surface)
    vi.spyOn(Date, 'now').mockReturnValue(1000)

    // No SVG displacement capability: keep the clear liquid material, skip the lens.
    syncGlassDocument(doc as never, { liquid: true, displacement: false, fills: [], dark: false, hostSurfaces: false })
    expect(surface.style.getPropertyValue('backdrop-filter')).toBe('')
    expect(surface.getAttribute('data-vx-glass-mode')).toBe('liquid-body')

    // Capability present: the floating surface takes the lens.
    vi.spyOn(Date, 'now').mockReturnValue(2000)
    syncGlassDocument(doc as never, { liquid: true, displacement: true, fills: [], dark: false, hostSurfaces: false })
    expect(surface.style.getPropertyValue('backdrop-filter')).toContain('url(#')
    expect(surface.getAttribute('data-vx-glass-mode')).toBe('liquid')

    // Reduced motion disables displacement while keeping the liquid body.
    ;(doc.defaultView as unknown as { matchMedia: unknown }).matchMedia = () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    vi.spyOn(Date, 'now').mockReturnValue(3000)
    syncGlassDocument(doc as never, { liquid: true, displacement: true, fills: [], dark: false, hostSurfaces: false })
    expect(surface.style.getPropertyValue('backdrop-filter')).toBe('')
    expect(surface.getAttribute('data-vx-glass-mode')).toBe('liquid-body')
    disposeGlassDocument(doc as never)
  })

  it('never lenses raised cards or inputs and keeps them on the static liquid body', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const card = new GlassElement(doc, 'div')
    card.setAttribute('data-vx-glass', 'card')
    card.setRect(320, 180, 100, 100)
    doc.body.appendChild(card)
    const input = new GlassElement(doc, 'div')
    input.setAttribute('data-vx-glass', 'input')
    input.setRect(712, 100, 100, 400)
    doc.body.appendChild(input)
    vi.spyOn(Date, 'now').mockReturnValue(1000)

    syncGlassDocument(doc as never, { liquid: true, displacement: true, fills: [], dark: false, hostSurfaces: false })
    expect(card.style.getPropertyValue('backdrop-filter')).toBe('')
    expect(card.getAttribute('data-vx-glass-mode')).toBe('liquid-body')
    expect(input.style.getPropertyValue('backdrop-filter')).toBe('')
    expect(input.getAttribute('data-vx-glass-mode')).toBe('liquid-body')
    disposeGlassDocument(doc as never)
  })

  it('keeps tagged host surfaces on repeated syncs when the tagged fill is transparent or covered', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const host = new GlassElement(doc, 'div').addClass('host-panel')
    host.ownBackdrop = 'none'
    host.backgroundColor = 'rgba(255, 255, 255, 0.62)'
    host.setRect(160, 120, 200, 200)
    doc.body.appendChild(host)
    doc.hitStack = [host]
    const fills = [{ r: 255, g: 255, b: 255, a: 0.62 }]
    syncGlassDocument(doc as never, { liquid: true, fills, dark: false, hostSurfaces: true })
    expect(host.getAttribute('data-vx-glass')).toBe('card')

    // Our tagged CSS replaces the host background with a transparent fill, so
    // the colour probe can no longer see the element. It must keep its tag.
    host.backgroundColor = 'rgba(0, 0, 0, 0)'
    syncGlassDocument(doc as never, { liquid: true, fills, dark: false, hostSurfaces: true })
    expect(host.getAttribute('data-vx-glass')).toBe('card')
    expect(host.getAttribute('data-vx-glass-mode')).toBe('liquid-body')

    // A covering modal hides it from the sampling grid; it still must not be
    // untagged and re-tagged on every pass.
    doc.hitStack = []
    syncGlassDocument(doc as never, { liquid: true, fills, dark: false, hostSurfaces: true })
    expect(host.getAttribute('data-vx-glass')).toBe('card')
    disposeGlassDocument(doc as never)
  })

  it('keeps tagged host surfaces across a fill-set change and discovers new ones with the new fills', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const { host } = setupHostAndPopover(doc)
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    syncGlassDocument(doc as never, { liquid: true, fills: hostFills, dark: false, hostSurfaces: true })
    expect(host.getAttribute('data-vx-glass')).not.toBeNull()

    const newcomer = new GlassElement(doc, 'div').addClass('host-card-new')
    newcomer.backgroundColor = 'rgba(10, 20, 30, 0.5)'
    newcomer.setRect(160, 120, 300, 300)
    doc.body.appendChild(newcomer)
    doc.hitStack = [newcomer]
    syncGlassDocument(doc as never, {
      liquid: true,
      fills: [{ r: 10, g: 20, b: 30, a: 0.5 }],
      dark: true,
      hostSurfaces: true,
    })
    // A theme switch changes the fill set but must not drop the already tagged
    // surface; the new fill set still discovers surfaces that were untagged.
    expect(host.getAttribute('data-vx-glass')).not.toBeNull()
    expect(newcomer.getAttribute('data-vx-glass')).toBe('card')
    disposeGlassDocument(doc as never)
  })
})

describe('dialog entry animation lens recheck', () => {
  it('keeps a dialog blocked during fade-in without losing its lens after animationend', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    const mask = new GlassElement(doc, 'div').addClass('vx-dialog-mask')
    mask.setRect(1280, 800, 0, 0)
    mask.ownOpacity = '0.4'
    mask.animationName = 'vx-fade-in'
    doc.body.appendChild(mask)
    const dialog = new GlassElement(doc, 'div').addClass('vx-dialog')
    dialog.setRect(520, 400, 380, 200)
    mask.appendChild(dialog)
    doc.hitStack = []

    syncGlassDocument(doc as never, { liquid: true, fills: [], dark: false, hostSurfaces: false })
    // While the mask is fading the ancestor opacity blocks the backdrop root.
    expect(dialog.getAttribute('data-vx-glass-mode')).toBe('liquid-body')
    expect(dialog.style.getPropertyValue('backdrop-filter')).toBe('')

    // The animation settles: the one-shot recheck must evaluate the lens even
    // though no further DOM mutation happens.
    mask.ownOpacity = '1'
    mask.animationName = 'none'
    mask.dispatchEvent('animationend')
    expect(dialog.getAttribute('data-vx-glass-mode')).toBe('liquid')
    expect(dialog.style.getPropertyValue('backdrop-filter')).toContain('url(#')
    disposeGlassDocument(doc as never)
  })
})

describe('host surface deterministic ownership', () => {
  const LIGHT_FRAME = { r: 233, g: 235, b: 238, a: 0.25 }
  const LIGHT_SIDEBAR = { r: 214, g: 218, b: 223, a: 0.27 }
  const DARK_FRAME = { r: 28, g: 33, b: 43, a: 0.46 }
  const DARK_SIDEBAR = { r: 20, g: 24, b: 32, a: 0.48 }

  function setupShell(doc: GlassDocument) {
    const frame = new GlassElement(doc, 'div').addClass('host-frame')
    frame.setRect(1280, 822, 0, 0)
    doc.body.appendChild(frame)
    const sidebarCol = new GlassElement(doc, 'div').addClass('host-sidebar-col')
    sidebarCol.setRect(280, 822, 0, 0)
    frame.appendChild(sidebarCol)
    const wrapper = new GlassElement(doc, 'div').addClass('host-sidebar-wrapper')
    wrapper.setRect(0, 0, 0, 0)
    sidebarCol.appendChild(wrapper)
    const sidebarInner = new GlassElement(doc, 'div').addClass('host-sidebar-inner')
    sidebarInner.setRect(280, 822, 0, 0)
    wrapper.appendChild(sidebarInner)
    const panel = new GlassElement(doc, 'div').addClass('host-panel')
    panel.setRect(1000, 822, 280, 0)
    frame.appendChild(panel)
    doc.hitStack = [sidebarInner, sidebarCol, panel, frame]

    let theme: 'light' | 'dark' = 'light'
    const hostFill = (el: GlassElement): string => {
      const sidebar = el === sidebarCol || el === sidebarInner
      const fill = theme === 'dark'
        ? (sidebar ? DARK_SIDEBAR : DARK_FRAME)
        : (sidebar ? LIGHT_SIDEBAR : LIGHT_FRAME)
      return `rgba(${fill.r}, ${fill.g}, ${fill.b}, ${fill.a})`
    }
    // Emulate the production stylesheet: a tagged base shell becomes transparent
    // (plus a gradient fill), so the colour probe can no longer see it.
    const reflect = (): void => {
      for (const el of [frame, sidebarCol, sidebarInner, panel]) {
        el.backgroundColor = el.hasAttribute('data-vx-glass') ? 'rgba(0, 0, 0, 0)' : hostFill(el)
      }
    }
    const sync = (dark: boolean): void => {
      theme = dark ? 'dark' : 'light'
      syncGlassDocument(doc as never, {
        liquid: true,
        fills: dark ? [DARK_FRAME, DARK_SIDEBAR] : [LIGHT_FRAME, LIGHT_SIDEBAR],
        dark,
        hostSurfaces: true,
      })
      reflect()
    }
    const owners = () => ({
      frame: frame.getAttribute('data-vx-glass'),
      sidebarCol: sidebarCol.getAttribute('data-vx-glass'),
      sidebarInner: sidebarInner.getAttribute('data-vx-glass'),
      panel: panel.getAttribute('data-vx-glass'),
      sidebarTags: [sidebarCol, sidebarInner].filter((el) => el.hasAttribute('data-vx-glass')).length,
    })
    reflect()
    // The document body can carry the same translucent token fill; it is the
    // page canvas, never a host surface, and must be skipped even when sampled.
    doc.body.backgroundColor = 'rgba(233, 235, 238, 0.25)'
    doc.body.setRect(1280, 822, 0, 0)
    doc.hitStack = [sidebarInner, sidebarCol, panel, frame, doc.body]
    return { frame, sidebarCol, sidebarInner, panel, sync, owners }
  }

  it('keeps exactly one frame/sidebar/panel tag across light → dark → light, resize, collapse/expand and settings open/close', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    const shell = setupShell(doc)
    let now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => { now += 1000; return now })
    const removals: string[] = []
    for (const el of [shell.frame, shell.sidebarCol, shell.panel]) {
      vi.spyOn(el, 'removeAttribute').mockImplementation((name: string) => {
        removals.push(name)
        el.attrs.delete(name)
      })
    }

    shell.sync(false)
    expect(shell.owners()).toEqual({
      frame: 'surface',
      sidebarCol: 'sidebar',
      sidebarInner: null,
      panel: 'panel',
      sidebarTags: 1,
    })
    removals.length = 0

    // Light → dark → light: fill set changes every time; the tagged owners must
    // survive because their CSS background is transparent, and the sidebar
    // owner must not switch to the inner root.
    shell.sync(true)
    expect(shell.owners()).toEqual({ frame: 'surface', sidebarCol: 'sidebar', sidebarInner: null, panel: 'panel', sidebarTags: 1 })
    shell.sync(false)
    expect(shell.owners()).toEqual({ frame: 'surface', sidebarCol: 'sidebar', sidebarInner: null, panel: 'panel', sidebarTags: 1 })
    expect(removals).not.toContain('data-vx-glass')

    // Resize: geometry and classification change, ownership stays put.
    doc.defaultView.innerWidth = 1440
    doc.defaultView.innerHeight = 900
    shell.frame.setRect(1440, 900, 0, 0)
    shell.sidebarCol.setRect(300, 900, 0, 0)
    shell.sidebarInner.setRect(300, 900, 0, 0)
    shell.panel.setRect(1140, 900, 300, 0)
    shell.sync(false)
    expect(shell.owners()).toEqual({ frame: 'surface', sidebarCol: 'sidebar', sidebarInner: null, panel: 'panel', sidebarTags: 1 })

    // Settings open/close adds and removes a floating host panel; the three
    // base shells keep their tags throughout.
    const settings = new GlassElement(doc, 'div')
    settings.setAttribute('role', 'dialog')
    settings.setRect(980, 700, 200, 80)
    doc.body.appendChild(settings)
    shell.sync(false)
    expect(settings.getAttribute('data-vx-glass')).toBe('panel')
    expect(settings.getAttribute('data-vx-glass-float')).toBe('1')
    expect(shell.owners()).toEqual({ frame: 'surface', sidebarCol: 'sidebar', sidebarInner: null, panel: 'panel', sidebarTags: 1 })
    settings.remove()
    shell.sync(false)
    expect(settings.hasAttribute('data-vx-glass')).toBe(false)
    expect(shell.owners()).toEqual({ frame: 'surface', sidebarCol: 'sidebar', sidebarInner: null, panel: 'panel', sidebarTags: 1 })

    // Sidebar collapse shrinks the column to its rail (56px) and adds the
    // collapsed class to the inner root; the outer column keeps the single
    // sidebar tag and frame/panel stay put. Expanding keeps the same owners.
    shell.sidebarCol.setRect(56, 900, 0, 0)
    shell.sidebarInner.setRect(55, 900, 0, 0)
    shell.sync(false)
    expect(shell.owners()).toEqual({ frame: 'surface', sidebarCol: 'sidebar', sidebarInner: null, panel: 'panel', sidebarTags: 1 })
    shell.sidebarCol.setRect(300, 900, 0, 0)
    shell.sidebarInner.setRect(300, 900, 0, 0)
    shell.sync(false)
    expect(shell.owners()).toEqual({ frame: 'surface', sidebarCol: 'sidebar', sidebarInner: null, panel: 'panel', sidebarTags: 1 })
    expect(doc.body.hasAttribute('data-vx-glass')).toBe(false)
    // No core shell lost its tag at any point in the whole sequence.
    expect(removals).not.toContain('data-vx-glass')
    disposeGlassDocument(doc as never)
  })
})

describe('glass engine pointer motion', () => {
  it('keeps the floating filter chain stable while moving and writes highlight only after settle', async () => {
    installHTMLElement()
    ;(globalThis as unknown as { Element: typeof GlassElement }).Element = GlassElement
    const doc = new GlassDocument()
    const popover = new GlassElement(doc, 'div').addClass('vx-popover')
    popover.setRect(500, 300, 200, 160)
    doc.body.appendChild(popover)
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    syncGlassDocument(doc as never, { liquid: true, displacement: true, fills: [], dark: false, hostSurfaces: false })
    expect(popover.getAttribute('data-vx-glass-mode')).toBe('liquid')
    expect(popover.style.getPropertyValue('backdrop-filter')).toContain('url(#')

    const listener = doc.listeners.get('pointermove')?.[0] as ((event: unknown) => void) | undefined
    expect(listener).toBeDefined()
    listener?.({ clientX: 300, clientY: 220, target: popover })
    expect(popover.getAttribute('data-vx-glass-frozen')).toBe('1')
    // Motion never swaps the backdrop chain, material mode or inline lens.
    expect(popover.getAttribute('data-vx-glass-mode')).toBe('liquid')
    expect(popover.style.getPropertyValue('backdrop-filter')).toContain('url(#')
    // No per-frame highlight write during motion.
    expect(popover.style.getPropertyValue('--vx-light-x')).toBe('')

    await new Promise((resolve) => setTimeout(resolve, 230))
    expect(popover.hasAttribute('data-vx-glass-frozen')).toBe(false)
    expect(popover.style.getPropertyValue('--vx-light-x')).toBe('100px')
    expect(popover.style.getPropertyValue('--vx-light-y')).toBe('60px')
    expect(popover.getAttribute('data-vx-glass-mode')).toBe('liquid')
    expect(popover.style.getPropertyValue('backdrop-filter')).toContain('url(#')
    disposeGlassDocument(doc as never)
  })

  it('gives the composer its own pointer highlight instead of passing it to the base panel', async () => {
    installHTMLElement()
    ;(globalThis as unknown as { Element: typeof GlassElement }).Element = GlassElement
    const doc = new GlassDocument()
    const composer = new GlassElement(doc, 'div')
    composer.setAttribute('data-vx-glass', 'composer')
    composer.setRect(600, 120, 100, 600)
    doc.body.appendChild(composer)
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    syncGlassDocument(doc as never, { liquid: true, displacement: true, fills: [], dark: false, hostSurfaces: false })
    expect(composer.getAttribute('data-vx-glass-mode')).toBe('liquid-body')
    const listener = doc.listeners.get('pointermove')?.[0] as ((event: unknown) => void) | undefined
    listener?.({ clientX: 300, clientY: 720, target: composer })
    expect(composer.style.getPropertyValue('--vx-light-x')).toBe('')
    await new Promise((resolve) => setTimeout(resolve, 230))
    expect(composer.style.getPropertyValue('--vx-light-x')).toBe('200px')
    expect(composer.style.getPropertyValue('--vx-light-y')).toBe('120px')
    disposeGlassDocument(doc as never)
  })
})

describe('glass engine silent degradation', () => {
  it('does not throw when host anchors or optional attributes are missing', () => {
    installHTMLElement()
    const doc = new GlassDocument()
    doc.body.appendChild(new GlassElement(doc, 'div'))
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    expect(() => syncGlassDocument(doc as never, { liquid: true, displacement: true, fills: [], dark: false, hostSurfaces: true })).not.toThrow()
    expect(() => syncGlassDocument(doc as never, { liquid: true, displacement: false, fills: [], dark: false, hostSurfaces: false })).not.toThrow()
    expect(() => disposeGlassDocument(doc as never)).not.toThrow()
  })
})
