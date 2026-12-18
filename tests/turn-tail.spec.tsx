// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TimelineItem } from '../src/protocol.ts'
import { InputBridgeView, type DraftInserter } from '../src/client/features/input-bridge.tsx'
import { TurnTailEntryView } from '../src/client/features/turn-tail-entry.tsx'
import {
  extractLatex,
  extractMathml,
  extractMermaid,
  mergeDraftText,
  turnTailChips,
} from '../src/client/ui/turn-tail-model.ts'

function item(extra: Partial<TimelineItem> = {}): TimelineItem {
  return {
    seq: 12,
    time: 1000,
    turn: 1,
    text: '内容',
    imageCount: 0,
    hasLatex: false,
    hasMathml: false,
    hasMermaid: false,
    ...extra,
  }
}

interface View {
  container: HTMLDivElement
  root: Root
  rerender: (next: React.ReactElement) => void
}

function mount(element: React.ReactElement): View {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  return {
    container,
    root,
    rerender: (next: React.ReactElement) => { act(() => { root.render(next) }) },
  }
}

let roots: Root[] = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const root of roots) act(() => { root.unmount() })
  roots = []
  document.body.innerHTML = ''
})

function track(view: View): View {
  roots.push(view.root)
  return view
}

describe('turn-tail extraction model', () => {
  it('extracts LaTeX delimiter pairs and trims each formula', () => {
    expect(extractLatex('前 \\( b \\) 和 \\[ c \\] 及 $d$ 结束')).toEqual(['b', 'c', 'd'])
    expect(extractLatex('没有公式')).toEqual([])
    expect(extractLatex('\\[ 未闭合 $x$')).toEqual(['x'])
    // Display math is also seen by the inline pass (existing behaviour).
    expect(extractLatex('前 $$ a^2 $$ 后')).toEqual(['a^2', 'a^2'])
  })

  it('extracts MathML blocks case-insensitively and keeps the source text', () => {
    expect(extractMathml('a <MATH><mi>x</mi></math> b <math>y</math>'))
      .toEqual(['<MATH><mi>x</mi></math>', '<math>y</math>'])
    expect(extractMathml('<math>未闭合')).toEqual([])
  })

  it('extracts fenced Mermaid blocks case-insensitively and trims them', () => {
    const text = '```Mermaid\n graph TD\nA-->B \n```\n中间\n```mermaid\nsequenceDiagram\n```'
    expect(extractMermaid(text)).toEqual(['graph TD\nA-->B', 'sequenceDiagram'])
    expect(extractMermaid('```js\nconst a = 1\n```')).toEqual([])
  })

  it('selects chips from the item flags and feature switches', () => {
    const rich = item({ hasLatex: true, hasMathml: true, hasMermaid: true })
    expect(turnTailChips(rich, true, true)).toEqual([
      { key: 'lx', title: '复制 LaTeX 公式', label: 'LaTeX', icon: 'copy', action: 'copy-latex' },
      { key: 'mm', title: '复制 MathML（可粘贴到 Word）', label: 'MathML', icon: 'copy', action: 'copy-mathml' },
      { key: 'md', title: '渲染 Mermaid 图表', label: 'Mermaid', icon: 'gitBranch', action: 'open-mermaid' },
    ])
    expect(turnTailChips(rich, false, true).map((chip) => chip.key)).toEqual(['md'])
    expect(turnTailChips(rich, true, false).map((chip) => chip.key)).toEqual(['lx', 'mm'])
    expect(turnTailChips(item({ hasLatex: true, hasMermaid: true }), false, false)).toEqual([])
    expect(turnTailChips(null, true, true)).toEqual([])
  })

  it('merges drafts by replacing or appending after a blank line', () => {
    expect(mergeDraftText('', '新内容', false)).toBe('新内容')
    expect(mergeDraftText('旧内容', '新内容', false)).toBe('旧内容\n\n新内容')
    expect(mergeDraftText('旧内容', '新内容', true)).toBe('新内容')
  })
})

