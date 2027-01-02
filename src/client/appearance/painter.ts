/**
 * Appearance painter: the neutral coordinator between the background and glass
 * subsystems. It owns the page-global side effects (theme token override, root
 * classes, background layer, ambient layer, glass engine) and reverts them in
 * `dispose()`. Neither subsystem imports the other; only this coordinator does.
 * @module @alexpeng/dsh-custom-plugin/client/appearance/painter
 */

import type { ThemeRuntime } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { CustomPluginConfig } from '../../protocol.ts'
import { BACKDROP_ALPHA_BASE, BACKDROP_ALPHA_LAYER1, BACKDROP_ALPHA_SIDEBAR, DARK_CANVAS_LIGHTNESS, toDarkRamp, type GlassMode } from '../palette.ts'
import { rgba, shade } from '../shared/color.ts'
import { ROOT_CLASS } from '../shared/root-classes.ts'
import { BG_LAYER_ID, type BgFxVerdict } from '../bg-layer.ts'
import { createBgRuntime } from '../bg-runtime.ts'
import { disposeGlassDocument } from '../glass/glass-engine.ts'
import { applyGlassDocument, applyGlassRootClasses, liquidUrlSupportedNow, planGlassAppearance, type GlassAppearancePlan } from '../glass/glass-apply.ts'
import { resolveGlassMode } from '../glass/glass-tokens.ts'
import { unmountAmbient } from '../glass/ambient.ts'

/**
 * The backdrop token set: every shell fill token at a low alpha of its *own*
 * RGB while a renderer is mounted. The layer sits behind all of them, so what
 * survives is the product of the complements (see `BACKDROP_ALPHA_*`): the
 * shell's glass values multiply out to 10% in the reading column and 24% in the
 * sidebar, which is why the ink never became visible no matter how dark it was
 * made. Cards, dialogs, menus and the composer keep their own untouched
 * (opaque) layer tokens, so text-heavy surfaces never get texture behind them.
 *
 * The RGB values mirror the shell's own fills, so the page hue does not move at
 * any alpha: only the ink becomes reachable. The neutral variant is the
 * no-palette fallback and matches `bgLayerTint(undefined, …)`.
 */
const NEUTRAL_BACKDROP_TOKENS: Record<string, { light: string; dark: string }> = {
  '--dsw-alias-bg-base': { light: `rgba(248,249,251,${BACKDROP_ALPHA_BASE})`, dark: `rgba(15,17,23,${BACKDROP_ALPHA_BASE})` },
  '--dsw-alias-bg-layer-1': { light: `rgba(255,255,255,${BACKDROP_ALPHA_LAYER1})`, dark: `rgba(22,25,32,${BACKDROP_ALPHA_LAYER1})` },
  '--dsw-specific-sidebar-fill': { light: `rgba(245,247,250,${BACKDROP_ALPHA_SIDEBAR})`, dark: `rgba(13,15,21,${BACKDROP_ALPHA_SIDEBAR})` },
}

/** Host services the painter reads through callbacks (wiring stays in custom.tsx). */
export interface AppearancePainterDeps {
  readCfg(): CustomPluginConfig
  isDark(): boolean
  getTheme(): ThemeRuntime | undefined
  reportDiag(message: string): void
  /** Show an informational fallback notice (the wiring layer adds the toast kind). */
  announce(message: string): void
  /** Write the dynamic body CSS rules alongside the static stylesheet. */
  setDynamicCss(css: string): void
}

export interface AppearancePainter {
  apply(): void
  /** Warm the configured background scene chunk once the config is known. */
  prefetchBackground(cfg: CustomPluginConfig): void
  /** Stop the calm-zone geometry observer/poll (also done by `dispose`). */
  stopBgFocusTracking(): void
  /** Revert every page-global side effect this painter installed. */
  dispose(): void
}

/** Identity of the glass document work a repaint would install. The glass
 * engine's host scan walks the 14×9 colour grid, so a background-only repaint
 * (preset, slider, strength) must not re-run it when the material inputs are
 * identical; DOM/geometry changes are still caught by its observers. */
export function glassDocumentKey(plan: GlassAppearancePlan): string {
  const fills = plan.engine.fills.map((fill) => `${fill.r},${fill.g},${fill.b},${fill.a}`).join(';')
  return [
    plan.glassOn ? 1 : 0,
    plan.tokenKey,
    plan.ambient.mount ? 1 : 0,
    plan.ambient.base,
    plan.ambient.dark ? 1 : 0,
    plan.engine.liquid ? 1 : 0,
    plan.engine.displacement ? 1 : 0,
    plan.engine.dark ? 1 : 0,
    plan.engine.hostSurfaces ? 1 : 0,
    fills,
  ].join('|')
}

