/**
 * Glass appearance application: the material plan (mode, token set, ambient
 * layer, engine options) and the DOM writes that apply it. The plan is pure;
 * the apply helpers take an explicit document so the coordinator can keep
 * glass free of background and store imports.
 * @module @alexpeng/dsh-custom-plugin/client/glass/glass-apply
 */

import { appearanceTokenKey, paletteFamily, paletteTint, type GlassMode, type PaletteFamily } from '../palette.ts'
import { ROOT_CLASS } from '../shared/root-classes.ts'
import { glassFillColors, glassTokenSet, type GlassTokenSet, type Rgba } from './glass-tokens.ts'
import { disposeGlassDocument, syncGlassDocument } from './glass-engine.ts'
import { mountAmbient, unmountAmbient } from './ambient.ts'

/** Inputs the appearance coordinator resolves for one repaint. */
export interface GlassAppearanceInput {
  readonly mode: GlassMode
  readonly glassOn: boolean
  readonly bg: string | undefined
  readonly dark: boolean
  /** A page renderer is mounted behind the surfaces. */
  readonly backdrop: boolean
  /** Whether `backdrop-filter: url(#…)` is supported (SVG displacement). */
  readonly displacement: boolean
}

/** Pure material decision for one repaint. */
export interface GlassAppearancePlan {
  readonly mode: GlassMode
  readonly glassOn: boolean
  readonly hostGlass: boolean
  readonly family: PaletteFamily | null
  readonly tokens: GlassTokenSet | null
  readonly tokenKey: string
  readonly ambient: { readonly mount: boolean; readonly base: string; readonly dark: boolean }
  readonly engine: {
    readonly liquid: boolean
    readonly displacement: boolean
    readonly fills: Rgba[]
    readonly dark: boolean
    readonly hostSurfaces: boolean
  }
}

export function planGlassAppearance(input: GlassAppearanceInput): GlassAppearancePlan {
  // Glass is one unified switch now: turning it on covers the plugin surfaces
  // and the host's own surfaces (settings, sidebar, cards, inputs, dialogs,
  // menus, tooltips, toasts) with the same material. There is no separate
  // "global glass" toggle anymore.
  const hostGlass = input.glassOn
  const family = paletteFamily(input.bg)
  const tokens = glassTokenSet({ mode: input.mode, family, backdrop: input.backdrop, hostSurfaces: hostGlass })
  const tokenKey = appearanceTokenKey(input.bg, input.mode, input.backdrop) + (hostGlass ? '|host:1' : '|host:0')
  const fills = hostGlass ? glassFillColors(tokens, input.dark) : []
  return {
    mode: input.mode,
    glassOn: input.glassOn,
    hostGlass,
    family,
    tokens,
    tokenKey,
    ambient: {
      mount: input.glassOn && !input.backdrop,
      base: paletteTint(input.bg, input.dark),
      dark: input.dark,
    },
    engine: {
      liquid: input.mode === 'liquid',
      displacement: input.displacement,
      fills,
      dark: input.dark,
      hostSurfaces: hostGlass,
    },
  }
}

/** Whether this engine can reference an SVG filter from `backdrop-filter`.
 * Chromium can; Safari / Firefox cannot and keep the liquid body without the
 * displacement lens (never the frost material). The probe is cached for the
 * page lifetime (it creates a throwaway check, not a context). */
let liquidUrlSupported: boolean | null = null
export function liquidUrlSupportedNow(): boolean {
  if (liquidUrlSupported !== null) return liquidUrlSupported
  try {
    liquidUrlSupported = typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
      && CSS.supports('backdrop-filter', 'url(#vx-lg-probe)')
  } catch {
    liquidUrlSupported = false
  }
  return liquidUrlSupported
}

/** Toggle the root material classes on the document element. */
export function applyGlassRootClasses(root: Element | null, plan: GlassAppearancePlan): void {
  if (root === null) return
  try { root.classList.toggle(ROOT_CLASS.glassOn, plan.glassOn) } catch { /* classList unavailable */ }
  try { root.classList.toggle(ROOT_CLASS.liquid, plan.mode === 'liquid') } catch { /* classList unavailable */ }
  try { root.classList.toggle(ROOT_CLASS.glassOff, !plan.glassOn) } catch { /* classList unavailable */ }
}

/** Apply the ambient layer and the glass engine to one document. */
export function applyGlassDocument(doc: Document, plan: GlassAppearancePlan, ignoreIds?: readonly string[]): void {
  if (plan.ambient.mount) mountAmbient(doc, plan.ambient.base, plan.ambient.dark)
  else unmountAmbient(doc)
  if (plan.glassOn) {
    syncGlassDocument(doc, {
      liquid: plan.engine.liquid,
      displacement: plan.engine.displacement,
      fills: plan.engine.fills,
      dark: plan.engine.dark,
      hostSurfaces: plan.engine.hostSurfaces,
      ignoreIds,
    })
  } else {
    disposeGlassDocument(doc)
  }
}
