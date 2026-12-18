/**
 * Host service navigation helpers extracted from the client entry: session and
 * workspace opening, remote session access, and the host settings-page walker.
 * @module @alexpeng/dsh-custom-plugin/client/features/host-navigation
 */

import type { Context } from '@deepseek-ai/cordis'
import type { PluginStore, StoreActions } from './runtime.ts'

/** The `ctx.remote.session` methods this plugin calls. */
export interface SessionRemoteLike {
  fork(request: { sessionId: string; atSeq?: number }): Promise<{ ok: true; value: { sessionId: string } } | { ok: false; error?: unknown }>
  search(request: { query: string }, signal?: AbortSignal): Promise<{ ok: true; value: { items: Array<{ sessionId: string; snippet: string }> } } | { ok: false; error?: unknown }>
}

/** The `ctx.uiWorkspace` navigation methods this plugin calls. */
export interface WorkspaceNavLike {
  openSession(id: string): void
  connectWorkspace(id: string): Promise<string>
}

export interface HostNavigationDeps {
  readonly ctx: Context
  readonly store: PluginStore
  readonly actions: StoreActions
}

export interface HostNavigation {
  sessionRemote(): SessionRemoteLike | undefined
  workspaceNav(): WorkspaceNavLike | undefined
  openWorkspaceItem(id: string): Promise<void>
  openSessionItem(id: string): void
  openHostSettings(sectionLabel?: string): void
}

