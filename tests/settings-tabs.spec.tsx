// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackupImportPreview } from '../src/protocol.ts'
import { AboutTabView } from '../src/client/features/about-tab.tsx'
import { BackupControlsView } from '../src/client/features/backup-controls.tsx'
import { ExportTabView } from '../src/client/features/export-tab.tsx'
import { MermaidTabView } from '../src/client/features/mermaid-tab.tsx'
import { nextSearchActive, SearchTabView, toggleSearchKind, type SearchTabRow } from '../src/client/features/search-tab.tsx'
import { ToolsTabView } from '../src/client/features/tools-tab.tsx'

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

function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function buttonByText(root: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((item) => (item.textContent ?? '').trim().includes(text))
  if (button === undefined) throw new Error(`button not found: ${text}`)
  return button
}

function radioByText(root: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find((item) => (item.textContent ?? '').trim().includes(text))
  if (button === undefined) throw new Error(`radio not found: ${text}`)
  return button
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

function track(view: View): View {
  roots.push(view.root)
  return view
}

describe('search tab model', () => {
  it('toggles at least one search kind and keeps the rest', () => {
    expect(toggleSearchKind(['user', 'assistant', 'tool'], 'user')).toEqual(['assistant', 'tool'])
    expect(toggleSearchKind(['user'], 'user')).toEqual(['user'])
    expect(toggleSearchKind(['user', 'assistant'], 'tool')).toEqual(['user', 'assistant', 'tool'])
  })

  it('moves the active row within bounds', () => {
    expect(nextSearchActive('ArrowDown', 0, 3)).toBe(1)
    expect(nextSearchActive('ArrowDown', 2, 3)).toBe(2)
    expect(nextSearchActive('ArrowUp', 2, 3)).toBe(1)
    expect(nextSearchActive('ArrowUp', 0, 3)).toBe(0)
    expect(nextSearchActive('Enter', 1, 3)).toBe(1)
    expect(nextSearchActive('ArrowDown', 1, 0)).toBe(1)
  })
})

describe('SearchTabView', () => {
  const rows: SearchTabRow[] = [
    { key: 'a', sessionId: 's1', snippet: 'hello abc world', kind: 'assistant', time: 1_700_000_000_000, anchorSeq: 3, seq: 2 },
    { key: 'b', sessionId: 's2', snippet: 'abc again', kind: 'user', seq: 4 },
  ]

  it('renders results, highlight, filters and wires row/navigation callbacks', () => {
    const props = {
      scope: 'current' as const,
      query: 'abc',
      kinds: ['user', 'assistant', 'tool'] as Array<'user' | 'assistant' | 'tool'>,
      rows,
      status: 'done' as const,
      error: '',
      hasMore: true,
      scanned: true,
      active: 0,
      onScopeChange: vi.fn(),
      onQueryChange: vi.fn(),
      onToggleKind: vi.fn(),
      onKeyDown: vi.fn(),
      onActiveChange: vi.fn(),
      onOpenRow: vi.fn(),
    }
    const view = track(mount(React.createElement(SearchTabView, props)))
    expect(view.container.textContent).toContain('本部署未开启事件全文索引')
    expect(view.container.textContent).toContain('结果超过 100 条，请缩小搜索范围。')
    const input = view.container.querySelector<HTMLInputElement>('input[role="combobox"]')!
    expect(input.placeholder).toBe('搜索当前会话…')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-activedescendant')).toBe('vx-search-row-0')
    const options = view.container.querySelectorAll<HTMLButtonElement>('[role="option"]')
    expect(options).toHaveLength(2)
    expect(options[0].id).toBe('vx-search-row-0')
    expect(options[0].className).toContain('on')
    expect(options[0].getAttribute('aria-selected')).toBe('true')
    expect(options[0].querySelector('mark')?.textContent).toBe('abc')
    expect(options[0].querySelector('.vx-badge')?.textContent).toBe('助手')
    expect(options[1].querySelector('.vx-badge')?.textContent).toBe('用户')

    act(() => { typeInto(input, 'xyz') })
    expect(props.onQueryChange).toHaveBeenCalledWith('xyz')
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
    expect(props.onKeyDown).toHaveBeenCalledTimes(1)
    act(() => { radioByText(view.container, '全部会话').click() })
    expect(props.onScopeChange).toHaveBeenCalledWith('all')
    act(() => { buttonByText(view.container, '助手').click() })
    expect(props.onToggleKind).toHaveBeenCalledWith('assistant')
    act(() => { options[1].dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect(props.onActiveChange).toHaveBeenCalledWith(1)
    act(() => { options[1].click() })
    expect(props.onOpenRow).toHaveBeenCalledWith(rows[1])
  })

  it('renders loading, error and empty states for both scopes', () => {
    const base = {
      scope: 'all' as const,
      query: 'abc',
      kinds: ['user'] as Array<'user' | 'assistant' | 'tool'>,
      rows: [] as SearchTabRow[],
      status: 'loading' as const,
      error: '',
      hasMore: false,
      scanned: false,
      active: 0,
      onScopeChange: vi.fn(),
      onQueryChange: vi.fn(),
      onToggleKind: vi.fn(),
      onKeyDown: vi.fn(),
      onActiveChange: vi.fn(),
      onOpenRow: vi.fn(),
    }
    const view = track(mount(React.createElement(SearchTabView, base)))
    expect(view.container.querySelector<HTMLInputElement>('input[role="combobox"]')!.placeholder).toBe('搜索全部会话…')
    expect(view.container.textContent).toContain('搜索中…')
    expect(view.container.querySelectorAll('.vx-row.wrap button')).toHaveLength(0)

    view.rerender(React.createElement(SearchTabView, { ...base, status: 'error', error: '搜索不可用' }))
    expect(view.container.querySelector('.vx-error')?.textContent).toBe('搜索不可用')

    view.rerender(React.createElement(SearchTabView, { ...base, status: 'done' }))
    expect(view.container.querySelector('.vx-empty-title')?.textContent).toBe('没有匹配结果')
    expect(view.container.textContent).toContain('换个关键词，或切回当前会话。')

    view.rerender(React.createElement(SearchTabView, { ...base, scope: 'current', status: 'done' }))
    expect(view.container.textContent).toContain('换个关键词或放宽角色筛选。')
  })
})

describe('ExportTabView', () => {
  const base = {
    sessionId: 's1' as string | null,
    format: 'markdown' as const,
    phase: 'idle' as const,
    result: null as { fileName: string; bytes: number } | null,
    error: '',
    onFormatChange: vi.fn(),
    onStart: vi.fn(),
    onCancel: vi.fn(),
  }

  it('selects a format and starts/cancels export', () => {
    const props = { ...base }
    const view = track(mount(React.createElement(ExportTabView, props)))
    const cards = Array.from(view.container.querySelectorAll<HTMLButtonElement>('.vx-format-card'))
    expect(cards.map((card) => card.querySelector('.vx-format-title')?.textContent)).toEqual(['Markdown', 'JSON', 'HTML'])
    expect(cards[0].getAttribute('aria-checked')).toBe('true')
    act(() => { cards[1].click() })
    expect(props.onFormatChange).toHaveBeenCalledWith('json')
    act(() => { buttonByText(view.container, '开始导出').click() })
    expect(props.onStart).toHaveBeenCalledTimes(1)

    view.rerender(React.createElement(ExportTabView, { ...props, format: 'json', phase: 'running' }))
    expect(view.container.querySelector('.vx-export-progress')?.textContent).toContain('读取会话')
    expect(buttonByText(view.container, '开始导出').disabled).toBe(true)
    act(() => { buttonByText(view.container, '取消').click() })
    expect(props.onCancel).toHaveBeenCalledTimes(1)

    view.rerender(React.createElement(ExportTabView, { ...props, format: 'json', phase: 'done', result: { fileName: 'chat.json', bytes: 1234 } }))
    expect(buttonByText(view.container, '再次导出')).not.toBeNull()
    expect(view.container.textContent).toContain('chat.json')
    expect(view.container.textContent).toContain('1,234 字节 · 已开始下载')

    view.rerender(React.createElement(ExportTabView, { ...props, phase: 'error', error: '导出失败，请重试' }))
    expect(view.container.querySelector('.vx-error')?.textContent).toBe('导出失败，请重试')
  })

  it('disables export when no session is open', () => {
    const view = track(mount(React.createElement(ExportTabView, { ...base, sessionId: null })))
    expect(buttonByText(view.container, '开始导出').disabled).toBe(true)
    expect(view.container.textContent).toContain('当前没有打开的会话')
  })
})

describe('BackupControlsView', () => {
  const preview: BackupImportPreview = {
    folders: 2,
    prompts: 3,
    starredSessions: 4,
    usageDays: 5,
    conflicts: { folders: 1, prompts: 2, usageDays: 0 },
  }
  const base = {
    open: false,
    preview: null as BackupImportPreview | null,
    fileName: undefined as string | undefined,
    mode: 'merge' as const,
    importing: false,
    onModeChange: vi.fn(),
    onExport: vi.fn(),
    onPickFile: vi.fn(),
    onConfirmImport: vi.fn(),
    onCancelPreview: vi.fn(),
    onClosePreview: vi.fn(),
  }

  it('exports and forwards the picked backup file', () => {
    const props = { ...base }
    const view = track(mount(React.createElement(BackupControlsView, props)))
    expect(view.container.querySelector('.vx-dialog')).toBeNull()
    act(() => { buttonByText(view.container, '导出 JSON 备份').click() })
    expect(props.onExport).toHaveBeenCalledTimes(1)
    const input = view.container.querySelector<HTMLInputElement>('input[type="file"]')!
    const file = new File(['{}'], 'backup.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    act(() => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(props.onPickFile).toHaveBeenCalledWith(file)
  })

  it('summarizes the import preview and wires mode/confirm/cancel actions', () => {
    const props = { ...base, open: true, preview, fileName: 'backup.json' }
    const view = track(mount(React.createElement(BackupControlsView, props)))
    expect(view.container.querySelector('.vx-dialog-title')?.textContent).toBe('导入备份')
    expect(view.container.textContent).toContain('backup.json')
    expect(Array.from(view.container.querySelectorAll('.vx-count-value')).map((node) => node.textContent)).toEqual(['2', '3', '4', '5'])
    expect(view.container.textContent).toContain('冲突：文件夹 1、提示词 2、用量 0。')
    act(() => { radioByText(view.container, '覆盖导入').click() })
    expect(props.onModeChange).toHaveBeenCalledWith('replace')
    const footerConfirm = Array.from(view.container.querySelectorAll<HTMLButtonElement>('.vx-dialog-footer button')).find((item) => (item.textContent ?? '').includes('合并导入'))!
    act(() => { footerConfirm.click() })
    expect(props.onConfirmImport).toHaveBeenCalledTimes(1)
    act(() => { buttonByText(view.container, '取消').click() })
    expect(props.onCancelPreview).toHaveBeenCalledTimes(1)

    view.rerender(React.createElement(BackupControlsView, { ...props, mode: 'replace', importing: true }))
    expect(buttonByText(view.container, '取消').disabled).toBe(true)
    const confirm = buttonByText(view.container, '导入中…')
    expect(confirm.disabled).toBe(true)
  })
})

describe('MermaidTabView', () => {
  const base = {
    enabled: true,
    engine: 'idle' as const,
    onToggle: vi.fn(),
    onSave: vi.fn(),
    onLoad: vi.fn(),
  }

  it('toggles rendering, saves and preloads with every engine status', () => {
    const props = { ...base }
    const view = track(mount(React.createElement(MermaidTabView, props)))
    const input = view.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(input.checked).toBe(true)
    expect(buttonByText(view.container, '预加载渲染引擎')).not.toBeNull()
    act(() => { input.click() })
    expect(props.onToggle).toHaveBeenCalledWith(false)
    expect(props.onSave).toHaveBeenCalledTimes(1)
    act(() => { buttonByText(view.container, '预加载渲染引擎').click() })
    expect(props.onLoad).toHaveBeenCalledTimes(1)

    view.rerender(React.createElement(MermaidTabView, { ...props, engine: 'loading' }))
    expect(buttonByText(view.container, '加载中…')).not.toBeNull()
    view.rerender(React.createElement(MermaidTabView, { ...props, engine: 'ready' }))
    expect(buttonByText(view.container, '引擎已就绪')).not.toBeNull()
    view.rerender(React.createElement(MermaidTabView, { ...props, engine: 'failed' }))
    expect(view.container.textContent).toContain('加载失败（本地依赖缺失且网络不可达）')
  })
})

describe('ToolsTabView', () => {
  it('renders toggles and opens command/batch surfaces', () => {
    const props = {
      antiScroll: false,
      formula: true,
      onToggle: vi.fn(),
      onSave: vi.fn(),
      onOpenCommand: vi.fn(),
      onOpenBatch: vi.fn(),
    }
    const view = track(mount(React.createElement(ToolsTabView, props)))
    expect(view.container.querySelector('.vx-section-title')?.textContent).toBe('效率工具')
    expect(view.container.textContent).toContain('拦截发送后强制滚动到底部')
    expect(view.container.textContent).toContain('消息下方显示 LaTeX/MathML 复制按钮')
    const inputs = view.container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    expect(Array.from(inputs).map((input) => input.checked)).toEqual([false, true])
    act(() => { inputs[0].click() })
    expect(props.onToggle).toHaveBeenCalledWith('antiScroll', true)
    expect(props.onSave).toHaveBeenCalledTimes(1)
    act(() => { inputs[1].click() })
    expect(props.onToggle).toHaveBeenCalledWith('formula', false)
    act(() => { buttonByText(view.container, '打开快捷面板').click() })
    expect(props.onOpenCommand).toHaveBeenCalledTimes(1)
    act(() => { buttonByText(view.container, '批量归档会话').click() })
    expect(props.onOpenBatch).toHaveBeenCalledTimes(1)
  })
})

describe('AboutTabView', () => {
  it('shows loading, unavailable and loaded debug rows with copy/refresh', () => {
    const props = {
      info: null as Record<string, unknown> | null,
      onRefresh: vi.fn(),
      onCopy: vi.fn(),
    }
    const view = track(mount(React.createElement(AboutTabView, props)))
    expect(view.container.textContent).toContain('读取信息…')

    view.rerender(React.createElement(AboutTabView, { ...props, info: { ok: false } }))
    expect(view.container.querySelector('.vx-error')?.textContent).toBe('调试信息不可用')

    view.rerender(React.createElement(AboutTabView, {
      ...props,
      info: { ok: true, statePath: '/tmp/state.json', mermaidBytes: 3456, diagReports: ['a', 'b'] },
    }))
    expect(view.container.textContent).toContain('/tmp/state.json')
    expect(view.container.textContent).toContain('3456 字节')
    expect(view.container.textContent).toContain('2 条')
    act(() => { view.container.querySelector<HTMLButtonElement>('button[aria-label="复制状态文件"]')!.click() })
    expect(props.onCopy).toHaveBeenCalledWith('/tmp/state.json')
    act(() => { buttonByText(view.container, '刷新信息').click() })
    expect(props.onRefresh).toHaveBeenCalledTimes(1)
  })
})
