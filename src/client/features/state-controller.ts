/**
 * Plugin state loading, saving, cross-window sync and the debounced slider
 * saver, extracted from the client entry. Behaviour is unchanged: retry ladder,
 * read-before-write gate, section diffing and broadcast updates all live here.
 * @module @alexpeng/dsh-custom-plugin/client/features/state-controller
 */

import { BG_PALETTE_NAMES, type CustomPluginConfig } from '../../protocol.ts'
import { apiDiagReport, apiStateGet, apiStateSave } from '../api.ts'
import { BG_PARAM_SAVE_MS, createDebouncedSaver, type DebouncedSaver } from '../bg-params.ts'
import { applyBroadcastSections, buildStateEdit, snapshotStateSections, type SectionSnapshots } from '../state-sync.ts'
import type { PluginLifecycle, PluginStore, StoreActions } from './runtime.ts'

export interface StateControllerDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
  readonly reportDiag: (message: string) => void
  readonly lifecycle: PluginLifecycle
  /** Called once a state read returns a stored config (before appearance runs). */
  readonly onCfgLoaded?: (cfg: CustomPluginConfig) => void
}

export interface StateController {
  loadCfg(): Promise<void>
  saveCfg(): void
  readonly bgSaveDebounced: DebouncedSaver
  dispose(): void
}

/** A desktop shell page can load (and this client can boot) before the host
 * has finished registering the plugin routes: the first state read then fails
 * and, without a retry, the client would run — and any later saveCfg would
 * PERSIST — factory defaults over the user's stored configuration. */
const LOAD_RETRY_DELAYS = [1500, 3000, 6000]

