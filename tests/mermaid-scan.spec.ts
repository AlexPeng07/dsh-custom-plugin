import { afterEach, describe, expect, it } from 'vitest'
import { createMermaidScanner } from '../src/client/mermaid-scan.ts'
import { FakeDocument, addCodeBlock, installFakeDocument, type FakeElement } from './mermaid-fake-dom.ts'

let restoreDocument: (() => void) | null = null
afterEach(() => {
  restoreDocument?.()
  restoreDocument = null
})

function setup(): { doc: FakeDocument; block: FakeElement } {
  const installed = installFakeDocument()
  restoreDocument = installed.restore
  const block = addCodeBlock(installed.doc, 'graph TD\nA-->B')
  return { doc: installed.doc, block }
}

const result = { ok: true, svg: '<svg>ok</svg>' } as const

describe('mermaid scanner wrapper mapping', () => {
  it('restores and re-renders when a node is inserted between wrapper and code block', async () => {
    const { doc, block } = setup()
    const scanner = createMermaidScanner({
      ensureMermaid: async () => true,
      renderMermaid: async () => result,
    })
    await scanner.scan(false)
    const firstWrap = doc.querySelector('.vx-mmd-wrap')!
    expect(firstWrap.nextElementSibling).toBe(block)
    expect(block.style.display).toBe('none')

    const divider = doc.createElement('div')
    doc.body.insertBefore(divider, block)
    await scanner.scan(false)

    const wraps = doc.querySelectorAll('.vx-mmd-wrap')
    expect(wraps).toHaveLength(1)
    expect(wraps[0].nextElementSibling).toBe(block)
    expect(wraps[0].previousElementSibling).toBe(divider)
    expect(block.style.display).toBe('none')

    // Restore must find the block through the wrapper dataset even after the
    // pair is separated by another inserted node.
    const separator = doc.createElement('div')
    doc.body.insertBefore(separator, block)
    scanner.restore()
    expect(block.style.display).toBe('')
    expect(block.dataset.vxMmd).toBeUndefined()
    expect(block.dataset.vxMmdTarget).toBeUndefined()
    expect(doc.querySelectorAll('.vx-mmd-wrap')).toHaveLength(0)
  })

  it('does not insert a wrapper when restore happens while a render is in flight', async () => {
    const { doc, block } = setup()
    let release!: (r: { ok: true; svg: string }) => void
    let started!: () => void
    const renderStarted = new Promise<void>((resolve) => { started = resolve })
    const renderPromise = new Promise<{ ok: true; svg: string }>((resolve) => { release = resolve })
    const scanner = createMermaidScanner({
      ensureMermaid: async () => true,
      renderMermaid: () => {
        started()
        return renderPromise
      },
    })
    const scanPromise = scanner.scan(false)
    await renderStarted
    scanner.restore()
    release(result)
    await scanPromise
    expect(doc.querySelectorAll('.vx-mmd-wrap')).toHaveLength(0)
    expect(block.style.display).toBe('')
    expect(block.dataset.vxMmd).toBeUndefined()
    expect(block.dataset.vxMmdTarget).toBeUndefined()
  })
})
