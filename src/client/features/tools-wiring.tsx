/**
 * Efficiency tools and batch archive wiring extracted from the client entry:
 * config toggles, command/batch modal openers and the archive action resolver.
 * @module @alexpeng/dsh-custom-plugin/client/features/tools-wiring
 */

import * as React from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { CustomPluginConfig } from '../../protocol.ts'
import { BatchModal as BatchModalView } from './batch-modal.tsx'
import { ToolsTabView } from './tools-tab.tsx'
import type { OverlayProps } from './slot-props.ts'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface ToolsWiringDeps {
  readonly ctx: Context
  readonly store: PluginStore
  readonly actions: StoreActions
  readonly saveCfg: () => void
}

export interface ToolsWiring {
  ToolsTab(): React.ReactElement
  BatchModal(props: { useSessions: OverlayProps['useSessions'] }): React.ReactElement | null
}

export function createToolsWiring(deps: ToolsWiringDeps): ToolsWiring {
  const C = deps.ctx
  const { S, setS, useSSelector } = deps.store
  const { toast, askConfirm } = deps.actions
  const saveCfg = deps.saveCfg

  function ToolsTab(): React.ReactElement {
    const cfg = useSSelector((state) => state.cfg)
    const set = (k: keyof CustomPluginConfig, v: boolean): void => {
      setS({ cfg: { ...cfg, [k]: v } })
      saveCfg()
    }
    return React.createElement(ToolsTabView, {
      antiScroll: cfg.antiScroll === true,
      formula: cfg.formula === true,
      onToggle: (key, value) => set(key, value),
      onSave: saveCfg,
      onOpenCommand: () => setS({ commandOpen: true }),
      onOpenBatch: () => setS({ batchModal: true }),
    })
  }

  function BatchModal(props: { useSessions: OverlayProps['useSessions'] }): React.ReactElement | null {
    const batchModal = useSSelector((state) => state.batchModal === true)
    return React.createElement(BatchModalView, {
      open: batchModal,
      useSessions: props.useSessions,
      getArchiveSession: () => {
        const workspaces = C.get('workspaces') as { archiveSession(id: string): Promise<void> } | undefined
        return workspaces === undefined || typeof workspaces.archiveSession !== 'function'
          ? undefined
          : (id: string) => workspaces.archiveSession(id)
      },
      onClose: () => setS({ batchModal: false }),
      onAskConfirm: askConfirm,
      onToast: toast,
    })
  }

  return { ToolsTab, BatchModal }
}
