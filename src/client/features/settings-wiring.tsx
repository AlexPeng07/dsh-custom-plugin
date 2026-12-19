/**
 * Settings-page hub and its overlay stack wiring extracted from the client
 * entry: store subscriptions, bridged session/workspace hooks, section node
 * assembly and the standalone-document theme/glass sync. The glass sync calls
 * live in `glass/glass-coordination.ts`; this module only consumes the hook.
 * @module @alexpeng/dsh-custom-plugin/client/features/settings-wiring
 */

import * as React from 'react'
import { useSettingsGlassDocument } from '../glass/glass-coordination.ts'
import { PluginThemeContext, applyDocumentTheme } from '../ui/overlays.tsx'
import { SettingsOverlaysView } from './settings-overlays.tsx'
import { SettingsPageView } from './settings-page.tsx'
import type { OverlayProps } from './slot-props.ts'
import type { PluginStore } from './runtime.ts'

export interface SettingsSections {
  appearance: React.ComponentType<any>
  folders: React.ComponentType<any>
  prompts: React.ComponentType<any>
  search: React.ComponentType<any>
  export: React.ComponentType<any>
  mermaid: React.ComponentType<any>
  tools: React.ComponentType<any>
  usage: React.ComponentType<any>
  backup: React.ComponentType<any>
  about: React.ComponentType<any>
}

export interface SettingsOverlayComponents {
  AskModal: React.ComponentType<any>
  ConfirmModal: React.ComponentType<any>
  TemplateModal: React.ComponentType<any>
  MermaidModal: React.ComponentType<any>
  BatchModal: React.ComponentType<any>
  CommandPalette: React.ComponentType<any>
  Toasts: React.ComponentType<any>
}

export interface SettingsWiringDeps {
  readonly store: PluginStore
  readonly sections: SettingsSections
  readonly overlays: SettingsOverlayComponents
}

export interface SettingsWiring {
  SettingsPage(props: Partial<OverlayProps>): React.ReactElement
}

export function createSettingsWiring(deps: SettingsWiringDeps): SettingsWiring {
  const { setS, useSSelector, useBridgedSessions, useBridgedWorkspaces } = deps.store
  const sections = deps.sections
  const overlays = deps.overlays

  /** Modals/toasts owned by the settings overlay while it is open. */
  function SettingsOverlays(props: { useSessions?: OverlayProps['useSessions']; useWorkspaces?: OverlayProps['useWorkspaces'] }): React.ReactElement {
    return React.createElement(SettingsOverlaysView, {
      ask: React.createElement(overlays.AskModal, { key: 'ask' }),
      confirm: React.createElement(overlays.ConfirmModal, { key: 'confirm' }),
      template: React.createElement(overlays.TemplateModal, { key: 'template' }),
      mermaid: React.createElement(overlays.MermaidModal, { key: 'mermaid' }),
      batch: React.createElement(overlays.BatchModal, { key: 'batch', useSessions: props.useSessions as OverlayProps['useSessions'] }),
      command: React.createElement(overlays.CommandPalette, { key: 'command', useSessions: props.useSessions as OverlayProps['useSessions'], useWorkspaces: props.useWorkspaces as OverlayProps['useWorkspaces'] }),
      toasts: React.createElement(overlays.Toasts, { key: 'toasts' }),
    })
  }

  /**
   * The settings-page hub. The host renders this entry inside its own settings
   * page; the left navigation and the cards are ours, everything visual comes
   * from the host tokens.
   */
  function SettingsPage(props: Partial<OverlayProps>): React.ReactElement {
    const section = useSSelector((state) => state.settingsSection)
    const dark = useSSelector((state) => state.dark === true)
    // The settings surface can live in its own host window, whose <html> does
    // not necessarily carry the appearance classes applied to the main window.
    // Mirror the material decision on this subtree so cards keep the frost /
    // liquid treatment (and the filter is present in this document).
    const glassOn = useSSelector((state) => state.cfg.glass === true)
    const glassMode = useSSelector((state) => state.cfg.glassMode === 'liquid' ? 'liquid' : 'frost')
    const bgLive = useSSelector((state) => state.cfg.bgFx !== 'none')
    const pageRef = React.useRef<HTMLDivElement | null>(null)
    // The settings sheet can live in its own host window. Mirror the plugin
    // theme onto that document's root before paint, or every `:root.vx-dark`
    // rule (material, cards, dialogs) is skipped while the host tokens are
    // already dark.
    React.useLayoutEffect(() => {
      applyDocumentTheme(pageRef.current?.ownerDocument, dark)
    }, [dark])
    // The sheet can render in a document of its own on older hosts. Keep that
    // document's glass engine in step with the material and revert it on
    // unmount; the main document is owned by the appearance painter.
    const liquid = useSettingsGlassDocument(pageRef, glassOn, glassMode, dark)
    // The host settings overlay is above .vx-root; global modals and toasts
    // must render from inside it while it is mounted or they are invisible.
    React.useEffect(() => {
      setS({ settingsSurfaceOpen: true })
      return () => { setS({ settingsSurfaceOpen: false }) }
    }, [])
    // The host panel owns the scroll container; entering a section from a
    // scrolled position would otherwise keep that offset on the new cards.
    // Resolve the owner document from the page ref: the settings sheet can be
    // mounted in its own host window, where a global getElementById finds nothing.
    React.useEffect(() => {
      const page = pageRef.current
      if (page === null) return
      const view = page.ownerDocument.defaultView
      let node = page.parentElement
      while (node !== null) {
        const overflowY = view !== null ? view.getComputedStyle(node).overflowY : getComputedStyle(node).overflowY
        if (overflowY === 'auto' || overflowY === 'scroll') { node.scrollTop = 0; return }
        node = node.parentElement
      }
    }, [section])
    const useSessions = (props.useSessions ?? useBridgedSessions) as OverlayProps['useSessions']
    const useWorkspaces = (props.useWorkspaces ?? useBridgedWorkspaces) as OverlayProps['useWorkspaces']
    const foldersProps = { useSessions, useWorkspaces }
    const sectionNodes = {
      appearance: React.createElement(sections.appearance, null),
      folders: React.createElement(sections.folders, foldersProps),
      prompts: React.createElement(sections.prompts, null),
      search: React.createElement(sections.search, null),
      export: React.createElement(sections.export, null),
      mermaid: React.createElement(sections.mermaid, null),
      tools: React.createElement(sections.tools, null),
      usage: React.createElement(sections.usage, null),
      backup: React.createElement(sections.backup, null),
      about: React.createElement(sections.about, null),
    }
    return React.createElement(PluginThemeContext.Provider, { value: dark },
      React.createElement(React.Fragment, null,
        React.createElement(SettingsPageView, {
          section,
          glassOn,
          liquid,
          bgLive,
          pageRef,
          onSelect: (id: string) => setS({ settingsSection: id }),
          sections: sectionNodes,
        }),
        // Global decision surfaces follow the settings overlay's stacking level.
        React.createElement(SettingsOverlays, { useSessions: foldersProps.useSessions, useWorkspaces: foldersProps.useWorkspaces }),
      ))
  }

  return { SettingsPage }
}