describe('TurnTailEntryView', () => {
  it('renders an empty anchor with no actions when there is no item', () => {
    const view = track(mount(React.createElement(TurnTailEntryView, {
      seq: 5,
      item: null,
      formula: true,
      mermaid: true,
      onCopyLatex: vi.fn(),
      onCopyMathml: vi.fn(),
      onOpenMermaid: vi.fn(),
      onAnchor: vi.fn(),
      onAnchorGone: vi.fn(),
    })))
    const anchor = view.container.querySelector<HTMLElement>('.vx-anchor')
    expect(anchor?.getAttribute('data-vx-seq')).toBe('5')
    expect(view.container.querySelector('.vx-turn-actions')).toBeNull()
    expect(view.container.querySelectorAll('button.vx-chip')).toHaveLength(0)
  })

  it('renders chips in order and wires each click to its action', () => {
    const rich = item({ hasLatex: true, hasMathml: true, hasMermaid: true })
    const onCopyLatex = vi.fn()
    const onCopyMathml = vi.fn()
    const onOpenMermaid = vi.fn()
    const view = track(mount(React.createElement(TurnTailEntryView, {
      seq: 12,
      item: rich,
      formula: true,
      mermaid: true,
      onCopyLatex,
      onCopyMathml,
      onOpenMermaid,
      onAnchor: vi.fn(),
      onAnchorGone: vi.fn(),
    })))
    const buttons = Array.from(view.container.querySelectorAll<HTMLButtonElement>('.vx-chip'))
    expect(buttons.map((button) => button.title)).toEqual(['复制 LaTeX 公式', '复制 MathML（可粘贴到 Word）', '渲染 Mermaid 图表'])
    expect(buttons.map((button) => button.textContent)).toEqual([' LaTeX', ' MathML', ' Mermaid'])
    act(() => { buttons[0].click() })
    expect(onCopyLatex).toHaveBeenCalledWith(rich)
    act(() => { buttons[1].click() })
    expect(onCopyMathml).toHaveBeenCalledWith(rich)
    act(() => { buttons[2].click() })
    expect(onOpenMermaid).toHaveBeenCalledWith(rich)
    expect(onCopyLatex).toHaveBeenCalledTimes(1)
    expect(onCopyMathml).toHaveBeenCalledTimes(1)
    expect(onOpenMermaid).toHaveBeenCalledTimes(1)
  })

  it('hides chips whose feature switch is off', () => {
    const rich = item({ hasLatex: true, hasMathml: true, hasMermaid: true })
    const view = track(mount(React.createElement(TurnTailEntryView, {
      seq: 12,
      item: rich,
      formula: false,
      mermaid: true,
      onCopyLatex: vi.fn(),
      onCopyMathml: vi.fn(),
      onOpenMermaid: vi.fn(),
      onAnchor: vi.fn(),
      onAnchorGone: vi.fn(),
    })))
    expect(Array.from(view.container.querySelectorAll('.vx-chip')).map((node) => node.textContent)).toEqual([' Mermaid'])
    view.rerender(React.createElement(TurnTailEntryView, {
      seq: 12,
      item: rich,
      formula: true,
      mermaid: false,
      onCopyLatex: vi.fn(),
      onCopyMathml: vi.fn(),
      onOpenMermaid: vi.fn(),
      onAnchor: vi.fn(),
      onAnchorGone: vi.fn(),
    }))
    expect(Array.from(view.container.querySelectorAll('.vx-chip')).map((node) => node.textContent)).toEqual([' LaTeX', ' MathML'])
  })

  it('reports anchor registration and cleanup only for a numeric seq', () => {
    const onAnchor = vi.fn()
    const onAnchorGone = vi.fn()
    const view = track(mount(React.createElement(TurnTailEntryView, {
      seq: 7,
      item: null,
      formula: true,
      mermaid: true,
      onCopyLatex: vi.fn(),
      onCopyMathml: vi.fn(),
      onOpenMermaid: vi.fn(),
      onAnchor,
      onAnchorGone,
    })))
    const anchor = view.container.querySelector<HTMLSpanElement>('.vx-anchor')!
    expect(onAnchor).toHaveBeenCalledWith(7, anchor)
    act(() => { view.root.unmount() })
    roots = roots.filter((root) => root !== view.root)
    expect(onAnchorGone).toHaveBeenCalledWith(7, anchor)

    const nullAnchor = vi.fn()
    const nullGone = vi.fn()
    const second = track(mount(React.createElement(TurnTailEntryView, {
      seq: null,
      item: null,
      formula: true,
      mermaid: true,
      onCopyLatex: vi.fn(),
      onCopyMathml: vi.fn(),
      onOpenMermaid: vi.fn(),
      onAnchor: nullAnchor,
      onAnchorGone: nullGone,
    })))
    expect(second.container.querySelector('.vx-anchor')?.getAttribute('data-vx-seq')).toBe('')
    expect(nullAnchor).not.toHaveBeenCalled()
    act(() => { second.root.unmount() })
    roots = roots.filter((root) => root !== second.root)
    expect(nullGone).not.toHaveBeenCalled()
  })
})

describe('InputBridgeView', () => {
  it('binds an inserter that appends or replaces the host draft', () => {
    const onBind = vi.fn()
    const setDraft = vi.fn()
    const view = track(mount(React.createElement(InputBridgeView, {
      input: { draft: '旧内容' },
      inputActions: { setDraft },
      onBind,
    })))
    expect(onBind).toHaveBeenCalledTimes(1)
    const insert = onBind.mock.calls[0][0] as DraftInserter
    expect(insert('追加', false)).toBe(true)
    expect(setDraft).toHaveBeenLastCalledWith('旧内容\n\n追加')
    expect(insert('替换', true)).toBe(true)
    expect(setDraft).toHaveBeenLastCalledWith('替换')

    view.rerender(React.createElement(InputBridgeView, {
      input: { draft: '更新后' },
      inputActions: { setDraft },
      onBind,
    }))
    expect(insert('追加', false)).toBe(true)
    expect(setDraft).toHaveBeenLastCalledWith('更新后\n\n追加')
    expect(onBind).toHaveBeenCalledTimes(1)

    act(() => { view.root.unmount() })
    roots = roots.filter((root) => root !== view.root)
    expect(onBind).toHaveBeenLastCalledWith(null)
  })

  it('handles a missing draft and reports a failing setDraft', () => {
    const onBind = vi.fn()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const view = track(mount(React.createElement(InputBridgeView, {
        input: {},
        inputActions: { setDraft: () => { throw new Error('boom') } },
        onBind,
      })))
      const insert = onBind.mock.calls[0][0] as DraftInserter
      expect(insert('内容', false)).toBe(false)
      expect(errorSpy).toHaveBeenCalledWith('[custom-plugin] insertDraft', expect.any(Error))
      view.rerender(React.createElement(InputBridgeView, {
        input: {},
        inputActions: {} as never,
        onBind,
      }))
      expect(insert('内容', false)).toBe(false)
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('passes an empty draft through unchanged', () => {
    const onBind = vi.fn()
    const setDraft = vi.fn()
    track(mount(React.createElement(InputBridgeView, {
      input: { draft: '' },
      inputActions: { setDraft },
      onBind,
    })))
    const insert = onBind.mock.calls[0][0] as DraftInserter
    expect(insert('首条', false)).toBe(true)
    expect(setDraft).toHaveBeenCalledWith('首条')
  })
})
