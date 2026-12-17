// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import { DEFAULT_CONFIG, type FolderNode } from '../src/protocol.ts'
import { AppearanceSectionView } from '../src/client/features/appearance-section.tsx'
import type { FoldersApi } from '../src/client/features/folder-node.tsx'
import { QuickAppearancePanelView, type AppearanceBindings } from '../src/client/features/quick-appearance-panel.tsx'
import { SettingsOverlaysView } from '../src/client/features/settings-overlays.tsx'
import { SettingsPageView, type SettingsSectionNodes } from '../src/client/features/settings-page.tsx'
import { SidebarFoldersPanelView } from '../src/client/features/sidebar-folders-panel.tsx'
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

function buttonByLabel(root: ParentNode, label: string): HTMLButtonElement {
  const button = root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  if (button === null) throw new Error(`button not found: ${label}`)
  return button
}

const sessionsState: SessionListLike = { ids: [], byId: {}, phase: 'ready' }
const workspacesState: WorkspaceListLike = { items: [], state: 'idle' }
const useSessions: SnapshotSelectorHook<SessionListLike> = (selector) => selector(sessionsState)
const useWorkspaces: SnapshotSelectorHook<WorkspaceListLike> = (selector) => selector(workspacesState)

function makeBindings(): AppearanceBindings {
  return {
    onSet: vi.fn(),
    onTier: vi.fn(),
    onPreset: vi.fn(),
    onStrength: vi.fn(),
    onFocus: vi.fn(),
    onLagoonInk: vi.fn(),
    onParam: vi.fn(),
    onRestoreParams: vi.fn(),
  }
}

function makeApi(folders: FolderNode[] = []): FoldersApi {
  return {
    folders,
    getFolders: () => folders,
    sessionId: null,
    dragFolder: null,
    dropHint: null,
    folderAdd: null,
    folderWsPick: null,
    save: vi.fn(),
    askText: vi.fn(),
    askConfirm: vi.fn(),
    update: vi.fn(),
    openSessionItem: vi.fn(),
    openWorkspaceItem: vi.fn(),
  }
}

