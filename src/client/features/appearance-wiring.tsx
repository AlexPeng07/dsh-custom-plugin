/**
 * Appearance UI wiring extracted from the client entry: header entry button,
 * anchored quick panel and settings section, sharing the appearance control
 * bindings created by the appearance controller.
 * @module @alexpeng/dsh-custom-plugin/client/features/appearance-wiring
 */

import * as React from 'react'
import type { CustomPluginConfig } from '../../protocol.ts'
import type { AppearanceBindingsModel } from '../appearance/bindings.ts'
import { selectAppearanceSlice } from '../bg-params.ts'
import { Icon } from '../ui/icons.tsx'
import { AppearanceSectionView } from './appearance-section.tsx'
import { QuickAppearancePanelView } from './quick-appearance-panel.tsx'
import type { SessionScopedProps, ViewedSessionHook } from './slot-props.ts'
import type { PluginStore } from './runtime.ts'

export interface AppearanceWiringDeps {
  readonly store: PluginStore
  readonly appearanceBindingsFor: (cfg: CustomPluginConfig) => AppearanceBindingsModel
  readonly openHostSettings: (sectionLabel?: string) => void
  readonly useViewedSession: ViewedSessionHook
}

export interface AppearanceWiring {
  HeaderPanelButton(props: SessionScopedProps): React.ReactElement
  QuickAppearancePanel(): React.ReactElement
  AppearanceSection(): React.ReactElement
}

export function createAppearanceWiring(deps: AppearanceWiringDeps): AppearanceWiring {
  const { S, setS, shallowEqual, useSSelector } = deps.store
  const useViewedSession = deps.useViewedSession
  const appearanceBindingsFor = deps.appearanceBindingsFor
  const openHostSettings = deps.openHostSettings

  /** Anchor of the header quick panel; the click handler stores the button.
   *  A plain mutable object, not React.useRef: the install function is not a
   *  component, so calling a hook here reads a null dispatcher. */
  const panelAnchorRef: { current: HTMLElement | null } = { current: null }

  function HeaderPanelButton(props: SessionScopedProps): React.ReactElement {
    useViewedSession(props)
    const open = useSSelector((state) => state.panelOpen === true)
    return React.createElement('button', {
      className: 'vx-header-btn',
      title: '个性化',
      'aria-haspopup': 'dialog',
      'aria-expanded': open,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        panelAnchorRef.current = event.currentTarget
        setS({ panelOpen: !S.panelOpen, foldersOpen: false, promptOpen: false, balanceOpen: false })
      },
    }, React.createElement(Icon, { n: 'sliders', size: 13 }), React.createElement('span', null, '个性化'))
  }

  /**
   * Appearance write handlers shared by the quick panel and the settings page.
   * Discrete choices save once; a slider drag publishes immediately and only
   * the host POST is debounced.
   */
  function useAppearanceBindings(cfg: CustomPluginConfig): AppearanceBindingsModel {
    return appearanceBindingsFor(cfg)
  }

  /**
   * Header quick panel: a 380px anchored popover with the appearance controls
   * only. Management lives in the settings page; this surface opens under the
   * button, closes on Escape/outside press, and hands focus back to it.
   */
  function QuickAppearancePanel(): React.ReactElement {
    const panelOpen = useSSelector((state) => state.panelOpen === true)
    const { cfg, dark } = useSSelector(selectAppearanceSlice, shallowEqual)
    const bindings = useAppearanceBindings(cfg)
    return React.createElement(QuickAppearancePanelView, {
      open: panelOpen,
      anchor: panelAnchorRef,
      cfg,
      dark,
      bindings,
      onClose: () => setS({ panelOpen: false }),
      onOpenSettings: () => openHostSettings(),
    })
  }

  function AppearanceSection(): React.ReactElement {
    const { cfg, dark } = useSSelector(selectAppearanceSlice, shallowEqual)
    const bindings = useAppearanceBindings(cfg)
    return React.createElement(AppearanceSectionView, { cfg, dark, ...bindings })
  }

  return { HeaderPanelButton, QuickAppearancePanel, AppearanceSection }
}
