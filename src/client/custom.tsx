/**
 * Browser half of dsh-custom-plugin: the Custom convenience suite UI.
 *
 * A single mutable store (`S`) drives every surface through a lightweight
 * listener set; components re-render on `setS`. This entry owns installation,
 * the store subscription primitives, slot registration and the disposer;
 * feature controllers and wiring live under `features/*`, pure models and
 * helpers under `ui/*`, and page-global appearance effects under `appearance/*`.
 * @module @alexpeng/dsh-custom-plugin/client/custom
 */

import * as React from 'react'
import type { ThemeRuntime } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { CustomPluginConfig } from '../protocol.ts'
import type { Context } from '@deepseek-ai/cordis'
import { initialStoreState, type PluginLifecycle, type PluginStore, type StoreState } from './features/runtime.ts'
import { ROOT_CLASS_CLEANUP_ORDER } from './shared/root-classes.ts'
import { createStoreActions } from './features/store-actions.ts'
import { createStateController } from './features/state-controller.ts'
import { createHostNavigation } from './features/host-navigation.ts'
import { createAppearanceController } from './appearance/controller.ts'
import { createTimelineController } from './features/timeline-controller.ts'
import { createMermaidController } from './features/mermaid-controller.ts'
import { createMermaidWiring } from './features/mermaid-wiring.tsx'
import { createTurnTailWiring } from './features/turn-tail-wiring.tsx'
import { createBalanceController } from './features/balance-controller.ts'
import { createBalanceWiring } from './features/balance-wiring.tsx'
import { createFoldersWiring } from './features/folders-wiring.tsx'
import { createPromptsWiring } from './features/prompts-wiring.tsx'
import { createWeatherWiring } from './features/weather-wiring.tsx'
import { createInputBridgeWiring } from './features/input-bridge-wiring.tsx'
import { createExportWiring } from './features/export-wiring.tsx'
import { createBackupWiring } from './features/backup-wiring.tsx'
import { createAboutWiring } from './features/about-wiring.tsx'
import { createToolsWiring } from './features/tools-wiring.tsx'
import { createOverlaysWiring } from './features/overlays-wiring.tsx'
import { createAppearanceWiring } from './features/appearance-wiring.tsx'
import { createSearchWiring } from './features/search-wiring.tsx'
import { createCommandPaletteWiring } from './features/command-palette-wiring.tsx'
import { createSettingsWiring } from './features/settings-wiring.tsx'
import { createOverlayRootWiring } from './features/overlay-root.tsx'
import type { SessionListLike, WorkspaceListLike } from './features/session-hooks.ts'

export type { InputBridgeProps, OverlayProps, TurnTailProps } from './features/slot-props.ts'

