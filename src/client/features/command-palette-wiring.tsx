/**
 * Command palette wiring extracted from the client entry: binds the palette
 * view to the store, navigation, export and prompt insert actions.
 * @module @alexpeng/dsh-custom-plugin/client/features/command-palette-wiring
 */

import * as React from 'react'
import { CommandPalette as CommandPaletteView } from './command-palette.tsx'
import type { SessionRemoteLike } from './host-navigation.ts'
import type { OverlayProps } from './slot-props.ts'
import type { PluginStore } from './runtime.ts'

export interface CommandPaletteWiringDeps {
  readonly store: PluginStore
  readonly sessionRemote: () => SessionRemoteLike | undefined
  readonly openHostSettings: (sectionLabel?: string) => void
  readonly runExport: (format: string, signal?: AbortSignal) => Promise<{ ok: boolean; fileName?: string; bytes?: number }>
  readonly insertPrompt: (prompt: import('../../protocol.ts').PromptItem) => void
  readonly openSessionItem: (id: string) => void
  readonly openWorkspaceItem: (id: string) => Promise<void>
}

export interface CommandPaletteWiring {
  CommandPalette(props: { useSessions: OverlayProps['useSessions']; useWorkspaces: OverlayProps['useWorkspaces'] }): React.ReactElement | null
}

export function createCommandPaletteWiring(deps: CommandPaletteWiringDeps): CommandPaletteWiring {
  const { S, setS, useSSelector } = deps.store
  const openHostSettings = deps.openHostSettings

  function CommandPalette(props: { useSessions: OverlayProps['useSessions']; useWorkspaces: OverlayProps['useWorkspaces'] }): React.ReactElement | null {
    const commandOpen = useSSelector((state) => state.commandOpen === true)
    const hasInsertDraft = useSSelector((state) => state.insertDraft !== null)
    return React.createElement(CommandPaletteView, {
      open: commandOpen,
      sessionId: S.sessionId,
      prompts: S.prompts,
      hasInsertDraft,
      useSessions: props.useSessions,
      useWorkspaces: props.useWorkspaces,
      getRemote: deps.sessionRemote,
      onClose: () => setS({ commandOpen: false }),
      onOpenSettings: (section: 'usage' | 'search' | 'folders' | 'prompts' | 'extensions', label: string) => {
        setS({ commandOpen: false, settingsSection: section })
        openHostSettings(label)
      },
      onExport: () => { void deps.runExport('markdown') },
      onInsertPrompt: deps.insertPrompt,
      onOpenSession: deps.openSessionItem,
      onOpenWorkspace: deps.openWorkspaceItem,
    })
  }

  return { CommandPalette }
}
