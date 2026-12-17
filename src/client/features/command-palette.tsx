/**
 * Command palette dialog extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/command-palette
 */

import * as React from 'react'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { PromptItem } from '../../protocol.ts'
import { Dialog } from '../ui/overlays.tsx'
import { EmptyState, Kbd } from '../ui/primitives.tsx'
import { filterCommands, groupCommands, loadRecent, recentCommands, recordRecent, saveRecent, type CommandGroup, type PaletteCommand } from '../ui/command-model.ts'
import { useSessionsSafe, useWorkspacesSafe, type SessionListLike, type WorkspaceListLike } from './session-hooks.ts'

/**
 * dsh's shipped web profile configures the session index with `openAt: never`,
 * so cross-session full-text search can legitimately be unavailable. Say what
 * still works instead of leaving a bare error that reads as a broken palette.
 */
export const CROSS_SEARCH_UNAVAILABLE = '跨会话全文搜索不可用；下方结果仍按标题匹配会话与工作区。'

export interface RemoteSessionSearchLike {
  search(request: { query: string }, signal?: AbortSignal): Promise<{ ok: true; value: { items: Array<{ sessionId: string; snippet: string }> } } | { ok: false; error?: unknown }>
}

/** Render a Remote failure envelope as one readable line. */
export function remoteErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string') return error
  if (error !== null && typeof error === 'object') {
    const code = String((error as { code?: unknown }).code ?? '')
    const message = String((error as { message?: unknown }).message ?? '')
    const joined = [code, message].filter((part) => part !== '').join(': ')
    if (joined !== '') return joined
  }
  return fallback
}

export interface CommandPaletteProps {
  open: boolean
  sessionId: string | null
  prompts: PromptItem[]
  hasInsertDraft: boolean
  useSessions: SnapshotSelectorHook<SessionListLike>
  useWorkspaces: SnapshotSelectorHook<WorkspaceListLike>
  getRemote: () => RemoteSessionSearchLike | undefined
  onClose: () => void
  onOpenSettings: (section: 'usage' | 'search' | 'folders' | 'prompts' | 'extensions', label: string) => void
  onExport: () => void
  onInsertPrompt: (prompt: PromptItem) => void
  onOpenSession: (id: string) => void
  onOpenWorkspace: (id: string) => void | Promise<void>
}

