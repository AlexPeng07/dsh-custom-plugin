/**
 * Mermaid UI wiring extracted from the client entry: the always-mounted
 * in-place scanner host, the multi-diagram modal and the extensions tab.
 * @module @alexpeng/dsh-custom-plugin/client/features/mermaid-wiring
 */

import * as React from 'react'
import { renderMermaid } from '../mermaid-render.ts'
import { mermaidLiveUrl } from '../mermaid-url.ts'
import { MermaidModal as MermaidModalView, type MermaidModalState } from './mermaid-modal.tsx'
import { MermaidTabView } from './mermaid-tab.tsx'
import type { MermaidController } from './mermaid-controller.ts'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface MermaidWiringDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
  readonly mermaid: MermaidController
  readonly saveCfg: () => void
}

export interface MermaidWiring {
  MermaidInPlace(): React.ReactElement | null
  MermaidModal(): React.ReactElement | null
  MermaidTab(): React.ReactElement
}

export function createMermaidWiring(deps: MermaidWiringDeps): MermaidWiring {
  const { S, setS, shallowEqual, useSSelector } = deps.store
  const { toast } = deps.actions
  const mermaid = deps.mermaid
  const saveCfg = deps.saveCfg

  function MermaidInPlace(): React.ReactElement | null {
    const { enabled, dark } = useSSelector(
      (state) => ({ enabled: state.cfg.mermaid === true, dark: state.dark === true }),
      shallowEqual,
    )
    React.useEffect(() => {
      if (!enabled) {
        mermaid.setScanningActive(false)
        mermaid.restore()
        return
      }
      const d = typeof document !== 'undefined' ? document : null
      const w = typeof window !== 'undefined' ? window : null
      if (d === null || d.body === null || w === null || w.MutationObserver === undefined) {
        mermaid.setScanningActive(false)
        return
      }
      let timer: ReturnType<typeof setTimeout> | null = null
      let stopped = false
      mermaid.setScanningActive(true)
      const scan = (): void => { if (!stopped) mermaid.scan(dark) }
      const schedule = (): void => {
        if (timer !== null) clearTimeout(timer)
        timer = setTimeout(scan, 400)
      }
      scan()
      // Chat history loads, streaming fences and re-renders all mutate the
      // conversation subtree; one debounced body-wide observer covers them.
      const observer = new MutationObserver(schedule)
      observer.observe(d.body, { childList: true, subtree: true, characterData: true })
      return () => {
        stopped = true
        mermaid.setScanningActive(false)
        observer.disconnect()
        if (timer !== null) { clearTimeout(timer); timer = null }
      }
      // dark re-runs the effect: diagrams re-render under the flipped theme.
    }, [enabled, dark])
    return null
  }

  function MermaidModal(): React.ReactElement | null {
    const mm = useSSelector((state) => state.mermaidModal)
    return React.createElement(MermaidModalView, {
      modal: mm,
      dark: S.dark,
      ensureMermaid: mermaid.ensureMermaid,
      renderMermaid,
      mermaidLiveUrl,
      onClose: () => setS({ mermaidModal: null }),
      onIndexChange: (next: MermaidModalState) => setS({ mermaidModal: next }),
    })
  }

  function MermaidTab(): React.ReactElement {
    const [engine, setEngine] = React.useState(mermaid.status())
    const aliveRef = React.useRef(true)
    React.useEffect(() => {
      const t = new Promise<void>((resolve) => setTimeout(resolve, 300)).then(() => { if (aliveRef.current) setEngine(mermaid.status()) }).catch(() => {})
      return () => { aliveRef.current = false; try { void t.catch(() => {}) } catch { /* timer disposed */ } }
    }, [])
    const load = async (): Promise<void> => {
      setEngine('loading')
      const ok = await mermaid.ensureMermaid()
      if (!aliveRef.current) return
      setEngine(ok ? 'ready' : 'failed')
      toast(ok ? 'Mermaid 引擎已就绪' : '加载失败：可改用 mermaid.live 按钮', ok ? 'info' : 'error')
    }
    return React.createElement(MermaidTabView, {
      enabled: S.cfg.mermaid === true,
      engine,
      onToggle: (v) => { setS({ cfg: { ...S.cfg, mermaid: v } }); saveCfg() },
      onSave: saveCfg,
      onLoad: () => { void load() },
    })
  }

  return { MermaidInPlace, MermaidModal, MermaidTab }
}
