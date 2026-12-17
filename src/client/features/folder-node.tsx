/**
 * Recursive project-folder tree node extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/folder-node
 */

import * as React from 'react'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { FolderNode as FolderNodeData } from '../../protocol.ts'
import { addFolder as addFolderNode, cloneFolders, deleteFolder as deleteFolderNode, findFolder, folderCount, moveFolder as moveFolderNode, moveFolderOrder, renameFolder as renameFolderNode } from '../ui/folders-model.ts'
import { Icon } from '../ui/icons.tsx'
import { useSessionsSafe, useWorkspacesSafe, type SessionListLike, type WorkspaceListLike, type WorkspaceRowLike } from './session-hooks.ts'

export interface FolderDropHint {
  id: string
  zone: string
}

export interface FoldersPatch {
  folders?: FolderNodeData[]
  folderAdd?: string | null
  folderWsPick?: string | null
  dragFolder?: string | null
  dropHint?: FolderDropHint | null
}

export interface FoldersApi {
  folders: FolderNodeData[]
  getFolders: () => FolderNodeData[]
  sessionId: string | null
  dragFolder: string | null
  dropHint: FolderDropHint | null
  folderAdd: string | null
  folderWsPick: string | null
  save: () => void
  askText: (title: string, value: string, cb: (text: string) => void, allowEmpty?: boolean) => void
  askConfirm: (message: string, cb: (ok: boolean) => void) => void
  update: (patch: FoldersPatch) => void
  openSessionItem: (id: string) => void
  openWorkspaceItem: (id: string) => void
}

export interface FolderNodeProps {
  node: FolderNodeData
  api: FoldersApi
  useSessions: SnapshotSelectorHook<SessionListLike>
  useWorkspaces: SnapshotSelectorHook<WorkspaceListLike>
}

