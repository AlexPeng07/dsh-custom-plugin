/**
 * Always-mounted overlay root extracted from the client entry: theme tracking,
 * command palette shortcut, appearance/anti-scroll effects, session/workspace
 * index mirroring, streaming timeline poll and the overlay children tree.
 * @module @alexpeng/dsh-custom-plugin/client/features/overlay-root
 */

import * as React from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { isCommandPaletteShortcut } from '../../shared/productivity.ts'
import { ROOT_CLASS } from '../shared/root-classes.ts'
import { canPollTimeline, shouldFetchFinalTurns } from '../ui/flow-model.ts'
import { uniqueIds } from '../ui/index-bridge.ts'
import { PluginThemeContext } from '../ui/overlays.tsx'
import { useSessionsSafe, useWorkspacesSafe, type SessionListLike, type WorkspaceListLike } from './session-hooks.ts'
import type { OverlayProps } from './slot-props.ts'
import type { PluginLifecycle, PluginStore } from './runtime.ts'

export interface OverlayRootComponents {
  FxCanvas: React.ComponentType<any>
  MermaidInPlace: React.ComponentType<any>
  QuickAppearancePanel: React.ComponentType<any>
  SidebarFoldersPanel: React.ComponentType<any>
  PromptPopover: React.ComponentType<any>
  BalancePopover: React.ComponentType<any>
  MermaidModal: React.ComponentType<any>
  BatchModal: React.ComponentType<any>
  CommandPalette: React.ComponentType<any>
  AskModal: React.ComponentType<any>
  ConfirmModal: React.ComponentType<any>
  TemplateModal: React.ComponentType<any>
  Toasts: React.ComponentType<any>
}

export interface OverlayRootWiringDeps {
  readonly ctx: Context
  readonly store: PluginStore
  readonly lifecycle: PluginLifecycle
  readonly applyAppearance: () => void
  readonly syncAntiScroll: (on: boolean) => void
  readonly loadCfg: () => Promise<void>
  readonly fetchTurns: (sessionId: string) => Promise<void>
  readonly components: OverlayRootComponents
}

export interface OverlayRootWiring {
  OverlayRoot(props: OverlayProps): React.ReactElement
}

