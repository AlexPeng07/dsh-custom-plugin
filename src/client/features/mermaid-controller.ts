/**
 * Mermaid engine and in-place scanner controller extracted from the client
 * entry: lazy engine fetch/load/watchdog, fail markers, scanner lifetime and
 * the multi-diagram modal request. Behaviour is unchanged.
 * @module @alexpeng/dsh-custom-plugin/client/features/mermaid-controller
 */

import type { TimelineItem } from '../../protocol.ts'
import { MERMAID_SCRIPT_PATH } from '../../protocol.ts'
import { apiMermaidFetch } from '../api.ts'
import { renderMermaid } from '../mermaid-render.ts'
import { createMermaidScanner } from '../mermaid-scan.ts'
import { extractMermaid } from '../ui/turn-tail-model.ts'
import type { PluginStore, StoreActions } from './runtime.ts'

export type MermaidEngineStatus = 'idle' | 'loading' | 'ready' | 'failed'

export interface MermaidControllerDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
}

export interface MermaidController {
  ensureMermaid(): Promise<boolean>
  openMermaidOf(item: TimelineItem): void
  status(): MermaidEngineStatus
  setScanningActive(active: boolean): void
  scan(dark: boolean): void
  restore(): void
  dispose(): void
}

export function createMermaidController(deps: MermaidControllerDeps): MermaidController {
  const { S, setS } = deps.store
  const { toast } = deps.actions

  let mermaidState: { status: 'idle' | 'loading' | 'ready' | 'failed'; error?: string } = { status: 'idle' }
  let mermaidScanningActive = false
  async function ensureMermaid(): Promise<boolean> {
    if (mermaidState.status === 'ready') return true
    if (mermaidState.status === 'loading') {
      while (mermaidState.status === 'loading') await new Promise((resolve) => setTimeout(resolve, 120))
      return mermaidState.status === 'ready'
    }
    mermaidState = { status: 'loading' }
    // A stalled script load (a network black hole where neither onload nor
    // onerror ever fires) would park every later caller in the poll loop
    // forever — each new block during streaming adds another 120 ms waiter.
    // The watchdog fails the load after 30 s and drops the script tag so a
    // retry can re-add it.
    const d0 = typeof document !== 'undefined' ? document : null
    const watchdog = setTimeout(() => {
      if (mermaidState.status !== 'loading') return
      mermaidState = { status: 'failed', error: '脚本加载超时' }
      try {
        if (d0 !== null) for (const el of d0.querySelectorAll(`script[src="${MERMAID_SCRIPT_PATH}"]`)) el.remove()
      } catch { /* selector/query failed; the tag is inert without the state */ }
    }, 30000)
    try {
      const result = await apiMermaidFetch()
      if (result.ok === true) {
        await new Promise<void>((resolve, reject) => {
          const d = typeof document !== 'undefined' ? document : null
          if (d === null) { reject(new Error('no document')); return }
          const script = d.createElement('script')
          script.src = MERMAID_SCRIPT_PATH
          script.onload = () => resolve()
          script.onerror = () => {
            // Drop the failed tag so a retry does not accumulate dead scripts.
            script.remove()
            reject(new Error('script load failed'))
          }
          d.head.appendChild(script)
        })
        mermaidState = { status: 'ready' }
        // Blocks that failed while the engine was unavailable carry a fail
        // marker; now that it is ready, let them render on the next scan.
        if (d0 !== null) {
          for (const el of Array.from(d0.querySelectorAll<HTMLElement>('[data-vx-mmd-fail]'))) delete el.dataset.vxMmdFail
          // Only retry failed blocks while the in-place surface is still live;
          // a restore/disable that completed while the engine loaded must not
          // be undone by this late callback.
          if (mermaidScanningActive && S.cfg.mermaid === true) void mermaidScanner.scan(S.dark)
        }
        return true
      }
      mermaidState = { status: 'failed', error: result.error ?? 'unknown' }
      return false
    } catch (error) {
      mermaidState = { status: 'failed', error: String((error as Error)?.message ?? error) }
      return false
    } finally {
      clearTimeout(watchdog)
    }
  }
  const mermaidScanner = createMermaidScanner({ ensureMermaid, renderMermaid })
  function openMermaidOf(item: TimelineItem): void {
    const codes = extractMermaid(item.text)
    if (codes.length === 0) { toast('未找到 Mermaid 代码块', 'error'); return }
    setS({ mermaidModal: { title: item.text.slice(0, 40), codes, index: 0 } })
  }

  return {
    ensureMermaid,
    openMermaidOf,
    status: () => mermaidState.status,
    setScanningActive: (active) => { mermaidScanningActive = active },
    scan: (dark) => { void mermaidScanner.scan(dark) },
    restore: () => { mermaidScanner.restore() },
    dispose: () => {
      mermaidScanningActive = false
      try { mermaidScanner.restore() } catch { /* best effort */ }
    },
  }
}
