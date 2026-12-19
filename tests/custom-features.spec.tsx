// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { PromptItem } from '../src/protocol.ts'
import { BatchModal } from '../src/client/features/batch-modal.tsx'
import { CommandPalette } from '../src/client/features/command-palette.tsx'
import { CROSS_SEARCH_UNAVAILABLE, remoteErrorMessage } from '../src/client/ui/flow-model.ts'
import { PromptEditorDialog } from '../src/client/features/prompt-editor-dialog.tsx'
import { PromptPopover } from '../src/client/features/prompt-popover.tsx'
import { PromptsTab } from '../src/client/features/prompts-tab.tsx'
import { useSessionsSafe, useWorkspacesSafe, type SessionListLike, type WorkspaceListLike } from '../src/client/features/session-hooks.ts'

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

function prompt(id: string, name: string, extra: Partial<PromptItem> = {}): PromptItem {
  return { id, name, text: `${name} 正文`, tags: [], useCount: 0, ...extra }
}

const sessionState: SessionListLike = {
  ids: ['s1', 's2'],
  byId: {
    s1: { id: 's1', displayTitle: '会话一' },
    s2: { id: 's2', title: '会话二', running: true },
  },
  phase: 'ready',
}
const workspaceState: WorkspaceListLike = {
  items: [{ workspaceId: 'w1', title: '工作区一' }],
  state: 'idle',
}
const useSessions: SnapshotSelectorHook<SessionListLike> = (selector) => selector(sessionState)
const useWorkspaces: SnapshotSelectorHook<WorkspaceListLike> = (selector) => selector(workspaceState)

let roots: Root[] = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  HTMLElement.prototype.scrollIntoView = vi.fn()
  window.localStorage.clear()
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

