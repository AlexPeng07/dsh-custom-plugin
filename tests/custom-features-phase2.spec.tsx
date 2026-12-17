// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { FolderNode as FolderNodeData, PromptItem } from '../src/protocol.ts'
import { AskModal } from '../src/client/features/ask-modal.tsx'
import { ConfirmModal } from '../src/client/features/confirm-modal.tsx'
import { FoldersTab } from '../src/client/features/folders-tab.tsx'
import type { FoldersApi, FoldersPatch } from '../src/client/features/folder-node.tsx'
import { MermaidModal } from '../src/client/features/mermaid-modal.tsx'
import { TemplateModal } from '../src/client/features/template-modal.tsx'
import type { SessionListLike, WorkspaceListLike } from '../src/client/features/session-hooks.ts'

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
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((item) => (item.textContent ?? '').includes(text))
  if (button === undefined) throw new Error(`button not found: ${text}`)
  return button
}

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

function folder(id: string, name: string, extra: Partial<FolderNodeData> = {}): FolderNodeData {
  return { id, name, children: [], sessionIds: [], workspaceIds: [], prompts: [], ...extra }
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

interface FoldersHarnessProps {
  initial: FolderNodeData[]
  sessionId?: string | null
  save?: () => void
  onUpdate?: (patch: FoldersPatch) => void
  openSessionItem?: (id: string) => void
  openWorkspaceItem?: (id: string) => void
  askText?: (title: string, value: string, cb: (text: string) => void, allowEmpty?: boolean) => void
  askConfirm?: (message: string, cb: (ok: boolean) => void) => void
}

function FoldersHarness(props: FoldersHarnessProps): React.ReactElement {
  const [folders, setFolders] = React.useState(props.initial)
  const [dragFolder, setDragFolder] = React.useState<string | null>(null)
  const [dropHint, setDropHint] = React.useState<{ id: string; zone: string } | null>(null)
  const [folderAdd, setFolderAdd] = React.useState<string | null>(null)
  const [folderWsPick, setFolderWsPick] = React.useState<string | null>(null)
  const latest = React.useRef(folders)
  latest.current = folders
  const api: FoldersApi = {
    folders,
    getFolders: () => latest.current,
    sessionId: props.sessionId ?? null,
    dragFolder,
    dropHint,
    folderAdd,
    folderWsPick,
    save: props.save ?? (() => {}),
    askText: props.askText ?? (() => {}),
    askConfirm: props.askConfirm ?? (() => {}),
    update: (patch) => {
      props.onUpdate?.(patch)
      if (patch.folders !== undefined) setFolders(patch.folders)
      if ('dragFolder' in patch) setDragFolder(patch.dragFolder ?? null)
      if ('dropHint' in patch) setDropHint(patch.dropHint ?? null)
      if ('folderAdd' in patch) setFolderAdd(patch.folderAdd ?? null)
      if ('folderWsPick' in patch) setFolderWsPick(patch.folderWsPick ?? null)
    },
    openSessionItem: props.openSessionItem ?? (() => {}),
    openWorkspaceItem: props.openWorkspaceItem ?? (() => {}),
  }
  return React.createElement(FoldersTab, { api, useSessions, useWorkspaces })
}

function folderHead(container: ParentNode, name: string): HTMLElement {
  const head = Array.from(container.querySelectorAll<HTMLElement>('.vx-folder-head')).find((item) => item.querySelector('.vx-folder-name')?.textContent === name)
  if (head === undefined) throw new Error(`folder head not found: ${name}`)
  return head
}

function stubRect(el: HTMLElement, height = 100): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ top: 0, left: 0, right: 100, bottom: height, width: 100, height, x: 0, y: 0, toJSON: () => ({}) }),
  })
}

function dragEvent(type: string, clientY = 0): MouseEvent {
  return new MouseEvent(type, { bubbles: true, cancelable: true, clientY })
}