export function CommandPalette(props: CommandPaletteProps): React.ReactElement | null {
  const commandOpen = props.open
  const sessionsState = useSessionsSafe(props)
  const workspacesState = useWorkspacesSafe(props)
  // The session list snapshot intentionally exposes only the monotone
  // `phase` (errors stay on the service's internal state axis), so a null
  // hook result is the only reliable unavailable signal here.
  const sessionsUnavailable = sessionsState === null
  const workspacesUnavailable = workspacesState === null || workspacesState.state === 'error'
  const [query, setQuery] = React.useState('')
  const [index, setIndex] = React.useState(0)
  const [remote, setRemote] = React.useState<Array<{ sessionId: string; snippet: string }>>([])
  const [remoteStatus, setRemoteStatus] = React.useState('')
  const [recent, setRecent] = React.useState<string[]>([])
  React.useEffect(() => {
    if (!commandOpen) return
    const storage = typeof window === 'undefined' ? null : window.localStorage
    setRecent(loadRecent(storage))
    setQuery('')
    setIndex(0)
  }, [commandOpen])
  React.useEffect(() => {
    if (!commandOpen || query.trim().length < 2) { setRemote([]); setRemoteStatus(''); return }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const sessionSearch = props.getRemote()
      if (sessionSearch === undefined) { setRemoteStatus(CROSS_SEARCH_UNAVAILABLE); return }
      setRemoteStatus('跨会话搜索中…')
      try {
        void sessionSearch.search({ query: query.trim() }, controller.signal).then((result) => {
          if (controller.signal.aborted) return
          if (result.ok) { setRemote(result.value.items); setRemoteStatus('') }
          else {
            setRemote([]); setRemoteStatus(remoteErrorMessage(result.error, CROSS_SEARCH_UNAVAILABLE))
          }
        }).catch(() => { if (!controller.signal.aborted) { setRemote([]); setRemoteStatus(CROSS_SEARCH_UNAVAILABLE) } })
      } catch { if (!controller.signal.aborted) { setRemote([]); setRemoteStatus(CROSS_SEARCH_UNAVAILABLE) } }
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, commandOpen])
  const commands: PaletteCommand[] = [
    { key: 'balance', label: '打开额度与用量', detail: '设置', group: '功能', run: () => { props.onOpenSettings('usage', '用量与额度') } },
    { key: 'export', label: '导出当前会话', detail: props.sessionId === null ? '当前没有打开的会话' : 'Markdown', group: '功能', disabled: props.sessionId === null, run: () => { props.onClose(); props.onExport() } },
    { key: 'search-current', label: '搜索当前会话', detail: props.sessionId === null ? '当前没有打开的会话' : '设置', group: '功能', disabled: props.sessionId === null, run: () => { props.onOpenSettings('search', '搜索') } },
    { key: 'folders', label: '打开项目文件夹', detail: '设置', group: '功能', run: () => { props.onOpenSettings('folders', '项目文件夹') } },
    { key: 'prompts', label: '打开提示词库', detail: '设置', group: '功能', run: () => { props.onOpenSettings('prompts', '提示词') } },
    { key: 'tools', label: '打开效率工具', detail: '设置', group: '功能', run: () => { props.onOpenSettings('extensions', '扩展') } },
    ...(sessionsUnavailable ? [{ key: 'sessions-unavailable', label: '打开会话', detail: sessionsState === null ? '会话服务不可用' : '会话列表加载失败', group: '会话', disabled: true, run: () => {} }] : []),
    ...(workspacesUnavailable ? [{ key: 'workspaces-unavailable', label: '打开工作区', detail: workspacesState === null ? '工作区服务不可用' : '工作区列表加载失败', group: '工作区', disabled: true, run: () => {} }] : []),
    ...props.prompts.map((prompt) => ({ key: `prompt-${prompt.id}`, label: prompt.name, detail: props.hasInsertDraft ? '提示词' : '当前没有可用输入框', group: '提示词', disabled: !props.hasInsertDraft, run: () => { props.onClose(); props.onInsertPrompt(prompt) } })),
    ...(sessionsUnavailable ? [] : (sessionsState?.ids ?? []).map((id) => ({ key: `session-${id}`, label: sessionsState?.byId[id]?.displayTitle || sessionsState?.byId[id]?.title || id, detail: '会话', group: '会话', run: () => { props.onClose(); props.onOpenSession(id) } }))),
    ...(workspacesUnavailable ? [] : (workspacesState?.items ?? []).map((workspace) => ({ key: `workspace-${workspace.workspaceId}`, label: workspace.title || workspace.path || workspace.workspaceId, detail: '工作区', group: '工作区', run: () => { props.onClose(); void props.onOpenWorkspace(workspace.workspaceId) } }))),
    ...remote.map((item, index) => ({ key: `remote-${item.sessionId}-${index}`, label: item.snippet || item.sessionId, detail: '全文搜索结果', group: '全文搜索', run: () => { props.onClose(); props.onOpenSession(item.sessionId) } })),
  ]
  const visible = filterCommands(commands, query)
  const recentItems = query.trim() === '' ? recentCommands(commands, recent).slice(0, 3) : []
  const recentKeys = new Set(recentItems.map((item) => item.key))
  const elsewhere = groupCommands(visible.filter((item) => !recentKeys.has(item.key)))
  const groups: CommandGroup[] = recentItems.length > 0
    ? [{ group: '最近', items: recentItems }, ...elsewhere]
    : elsewhere
  const flat = groups.flatMap((group) => group.items)
  const chosen = Math.max(0, Math.min(index, flat.length - 1))
  const runCommand = (command: PaletteCommand): void => {
    if (command.disabled === true) return
    const storage = typeof window === 'undefined' ? null : window.localStorage
    const nextRecent = recordRecent(recent, command.key)
    setRecent(nextRecent)
    saveRecent(storage, nextRecent)
    command.run()
  }
  React.useEffect(() => {
    const node = document.getElementById(`vx-cmd-${chosen}`)
    if (node !== null) node.scrollIntoView({ block: 'nearest' })
  }, [chosen])
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setIndex(Math.min(flat.length - 1, chosen + 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex(Math.max(0, chosen - 1)) }
    else if (event.key === 'Home') { event.preventDefault(); setIndex(0) }
    else if (event.key === 'End') { event.preventDefault(); setIndex(Math.max(0, flat.length - 1)) }
    else if (event.key === 'Enter') {
      event.preventDefault()
      const command = flat[chosen]
      if (command !== undefined) runCommand(command)
    }
  }
  let flatIndex = -1
  return React.createElement(Dialog, {
    open: commandOpen,
    onClose: props.onClose,
    title: '快捷面板',
    description: '搜索会话、工作区、提示词或功能',
    size: 'lg',
    className: 'vx-command-dialog',
    footer: React.createElement('div', { className: 'vx-command-foot' },
      React.createElement('span', null, React.createElement(Kbd, null, '↑'), React.createElement(Kbd, null, '↓'), ' 选择'),
      React.createElement('span', null, React.createElement(Kbd, null, 'Enter'), ' 打开'),
      React.createElement('span', null, React.createElement(Kbd, null, 'Esc'), ' 关闭'),
    ),
  },
    React.createElement('input', {
      className: 'vx-input vx-command-input',
      autoFocus: true,
      'data-autofocus': true,
      placeholder: '搜索会话、工作区、提示词或功能…',
      value: query,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setQuery(event.currentTarget.value); setIndex(0) },
      onKeyDown,
      role: 'combobox',
      'aria-expanded': flat.length > 0,
      'aria-controls': 'vx-command-list',
      'aria-activedescendant': flat.length > 0 ? `vx-cmd-${chosen}` : undefined,
    }),
    React.createElement('div', { className: 'vx-list vx-command-list', id: 'vx-command-list', role: 'listbox', 'aria-label': '命令列表' },
      groups.map((group) => React.createElement(React.Fragment, { key: group.group },
        React.createElement('div', { className: 'vx-pop-group' }, group.group),
        group.items.map((command) => {
          flatIndex++
          const itemIndex = flatIndex
          return React.createElement('button', {
            key: command.key,
            id: `vx-cmd-${itemIndex}`,
            type: 'button',
            role: 'option',
            'aria-selected': itemIndex === chosen,
            className: 'vx-list-item vx-command-item' + (itemIndex === chosen ? ' on' : ''),
            disabled: command.disabled === true,
            onMouseEnter: () => setIndex(itemIndex),
            onClick: () => runCommand(command),
          },
            React.createElement('span', { className: 'vx-command-label' }, command.label),
            React.createElement('span', { className: 'vx-muted' }, command.detail),
          )
        }),
      )),
    ),
    remoteStatus !== '' ? React.createElement('div', { className: 'vx-muted' }, remoteStatus) : null,
    flat.length === 0 ? React.createElement(EmptyState, { title: '没有匹配项', hint: '换个关键词，或直接输入功能名称。' }) : null,
  )
}