describe('PromptPopover', () => {
  const prompts: PromptItem[] = [
    prompt('p1', '普通提示词', { text: 'hello' }),
    prompt('p2', '收藏提示词', { text: 'world', favorite: true, tags: ['写作'] }),
  ]

  it('renders nothing while closed and does not invoke handlers', () => {
    const onClose = vi.fn()
    const onInsert = vi.fn()
    const view = track(mount(React.createElement(PromptPopover, {
      open: false,
      query: '',
      prompts,
      anchor: { current: null },
      onClose,
      onQueryChange: vi.fn(),
      onInsert,
      onManage: vi.fn(),
    })))
    expect(view.container.querySelector('.vx-popover')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(onInsert).not.toHaveBeenCalled()
  })

  it('lists favorites first, filters by query and wires row/close/manage actions', () => {
    const onClose = vi.fn()
    const onQueryChange = vi.fn()
    const onInsert = vi.fn()
    const onManage = vi.fn()
    const view = track(mount(React.createElement(PromptPopover, {
      open: true,
      query: '',
      prompts,
      anchor: { current: null },
      onClose,
      onQueryChange,
      onInsert,
      onManage,
    })))
    const groups = Array.from(view.container.querySelectorAll('.vx-pop-group')).map((node) => node.textContent)
    expect(groups).toEqual(['收藏', '最近使用'])
    const rows = Array.from(view.container.querySelectorAll<HTMLButtonElement>('.vx-prompt-row'))
    expect(rows.map((row) => row.getAttribute('title'))).toEqual(['world', 'hello'])

    act(() => { rows[0].click() })
    expect(onInsert).toHaveBeenCalledWith(prompts[1])

    const input = view.container.querySelector<HTMLInputElement>('.vx-pop-search input')
    expect(input).not.toBeNull()
    act(() => { typeInto(input!, 'no-match') })
    expect(onQueryChange).toHaveBeenCalledWith('no-match')

    act(() => { buttonByText(view.container, '管理提示词').click() })
    expect(onManage).toHaveBeenCalledTimes(1)

    const close = view.container.querySelector<HTMLButtonElement>('button[aria-label="关闭提示词面板"]')
    expect(close).not.toBeNull()
    act(() => { close!.click() })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows the empty state when the query matches nothing', () => {
    const view = track(mount(React.createElement(PromptPopover, {
      open: true,
      query: '不存在',
      prompts,
      anchor: { current: null },
      onClose: vi.fn(),
      onQueryChange: vi.fn(),
      onInsert: vi.fn(),
      onManage: vi.fn(),
    })))
    expect(view.container.querySelector('.vx-empty-title')?.textContent).toBe('暂无匹配提示词')
  })
})

describe('PromptEditorDialog', () => {
  it('renders nothing while closed', () => {
    const view = track(mount(React.createElement(PromptEditorDialog, {
      open: false,
      item: null,
      prompts: [],
      onClose: vi.fn(),
      onChangePrompts: vi.fn(),
    })))
    expect(view.container.querySelector('.vx-dialog')).toBeNull()
  })

  it('validates required fields before saving', () => {
    const onChangePrompts = vi.fn()
    const onClose = vi.fn()
    const view = track(mount(React.createElement(PromptEditorDialog, {
      open: true,
      item: null,
      prompts: [],
      onClose,
      onChangePrompts,
    })))
    act(() => { buttonByText(view.container, '保存').click() })
    expect(view.container.querySelector('.vx-field-error')?.textContent).toBe('名称不能为空；内容不能为空')
    expect(onChangePrompts).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('creates a normalized prompt and closes', () => {
    const onChangePrompts = vi.fn()
    const onClose = vi.fn()
    const view = track(mount(React.createElement(PromptEditorDialog, {
      open: true,
      item: null,
      prompts: [prompt('p1', '已有')],
      onClose,
      onChangePrompts,
    })))
    const name = view.container.querySelector<HTMLInputElement>('#vx-prompt-name')!
    const text = view.container.querySelector<HTMLTextAreaElement>('#vx-prompt-content')!
    const tags = view.container.querySelector<HTMLInputElement>('#vx-prompt-tags')!
    act(() => {
      typeInto(name, ' 周报总结 ')
      typeInto(text, '生成 {{主题}} 周报')
      typeInto(tags, '写作, 周报,写作')
    })
    act(() => { buttonByText(view.container, '保存').click() })
    expect(onChangePrompts).toHaveBeenCalledTimes(1)
    const next = onChangePrompts.mock.calls[0][0] as PromptItem[]
    expect(next).toHaveLength(2)
    expect(next[1]).toMatchObject({ name: '周报总结', text: '生成 {{主题}} 周报', tags: ['写作', '周报'], favorite: false, useCount: 0 })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('confirms before discarding dirty edits and updates existing items in place', () => {
    const existing = prompt('p1', '旧名称', { text: '旧正文', tags: ['旧'], favorite: true })
    const onChangePrompts = vi.fn()
    const onClose = vi.fn()
    const view = track(mount(React.createElement(PromptEditorDialog, {
      open: true,
      item: existing,
      prompts: [existing],
      onClose,
      onChangePrompts,
    })))
    const name = view.container.querySelector<HTMLInputElement>('#vx-prompt-name')!
    act(() => { typeInto(name, '新名称') })
    act(() => { buttonByText(view.container, '取消').click() })
    expect(view.container.querySelector('.vx-discard-bar')?.textContent).toContain('有未保存的修改。')
    expect(onClose).not.toHaveBeenCalled()

    act(() => { buttonByText(view.container, '放弃修改').click() })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onChangePrompts).not.toHaveBeenCalled()

    // Re-open clean state and save an edit that preserves id/favorite/useCount.
    const cleanView = track(mount(React.createElement(PromptEditorDialog, {
      open: true,
      item: existing,
      prompts: [existing],
      onClose,
      onChangePrompts,
    })))
    const cleanName = cleanView.container.querySelector<HTMLInputElement>('#vx-prompt-name')!
    act(() => { typeInto(cleanName, '新名称') })
    act(() => { buttonByText(cleanView.container, '保存').click() })
    expect(onChangePrompts).toHaveBeenCalledTimes(1)
    expect(onChangePrompts.mock.calls[0][0]).toEqual([
      { ...existing, name: '新名称', text: '旧正文', tags: ['旧'], favorite: true },
    ])
  })
})

function PromptsHarness(props: {
  initial: PromptItem[]
  savePrompts: (next: PromptItem[]) => void
  insertPrompt: (item: PromptItem) => void
  copyText: (text: string) => Promise<boolean>
  downloadText: (content: string, fileName: string, mime: string) => void
  toast: (text: string, kind?: string, action?: { label: string; run: () => void } | null) => void
}): React.ReactElement {
  const [prompts, setPrompts] = React.useState(props.initial)
  const latest = React.useRef(prompts)
  latest.current = prompts
  return React.createElement(PromptsTab, {
    prompts,
    getPrompts: () => latest.current,
    savePrompts: (next) => {
      props.savePrompts(next)
      setPrompts(next)
    },
    insertPrompt: props.insertPrompt,
    copyText: props.copyText,
    downloadText: props.downloadText,
    toast: props.toast,
  })
}

describe('PromptsTab', () => {
  const base = [prompt('p1', '周报'), prompt('p2', '日报', { favorite: true, tags: ['写作'] }), prompt('p3', '代码审查')]

  it('filters, favorites, inserts and exports through props', () => {
    const savePrompts = vi.fn()
    const insertPrompt = vi.fn()
    const downloadText = vi.fn()
    const view = track(mount(React.createElement(PromptsHarness, {
      initial: base,
      savePrompts,
      insertPrompt,
      copyText: async () => true,
      downloadText,
      toast: vi.fn(),
    })))
    expect(view.container.querySelectorAll('.vx-prompt-card')).toHaveLength(3)

    const search = view.container.querySelector<HTMLInputElement>('.vx-toolbar input')!
    act(() => { typeInto(search, '周报') })
    expect(view.container.querySelectorAll('.vx-prompt-card')).toHaveLength(1)

    act(() => { typeInto(search, '') })
    const firstCard = view.container.querySelector<HTMLElement>('.vx-prompt-card')!
    act(() => { buttonByText(firstCard, '插入').click() })
    expect(insertPrompt).toHaveBeenCalledWith(base[0])

    const favorite = firstCard.querySelector<HTMLButtonElement>('button[aria-label="收藏"]')!
    act(() => { favorite.click() })
    expect(savePrompts).toHaveBeenLastCalledWith([{ ...base[0], favorite: true }, base[1], base[2]])

    act(() => { buttonByText(view.container, '导出 JSON').click() })
    expect(downloadText).toHaveBeenCalledTimes(1)
    const [content, fileName, mime] = downloadText.mock.calls[0] as [string, string, string]
    expect(JSON.parse(content)).toMatchObject({ format: 'dsh-custom-plugin-prompts', version: 1 })
    expect(fileName).toMatch(/^custom-prompts-\d{4}-\d{2}-\d{2}\.json$/)
    expect(mime).toBe('application/json')
  })

  it('deletes with an undo action that restores the prompt at its original index', () => {
    const savePrompts = vi.fn()
    const toast = vi.fn()
    const view = track(mount(React.createElement(PromptsHarness, {
      initial: base,
      savePrompts,
      insertPrompt: vi.fn(),
      copyText: async () => true,
      downloadText: vi.fn(),
      toast,
    })))
    const cards = Array.from(view.container.querySelectorAll<HTMLElement>('.vx-prompt-card'))
    act(() => { cards[1].querySelector<HTMLButtonElement>('button[aria-label="删除"]')!.click() })
    expect(savePrompts).toHaveBeenLastCalledWith([base[0], base[2]])
    expect(toast).toHaveBeenCalledWith('已删除「日报」', 'info', expect.objectContaining({ label: '撤销' }))
    const action = toast.mock.calls[0][2] as { run: () => void }
    act(() => { action.run() })
    expect(savePrompts).toHaveBeenLastCalledWith([base[0], base[1], base[2]])
  })

  it('opens the editor and saves a new prompt through the same callback', () => {
    const savePrompts = vi.fn()
    const view = track(mount(React.createElement(PromptsHarness, {
      initial: [],
      savePrompts,
      insertPrompt: vi.fn(),
      copyText: async () => true,
      downloadText: vi.fn(),
      toast: vi.fn(),
    })))
    expect(view.container.querySelector('.vx-empty-title')?.textContent).toBe('还没有提示词')
    act(() => { buttonByText(view.container, '新增提示词').click() })
    const name = view.container.querySelector<HTMLInputElement>('#vx-prompt-name')!
    const text = view.container.querySelector<HTMLTextAreaElement>('#vx-prompt-content')!
    act(() => { typeInto(name, '新提示词'); typeInto(text, '正文') })
    act(() => { buttonByText(view.container, '保存').click() })
    expect(savePrompts).toHaveBeenCalledTimes(1)
    const next = savePrompts.mock.calls[0][0] as PromptItem[]
    expect(next).toHaveLength(1)
    expect(next[0]).toMatchObject({ name: '新提示词', text: '正文' })
    expect(view.container.querySelectorAll('.vx-prompt-card')).toHaveLength(1)
  })
})

describe('CommandPalette', () => {
  const baseProps = {
    sessionId: 's1',
    prompts: [prompt('p1', '周报提示词')],
    hasInsertDraft: true,
    useSessions,
    useWorkspaces,
    getRemote: () => undefined,
    onClose: vi.fn(),
    onOpenSettings: vi.fn(),
    onExport: vi.fn(),
    onInsertPrompt: vi.fn(),
    onOpenSession: vi.fn(),
    onOpenWorkspace: vi.fn(),
  }

  it('renders nothing and skips remote/local-storage work while closed', () => {
    const getRemote = vi.fn()
    const view = track(mount(React.createElement(CommandPalette, { ...baseProps, open: false, getRemote })))
    expect(view.container.querySelector('.vx-dialog')).toBeNull()
    expect(getRemote).not.toHaveBeenCalled()
    expect(baseProps.onClose).not.toHaveBeenCalled()
  })

  it('renders commands from sessions, workspaces, prompts and settings and runs them', () => {
    const onClose = vi.fn()
    const onOpenSettings = vi.fn()
    const onExport = vi.fn()
    const onInsertPrompt = vi.fn()
    const onOpenSession = vi.fn()
    const onOpenWorkspace = vi.fn()
    const view = track(mount(React.createElement(CommandPalette, {
      ...baseProps,
      open: true,
      onClose,
      onOpenSettings,
      onExport,
      onInsertPrompt,
      onOpenSession,
      onOpenWorkspace,
    })))
    const items = Array.from(view.container.querySelectorAll<HTMLButtonElement>('.vx-command-item'))
    const labels = items.map((item) => item.querySelector('.vx-command-label')?.textContent)
    expect(labels).toContain('打开额度与用量')
    expect(labels).toContain('周报提示词')
    expect(labels).toContain('会话一')
    expect(labels).toContain('工作区一')

    act(() => { buttonByText(view.container, '打开额度与用量').click() })
    expect(onOpenSettings).toHaveBeenCalledWith('usage', '用量与额度')

    act(() => { buttonByText(view.container, '周报提示词').click() })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onInsertPrompt).toHaveBeenCalledWith(baseProps.prompts[0])

    act(() => { buttonByText(view.container, '导出当前会话').click() })
    expect(onExport).toHaveBeenCalledTimes(1)

    act(() => { buttonByText(view.container, '会话一').click() })
    expect(onOpenSession).toHaveBeenCalledWith('s1')

    act(() => { buttonByText(view.container, '工作区一').click() })
    expect(onOpenWorkspace).toHaveBeenCalledWith('w1')
  })

  it('disables session actions without a session and prompt actions without an input bridge', () => {
    const view = track(mount(React.createElement(CommandPalette, {
      ...baseProps,
      open: true,
      sessionId: null,
      hasInsertDraft: false,
    })))
    const exportItem = buttonByText(view.container, '导出当前会话')
    expect(exportItem.disabled).toBe(true)
    expect(exportItem.textContent).toContain('当前没有打开的会话')
    const promptItem = buttonByText(view.container, '周报提示词')
    expect(promptItem.disabled).toBe(true)
    expect(promptItem.textContent).toContain('当前没有可用输入框')
  })

  it('supports keyboard navigation and Enter to run the highlighted command', () => {
    const onOpenSettings = vi.fn()
    const view = track(mount(React.createElement(CommandPalette, { ...baseProps, open: true, onOpenSettings })))
    const input = view.container.querySelector<HTMLInputElement>('.vx-command-input')!
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(onOpenSettings).toHaveBeenCalledWith('search', '搜索')
  })

  it('runs debounced remote search and shows unavailable state', async () => {
    const search = vi.fn(async () => ({ ok: true as const, value: { items: [{ sessionId: 's9', snippet: '远程结果' }] } }))
    const onOpenSession = vi.fn()
    const onClose = vi.fn()
    const view = track(mount(React.createElement(CommandPalette, {
      ...baseProps,
      open: true,
      getRemote: () => ({ search }),
      onOpenSession,
      onClose,
    })))
    const input = view.container.querySelector<HTMLInputElement>('.vx-command-input')!
    act(() => { typeInto(input, '远程') })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 320)) })
    expect(search).toHaveBeenCalledWith({ query: '远程' }, expect.any(AbortSignal))
    const remote = buttonByText(view.container, '远程结果')
    act(() => { remote.click() })
    expect(onOpenSession).toHaveBeenCalledWith('s9')

    const unavailable = track(mount(React.createElement(CommandPalette, {
      ...baseProps,
      open: true,
      getRemote: () => undefined,
    })))
    const otherInput = unavailable.container.querySelector<HTMLInputElement>('.vx-command-input')!
    act(() => { typeInto(otherInput, 'cd') })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 320)) })
    expect(unavailable.container.textContent).toContain(CROSS_SEARCH_UNAVAILABLE)
  })

  it('formats remote error envelopes', () => {
    expect(remoteErrorMessage('直接错误', 'fallback')).toBe('直接错误')
    expect(remoteErrorMessage({ code: 'E1', message: '失败' }, 'fallback')).toBe('E1: 失败')
    expect(remoteErrorMessage({}, 'fallback')).toBe('fallback')
  })
})