export function createAppearancePainter(deps: AppearancePainterDeps): AppearancePainter {
  let tokenDisposer: (() => void) | null = null
  // Last token override identity actually installed (see appearanceTokenKey).
  // Left null after a dispose so the next repaint registers again.
  let lastTokenKey: string | null = null
  let lastTokenTheme: ThemeRuntime | undefined
  let lastGlassDocKey: string | null = null
  // A page renderer that failed to append on the first paint (the shell can
  // still be settling) is retried a few times instead of staying absent until
  // the next slider tick — that gap is what read as "the effect sometimes
  // works". The retries stop once the owned node exists.
  let bgLayerHealTimer: ReturnType<typeof setTimeout> | null = null
  let bgLayerHealAttempts = 0
  let disposed = false

  function healBackgroundLayer(): void {
    const d = typeof document !== 'undefined' ? document : null
    if (d === null) return
    if (d.getElementById(BG_LAYER_ID) !== null) { bgLayerHealAttempts = 0; return }
    if (bgLayerHealTimer !== null || bgLayerHealAttempts >= 3) return
    bgLayerHealAttempts++
    bgLayerHealTimer = setTimeout(() => {
      bgLayerHealTimer = null
      if (disposed) return
      apply()
      healBackgroundLayer()
    }, 160 * bgLayerHealAttempts)
  }
  const bgRuntime = createBgRuntime({
    readCfg: deps.readCfg,
    isDark: deps.isDark,
    reportDiag: deps.reportDiag,
    announce: deps.announce,
    requestRepaint: () => { if (!disposed) apply() },
  })


  function apply(): void {
    const cfg = deps.readCfg()
    const dark = deps.isDark()
    const d = typeof document !== 'undefined' ? document : null
    const dEl = d !== null ? d.documentElement : null
    const glassOn = cfg.glass === true
    const mode: GlassMode = resolveGlassMode(glassOn, cfg.glassMode)
    const theme = deps.getTheme()
    // The layer verdict is computed before the token override: a layer behind
    // the shell's stacked translucent surfaces only transmits ~10% of its ink,
    // so the token set below is part of the renderer, not an appearance extra.
    const requestedMode = cfg.bgFx ?? 'none'
    const bgVerdict = bgRuntime.verdictFor(requestedMode)
    // The page layer hosts every preset now; the old conversation-column
    // `ocean` scope was removed with the hand-drawn renderer.
    const pageVerdict: BgFxVerdict = bgVerdict
    // Only a page-level renderer sits behind the glass surfaces. Ocean's
    // column canvas must not switch the page material to the live variant:
    // there is no page texture behind the header/settings, and the class would
    // claim a layer that is not there.
    if (dEl !== null) {
      try { dEl.classList.toggle(ROOT_CLASS.bgLive, pageVerdict.mount) } catch { /* classList unavailable */ }
    }
    // A mounted page renderer is behind every shell surface, and the stacked
    // translucent surfaces multiply the ink away (see BACKDROP_ALPHA_*). The
    // backdrop token set is what makes the layer visible at all — with or
    // without glass. `glass` only matters when no renderer is mounted.
    const backdrop = pageVerdict.mount
    const glassPlan = planGlassAppearance({
      mode,
      glassOn,
      bg: cfg.bg,
      dark,
      backdrop,
      displacement: liquidUrlSupportedNow(),
    })
    applyGlassRootClasses(dEl, glassPlan)
    const family = glassPlan.family
    const base = family?.base ?? ''
    const tab = family?.tab ?? ''
    const darkBase = family?.darkBase ?? ''
    const darkTab = family?.darkTab ?? ''
    const glassTokens = glassPlan.tokens
    // Slider ticks repaint the appearance dozens of times with an unchanged
    // palette + material; re-registering identical tokens would re-apply the
    // shell's variables and force a full-document recalc each time.
    const tokenKey = glassPlan.tokenKey
    const themeUsable = theme !== undefined && typeof theme.overrideTokens === 'function'
    if (themeUsable && (tokenKey !== lastTokenKey || theme !== lastTokenTheme)) {
      if (tokenDisposer !== null) {
        try { tokenDisposer() } catch { /* best effort */ }
        tokenDisposer = null
      }
      if (glassTokens !== null) {
        tokenDisposer = theme.overrideTokens('custom-plugin-appearance', glassTokens)
      } else if (backdrop) {
        // The three tokens the shell stacks over the layer, lowered to the
        // backdrop alphas but keeping the family RGB, so the page colour is
        // unchanged while the ink becomes reachable.
        tokenDisposer = theme.overrideTokens('custom-plugin-appearance', family === null ? NEUTRAL_BACKDROP_TOKENS : {
          '--dsw-alias-bg-base': { light: rgba(base, BACKDROP_ALPHA_BASE), dark: rgba(darkBase, BACKDROP_ALPHA_BASE) },
          '--dsw-alias-bg-layer-1': { light: rgba(tab, BACKDROP_ALPHA_LAYER1), dark: rgba(darkTab, BACKDROP_ALPHA_LAYER1) },
          '--dsw-specific-sidebar-fill': { light: rgba(tab, BACKDROP_ALPHA_SIDEBAR), dark: rgba(darkTab, BACKDROP_ALPHA_SIDEBAR) },
        })
      } else if (family !== null) {
        tokenDisposer = theme.overrideTokens('custom-plugin-appearance', {
          '--dsw-alias-bg-base': { light: base, dark: darkBase },
          '--dsw-alias-bg-layer-1': { light: tab, dark: darkTab },
          '--dsw-alias-bg-layer-2': { light: shade(base, 0.96), dark: shade(darkBase, 0.94) },
          '--dsw-alias-bg-overlay': { light: shade(base, 1.04), dark: shade(darkBase, 0.86) },
          '--dsw-specific-sidebar-fill': { light: tab, dark: darkTab },
        })
      }
      lastTokenKey = tokenKey
      lastTokenTheme = theme
    } else if (!themeUsable && tokenDisposer !== null) {
      try { tokenDisposer() } catch { /* best effort */ }
      tokenDisposer = null
      lastTokenKey = null
      lastTokenTheme = undefined
    }
    // The background layer paints its own opaque surface while mounted, so
    // `body` must stay transparent. With the layer off the body keeps the
    // family surface exactly as before — that is the "turn it off and the page
    // fully reverts" contract. The verdict computed above is handed to the
    // layer so the CSS and the DOM can never disagree on whether it mounts.
    // Paint the body CSS only after the layer actually mounted: if renderer
    // construction throws, the fallback below restores the opaque family fill
    // instead of leaving a transparent page.
    const surface = family !== null
      ? (dark ? toDarkRamp(base, DARK_CANVAS_LIGHTNESS) : base)
      : ''
    // The ambient layer is what gives glass something to blur and refract while
    // no page renderer supplies texture of its own; it exists only while glass
    // is on, so turning glass off reverts the page completely.
    const glassDocKey = glassDocumentKey(glassPlan)
    if (d !== null && glassDocKey !== lastGlassDocKey) {
      applyGlassDocument(d, glassPlan, [BG_LAYER_ID])
      lastGlassDocKey = glassDocKey
    }
    const bgMounted = bgRuntime.sync(pageVerdict)
    let dyn = ''
    if (pageVerdict.mount && bgMounted) {
      dyn = ' body { background-color: transparent !important; }'
    } else if (family !== null) {
      dyn = ` body { background-color: ${surface} !important; }`
    }
    deps.setDynamicCss(dyn)
    if (pageVerdict.mount && bgMounted && d !== null && d.getElementById(BG_LAYER_ID) === null) {
      healBackgroundLayer()
    }
  }

  function dispose(): void {
    disposed = true
    bgRuntime.stopFocusTracking()
    if (tokenDisposer !== null) {
      try { tokenDisposer() } catch { /* best effort */ }
      tokenDisposer = null
    }
    lastTokenKey = null
    lastTokenTheme = undefined
    lastGlassDocKey = null
    const d = typeof document !== 'undefined' ? document : null
    if (d !== null) {
      try { disposeGlassDocument(d) } catch { /* best effort */ }
      try { unmountAmbient(d) } catch { /* best effort */ }
    }
    if (bgLayerHealTimer !== null) {
      clearTimeout(bgLayerHealTimer)
      bgLayerHealTimer = null
    }
    bgRuntime.dispose()
  }

  return { apply, prefetchBackground: (cfg) => { bgRuntime.prefetch(cfg) }, stopBgFocusTracking: bgRuntime.stopFocusTracking, dispose }
}