describe('FoldersTab / FolderNode', () => {
  it('collapses and expands a folder subtree', () => {
    const initial = [folder('f1', '工作', { children: [folder('f2', '子项目')], sessionIds: ['s1'] })]
    const view = track(mount(React.createElement(FoldersHarness, { initial })))
    expect(view.container.querySelector('.vx-folder-body')).not.toBeNull()
    const toggle = view.container.querySelector<HTMLButtonElement>('.vx-folder-head button[title="折叠"]')!
    act(() => { toggle.click() })
    expect(view.container.querySelector('.vx-folder-body')).toBeNull()
    const expand = view.container.querySelector<HTMLButtonElement>('.vx-folder-head button[title="展开"]')!
    expect(expand).not.toBeNull()
    act(() => { expand.click() })
    expect(view.container.querySelector('.vx-folder-body')).not.toBeNull()
  })

  it('renames a folder via Enter and cancels via Escape', () => {
    const save = vi.fn()
    const onUpdate = vi.fn()
    const initial = [folder('f1', '工作'), folder('f2', '桌面')]
    const view = track(mount(React.createElement(FoldersHarness, { initial, save, onUpdate })))
    const head = folderHead(view.container, '工作')
    act(() => { head.querySelector<HTMLButtonElement>('button[aria-label="重命名文件夹"]')!.click() })
    const input = view.container.querySelector<HTMLInputElement>('.vx-rename-input')!
    expect(input.value).toBe('工作')
    act(() => { typeInto(input, '新工作') })
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(save).toHaveBeenCalledTimes(1)
    expect(onUpdate).toHaveBeenCalledWith({ folders: [expect.objectContaining({ id: 'f1', name: '新工作' }), expect.objectContaining({ id: 'f2', name: '桌面' })] })
    expect(view.container.textContent).toContain('新工作')

    const nextHead = folderHead(view.container, '新工作')
    act(() => { nextHead.querySelector<HTMLButtonElement>('button[aria-label="重命名文件夹"]')!.click() })
    const nextInput = view.container.querySelector<HTMLInputElement>('.vx-rename-input')!
    act(() => { typeInto(nextInput, '不要保存') })
    act(() => { nextInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    expect(save).toHaveBeenCalledTimes(1)
    expect(view.container.textContent).toContain('新工作')
    expect(view.container.textContent).not.toContain('不要保存')
  })

  it.each([
    ['before', 10, 'drop-before'],
    ['inside', 50, 'drop-inside'],
    ['after', 95, 'drop-after'],
  ])('shows the %s drop zone and moves the dragged folder there', (_zone, clientY, className) => {
    const save = vi.fn()
    const onUpdate = vi.fn()
    const initial = [folder('f1', '工作'), folder('f2', '桌面')]
    const view = track(mount(React.createElement(FoldersHarness, { initial, save, onUpdate })))

    act(() => { folderHead(view.container, '桌面').dispatchEvent(dragEvent('dragstart')) })
    const target = folderHead(view.container, '工作')
    stubRect(target)
    act(() => { target.dispatchEvent(dragEvent('dragover', clientY)) })
    expect(folderHead(view.container, '工作').className).toContain(className)
    act(() => { folderHead(view.container, '工作').dispatchEvent(dragEvent('drop', clientY)) })
    expect(save).toHaveBeenCalledTimes(1)
    const patch = onUpdate.mock.calls[onUpdate.mock.calls.length - 1][0] as FoldersPatch
    const folders = patch.folders ?? []
    if (className === 'drop-inside') {
      expect(folders.map((item) => item.name)).toEqual(['工作'])
      expect(folders[0].children.map((item) => item.name)).toEqual(['桌面'])
    } else if (className === 'drop-before') {
      expect(folders.map((item) => item.name)).toEqual(['桌面', '工作'])
    } else {
      expect(folders.map((item) => item.name)).toEqual(['工作', '桌面'])
    }
  })

  it('removes session and workspace references and opens referenced items', () => {
    const save = vi.fn()
    const onUpdate = vi.fn()
    const openSessionItem = vi.fn()
    const openWorkspaceItem = vi.fn()
    const initial = [folder('f1', '工作', { sessionIds: ['s1'], workspaceIds: ['w1'] })]
    const view = track(mount(React.createElement(FoldersHarness, { initial, save, onUpdate, openSessionItem, openWorkspaceItem })))
    expect(view.container.querySelectorAll('.vx-item-row')).toHaveLength(2)

    act(() => { buttonByText(view.container, '会话一').click() })
    expect(openSessionItem).toHaveBeenCalledWith('s1')
    act(() => { buttonByText(view.container, '工作区一').click() })
    expect(openWorkspaceItem).toHaveBeenCalledWith('w1')

    const workspaceRow = Array.from(view.container.querySelectorAll<HTMLElement>('.vx-item-row')).find((row) => row.textContent?.includes('工作区一'))!
    act(() => { workspaceRow.querySelector<HTMLButtonElement>('button[title="移出"]')!.click() })
    expect(save).toHaveBeenCalledTimes(1)
    expect((onUpdate.mock.calls[0][0] as FoldersPatch).folders?.[0].workspaceIds).toEqual([])
    expect((onUpdate.mock.calls[0][0] as FoldersPatch).folders?.[0].sessionIds).toEqual(['s1'])
    expect(view.container.querySelectorAll('.vx-item-row')).toHaveLength(1)

    const sessionRow = view.container.querySelector<HTMLElement>('.vx-item-row')!
    act(() => { sessionRow.querySelector<HTMLButtonElement>('button[title="移出"]')!.click() })
    expect(save).toHaveBeenCalledTimes(2)
    expect((onUpdate.mock.calls[1][0] as FoldersPatch).folders?.[0].sessionIds).toEqual([])
    expect(view.container.querySelectorAll('.vx-item-row')).toHaveLength(0)
  })

  it('creates folders through askText and deletes through askConfirm', () => {
    const save = vi.fn()
    const askText = vi.fn((_title: string, _value: string, cb: (text: string) => void) => cb('新文件夹'))
    const askConfirm = vi.fn((_message: string, cb: (ok: boolean) => void) => cb(true))
    const initial = [folder('f1', '工作')]
    const view = track(mount(React.createElement(FoldersHarness, { initial, save, askText, askConfirm })))
    act(() => { buttonByText(view.container, '新建文件夹').click() })
    expect(askText).toHaveBeenCalledWith('文件夹名称：', '', expect.any(Function))
    expect(save).toHaveBeenCalledTimes(1)
    expect(Array.from(view.container.querySelectorAll('.vx-folder-name')).map((node) => node.textContent)).toEqual(['工作', '新文件夹'])

    const target = folderHead(view.container, '工作')
    act(() => { target.querySelector<HTMLButtonElement>('button[aria-label="删除文件夹"]')!.click() })
    expect(askConfirm).toHaveBeenCalledWith('删除文件夹「工作」及其子文件夹？（会话与提示词不会被删除）', expect.any(Function))
    expect(save).toHaveBeenCalledTimes(2)
    expect(Array.from(view.container.querySelectorAll('.vx-folder-name')).map((node) => node.textContent)).toEqual(['新文件夹'])
  })

  it('filters the folder tree by subtree name and reference, including empty state', () => {
    const initial = [
      folder('f1', '工作', { children: [folder('f2', '子项目', { sessionIds: ['s1'] })] }),
      folder('f3', '桌面'),
    ]
    const view = track(mount(React.createElement(FoldersHarness, { initial })))
    const search = view.container.querySelector<HTMLInputElement>('.vx-toolbar input')!
    act(() => { typeInto(search, '子项目') })
    expect(Array.from(view.container.querySelectorAll('.vx-folder-name')).map((node) => node.textContent)).toEqual(['工作', '子项目'])
    act(() => { typeInto(search, 's1') })
    expect(Array.from(view.container.querySelectorAll('.vx-folder-name')).map((node) => node.textContent)).toEqual(['工作', '子项目'])
    act(() => { typeInto(search, '桌面') })
    expect(Array.from(view.container.querySelectorAll('.vx-folder-name')).map((node) => node.textContent)).toEqual(['桌面'])
    act(() => { typeInto(search, '不存在') })
    expect(view.container.querySelector('.vx-empty-title')?.textContent).toBe('没有匹配的文件夹')
  })
})

describe('AskModal', () => {
  const base = {
    ask: { title: '重命名', value: '旧值', cb: vi.fn() },
    onClose: vi.fn(),
    onSubmit: vi.fn(),
  }

  it('renders nothing while closed', () => {
    const view = track(mount(React.createElement(AskModal, { ...base, ask: null })))
    expect(view.container.querySelector('.vx-dialog')).toBeNull()
  })

  it('submits trimmed text, closes on empty submit and cancel', () => {
    const onClose = vi.fn()
    const onSubmit = vi.fn()
    const view = track(mount(React.createElement(AskModal, { ...base, ask: { title: '重命名', value: '旧值', cb: vi.fn() }, onClose, onSubmit })))
    const input = view.container.querySelector<HTMLInputElement>('.vx-dialog input')!
    expect(input.value).toBe('旧值')
    act(() => { typeInto(input, '  新值  ') })
    act(() => { buttonByText(view.container, '确定').click() })
    expect(onSubmit).toHaveBeenCalledWith('新值')

    act(() => { typeInto(input, '   ') })
    act(() => { buttonByText(view.container, '确定').click() })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledTimes(1)

    act(() => { buttonByText(view.container, '取消').click() })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('passes raw whitespace through when allowEmpty is set', () => {
    const onSubmit = vi.fn()
    const view = track(mount(React.createElement(AskModal, {
      ...base,
      ask: { title: '备注', value: '', cb: vi.fn(), allowEmpty: true },
      onSubmit,
    })))
    const input = view.container.querySelector<HTMLInputElement>('.vx-dialog input')!
    act(() => { typeInto(input, '   ') })
    act(() => { buttonByText(view.container, '确定').click() })
    expect(onSubmit).toHaveBeenCalledWith('   ')
  })
})

describe('ConfirmModal', () => {
  const request = { message: '确认删除？', cb: vi.fn() }

  it('renders nothing while closed', () => {
    const view = track(mount(React.createElement(ConfirmModal, { request: null, onAnswer: vi.fn() })))
    expect(view.container.querySelector('.vx-dialog')).toBeNull()
  })

  it('answers true/false from confirm, cancel, close button and mask', () => {
    const onAnswer = vi.fn()
    const view = track(mount(React.createElement(ConfirmModal, { request, onAnswer })))
    expect(view.container.querySelector('.vx-dialog-text')?.textContent).toBe('确认删除？')
    act(() => { buttonByText(view.container, '确定').click() })
    expect(onAnswer).toHaveBeenLastCalledWith(true)
    act(() => { buttonByText(view.container, '取消').click() })
    expect(onAnswer).toHaveBeenLastCalledWith(false)
    act(() => { view.container.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click() })
    expect(onAnswer).toHaveBeenCalledTimes(3)
    expect(onAnswer).toHaveBeenLastCalledWith(false)
    const mask = view.container.querySelector<HTMLElement>('.vx-dialog-mask')!
    act(() => { mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(onAnswer).toHaveBeenCalledTimes(4)
    expect(onAnswer).toHaveBeenLastCalledWith(false)
  })
})

describe('TemplateModal', () => {
  const prompt: PromptItem = { id: 'p1', name: '周报', text: '你好 {{name}}，主题 {{topic}}', tags: [], useCount: 0 }

  it('renders nothing while closed', () => {
    const view = track(mount(React.createElement(TemplateModal, {
      prompt: null,
      values: {},
      onClose: vi.fn(),
      onValueChange: vi.fn(),
      onSubmit: vi.fn(),
      onToast: vi.fn(),
    })))
    expect(view.container.querySelector('.vx-dialog')).toBeNull()
  })

  it('reports missing variables, edits values and submits the filled text', () => {
    const onValueChange = vi.fn()
    const onSubmit = vi.fn()
    const onToast = vi.fn()
    const onClose = vi.fn()
    const view = track(mount(React.createElement(TemplateModal, {
      prompt,
      values: { name: '小明', topic: '' },
      onClose,
      onValueChange,
      onSubmit,
      onToast,
    })))
    expect(view.container.querySelectorAll('.vx-dialog input')).toHaveLength(2)
    act(() => { buttonByText(view.container, '插入').click() })
    expect(onToast).toHaveBeenCalledWith('请填写所有变量', 'error')
    expect(onSubmit).not.toHaveBeenCalled()

    const topicInput = view.container.querySelector<HTMLInputElement>('#vx-template-1')!
    act(() => { typeInto(topicInput, '周报') })
    expect(onValueChange).toHaveBeenCalledWith('topic', '周报')

    view.rerender(React.createElement(TemplateModal, {
      prompt,
      values: { name: '小明', topic: '周报' },
      onClose,
      onValueChange,
      onSubmit,
      onToast,
    }))
    act(() => { buttonByText(view.container, '插入').click() })
    expect(onSubmit).toHaveBeenCalledWith(prompt, '你好 小明，主题 周报')
    act(() => { buttonByText(view.container, '取消').click() })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('MermaidModal', () => {
  const modal = { title: '图表', codes: ['graph TD;A-->B', 'graph TD;C-->D'], index: 0 }

  it('renders nothing while closed', () => {
    const view = track(mount(React.createElement(MermaidModal, {
      modal: null,
      dark: false,
      ensureMermaid: vi.fn(async () => true),
      renderMermaid: vi.fn(async () => ({ ok: true as const, svg: '' })),
      mermaidLiveUrl: vi.fn(async () => '#'),
      onClose: vi.fn(),
      onIndexChange: vi.fn(),
    })))
    expect(view.container.querySelector('.vx-dialog')).toBeNull()
  })

  it('loads the live URL, renders svg, navigates and closes', async () => {
    const ensureMermaid = vi.fn(async () => true)
    const renderMermaid = vi.fn(async () => ({ ok: true as const, svg: '<svg id="diagram"></svg>' }))
    const mermaidLiveUrl = vi.fn(async () => 'https://mermaid.live/edit#abc')
    const onClose = vi.fn()
    const onIndexChange = vi.fn()
    const view = track(mount(React.createElement(MermaidModal, {
      modal,
      dark: true,
      ensureMermaid,
      renderMermaid,
      mermaidLiveUrl,
      onClose,
      onIndexChange,
    })))
    expect(view.container.textContent).toContain('图表 (1/2)')
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(mermaidLiveUrl).toHaveBeenCalledWith('graph TD;A-->B')
    expect(renderMermaid).toHaveBeenCalledWith('graph TD;A-->B', true)
    const link = view.container.querySelector<HTMLAnchorElement>('a.vx-link')!
    expect(link.getAttribute('href')).toBe('https://mermaid.live/edit#abc')
    expect(view.container.querySelector('.vx-svgbox')?.innerHTML).toContain('id="diagram"')
    expect(view.container.textContent).not.toContain('渲染中…')

    act(() => { buttonByText(view.container, '下一个').click() })
    expect(onIndexChange).toHaveBeenLastCalledWith({ ...modal, index: 1 })
    act(() => { buttonByText(view.container, '上一个').click() })
    expect(onIndexChange).toHaveBeenLastCalledWith({ ...modal, index: 1 })
    act(() => { view.container.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click() })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows engine and render failures', async () => {
    const view = track(mount(React.createElement(MermaidModal, {
      modal,
      dark: false,
      ensureMermaid: vi.fn(async () => false),
      renderMermaid: vi.fn(async () => ({ ok: true as const, svg: '' })),
      mermaidLiveUrl: vi.fn(async () => '#'),
      onClose: vi.fn(),
      onIndexChange: vi.fn(),
    })))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(view.container.querySelector('.vx-error')?.textContent).toContain('Mermaid 引擎加载失败')

    const failing = track(mount(React.createElement(MermaidModal, {
      modal,
      dark: false,
      ensureMermaid: vi.fn(async () => true),
      renderMermaid: vi.fn(async () => ({ ok: false as const, error: '语法错误' })),
      mermaidLiveUrl: vi.fn(async () => '#'),
      onClose: vi.fn(),
      onIndexChange: vi.fn(),
    })))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(failing.container.querySelector('.vx-error')?.textContent).toBe('语法错误')
  })
})