describe('BatchModal', () => {
  const baseProps = {
    useSessions,
    getArchiveSession: () => vi.fn(async () => {}),
    onClose: vi.fn(),
    onAskConfirm: vi.fn(),
    onToast: vi.fn(),
  }

  it('renders nothing while closed and does not archive', () => {
    const getArchiveSession = vi.fn()
    const view = track(mount(React.createElement(BatchModal, { ...baseProps, open: false, getArchiveSession })))
    expect(view.container.querySelector('.vx-dialog')).toBeNull()
    expect(getArchiveSession).not.toHaveBeenCalled()
    expect(baseProps.onClose).not.toHaveBeenCalled()
  })

  it('selects only non-running sessions, confirms and archives them', async () => {
    const archiveSession = vi.fn(async () => {})
    const onClose = vi.fn()
    const onAskConfirm = vi.fn()
    const onToast = vi.fn()
    const view = track(mount(React.createElement(BatchModal, {
      ...baseProps,
      open: true,
      getArchiveSession: () => archiveSession,
      onClose,
      onAskConfirm,
      onToast,
    })))
    const rows = Array.from(view.container.querySelectorAll<HTMLElement>('.vx-check-row'))
    expect(rows).toHaveLength(2)
    expect(rows[0].querySelector('input')?.disabled).toBe(false)
    expect(rows[1].querySelector('input')?.disabled).toBe(true)
    expect(rows[1].textContent).toContain('运行中，不可归档')

    act(() => { buttonByText(view.container, '全选可归档').click() })
    const confirmButton = buttonByText(view.container, '归档选中 (1)')
    act(() => { confirmButton.click() })
    expect(onAskConfirm).toHaveBeenCalledWith('确认归档选中的 1 个会话？', expect.any(Function))
    const cb = onAskConfirm.mock.calls[0][1] as (ok: boolean) => void
    await act(async () => { cb(true); await Promise.resolve(); await Promise.resolve() })
    expect(archiveSession).toHaveBeenCalledWith('s1')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onToast).toHaveBeenCalledWith('已归档 1 个会话', 'info')
  })

  it('filters by title and reports a missing archive service without closing', async () => {
    const onClose = vi.fn()
    const onToast = vi.fn()
    const onAskConfirm = vi.fn()
    const view = track(mount(React.createElement(BatchModal, {
      ...baseProps,
      open: true,
      getArchiveSession: () => undefined,
      onClose,
      onAskConfirm,
      onToast,
    })))
    const input = view.container.querySelector<HTMLInputElement>('.vx-toolbar input')!
    act(() => { typeInto(input, '一') })
    expect(view.container.querySelectorAll('.vx-check-row')).toHaveLength(1)
    act(() => { buttonByText(view.container, '全选可归档').click() })
    act(() => { buttonByText(view.container, '归档选中 (1)').click() })
    const cb = onAskConfirm.mock.calls[0][1] as (ok: boolean) => void
    await act(async () => { cb(true); await Promise.resolve() })
    expect(onToast).toHaveBeenCalledWith('归档服务不可用', 'error')
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('session hook adapters', () => {
  function Probe(props: { useSessions: SnapshotSelectorHook<SessionListLike>; useWorkspaces: SnapshotSelectorHook<WorkspaceListLike> }): React.ReactElement {
    const sessions = useSessionsSafe(props)
    const workspaces = useWorkspacesSafe(props)
    return React.createElement('span', null, `${sessions === null ? 'null' : sessions.ids.length}/${workspaces === null ? 'null' : workspaces.items?.length ?? 0}`)
  }

  it('degrades to null when the host snapshot hooks throw', () => {
    const throwingSessions: SnapshotSelectorHook<SessionListLike> = () => { throw new Error('no provider') }
    const throwingWorkspaces: SnapshotSelectorHook<WorkspaceListLike> = () => { throw new Error('no provider') }
    const view = track(mount(React.createElement(Probe, { useSessions: throwingSessions, useWorkspaces: throwingWorkspaces })))
    expect(view.container.textContent).toBe('null/null')
  })

  it('returns the selected snapshot when the host hooks are usable', () => {
    const view = track(mount(React.createElement(Probe, { useSessions, useWorkspaces })))
    expect(view.container.textContent).toBe('2/1')
  })
})
