/**
 * Project folder UI wiring extracted from the client entry: sidebar footer
 * button, sidebar popover with the new-folder prompt, and the settings tab
 * adapter over the shared folders API.
 * @module @alexpeng/dsh-custom-plugin/client/features/folders-wiring
 */

import * as React from 'react'
import { Icon } from '../ui/icons.tsx'
import { FoldersTab as FoldersTabView } from './folders-tab.tsx'
import type { FoldersApi } from './folder-node.tsx'
import { SidebarFoldersPanelView } from './sidebar-folders-panel.tsx'
import type { OverlayProps } from './slot-props.ts'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface FoldersWiringDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
  readonly saveCfg: () => void
  readonly openSessionItem: (id: string) => void
  readonly openWorkspaceItem: (id: string) => Promise<void>
}

export interface FoldersWiring {
  FolderSidebarButton(props: { wide?: boolean }): React.ReactElement
  FoldersTab(props: { useSessions: OverlayProps['useSessions']; useWorkspaces: OverlayProps['useWorkspaces'] }): React.ReactElement
  SidebarFoldersPanel(props: { useSessions: OverlayProps['useSessions']; useWorkspaces: OverlayProps['useWorkspaces'] }): React.ReactElement
}

export function createFoldersWiring(deps: FoldersWiringDeps): FoldersWiring {
  const { S, setS, shallowEqual, useSSelector } = deps.store
  const { askText, askConfirm } = deps.actions
  const saveCfg = deps.saveCfg
  const openSessionItem = deps.openSessionItem
  const openWorkspaceItem = deps.openWorkspaceItem

  /** `sidebar.footer.action` hands the column state down. In the 56px rail the
   * two-character label wrapped into a vertical stack beside the icon, so the
   * text renders only while the sidebar is wide; a host that passes no `wide`
   * keeps the label. */
  const foldersAnchorRef: { current: HTMLElement | null } = { current: null }

  function FolderSidebarButton(props: { wide?: boolean }): React.ReactElement {
    const open = useSSelector((state) => state.foldersOpen === true)
    return React.createElement('button', {
      className: 'vx-foot-btn',
      title: '项目文件夹',
      'aria-haspopup': 'dialog',
      'aria-expanded': open,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        foldersAnchorRef.current = event.currentTarget
        setS({ foldersOpen: !S.foldersOpen, panelOpen: false, promptOpen: false, balanceOpen: false })
      },
    }, React.createElement(Icon, { n: 'folder', size: 15 }), props.wide === false ? null : React.createElement('span', { className: 'vx-foot-label' }, '项目'))
  }

  function useFoldersApi(): FoldersApi {
    const { folders, sessionId, dragFolder, dropHint, folderAdd, folderWsPick } = useSSelector(
      (state) => ({
        folders: state.folders,
        sessionId: state.sessionId,
        dragFolder: state.dragFolder ?? null,
        dropHint: state.dropHint ?? null,
        folderAdd: state.folderAdd ?? null,
        folderWsPick: state.folderWsPick ?? null,
      }),
      shallowEqual,
    )
    return {
      folders,
      getFolders: () => S.folders,
      sessionId,
      dragFolder,
      dropHint,
      folderAdd,
      folderWsPick,
      save: saveCfg,
      askText,
      askConfirm,
      update: (patch) => setS(patch),
      openSessionItem,
      openWorkspaceItem,
    }
  }

  function FoldersTab(props: { useSessions: OverlayProps['useSessions']; useWorkspaces: OverlayProps['useWorkspaces'] }): React.ReactElement {
    const api = useFoldersApi()
    return React.createElement(FoldersTabView, {
      api,
      useSessions: props.useSessions,
      useWorkspaces: props.useWorkspaces,
    })
  }

  function SidebarFoldersPanel(props: { useSessions: OverlayProps['useSessions']; useWorkspaces: OverlayProps['useWorkspaces'] }): React.ReactElement {
    const foldersOpen = useSSelector((state) => state.foldersOpen === true)
    const api = useFoldersApi()
    return React.createElement(SidebarFoldersPanelView, {
      open: foldersOpen,
      anchor: foldersAnchorRef,
      api,
      useSessions: props.useSessions,
      useWorkspaces: props.useWorkspaces,
      onClose: () => setS({ foldersOpen: false }),
      onCreate: () => {
        askText('文件夹名称：', '', (name) => {
          if (name.trim() === '') return
          api.update({ folders: api.getFolders().concat({ id: 'f' + Date.now() + Math.floor(Math.random() * 9999), name, children: [], sessionIds: [], workspaceIds: [], prompts: [] }) })
          api.save()
        })
      },
    })
  }

  return { FolderSidebarButton, FoldersTab, SidebarFoldersPanel }
}
