/**
 * Sidebar project-folders popover extracted from custom.tsx.
 *
 * Presentational only: the store subscription, folder api wiring and the
 * new-folder prompt stay in the custom.tsx wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/sidebar-folders-panel
 */

import * as React from 'react'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import { Icon } from '../ui/icons.tsx'
import { Popover } from '../ui/overlays.tsx'
import { IconButton } from '../ui/primitives.tsx'
import { FolderNode, type FoldersApi } from './folder-node.tsx'
import type { SessionListLike, WorkspaceListLike } from './session-hooks.ts'

export interface SidebarFoldersPanelViewProps {
  open: boolean
  anchor: React.RefObject<HTMLElement | null>
  api: FoldersApi
  useSessions: SnapshotSelectorHook<SessionListLike>
  useWorkspaces: SnapshotSelectorHook<WorkspaceListLike>
  onClose: () => void
  onCreate: () => void
}

export function SidebarFoldersPanelView(props: SidebarFoldersPanelViewProps): React.ReactElement {
  const api = props.api
  return React.createElement(Popover, {
    open: props.open,
    anchor: props.anchor,
    onClose: props.onClose,
    ariaLabel: '项目文件夹',
    width: 300,
    maxHeight: 560,
    align: 'start',
    className: 'vx-folders-pop',
  },
    React.createElement('div', { className: 'vx-pop-head' },
      React.createElement(Icon, { n: 'folder', size: 13 }),
      React.createElement('span', null, '项目文件夹'),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement(IconButton, {
        label: '新建文件夹',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'folderPlus', size: 12 }),
        onClick: props.onCreate,
      }),
      React.createElement(IconButton, {
        label: '关闭项目文件夹',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'x', size: 12 }),
        onClick: props.onClose,
      }),
    ),
    React.createElement('div', { className: 'vx-pop-body' },
      api.folders.length === 0 ? React.createElement('div', { className: 'vx-muted vx-pad-sm' }, '暂无文件夹。在个性化中心可管理，或点击右上角新建。') : null,
      api.folders.map((f) => React.createElement(FolderNode, { key: f.id, node: f, api, useSessions: props.useSessions, useWorkspaces: props.useWorkspaces })),
    ),
  )
}
