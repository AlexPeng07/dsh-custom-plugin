/**
 * Appearance controller: wires the painter, the control bindings, the owned
 * dynamic stylesheet and the anti-scroll observer behind one install-time
 * surface for the client entry. It is the only appearance module that knows
 * the entry's callbacks.
 * @module @alexpeng/dsh-custom-plugin/client/appearance/controller
 */

import type { ThemeRuntime } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { CustomPluginConfig } from '../../protocol.ts'
import type { DebouncedSaver } from '../bg-params.ts'
import { syncAntiScroll as syncAntiScrollTree } from '../anti-scroll.ts'
import { createAppearanceBindings, type AppearanceBindingsModel } from './bindings.ts'
import { createBootGate } from './boot-gate.ts'
import { createDynamicCss } from './dynamic-css.ts'
import { createAppearancePainter } from './painter.ts'

export interface AppearanceControllerDeps {
  readCfg(): CustomPluginConfig
  isDark(): boolean
  getTheme(): ThemeRuntime | undefined
  reportDiag(message: string): void
  /** Show an informational fallback notice (the wiring layer adds the toast kind). */
  announce(message: string): void
  setCfg(next: CustomPluginConfig): void
  save(): void
  debounced: DebouncedSaver
}

export interface AppearanceController {
  apply(): void
  bindingsFor(cfg: CustomPluginConfig): AppearanceBindingsModel
  syncAntiScroll(on: boolean): void
  /** Inject the static stylesheet before slots mount (the entry's setDynCss('')). */
  initializeStyles(): void
  /** Warm the configured background scene chunk once the config is known. */
  prefetchBackground(cfg: CustomPluginConfig): void
  /** Hide plugin-owned UI until the first appearance pass has run. */
  beginBootGate(): void
  /** Reveal plugin-owned UI after appearance is applied (idempotent). */
  releaseBootGate(): void
  /** Revert every page-global side effect this controller installed. */
  dispose(): void
}

export function createAppearanceController(deps: AppearanceControllerDeps): AppearanceController {
  const dynamicCss = createDynamicCss()
  const bootGate = createBootGate(typeof document !== 'undefined' ? document : null)
  const painter = createAppearancePainter({
    readCfg: deps.readCfg,
    isDark: deps.isDark,
    getTheme: deps.getTheme,
    reportDiag: deps.reportDiag,
    announce: deps.announce,
    setDynamicCss: (css) => { dynamicCss.set(css) },
  })
  const bindingsFor = createAppearanceBindings({
    readCfg: deps.readCfg,
    setCfg: deps.setCfg,
    save: deps.save,
    debounced: deps.debounced,
  })
  function syncAntiScroll(on: boolean): void {
    const d = typeof document !== 'undefined' ? document : null
    const w = typeof window !== 'undefined' ? window : null
    syncAntiScrollTree(d, w, on)
  }
  function dispose(): void {
    bootGate.dispose()
    painter.dispose()
    dynamicCss.remove()
  }
  return {
    apply: () => { painter.apply() },
    bindingsFor,
    syncAntiScroll,
    initializeStyles: () => { dynamicCss.set('') },
    prefetchBackground: (cfg) => { painter.prefetchBackground(cfg) },
    beginBootGate: () => { bootGate.begin() },
    releaseBootGate: () => { bootGate.release() },
    dispose,
  }
}