/** Install the whole Custom UI into the client context. Returns a disposer that unregisters every slot entry. */
export function installCustomPlugin(ctx: Context, reportDiag: (message: string) => void): () => void {
  const C = ctx

  const S: StoreState = initialStoreState()

  let listeners: Array<() => void> = []
  function setS(patch: Partial<StoreState>): void {
    Object.assign(S, patch)
    for (const listener of listeners) {
      try { listener() } catch { /* listener errors never take the GUI down */ }
    }
  }
  /** Shallow object equality for selector results. */
  function shallowEqual<T extends object>(a: T, b: T): boolean {
    if (a === b) return true
    const aKeys = Object.keys(a)
    if (aKeys.length !== Object.keys(b).length) return false
    for (const key of aKeys) {
      if (!Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false
    }
    return true
  }
  /**
   * Subscribe to a slice of the store. The store fan-out is intentionally
   * simple (one listener set), but per-turn entries are the hot path: a
   * balance tick or a toast must not re-render 400 turn-tail rows. The
   * selector runs on every store write; only an unequal result forces a
   * render.
   */
  function useSSelector<T>(selector: (state: StoreState) => T, equal: (a: T, b: T) => boolean = Object.is): T {
    const [, force] = React.useReducer((x: number) => x + 1, 0)
    const selectorRef = React.useRef(selector)
    selectorRef.current = selector
    const equalRef = React.useRef(equal)
    equalRef.current = equal
    const current = selector(S)
    const currentRef = React.useRef(current)
    currentRef.current = current
    React.useEffect(() => {
      const listener = (): void => {
        const next = selectorRef.current(S)
        if (!equalRef.current(currentRef.current, next)) {
          currentRef.current = next
          force()
        }
      }
      listeners.push(listener)
      // A store write can land between this render and effect registration;
      // compare once so that update is not lost.
      listener()
      return () => { listeners = listeners.filter((l) => l !== listener) }
    }, [])
    return current
  }
  const EMPTY_SESSION_INDEX: SessionListLike = { ids: [], byId: {}, phase: 'pending' }
  const EMPTY_WORKSPACE_INDEX: WorkspaceListLike = { items: [], state: 'idle' }
  /** Snapshot hooks backed by the overlay's mirrored indexes; safe to call
   *  from settings.section, which may not receive the product slot hooks. */
  function useBridgedSessions<T>(selector: (state: SessionListLike) => T, equal?: (a: T, b: T) => boolean): T {
    return useSSelector((state) => selector(state.sessionIndex ?? EMPTY_SESSION_INDEX), equal)
  }
  function useBridgedWorkspaces<T>(selector: (state: WorkspaceListLike) => T, equal?: (a: T, b: T) => boolean): T {
    return useSSelector((state) => selector(state.workspaceIndex ?? EMPTY_WORKSPACE_INDEX), equal)
  }

  const store: PluginStore = { S, setS, shallowEqual, useSSelector, useBridgedSessions, useBridgedWorkspaces }
  const lifecycle: PluginLifecycle = { disposed: false }
  const actions = createStoreActions(store)
  const { toast } = actions

  // ================= state, navigation and appearance wiring =================
  let prefetchBackground: ((cfg: CustomPluginConfig) => void) | null = null
  const stateController = createStateController({
    store,
    actions,
    reportDiag,
    lifecycle,
    onCfgLoaded: (cfg) => { prefetchBackground?.(cfg) },
  })
  const loadCfg = stateController.loadCfg
  const saveCfg = stateController.saveCfg
  const bgSaveDebounced = stateController.bgSaveDebounced
  const navigation = createHostNavigation({ ctx: C, store, actions })
  const sessionRemote = navigation.sessionRemote
  const openWorkspaceItem = navigation.openWorkspaceItem
  const openSessionItem = navigation.openSessionItem
  const openHostSettings = navigation.openHostSettings
  const appearance = createAppearanceController({
    readCfg: () => S.cfg,
    isDark: () => S.dark === true,
    getTheme: () => C.get('theme') as ThemeRuntime | undefined,
    reportDiag,
    announce: (message) => { toast(message, 'info') },
    setCfg: (cfg) => setS({ cfg }),
    save: saveCfg,
    debounced: bgSaveDebounced,
  })
  prefetchBackground = (cfg) => { appearance.prefetchBackground(cfg) }
  const applyAppearance = (): void => {
    appearance.apply()
    appearance.releaseBootGate()
  }
  const appearanceBindingsFor = appearance.bindingsFor
  const syncAntiScroll = appearance.syncAntiScroll

  // ================= feature controllers and wiring =================
  const timeline = createTimelineController({ store, lifecycle, reportDiag, actions })
  const { fetchTurns, scrollToSeq, useViewedSession } = timeline
  const mermaid = createMermaidController({ store, actions })
  const { runExport, ExportTab } = createExportWiring({ store, actions })
  const { BackupControls } = createBackupWiring({ store, actions, loadCfg })
  const { AboutTab } = createAboutWiring({ actions })
  const { ToolsTab, BatchModal } = createToolsWiring({ ctx: C, store, actions, saveCfg })
  const { AskModal, ConfirmModal, Toasts } = createOverlaysWiring({ store, actions })
  const { FxCanvas } = createWeatherWiring({ store })
  const { InputBridge } = createInputBridgeWiring({ store, useViewedSession })
  const { MermaidInPlace, MermaidModal, MermaidTab } = createMermaidWiring({ store, actions, mermaid, saveCfg })
  const { TurnTailEntry } = createTurnTailWiring({ store, actions, timeline, mermaid })
  const balance = createBalanceController({ store, actions })
  const { HeaderBalance, BalancePopover, BalancePanelContent } = createBalanceWiring({ store, actions, balance, useViewedSession, openHostSettings, saveCfg })
  const { FolderSidebarButton, FoldersTab, SidebarFoldersPanel } = createFoldersWiring({ store, actions, saveCfg, openSessionItem, openWorkspaceItem })
  const { PromptQuickButton, PromptPopover, PromptsTab, TemplateModal, insertPrompt } = createPromptsWiring({ store, actions, saveCfg, openHostSettings, useViewedSession })
  const { HeaderPanelButton, QuickAppearancePanel, AppearanceSection } = createAppearanceWiring({ store, appearanceBindingsFor, openHostSettings, useViewedSession })
  const { SearchTab } = createSearchWiring({ ctx: C, store, actions, sessionRemote, openSessionItem, scrollToSeq })
  const { CommandPalette } = createCommandPaletteWiring({
    store,
    sessionRemote,
    openHostSettings,
    runExport,
    insertPrompt,
    openSessionItem,
    openWorkspaceItem,
  })
  const { SettingsPage } = createSettingsWiring({
    store,
    sections: {
      appearance: AppearanceSection,
      folders: FoldersTab,
      prompts: PromptsTab,
      search: SearchTab,
      export: ExportTab,
      mermaid: MermaidTab,
      tools: ToolsTab,
      usage: BalancePanelContent,
      backup: BackupControls,
      about: AboutTab,
    },
    overlays: { AskModal, ConfirmModal, TemplateModal, MermaidModal, BatchModal, CommandPalette, Toasts },
  })
  const { OverlayRoot } = createOverlayRootWiring({
    ctx: C,
    store,
    lifecycle,
    applyAppearance,
    syncAntiScroll,
    loadCfg,
    fetchTurns,
    components: {
      FxCanvas,
      MermaidInPlace,
      QuickAppearancePanel,
      SidebarFoldersPanel,
      PromptPopover,
      BalancePopover,
      MermaidModal,
      BatchModal,
      CommandPalette,
      AskModal,
      ConfirmModal,
      TemplateModal,
      Toasts,
    },
  })

  // ================= install =================
  appearance.initializeStyles()
  // Gate plugin-owned UI until the first applyAppearance() pass, so no frame
  // paints the plugin with the fallback material/palette before the user's
  // stored config has loaded.
  appearance.beginBootGate()
  // Start the state read at install (before the shell finishes booting) so the
  // config-aware background prefetch can run in parallel with the boot and the
  // overlay root sees `booted` on its first mount.
  void loadCfg()
  const slots = C.get('slots') as { inject(key: string, fn: () => (() => void) | void): (() => void) | void; register(options: Record<string, unknown>, component: unknown): () => void } | undefined
  if (slots === undefined) {
    console.error('[custom-plugin] slots service unavailable')
    reportDiag('slots service unavailable; surfaces skipped')
    return () => {}
  }
  const unregisterAll: Array<() => void> = []
  const injectedKeys = new Set<string>()
  let injectedCount = 0
  const injectOne = (key: string, id: string, options: Record<string, unknown>, comp: unknown): void => {
    try {
      slots.inject(key, () => {
        try {
          const unregister = slots.register({ name: key, ...options }, comp)
          unregisterAll.push(unregister)
          return unregister
        } catch (error) {
          // `register` runs later, when the host materializes the slot, so it is
          // outside the try below: without this guard a rejected registration
          // (wrong slot kind, bad options) would take the surface down silently
          // while the ring still read green.
          reportDiag('register ' + key + ' (' + id + '): ' + String((error as Error)?.message ?? error))
          return () => {}
        }
      })
      reportDiag('ok ' + key + ' (' + id + ')')
      injectedCount++
      injectedKeys.add(key)
    } catch (error) {
      const message = 'inject ' + key + ' (' + id + '): ' + String((error as Error)?.message ?? error)
      console.error('[custom-plugin] ' + message)
      reportDiag(message)
    }
  }
  injectOne('sidebar.footer.action', 'custom-plugin-folders', { id: 'custom-plugin-folders', order: -100, label: '项目' }, FolderSidebarButton)
  injectOne('shell.overlay', 'custom-plugin-overlay', { id: 'custom-plugin-overlay', order: 10, label: 'Custom 便利套件' }, OverlayRoot)
  injectOne('conversation.input.dock', 'custom-plugin-input', { id: 'custom-plugin-input', order: 30, label: '输入桥接' }, InputBridge)
  injectOne('conversation.chat.turnTail', 'custom-plugin-turn-tail', { id: 'custom-plugin-turn-tail', order: 10 }, TurnTailEntry)
  injectOne('settings.section', 'custom-plugin-appearance', { id: 'custom-plugin-appearance', order: 30, label: '个性化' }, SettingsPage)
  injectOne('conversation.session.header.actions', 'custom-plugin-panel-open', { id: 'custom-plugin-panel-open', order: 5, label: '个性化' }, HeaderPanelButton)
  injectOne('conversation.session.header.actions', 'custom-plugin-prompts', { id: 'custom-plugin-prompts', order: 6, label: '提示词' }, PromptQuickButton)
  injectOne('conversation.session.header.utilities', 'custom-plugin-balance', { id: 'custom-plugin-balance', order: -5, label: '额度' }, HeaderBalance)
  // Requests submitted, not surfaces proven: dsh defers the callback above until
  // the slot is declared, so nothing here knows yet whether the host accepted
  // any of them. Materialization reports itself, per slot, through the `ok` /
  // `register` lines this one follows.
  reportDiag(`client installed: ${injectedCount} injection requests / ${injectedKeys.size} slots`)
  return () => {
    lifecycle.disposed = true
    for (const unregister of unregisterAll.splice(0)) {
      try { unregister() } catch { /* already unregistered */ }
    }
    stateController.dispose()
    // Slot teardown unmounts only the React surfaces; the appearance
    // painter's page-global side effects — theme token overrides, root
    // classes, the liquid-glass SVG filter, the calm-zone poll, the
    // background layer, a pending balance retry — live outside those surfaces
    // and outlive a live disable/re-declare unless reverted here.
    appearance.dispose()
    balance.dispose()
    // Both settle DOM the plugin owns rather than styles: the anti-scroll
    // attributes and the in-place Mermaid wrappers would otherwise outlive
    // the plugin (the React effect cleanup does not run for entries the host
    // unmounts after this disposer).
    try { syncAntiScroll(false) } catch { /* best effort */ }
    mermaid.dispose()
    const d = typeof document !== 'undefined' ? document : null
    if (d !== null) {
      for (const cls of ROOT_CLASS_CLEANUP_ORDER) {
        try { d.documentElement.classList.remove(cls) } catch { /* classList unavailable */ }
      }
    }
  }
}
