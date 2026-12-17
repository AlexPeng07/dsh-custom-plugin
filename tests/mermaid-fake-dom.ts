/**
 * Minimal DOM tree used by the mermaid-scan regression tests. Vitest runs in
 * node here (no jsdom), and the scanner only needs a small element subset.
 */

export class FakeElement {
  readonly tagName: string
  readonly ownerDocument: FakeDocument
  className = ''
  style: Record<string, string> = { display: '' }
  dataset: Record<string, string> = {}
  textContent = ''
  innerHTML = ''
  type = ''
  target = ''
  rel = ''
  href = ''
  infoText: string | null = null
  preText: string | null = null
  parentElement: FakeElement | null = null
  children: FakeElement[] = []
  readonly listeners = new Map<string, Array<() => void>>()
  readonly classList = {
    contains: (name: string): boolean => this.className.split(/\s+/).includes(name),
    add: (name: string): void => {
      if (!this.className.split(/\s+/).includes(name)) this.className = `${this.className} ${name}`.trim()
    },
    remove: (name: string): void => {
      this.className = this.className.split(/\s+/).filter((part) => part !== name).join(' ')
    },
  }

  constructor(doc: FakeDocument, tagName: string, readonly isRoot = false) {
    this.ownerDocument = doc
    this.tagName = tagName
    doc.all.add(this)
  }

  get isConnected(): boolean {
    if (this.isRoot) return true
    let current: FakeElement | null = this.parentElement
    while (current !== null) {
      if (current.isRoot) return true
      current = current.parentElement
    }
    return false
  }

  get previousElementSibling(): FakeElement | null {
    if (this.parentElement === null) return null
    const index = this.parentElement.children.indexOf(this)
    return index > 0 ? this.parentElement.children[index - 1] : null
  }

  get nextElementSibling(): FakeElement | null {
    if (this.parentElement === null) return null
    const index = this.parentElement.children.indexOf(this)
    return index >= 0 && index + 1 < this.parentElement.children.length ? this.parentElement.children[index + 1] : null
  }

  appendChild(node: FakeElement): FakeElement {
    return this.insertBefore(node, null)
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) this.appendChild(node)
  }

  insertBefore(node: FakeElement, reference: FakeElement | null): FakeElement {
    node.remove()
    node.parentElement = this
    if (reference === null) {
      this.children.push(node)
    } else {
      const index = this.children.indexOf(reference)
      if (index < 0) this.children.push(node)
      else this.children.splice(index, 0, node)
    }
    return node
  }

  remove(): void {
    if (this.parentElement === null) return
    const index = this.parentElement.children.indexOf(this)
    if (index >= 0) this.parentElement.children.splice(index, 1)
    this.parentElement = null
  }

  addEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  private descendants(): FakeElement[] {
    const out: FakeElement[] = []
    const walk = (node: FakeElement): void => {
      for (const child of node.children) {
        out.push(child)
        walk(child)
      }
    }
    walk(this)
    return out
  }

  querySelector(selector: string): FakeElement | null {
    if (selector.startsWith(':scope')) {
      return this.infoText !== null ? ({ textContent: this.infoText } as unknown as FakeElement) : null
    }
    if (selector === 'pre') {
      return this.preText !== null ? ({ textContent: this.preText } as unknown as FakeElement) : null
    }
    if (selector.startsWith('.')) {
      const name = selector.slice(1)
      return this.descendants().find((child) => child.classList.contains(name)) ?? null
    }
    return null
  }
}

export class FakeDocument {
  readonly all = new Set<FakeElement>()
  readonly body = new FakeElement(this, 'body', true)

  createElement(tagName: string): FakeElement {
    return new FakeElement(this, tagName)
  }

  private connected(): FakeElement[] {
    return Array.from(this.all).filter((element) => element.isConnected)
  }

  private matchClass(element: FakeElement, selector: string): boolean {
    if (selector === '.md-code-block') return element.classList.contains('md-code-block')
    if (selector === '.vx-mmd-wrap') return element.classList.contains('vx-mmd-wrap')
    if (selector === '[data-vx-mmd-fail]') return element.dataset.vxMmdFail !== undefined
    return false
  }

  querySelectorAll(selector: string): FakeElement[] {
    return this.connected().filter((element) => this.matchClass(element, selector))
  }

  querySelector(selector: string): FakeElement | null {
    const tagged = /^\.(md-code-block|vx-mmd-wrap)\[data-vx-mmd-target="([^"]+)"\]$/.exec(selector)
    if (tagged !== null) {
      const [, className, target] = tagged
      return this.connected().find((element) => element.classList.contains(className) && element.dataset.vxMmdTarget === target) ?? null
    }
    if (selector === '.md-code-block' || selector === '.vx-mmd-wrap') {
      return this.connected().find((element) => this.matchClass(element, selector)) ?? null
    }
    return null
  }
}

export function installFakeDocument(): { doc: FakeDocument; restore: () => void } {
  const doc = new FakeDocument()
  const previous = (globalThis as { document?: Document }).document
  ;(globalThis as { document?: unknown }).document = doc
  return {
    doc,
    restore: () => {
      if (previous === undefined) delete (globalThis as { document?: Document }).document
      else (globalThis as { document?: Document }).document = previous
    },
  }
}

export function addCodeBlock(doc: FakeDocument, code: string, info: string | null = 'mermaid'): FakeElement {
  const block = doc.createElement('div')
  block.className = 'md-code-block'
  block.infoText = info
  block.preText = code
  doc.body.appendChild(block)
  return block
}