export function createStateController(deps: StateControllerDeps): StateController {
  const { S, setS } = deps.store
  const { toast } = deps.actions
  const reportDiag = deps.reportDiag
  const lifecycle = deps.lifecycle
  let loadCfgAttempt = 0
  let loadRetryTimer: ReturnType<typeof setTimeout> | null = null
  let greetTimer: ReturnType<typeof setTimeout> | null = null
  // Whether a state read has ever succeeded. A save built on unloaded
  // defaults would replace stored folders/prompts/stars with factory
  // empties, so saveCfg refuses to POST until this is true.
  let cfgLoaded = false
  let loadInFlight: Promise<void> | null = null
  // Last section snapshot synced with the host (or another window). Saves send
  // only sections that actually changed, so one window cannot resend stale
  // folders/prompts/stars over another window's edits.
  let syncedSections: SectionSnapshots = snapshotStateSections(S)
  // Cross-window state sync: the host settings page can be rendered in a
  // separate webview with its own plugin instance and store. Without this, a
  // change made there never reaches the main window, and the main instance's
  // next save reverts it on the following launch.
  const stateChannel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('vx-custom-plugin-state')
  stateChannel?.addEventListener('message', (event) => {
    if (lifecycle.disposed) return
    const data = event.data as { type?: unknown } | null
    if (data === null || typeof data !== 'object' || data.type !== 'cfg') return
    const applied = applyBroadcastSections(S, data)
    if (applied.length === 0) return
    const current = snapshotStateSections(S)
    for (const section of applied) syncedSections[section] = current[section]
    setS({})
  })
  function loadCfg(): Promise<void> {
    if (lifecycle.disposed) return Promise.resolve()
    if (loadInFlight !== null) return loadInFlight
    loadInFlight = runLoadCfg().finally(() => { loadInFlight = null })
    return loadInFlight
  }

  async function runLoadCfg(): Promise<void> {
    if (lifecycle.disposed) return
    if (loadRetryTimer !== null) {
      clearTimeout(loadRetryTimer)
      loadRetryTimer = null
    }
    let failure: string | null = null
    try {
      const result = await apiStateGet()
      if (result.ok === true && result.data !== undefined) {
        const data = result.data
        if (data.cfg !== undefined && data.cfg !== null) {
          const cfg = { ...S.cfg, ...data.cfg }
          delete (cfg as Record<string, unknown>).clouds
          delete (cfg as Record<string, unknown>).wind
          // Keys removed from the config surface: an old state file may still
          // carry them, and a merge would re-persist them forever.
          delete (cfg as Record<string, unknown>).timeline
          delete (cfg as Record<string, unknown>).timelineLeft
          delete (cfg as Record<string, unknown>).starsOnly
          // The aurora preset was removed; treat a stored value as "no color".
          if (cfg.bg === 'aurora') cfg.bg = 'default'
          // Mirror the host migration for old documents: the legacy factory
          // default without an explicit pick follows the host; unknown palette
          // names also fall back to neutral.
          if (cfg.bg === '天青灰' && cfg.bgPicked !== true) cfg.bg = 'default'
          if (cfg.bg !== 'default' && (cfg.bg === undefined || !(BG_PALETTE_NAMES as readonly string[]).includes(cfg.bg))) cfg.bg = 'default'
          S.cfg = cfg
          try { deps.onCfgLoaded?.(cfg) } catch { /* background prefetch is best-effort */ }
        }
        if (Array.isArray(data.folders)) S.folders = data.folders
        if (Array.isArray(data.prompts)) S.prompts = data.prompts
        if (data.stars !== undefined && data.stars !== null && typeof data.stars === 'object') S.stars = data.stars
        if (data.usage !== undefined && data.usage !== null && typeof data.usage === 'object') S.usage = data.usage
        loadCfgAttempt = 0
        cfgLoaded = true
        syncedSections = snapshotStateSections(S)
      } else if (result.ok !== true) {
        // A rejected state read used to be swallowed, which let a broken host
        // path read as "settings silently reset". Surface it.
        failure = result.error ?? '状态读取失败'
      }
    } catch (error) {
      failure = String((error as Error)?.message ?? error)
    }
    if (failure !== null) {
      apiDiagReport('loadCfg: ' + failure)
      if (loadCfgAttempt < LOAD_RETRY_DELAYS.length) {
        const delay = LOAD_RETRY_DELAYS[loadCfgAttempt]
        loadCfgAttempt++
        if (loadRetryTimer !== null) clearTimeout(loadRetryTimer)
        loadRetryTimer = setTimeout(() => {
          loadRetryTimer = null
          void loadCfg()
        }, delay)
      } else if (S.booted) {
        // Retries exhausted: now it is a real, user-visible failure.
        toast('配置读取失败：' + failure, 'error')
      }
    }
    if (lifecycle.disposed) return
    S.booted = true
    setS({})
    if (!S.greeted) {
      S.greeted = true
      if (greetTimer !== null) clearTimeout(greetTimer)
      greetTimer = setTimeout(() => {
        greetTimer = null
        if (lifecycle.disposed) return
        toast(failure !== null ? 'Custom 便利套件加载失败：' + failure : 'Custom 便利套件已就绪', failure !== null ? 'error' : 'info')
      }, 1200)
    }
  }

  function saveCfg(): void {
    if (lifecycle.disposed) return
    if (!cfgLoaded) {
      // The host can come up after the retry ladder has exhausted; saving
      // the factory snapshot then would wipe everything stored. Reload
      // instead of saving.
      toast('配置尚未读取完成，已重新加载，请重试', 'error')
      loadCfgAttempt = 0
      void loadCfg()
      return
    }
    const cfg = { ...S.cfg }
    delete (cfg as Record<string, unknown>).clouds
    delete (cfg as Record<string, unknown>).wind
    const current = { cfg, folders: S.folders, prompts: S.prompts, stars: S.stars }
    const { edit, changed, snapshots } = buildStateEdit(syncedSections, current)
    if (changed.length === 0) return
    const broadcast: Record<string, unknown> = { type: 'cfg' }
    for (const section of changed) broadcast[section] = current[section]
    void apiStateSave(edit).then((result) => {
      if (result.ok !== true) {
        // Saving used to stay quiet, so a rejected write looked like a toggle
        // that "worked". Make it loud and say the edit is not on disk.
        const message = result.error ?? '设置保存失败'
        apiDiagReport('saveCfg: ' + message)
        toast(result.readOnly === true || message.includes('未保存') ? message : `${message}（未保存）`, 'error')
        return
      }
      for (const section of changed) syncedSections[section] = snapshots[section]
      try { stateChannel?.postMessage(broadcast) } catch { /* channel closed */ }
    }).catch((error) => {
      const message = String((error as Error)?.message ?? error)
      apiDiagReport('saveCfg: ' + message)
      toast(`设置保存失败：${message}（未保存）`, 'error')
    })
  }

  /** Slider writes land in the store immediately (the painter reads it) but
   * reach the host once, after the drag pauses. Discrete picks call `saveCfg`
   * directly, so a tier/preset switch is never left pending. */
  const bgSaveDebounced = createDebouncedSaver(() => { saveCfg() }, BG_PARAM_SAVE_MS)

  function dispose(): void {
    if (loadRetryTimer !== null) {
      clearTimeout(loadRetryTimer)
      loadRetryTimer = null
    }
    if (greetTimer !== null) {
      clearTimeout(greetTimer)
      greetTimer = null
    }
    // A slider burst may still be waiting to POST when the plugin is disabled;
    // drop it rather than writing after teardown.
    bgSaveDebounced.cancel()
    if (stateChannel !== null) {
      try { stateChannel.close() } catch { /* already closed */ }
    }
  }

  return { loadCfg, saveCfg, bgSaveDebounced, dispose }
}