export function createOverlayRootWiring(deps: OverlayRootWiringDeps): OverlayRootWiring {
  const C = deps.ctx
  const { S, setS, shallowEqual, useSSelector } = deps.store
  const lifecycle = deps.lifecycle
  const applyAppearance = deps.applyAppearance
  const syncAntiScroll = deps.syncAntiScroll
  const loadCfg = deps.loadCfg
  const fetchTurns = deps.fetchTurns
  const {
    FxCanvas, MermaidInPlace, QuickAppearancePanel, SidebarFoldersPanel,
    PromptPopover, BalancePopover, MermaidModal, BatchModal, CommandPalette,
    AskModal, ConfirmModal, TemplateModal, Toasts,
  } = deps.components

  function OverlayRoot(props: OverlayProps): React.ReactElement {
    // The overlay tree is always mounted; subscribe only to the fields it
    // renders (overlays/config/theme/session), not to turns/toasts/usage.
    const {
      cfg, dark, booted, sessionId, settingsSurfaceOpen,
    } = useSSelector(
      (state) => ({
        cfg: state.cfg,
        dark: state.dark,
        booted: state.booted,
        sessionId: state.sessionId,
        settingsSurfaceOpen: state.settingsSurfaceOpen,
      }),
      shallowEqual,
    )
    /** 当前 GUI 实际配色。主题服务已解析的快照最权威（覆盖 GUI 内全局深色
     * 切换，与 OS 偏好无关）；其次 body 上呈现器维护的 data-ds-dark-theme；
     * 最后兜底操作系统 prefers-color-scheme。 */
    const readDark = (): boolean => {
      try {
        const theme = C.get('theme')
        if (theme !== undefined) {
          const scheme = theme.getTheme()?.active?.colorScheme
          if (scheme === 'dark') return true
          if (scheme === 'light') return false
        }
      } catch { /* theme service not ready yet */ }
      const d = typeof document !== 'undefined' ? document : null
      if (d !== null && d.body !== null && d.body.hasAttribute('data-ds-dark-theme')) return true
      const w = typeof window !== 'undefined' ? window : null
      if (w !== null && w.matchMedia !== undefined && w.matchMedia('(prefers-color-scheme: dark)').matches) return true
      return false
    }
    React.useEffect(() => { void loadCfg() }, [])
    React.useEffect(() => {
      const d = typeof document !== 'undefined' ? document : null
      if (d === null) return
      const onKey = (event: KeyboardEvent): void => {
        const target = event.target as HTMLElement | null
        if (!isCommandPaletteShortcut(event, target)) return
        event.preventDefault()
        setS({ commandOpen: !S.commandOpen })
      }
      d.addEventListener('keydown', onKey)
      return () => d.removeEventListener('keydown', onKey)
    }, [])
    React.useEffect(() => { if (booted) applyAppearance() }, [booted, cfg.bg, cfg.bgFx, cfg.bgFxPreset, cfg.bgLagoonInk, cfg.bgStrength, cfg.bgDensity, cfg.bgSpeed, cfg.bgFps, cfg.bgFontPx, cfg.bgOpacity, cfg.bgIntensity, cfg.bgFocus, cfg.glass, cfg.glassMode, cfg.globalGlass, dark])
    React.useEffect(() => {
      syncAntiScroll(cfg.antiScroll === true)
      // Unmount/disable must restore scroll-behavior on every element this
      // page-global effect touched; otherwise the GUI keeps the forced
      // `auto` behavior after the plugin is gone.
      return () => { syncAntiScroll(false) }
    }, [cfg.antiScroll])
    React.useEffect(() => {
      const w = typeof window !== 'undefined' ? window : null
      const d = typeof document !== 'undefined' ? document : null
      const applyDark = (nextDark: boolean): void => {
        // Palette backgrounds follow the theme now (dark variants are
        // derived), so a flip only needs to re-render and re-paint.
        S.dark = nextDark
        setS({ dark: nextDark })
      }
      applyDark(readDark())
      // GUI 全局主题切换（权威：主题服务事件，覆盖浅/深/system 偏好）
      let offTheme: (() => boolean) | undefined
      try {
        offTheme = C.on('theme/change', (snap) => applyDark(snap.active?.colorScheme === 'dark'))
      } catch { /* theme event unavailable */ }
      // OS 配色变化（system 偏好时主题服务也会重发 theme/change，此处幂等兜底）
      let mq: MediaQueryList | undefined
      let onMq: ((e: MediaQueryListEvent) => void) | undefined
      if (w !== null && w.matchMedia !== undefined) {
        mq = w.matchMedia('(prefers-color-scheme: dark)')
        onMq = (): void => applyDark(readDark())
        if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMq)
        else if (typeof mq.addListener === 'function') mq.addListener(onMq as () => void)
      }
      // DOM 兜底：body[data-ds-dark-theme] 由主题呈现器按快照维护
      let observer: MutationObserver | null = null
      if (d !== null && d.body !== null && typeof MutationObserver === 'function') {
        observer = new MutationObserver(() => applyDark(readDark()))
        observer.observe(d.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
      }
      return () => {
        if (offTheme !== undefined) { try { offTheme() } catch { /* already removed */ } }
        if (mq !== undefined && onMq !== undefined) {
          if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onMq)
          else if (typeof mq.removeListener === 'function') mq.removeListener(onMq as () => void)
        }
        if (observer !== null) observer.disconnect()
      }
    }, [])
    React.useEffect(() => {
      // boot 时再对一次表：此刻主题服务必然就绪，避免启动窗口期的误判
      const dark = readDark()
      S.dark = dark
      setS({ dark })
    }, [booted])
    // Mirror the resolved GUI theme onto <html>: the glass fill rules are
    // theme-scoped at :root so they reach every surface with one selector —
    // including ones mounted outside .vx-root (the balance hover), which the
    // .vx-root-scoped rules can never match.
    React.useEffect(() => {
      const d = typeof document !== 'undefined' ? document : null
      if (d === null) return
      d.documentElement.classList.toggle(ROOT_CLASS.dark, dark === true)
      d.documentElement.classList.toggle(ROOT_CLASS.light, dark !== true)
    }, [dark])
    // Refresh the turns data while the session is streaming: the turn-tail
    // chips (LaTeX / MathML / Mermaid) appear as soon as the next fetch lands,
    // without waiting for a session switch to trigger one.
    const sessions = useSessionsSafe(props)
    const workspaces = useWorkspacesSafe(props)
    const lastIndexRef = React.useRef<{ sessions: SessionListLike | null; workspaces: WorkspaceListLike | null }>({ sessions: null, workspaces: null })
    React.useEffect(() => {
      if (lastIndexRef.current.sessions === sessions && lastIndexRef.current.workspaces === workspaces) return
      lastIndexRef.current = { sessions, workspaces }
      setS({
        sessionIndex: sessions === null ? null : { ...sessions, ids: uniqueIds(sessions.ids) },
        workspaceIndex: workspaces,
      })
    }, [sessions, workspaces])
    const summary = sessions !== null && sessionId !== null ? sessions.byId[sessionId] : null
    React.useEffect(() => {
      const watchedId = S.sessionId
      if (watchedId === null) return
      const running = summary?.running === true
      if (!running) return
      let inFlight = false
      const tick = (): void => {
        const d = typeof document !== 'undefined' ? document : null
        // Background tabs do not need a full log replay every 3 seconds; the
        // visibility handler catches up immediately on return.
        const id = S.sessionId
        if (!canPollTimeline({ inFlight, hidden: d !== null && d.hidden, sessionId: id }) || id === null) return
        inFlight = true
        void fetchTurns(id).finally(() => { inFlight = false })
      }
      const handle = setInterval(tick, 3000)
      const onVisibility = (): void => {
        const d = typeof document !== 'undefined' ? document : null
        if (d === null || !d.hidden) tick()
      }
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      return () => {
        clearInterval(handle)
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
        // The run just ended (or the effect re-ran): take one final snapshot
        // so the last streamed turn's chips land without a manual session
        // switch. A session switch is handled by useViewedSession, so only
        // fetch when the watched session is still the selected one.
        if (shouldFetchFinalTurns(lifecycle.disposed, S.sessionId, watchedId)) void fetchTurns(watchedId)
      }
    }, [sessionId, summary?.running])
    const children: React.ReactElement[] = [React.createElement(FxCanvas, { key: 'fx' })]
    children.push(React.createElement(MermaidInPlace, { key: 'mmd' }))
    // The quick panel stays mounted so its exit animation can run; the
    // Popover renders nothing while fully closed.
    children.push(React.createElement(QuickAppearancePanel, { key: 'panel' }))
    children.push(React.createElement(SidebarFoldersPanel, { key: 'folders', useSessions: props.useSessions, useWorkspaces: props.useWorkspaces }))
    children.push(React.createElement(PromptPopover, { key: 'prompt' }))
    children.push(React.createElement(BalancePopover, { key: 'balance' }))
    // The host settings overlay sits at body-level z-index 1000, above the
    // shell's overlay layer that contains .vx-root. While our hub is mounted
    // inside it, the global modals/toasts must render from SettingsPage or
    // they would be invisible behind that overlay.
    if (!settingsSurfaceOpen) {
      // Keep the decision surfaces mounted so Dialog can run its exit motion.
      children.push(React.createElement(MermaidModal, { key: 'mermaid' }))
      children.push(React.createElement(BatchModal, { key: 'batch', useSessions: props.useSessions }))
      children.push(React.createElement(CommandPalette, { key: 'command', useSessions: props.useSessions, useWorkspaces: props.useWorkspaces }))
      children.push(React.createElement(AskModal, { key: 'ask' }))
      children.push(React.createElement(ConfirmModal, { key: 'confirm' }))
      children.push(React.createElement(TemplateModal, { key: 'template' }))
      children.push(React.createElement(Toasts, { key: 'toasts' }))
    }
    return React.createElement(PluginThemeContext.Provider, { value: dark },
      React.createElement('div', { className: `vx-root ${dark ? ROOT_CLASS.dark : ROOT_CLASS.light}` }, children))
  }

  return { OverlayRoot }
}