export function createHostNavigation(deps: HostNavigationDeps): HostNavigation {
  const C = deps.ctx
  const { S, setS } = deps.store
  const { toast } = deps.actions

  /** The host settings panel is portalled to <body> while open. */
  function hostSettingsDialog(): HTMLElement | null {
    if (typeof document === 'undefined') return null
    return document.querySelector<HTMLElement>('[role="dialog"][data-shortcut-modal="settings"]')
  }

  /** Click the first matching node, preferring one that is actually laid out. */
  function clickFirst(selector: string): boolean {
    if (typeof document === 'undefined') return false
    const nodes = [...document.querySelectorAll<HTMLElement>(selector)]
    const target = nodes.find((node) => node.getClientRects().length > 0) ?? nodes[0]
    if (target === undefined) return false
    target.click()
    return true
  }

  /** Poll a DOM probe until it finds something or the timeout elapses. */
  async function waitForDom<T>(probe: () => T | null, timeoutMs: number): Promise<T | null> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() <= deadline) {
      const value = probe()
      if (value !== null) return value
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
    return null
  }

  /**
   * Open the host's settings page on our section. The shell publishes no
   * "open settings" method, and the sidebar entry is the account menu on a
   * default Desktop install, so this walks the real entry controls (account
   * menu → 设置, or a direct trigger) and then selects our nav cell. Anything
   * that cannot be reached falls back to the shortcut toast instead of
   * pretending it navigated.
   */
  function openHostSettings(sectionLabel?: string): void {
    const sectionFor = (label: string | undefined): string => {
      switch (label) {
        case '提示词': return 'prompts'
        case '用量与额度': return 'usage'
        case '搜索': return 'search'
        case '项目文件夹': return 'folders'
        case '扩展': return 'extensions'
        default: return 'appearance'
      }
    }
    setS({ settingsSection: sectionFor(sectionLabel) })
    const fallback = (): void => {
      const path = sectionLabel === undefined ? '设置 → 个性化' : `设置 → 个性化 → ${sectionLabel}`
      const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
      toast(`按 ${isMac ? '⌘+,' : 'Ctrl+Alt+,'} 打开${path}`, 'info')
    }
    if (typeof document === 'undefined') { fallback(); return }
    void (async () => {
      let dialog = hostSettingsDialog()
      if (dialog === null) {
        // The host opens Settings from its own shortcut handler, which accepts
        // the synthetic keydown (the menu route below is only a fallback). Try
        // the desktop binding first, then the web binding.
        const press = (init: KeyboardEventInit): void => {
          document.dispatchEvent(new KeyboardEvent('keydown', {
            key: ',', code: 'Comma', bubbles: true, cancelable: true, composed: true, ...init,
          }))
        }
        const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
        press(isMac ? { metaKey: true } : { ctrlKey: true })
        dialog = await waitForDom(hostSettingsDialog, 220)
        if (dialog === null) {
          press({ ctrlKey: true, altKey: true })
          dialog = await waitForDom(hostSettingsDialog, 300)
        }
        if (dialog === null && !isMac) {
          press({ metaKey: true })
          dialog = await waitForDom(hostSettingsDialog, 260)
        }
      }
      if (dialog === null) {
        const direct = clickFirst('button[aria-haspopup="dialog"][aria-keyshortcuts]')
          || clickFirst('button[aria-label="设置"], button[aria-label="Settings"]')
        if (!direct) {
          const findItem = (): HTMLElement | null => {
            const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
            return rows.find((row) => /^(设置|Settings)/.test((row.textContent ?? '').trim())) ?? null
          }
          let item = findItem()
          if (item === null) {
            const launcher = clickFirst('button[aria-label="账号菜单"], button[aria-label="Account menu"]')
              || clickFirst('button[aria-haspopup="menu"][data-collapsed]')
            if (!launcher) { fallback(); return }
            item = await waitForDom(findItem, 800)
          }
          if (item === null) { fallback(); return }
          item.click()
        }
        dialog = await waitForDom(hostSettingsDialog, 1500)
        if (dialog === null) { fallback(); return }
      }
      const nav = dialog.querySelector('nav')
      const candidates = (): HTMLElement[] => nav === null
        ? []
        : [...nav.querySelectorAll<HTMLElement>('button')].filter((cell) => (cell.textContent ?? '').trim().includes('个性化'))
      for (let index = 0; index < candidates().length; index++) {
        // Re-query each pass: selecting another section re-renders the nav.
        const cell = candidates()[index]
        if (cell === undefined) break
        cell.click()
        const mounted = await waitForDom(() => dialog?.querySelector('.vx-settings-nav') === null ? null : true, 500)
        if (mounted !== null) return
      }
      if (dialog.querySelector('.vx-settings-nav') !== null) return
      fallback()
    })()
  }

  /**
   * The `ctx.remote` namespaces this plugin calls, read fail-soft so a profile
   * without the Session Remote degrades to a toast instead of throwing.
   */
  function sessionRemote(): SessionRemoteLike | undefined {
    const session = (C.get('remote') as { session?: Record<string, unknown> } | undefined)?.session
    if (session === undefined) return undefined
    if (typeof session.fork !== 'function' || typeof session.search !== 'function') return undefined
    return session as unknown as SessionRemoteLike
  }

  /**
   * Navigation moved to the Workspace browser's `uiWorkspace` service: the
   * Session Controller no longer opens or selects a Session for a caller.
   */
  function workspaceNav(): WorkspaceNavLike | undefined {
    const nav = C.get('uiWorkspace') as { openSession?: unknown; connectWorkspace?: unknown } | undefined
    if (nav === undefined || typeof nav.openSession !== 'function' || typeof nav.connectWorkspace !== 'function') return undefined
    return nav as WorkspaceNavLike
  }
  async function openWorkspaceItem(id: string): Promise<void> {
    const nav = workspaceNav()
    if (nav === undefined) { toast('工作区导航服务不可用', 'error'); return }
    try {
      const sid = await nav.connectWorkspace(id)
      nav.openSession(sid)
      toast('已打开项目', 'info')
    } catch (error) {
      toast('打开项目失败: ' + String((error as Error)?.message ?? error), 'error')
    }
  }
  function openSessionItem(id: string): void {
    const nav = workspaceNav()
    if (nav === undefined) { toast('会话导航服务不可用', 'error'); return }
    try { nav.openSession(id) } catch (error) { toast('打开会话失败: ' + String((error as Error)?.message ?? error), 'error') }
  }

  return { sessionRemote, workspaceNav, openWorkspaceItem, openSessionItem, openHostSettings }
}
