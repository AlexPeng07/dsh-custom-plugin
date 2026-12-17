/**
 * Anti auto-scroll: force `scroll-behavior: auto` on every vertical scroll
 * container in the document, including containers mounted later.
 *
 * The initial pass tags existing containers and a MutationObserver handles
 * newly mounted subtrees; turning the switch off restores every tagged node
 * and disconnects the observer.
 * @module @alexpeng/dsh-custom-plugin/client/anti-scroll
 */

const TAGGED = '[data-vx-anti]'

function isElement(node: Node): node is Element {
  return node.nodeType === 1
}

function restore(el: Element): void {
  if (!el.hasAttribute('data-vx-anti')) return
  const original = el.getAttribute('data-vx-anti')
  ;(el as HTMLElement).style.scrollBehavior = original === 'smooth' ? 'smooth' : ''
  el.removeAttribute('data-vx-anti')
}

function syncTree(root: Element, win: Window | null): void {
  const visit = (el: Element): void => {
    try {
      const cs = win !== null && win.getComputedStyle !== undefined ? win.getComputedStyle(el) : null
      if (cs === null) return
      if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') {
        if (!el.hasAttribute('data-vx-anti')) {
          el.setAttribute('data-vx-anti', (el as HTMLElement).style.scrollBehavior ?? '')
        }
        ;(el as HTMLElement).style.scrollBehavior = 'auto'
      }
    } catch { /* individual element failure is harmless */ }
  }
  visit(root)
  for (const el of Array.from(root.querySelectorAll('*'))) visit(el)
}

const observers = new WeakMap<Document, MutationObserver>()

/** Turn anti auto-scroll on or off for one document. Re-entrant calls with the
 *  same state are cheap: an already-running observer is reused. */
export function syncAntiScroll(doc: Document | null | undefined, win: Window | null | undefined, on: boolean): void {
  if (doc === null || doc === undefined) return
  const view = win ?? doc.defaultView ?? null
  const existing = observers.get(doc)
  if (!on) {
    if (existing !== undefined) {
      existing.disconnect()
      observers.delete(doc)
    }
    for (const el of Array.from(doc.querySelectorAll(TAGGED))) restore(el)
    return
  }
  const root = doc.documentElement ?? doc.body
  if (root === null || root === undefined) return
  syncTree(root, view)
  if (existing !== undefined) return
  const Observer = (view as unknown as { MutationObserver?: typeof MutationObserver } | null)?.MutationObserver
    ?? (typeof MutationObserver !== 'undefined' ? MutationObserver : undefined)
  if (typeof Observer !== 'function') return
  const observer = new Observer((records: MutationRecord[]) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (!isElement(node)) continue
        syncTree(node, view)
      }
    }
  })
  observer.observe(root, { childList: true, subtree: true })
  observers.set(doc, observer)
}