export function FolderNode(props: FolderNodeProps): React.ReactElement {
  const api = props.api
  const node = props.node
  const [open, setOpen] = React.useState(true)
  const sessions = useSessionsSafe(props)
  const byId = sessions !== null ? (sessions.byId as unknown as Record<string, { displayTitle?: string; title?: string; running?: boolean }>) : {}
  const workspaces = useWorkspacesSafe(props)
  const wsItems = workspaces !== null && workspaces.items !== undefined ? (workspaces.items as unknown as WorkspaceRowLike[]) : []
  const wsTitle = (w: WorkspaceRowLike): string => w.title || w.path || w.workspaceId
  const [renaming, setRenaming] = React.useState(false)
  const [draftName, setDraftName] = React.useState(node.name)
  const beginRename = (): void => {
    setDraftName(node.name)
    setRenaming(true)
  }
  const commitRename = (): void => {
    if (!renaming) return
    setRenaming(false)
    if (draftName.trim() === '' || draftName.trim() === node.name) { setDraftName(node.name); return }
    api.update({ folders: renameFolderNode(api.getFolders(), node.id, draftName) })
    api.save()
  }
  const addChildFolder = (): void => {
    api.askText('文件夹名称：', '', (name) => {
      const trimmed = name.trim()
      if (trimmed === '') return
      api.update({
        folders: addFolderNode(api.getFolders(), node.id, {
          id: 'f' + Date.now() + Math.floor(Math.random() * 9999),
          name: trimmed,
          children: [],
          sessionIds: [],
          workspaceIds: [],
          prompts: [],
        }),
      })
      api.save()
    })
  }
  const delFolder = (): void => {
    api.askConfirm(`删除文件夹「${node.name}」及其子文件夹？（会话与提示词不会被删除）`, (ok) => {
      if (!ok) return
      api.update({ folders: deleteFolderNode(api.getFolders(), node.id) })
      api.save()
    })
  }
  const removeRef = (kind: 'session' | 'workspace', id: string): void => {
    const folders = cloneFolders(api.getFolders())
    const target = findFolder(folders, node.id)
    if (target === null) return
    if (kind === 'session') target.sessionIds = (target.sessionIds ?? []).filter((x) => x !== id)
    else target.workspaceIds = (target.workspaceIds ?? []).filter((x) => x !== id)
    api.update({ folders })
    api.save()
  }
  const moveNode = (srcId: string, targetId: string, mode: string): void => {
    if (srcId === '' || srcId === targetId) return
    const zone = mode === 'before' || mode === 'after' ? mode : 'inside'
    api.update({ folders: moveFolderNode(api.getFolders(), srcId, targetId, zone) })
    api.save()
  }
  const moveSelf = (direction: -1 | 1): void => {
    api.update({ folders: moveFolderOrder(api.getFolders(), node.id, direction) })
    api.save()
  }
  const rowDrop = (e: React.DragEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const srcId = api.dragFolder
    const hint = api.dropHint
    api.update({ dragFolder: null, dropHint: null })
    if (srcId !== null) moveNode(srcId, node.id, hint !== null && hint.zone !== null ? hint.zone : 'inside')
  }
  const rowOver = (e: React.DragEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const r = e.currentTarget.getBoundingClientRect()
    const y = e.clientY - r.top
    const zone = y < r.height * 0.28 ? 'before' : (y > r.height * 0.72 ? 'after' : 'inside')
    if (api.dropHint === null || api.dropHint.id !== node.id || api.dropHint.zone !== zone) api.update({ dropHint: { id: node.id, zone } })
  }
  const rowLeave = (): void => { if (api.dropHint !== null && api.dropHint.id === node.id) api.update({ dropHint: null }) }
  const adding = api.folderAdd === node.id
  const pickingWs = api.folderWsPick === node.id
  const hintZone = api.dropHint !== null && api.dropHint.id === node.id ? api.dropHint.zone : null
  const children = node.children ?? []
  const sessIds = node.sessionIds ?? []
  const wsIds = node.workspaceIds ?? []
  return React.createElement('div', { className: 'vx-folder' },
    React.createElement('div', {
      className: 'vx-folder-head' + (hintZone === 'inside' ? ' drop-inside' : (hintZone === 'before' ? ' drop-before' : (hintZone === 'after' ? ' drop-after' : ''))),
      draggable: true,
      onDragStart: (e: React.DragEvent) => { api.update({ dragFolder: node.id }); try { e.dataTransfer.setData('text/plain', node.id) } catch { /* dataTransfer unavailable */ } },
      onDragEnd: () => api.update({ dragFolder: null, dropHint: null }),
      onDragOver: rowOver,
      onDragLeave: rowLeave,
      onDrop: rowDrop,
    },
      React.createElement('button', { className: 'vx-mini', title: open ? '折叠' : '展开', onClick: (e: React.MouseEvent) => { e.stopPropagation(); setOpen(!open) } },
        React.createElement(Icon, { n: open ? 'chevronDown' : 'chevronRight', size: 12 })),
      React.createElement(Icon, { n: 'folder', size: 14 }),
      renaming
        ? React.createElement('input', {
          className: 'vx-input vx-rename-input',
          value: draftName,
          autoFocus: true,
          'aria-label': '文件夹名称',
          onClick: (e: React.MouseEvent) => e.stopPropagation(),
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraftName(e.currentTarget.value),
          onBlur: commitRename,
          onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') { e.preventDefault(); commitRename() }
            else if (e.key === 'Escape') { e.preventDefault(); setRenaming(false); setDraftName(node.name) }
          },
        })
        : React.createElement('span', {
          className: 'vx-folder-name',
          title: node.name,
          onDoubleClick: (e: React.MouseEvent) => { e.stopPropagation(); beginRename() },
        }, node.name),
      React.createElement('span', { className: 'vx-badge' }, folderCount(node)),
      React.createElement('button', { className: 'vx-mini', title: '上移', 'aria-label': '上移文件夹', onClick: (e: React.MouseEvent) => { e.stopPropagation(); moveSelf(-1) } }, React.createElement(Icon, { n: 'arrowUp', size: 11 })),
      React.createElement('button', { className: 'vx-mini', title: '下移', 'aria-label': '下移文件夹', onClick: (e: React.MouseEvent) => { e.stopPropagation(); moveSelf(1) } }, React.createElement(Icon, { n: 'arrowDown', size: 11 })),
      React.createElement('button', { className: 'vx-mini', title: '重命名', 'aria-label': '重命名文件夹', onClick: (e: React.MouseEvent) => { e.stopPropagation(); beginRename() } }, React.createElement(Icon, { n: 'pencil', size: 11 })),
      React.createElement('button', { className: 'vx-mini', title: '删除', 'aria-label': '删除文件夹', onClick: (e: React.MouseEvent) => { e.stopPropagation(); delFolder() } }, React.createElement(Icon, { n: 'trash', size: 11 })),
    ),
    open
      ? React.createElement('div', { className: 'vx-folder-body' },
        children.map((c) => React.createElement(FolderNode, { key: c.id, node: c, api: api, useSessions: props.useSessions, useWorkspaces: props.useWorkspaces })),
        wsIds.map((wid) => {
          const w = wsItems.find((x) => x.workspaceId === wid)
          if (w === undefined) return null
          return React.createElement('div', { key: 'w' + wid, className: 'vx-item-row' },
            React.createElement(Icon, { n: 'briefcase', size: 12 }),
            React.createElement('button', { className: 'vx-item-name', title: wsTitle(w), onClick: () => void api.openWorkspaceItem(wid) }, wsTitle(w)),
            React.createElement('button', { className: 'vx-mini', title: '移出', onClick: () => removeRef('workspace', wid) }, React.createElement(Icon, { n: 'x', size: 10 })),
          )
        }),
        sessIds.map((sid) => {
          const sum = byId[sid]
          const name = sum !== undefined ? (sum.displayTitle || sum.title || sid) : sid
          return React.createElement('div', { key: 's' + sid, className: 'vx-item-row' },
            React.createElement(Icon, { n: 'message', size: 12 }),
            React.createElement('button', { className: 'vx-item-name', title: name, onClick: () => api.openSessionItem(sid) }, name),
            React.createElement('button', { className: 'vx-mini', title: '移出', onClick: () => removeRef('session', sid) }, React.createElement(Icon, { n: 'x', size: 10 })),
          )
        }),
        React.createElement('div', { className: 'vx-row vx-pad-sm' },
          React.createElement('button', { className: 'vx-btn vx-btn-sm', onClick: () => api.update({ folderAdd: adding ? null : node.id, folderWsPick: null }) },
            React.createElement(Icon, { n: 'plus', size: 11 }), ' 添加'),
          adding ? React.createElement('button', { className: 'vx-btn vx-btn-sm', onClick: () => api.update({ folderWsPick: pickingWs ? null : node.id }) },
            React.createElement(Icon, { n: 'briefcase', size: 11 }), ' 工作区') : null,
        ),
        adding
          ? React.createElement('div', { className: 'vx-form' },
            React.createElement('button', { className: 'vx-btn vx-btn-sm', onClick: addChildFolder }, React.createElement(Icon, { n: 'folderPlus', size: 11 }), ' 新建子文件夹'),
            api.sessionId !== null
              ? React.createElement('button', { className: 'vx-btn vx-btn-sm', onClick: () => {
                const folders = JSON.parse(JSON.stringify(api.getFolders())) as FolderNodeData[]
                const target = findFolder(folders, node.id)
                if (target !== null) {
                  target.sessionIds = target.sessionIds ?? []
                  if (target.sessionIds.indexOf(api.sessionId as string) < 0) target.sessionIds.push(api.sessionId as string)
                }
                api.update({ folders, folderAdd: null })
                api.save()
              } }, React.createElement(Icon, { n: 'message', size: 11 }), ' 添加当前会话')
              : null,
            pickingWs
              ? React.createElement('div', { className: 'vx-list' },
                wsItems.filter((w) => wsIds.indexOf(w.workspaceId) < 0).map((w) => React.createElement('button', {
                  key: w.workspaceId,
                  className: 'vx-list-item',
                  onClick: () => {
                    const folders = JSON.parse(JSON.stringify(api.getFolders())) as FolderNodeData[]
                    const target = findFolder(folders, node.id)
                    if (target !== null) {
                      target.workspaceIds = target.workspaceIds ?? []
                      if (target.workspaceIds.indexOf(w.workspaceId) < 0) target.workspaceIds.push(w.workspaceId)
                    }
                    api.update({ folders, folderAdd: null, folderWsPick: null })
                    api.save()
                  },
                }, wsTitle(w))))
              : null,
          )
          : null,
      )
      : null,
  )
}
