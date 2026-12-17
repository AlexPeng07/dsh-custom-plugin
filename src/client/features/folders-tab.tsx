/**
 * Project-folder settings tab extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/folders-tab
 */

import * as React from 'react'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import { addFolder as addFolderNode, filterFolders } from '../ui/folders-model.ts'
import { Button, EmptyState } from '../ui/primitives.tsx'
import { FolderNode, type FoldersApi } from './folder-node.tsx'
import type { SessionListLike, WorkspaceListLike } from './session-hooks.ts'

export interface FoldersTabProps {
  api: FoldersApi
  useSessions: SnapshotSelectorHook<SessionListLike>
  useWorkspaces: SnapshotSelectorHook<WorkspaceListLike>
}

export function FoldersTab(props: FoldersTabProps): React.ReactElement {
  const api = props.api
  const [query, setQuery] = React.useState('')
  const addRoot = (): void => {
    api.askText('文件夹名称：', '', (name) => {
      const trimmed = name.trim()
      if (trimmed === '') return
      api.update({
        folders: addFolderNode(api.getFolders(), null, {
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
  const visible = filterFolders(api.folders, query)
  return React.createElement('div', { className: 'vx-col' },
    React.createElement('div', { className: 'vx-toolbar' },
      React.createElement('input', {
        className: 'vx-input',
        placeholder: '搜索文件夹或引用…',
        value: query,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.currentTarget.value),
      }),
      React.createElement(Button, { variant: 'primary', size: 'sm', onClick: addRoot }, '新建文件夹'),
    ),
    api.folders.length === 0
      ? React.createElement(EmptyState, {
        title: '还没有文件夹',
        hint: '新建一个文件夹，把常用会话、工作区和提示词收在一起。',
        action: React.createElement(Button, { variant: 'primary', size: 'sm', onClick: addRoot }, '新建文件夹'),
      })
      : (visible.length === 0
        ? React.createElement(EmptyState, { title: '没有匹配的文件夹', hint: '换个关键词，或清空搜索。' })
        : React.createElement('div', { className: 'vx-folder-list' },
          visible.map((folder) => React.createElement(FolderNode, { key: folder.id, node: folder, api: api, useSessions: props.useSessions, useWorkspaces: props.useWorkspaces })),
        )),
  )
}