function sectionNodes(): SettingsSectionNodes {
  return {
    appearance: React.createElement('div', { 'data-node': 'appearance' }, '外观节点'),
    folders: React.createElement('div', { 'data-node': 'folders' }, '文件夹节点'),
    prompts: React.createElement('div', { 'data-node': 'prompts' }, '提示词节点'),
    search: React.createElement('div', { 'data-node': 'search' }, '搜索节点'),
    export: React.createElement('div', { 'data-node': 'export' }, '导出节点'),
    mermaid: React.createElement('div', { 'data-node': 'mermaid' }, 'Mermaid 节点'),
    tools: React.createElement('div', { 'data-node': 'tools' }, '工具节点'),
    usage: React.createElement('div', { 'data-node': 'usage' }, '用量节点'),
    backup: React.createElement('div', { 'data-node': 'backup' }, '备份节点'),
    about: React.createElement('div', { 'data-node': 'about' }, '关于节点'),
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

describe('SettingsPageView', () => {
  it('renders the shell classes, navigation state and hands section clicks out', () => {
    const onSelect = vi.fn()
    const pageRef = { current: null }
    const props = {
      section: 'appearance',
      glassOn: true,
      liquid: true,
      bgLive: false,
      pageRef,
      onSelect,
      sections: sectionNodes(),
    }
    const view = track(mount(React.createElement(SettingsPageView, props)))
    const page = view.container.querySelector<HTMLDivElement>('#vx-settings-page')!
    expect(page.className).toBe('vx-settings-page vx-settings-shell vx-glass-on vx-liquid')
    expect(pageRef.current).toBe(page)
    expect(view.container.querySelectorAll('.vx-settings-nav-item')).toHaveLength(8)
    const active = view.container.querySelector('.vx-settings-nav-item.on')!
    expect(active.textContent).toBe('外观')
    expect(active.getAttribute('aria-current')).toBe('page')
    expect(view.container.querySelector('[data-node="appearance"]')?.textContent).toBe('外观节点')
    expect(view.container.querySelector('.vx-section-in .vx-card-title')?.textContent).toBe('外观')

    view.rerender(React.createElement(SettingsPageView, { ...props, section: 'prompts' }))
    expect(onSelect).not.toHaveBeenCalled()
    const promptsNav = Array.from(view.container.querySelectorAll<HTMLButtonElement>('.vx-settings-nav-item'))
      .find((button) => button.textContent === '提示词')!
    act(() => { promptsNav.click() })
    expect(onSelect).toHaveBeenCalledWith('prompts')
  })

  it('renders each section card with its matching node and material flags', () => {
    const nodes = sectionNodes()
    const view = track(mount(React.createElement(SettingsPageView, {
      section: 'extensions',
      glassOn: false,
      liquid: false,
      bgLive: true,
      pageRef: { current: null },
      onSelect: vi.fn(),
      sections: nodes,
    })))
    const page = view.container.querySelector('.vx-settings-page')!
    expect(page.className).toContain('vx-glass-off')
    expect(page.className).not.toContain('vx-liquid')
    expect(page.className).toContain('vx-bg-live')
    expect(Array.from(view.container.querySelectorAll('.vx-card-title')).map((node) => node.textContent)).toEqual(['Mermaid', '效率工具'])
    expect(view.container.querySelector('[data-node="mermaid"]')).not.toBeNull()
    expect(view.container.querySelector('[data-node="tools"]')).not.toBeNull()

    view.rerender(React.createElement(SettingsPageView, {
      section: 'data',
      glassOn: false,
      liquid: false,
      bgLive: false,
      pageRef: { current: null },
      onSelect: vi.fn(),
      sections: nodes,
    }))
    expect(Array.from(view.container.querySelectorAll('.vx-card-title')).map((node) => node.textContent)).toEqual(['备份', '关于'])
    expect(view.container.querySelector('[data-node="backup"]')).not.toBeNull()
    expect(view.container.querySelector('[data-node="about"]')).not.toBeNull()

    for (const [section, title, node] of [
      ['folders', '项目文件夹', 'folders'],
      ['prompts', '提示词', 'prompts'],
      ['search', '会话搜索', 'search'],
      ['export', '导出与备份', 'export'],
      ['usage', '用量与额度', 'usage'],
    ] as const) {
      view.rerender(React.createElement(SettingsPageView, {
        section,
        glassOn: false,
        liquid: false,
        bgLive: false,
        pageRef: { current: null },
        onSelect: vi.fn(),
        sections: nodes,
      }))
      expect(view.container.querySelector('.vx-card-title')?.textContent).toBe(title)
      expect(view.container.querySelector(`[data-node="${node}"]`)).not.toBeNull()
    }
  })
})

describe('SettingsOverlaysView', () => {
  it('keeps the global overlay stack order', () => {
    const view = track(mount(React.createElement(SettingsOverlaysView, {
      ask: React.createElement('div', { key: 'ask' }, 'ask'),
      confirm: React.createElement('div', { key: 'confirm' }, 'confirm'),
      template: React.createElement('div', { key: 'template' }, 'template'),
      mermaid: React.createElement('div', { key: 'mermaid' }, 'mermaid'),
      batch: React.createElement('div', { key: 'batch' }, 'batch'),
      command: React.createElement('div', { key: 'command' }, 'command'),
      toasts: React.createElement('div', { key: 'toasts' }, 'toasts'),
    })))
    expect(Array.from(view.container.children).map((node) => node.textContent))
      .toEqual(['ask', 'confirm', 'template', 'mermaid', 'batch', 'command', 'toasts'])
  })
})

describe('AppearanceSectionView', () => {
  it('renders the appearance controls and forwards changes', () => {
    const bindings = makeBindings()
    const view = track(mount(React.createElement(AppearanceSectionView, {
      cfg: { ...DEFAULT_CONFIG, glass: true },
      dark: false,
      ...bindings,
    })))
    expect(view.container.textContent).toContain('背景颜色')
    expect(view.container.textContent).toContain('天气特效')
    const snow = Array.from(view.container.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
      .find((button) => button.textContent === '飘雪')!
    act(() => { snow.click() })
    expect(bindings.onSet).toHaveBeenCalledWith('weather', 'snow')
  })
})

describe('QuickAppearancePanelView', () => {
  const makeProps = (overrides: Partial<React.ComponentProps<typeof QuickAppearancePanelView>> = {}) => ({
    open: true,
    anchor: { current: null },
    cfg: DEFAULT_CONFIG,
    dark: false,
    bindings: makeBindings(),
    onClose: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  })

  it('renders nothing while closed and shows the compact appearance surface while open', () => {
    const closed = track(mount(React.createElement(QuickAppearancePanelView, makeProps({ open: false }))))
    expect(closed.container.querySelector('.vx-popover')).toBeNull()

    const props = makeProps()
    const view = track(mount(React.createElement(QuickAppearancePanelView, props)))
    const panel = view.container.querySelector('.vx-popover')!
    expect(panel.getAttribute('aria-label')).toBe('个性化')
    expect(panel.getAttribute('aria-modal')).toBe('false')
    expect(view.container.querySelector('.vx-pop-head')?.textContent).toContain('个性化')
    expect(view.container.querySelector('.vx-pop-body')?.textContent).toContain('背景颜色')
    expect(view.container.querySelector('.vx-pop-foot')?.textContent).toContain('外观即时生效')
    act(() => { buttonByLabel(view.container, '关闭个性化面板').click() })
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('closes on Escape and opens host settings from the footer', () => {
    const props = makeProps()
    const view = track(mount(React.createElement(QuickAppearancePanelView, props)))
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    expect(props.onClose).toHaveBeenCalledTimes(1)

    const openButton = Array.from(view.container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '完整设置')!
    act(() => { openButton.click() })
    expect(props.onClose).toHaveBeenCalledTimes(2)
    expect(props.onOpenSettings).toHaveBeenCalledTimes(1)
  })
})

describe('SidebarFoldersPanelView', () => {
  const makeProps = (overrides: Partial<React.ComponentProps<typeof SidebarFoldersPanelView>> = {}) => ({
    open: true,
    anchor: { current: null },
    api: makeApi(),
    useSessions,
    useWorkspaces,
    onClose: vi.fn(),
    onCreate: vi.fn(),
    ...overrides,
  })

  it('renders the empty state and wires create/close controls', () => {
    const props = makeProps()
    const view = track(mount(React.createElement(SidebarFoldersPanelView, props)))
    const panel = view.container.querySelector('.vx-popover')!
    expect(panel.className).toContain('vx-folders-pop')
    expect(panel.getAttribute('aria-label')).toBe('项目文件夹')
    expect(view.container.textContent).toContain('暂无文件夹。在个性化中心可管理，或点击右上角新建。')
    act(() => { buttonByLabel(view.container, '新建文件夹').click() })
    expect(props.onCreate).toHaveBeenCalledTimes(1)
    act(() => { buttonByLabel(view.container, '关闭项目文件夹').click() })
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('renders folder nodes and stays closed when open is false', () => {
    const folders: FolderNode[] = [{ id: 'f1', name: '工作', children: [], sessionIds: [], workspaceIds: [], prompts: [] }]
    const view = track(mount(React.createElement(SidebarFoldersPanelView, makeProps({ api: makeApi(folders) }))))
    expect(view.container.textContent).toContain('工作')
    expect(view.container.textContent).not.toContain('暂无文件夹')

    view.rerender(React.createElement(SidebarFoldersPanelView, makeProps({ open: false })))
    expect(view.container.querySelector('.vx-popover')?.getAttribute('data-state')).toBe('closed')
  })
})
