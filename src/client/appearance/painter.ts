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
import { applyBgVeil, BG_LAYER_ID, bgLayerTint, decideBgFxLayer, mountBgLayer, setBgVeilBase, setBgVeilLook, swapBgRenderer, unmountBgLayer, type BgFxCaps, type BgFxVerdict, type BgLayerDocLike, type BgVeilLook, type BgVeilRect } from '../bg-layer.ts'
import { bgFocusRectFor, measureContentZone, sameBgVeilRect } from '../bg-veil.ts'
import { createSceneBackdrop, type SceneBackdrop, type SceneDocLike, type SceneHostLike } from '../bg-scene.ts'
import { createShaderBackdrop, type ShaderBackdrop, type ShaderDocLike, type ShaderHostLike, type ShaderWinLike } from '../bg-shader.ts'
import { activePresetForTier, asciiParamsFromCfg, sceneParamsResolver, shaderParamsFromCfg } from '../bg-params.ts'
import { disposeGlassDocument } from '../glass/glass-engine.ts'
import { applyGlassDocument, applyGlassRootClasses, liquidUrlSupportedNow, planGlassAppearance } from '../glass/glass-apply.ts'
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
  /** Stop the calm-zone geometry observer/poll (also done by `dispose`). */
  stopBgFocusTracking(): void
  /** Revert every page-global side effect this painter installed. */
  dispose(): void
}

export function createAppearancePainter(deps: AppearancePainterDeps): AppearancePainter {
  let tokenDisposer: (() => void) | null = null
  // Last token override identity actually installed (see appearanceTokenKey).
  // Left null after a dispose so the next repaint registers again.
  let lastTokenKey: string | null = null
  let lastTokenTheme: ThemeRuntime | undefined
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

  // The 2D-canvas and WebGL probes create throwaway contexts; cache the
  // verdicts because probing on every appearance repaint would burn the
  // browser's live-context budget for no gain, and a failed probe is final for
  // the page lifetime.
  let bgFxCanvas2d: boolean | null = null
  let bgFxWebgl: boolean | null = null
  // A lost context or a failed program compile is final for this page: never
  // retry the shader tier on every repaint, and never re-toast the fallback.
  let bgFxShaderBlocked = false
  let bgFxShaderFailedStyle: string | null = null
  let bgFxFallbackNotice = false
  function bgFxWebglAvailable(): boolean {
    if (bgFxShaderBlocked) return false
    if (bgFxWebgl !== null) return bgFxWebgl
    const d = typeof document !== 'undefined' ? document : null
    try {
      const probe = d !== null ? d.createElement('canvas') : null
      const gl = probe !== null ? probe.getContext('webgl2') : null
      bgFxWebgl = gl !== null
      // Release the probe immediately so it cannot consume one of the page's
      // live contexts once the real renderer creates its own.
      if (gl !== null) {
        const ext = gl.getExtension('WEBGL_lose_context')
        if (ext !== null) ext.loseContext()
      }
    } catch {
      bgFxWebgl = false
    }
    return bgFxWebgl === true
  }
  function bgFxCaps(webgl: boolean): BgFxCaps {
    const w = typeof window !== 'undefined' ? window : null
    const d = typeof document !== 'undefined' ? document : null
    if (bgFxCanvas2d === null) {
      try {
        const probe = d !== null ? d.createElement('canvas') : null
        bgFxCanvas2d = probe !== null && probe.getContext('2d') !== null
      } catch {
        bgFxCanvas2d = false
      }
    }
    const reducedMotion = w !== null && typeof w.matchMedia === 'function'
      && w.matchMedia('(prefers-reduced-motion: reduce)').matches
    return {
      canvas2d: bgFxCanvas2d === true,
      webgl: webgl && bgFxWebglAvailable(),
      reducedMotion,
      hidden: d !== null && d.hidden === true,
    }
  }
  function announceBgFallback(contextLost: boolean): void {
    if (bgFxFallbackNotice) return
    bgFxFallbackNotice = true
    deps.announce(contextLost
      ? '光影档的背景连接已断开，已回退到字符动效。'
      : '当前环境不支持光影档背景，已回退到字符动效。')
  }

  /**
   * Keep the decorative page-background layer in step with the config, the
   * theme and the degradation gates. Off by default: an untouched install
   * never creates the node, so the feature ships inert. The layer is appended
   * to <body>, never inside `.vx-root` — the overlay slot's ancestor is the
   * shell's z-index:20 layer, so a negative z-index there would still paint
   * above the content it has to stay behind.
   */
  type LiveBgRenderer =
    | { kind: 'scene'; handle: SceneBackdrop }
    | { kind: 'shader'; handle: ShaderBackdrop }
  let bgRenderer: LiveBgRenderer | null = null
  function destroyBgRenderer(): void {
    if (bgRenderer === null) return
    try { bgRenderer.handle.destroy() } catch { /* canvas already detached */ }
    bgRenderer = null
    bgFxShaderFailedStyle = null
  }
  function createScene(host: Parameters<typeof createSceneBackdrop>[0]['host']): SceneBackdrop {
    const cfg = deps.readCfg()
    const dark = deps.isDark()
    const preset = activePresetForTier(cfg, 'ascii')
    return createSceneBackdrop({
      doc: (typeof document !== 'undefined' ? document : null) as unknown as SceneDocLike,
      host,
      preset,
      params: asciiParamsFromCfg(cfg, preset),
      resolveParams: sceneParamsResolver(() => deps.readCfg()),
      tint: bgLayerTint(cfg.bg, dark),
      dark,
      lagoonInk: cfg.bgLagoonInk === true,
      onDiag: deps.reportDiag,
      onFailure: (message) => {
        deps.reportDiag(message)
        if (disposed) return
        bgFxCanvas2d = false
        destroyBgRenderer()
        const d = typeof document !== 'undefined' ? document : null
        if (d !== null) unmountBgLayer(d as unknown as BgLayerDocLike)
        setTimeout(() => {
          if (!disposed) apply()
        }, 0)
      },
    })
  }
  // The context-loss callback runs after this renderer is dead; repaint from
  // the gate (now that `bgFxShaderBlocked` is set) on the next task so the
  // canvas node list is not mutated while the browser is dispatching.
  const onShaderFallback = (): void => {
    bgFxShaderBlocked = true
    announceBgFallback(true)
    setTimeout(() => {
      if (!disposed) apply()
    }, 0)
  }

  /** Poll interval for re-anchoring the veil, ms. The geometry itself is
   * driven by a `ResizeObserver` on the centre column; the poll only catches a
   * panel switch or a replaced column element. */
  const BG_FOCUS_POLL_MS = 300
  let bgFocusTimer: ReturnType<typeof setInterval> | null = null
  let bgFocusObserver: ResizeObserver | null = null
  let bgFocusObserved: Element | null = null
  let bgFocusCache: { rect: BgVeilRect | null; element: Element | null } | null = null

  /** Cover the current content rectangle with the calm veil. The veil is a
   * single tinted DOM box; its geometry is applied directly whenever the
   * observed centre column reports a layout change, so it moves in lockstep
   * with a sidebar or right-panel animation instead of chasing a tween.
   * A non-forced call only revalidates the cached anchor; the full composer
   * query + ancestor walk runs only when that anchor is gone or the cache was
   * never built. */
  function pushBgFocus(force = true): void {
    const d = typeof document !== 'undefined' ? document : null
    if (d === null) return
    const on = deps.readCfg().bgFocus !== false
    if (!on) {
      bgFocusCache = null
      applyBgVeil(d as unknown as BgLayerDocLike, null, false)
      ensureBgFocusObserver(null)
      return
    }
    if (!force && bgFocusCache !== null && bgFocusCache.element !== null && bgFocusCache.element.isConnected) {
      const w = typeof window !== 'undefined' ? window : null
      if (w !== null) {
        const rect = bgFocusRectFor(bgFocusCache.element, d, w)
        if (sameBgVeilRect(rect, bgFocusCache.rect)) return
        bgFocusCache = { rect, element: bgFocusCache.element }
        applyBgVeil(d as unknown as BgLayerDocLike, rect, true)
        return
      }
    }
    const w = typeof window !== 'undefined' ? window : null
    const zone = w !== null ? measureContentZone(d, w) : null
    bgFocusCache = zone !== null ? { rect: zone.rect, element: zone.element } : null
    applyBgVeil(d as unknown as BgLayerDocLike, zone?.rect ?? null, on)
    ensureBgFocusObserver(on ? zone?.element ?? null : null)
  }

  /** Attach the geometry source once; a replaced centre column re-attaches on
   * the next poll. `documentElement` is the fallback observer when the veil
   * covers the whole viewport (no side columns). */
  function ensureBgFocusObserver(element: Element | null): void {
    if (element === bgFocusObserved && (element === null || bgFocusObserver !== null)) return
    bgFocusObserver?.disconnect()
    bgFocusObserver = null
    bgFocusObserved = element
    if (element === null || typeof ResizeObserver === 'undefined') return
    bgFocusObserver = new ResizeObserver(() => {
      if (!disposed) pushBgFocus(false)
    })
    bgFocusObserver.observe(element)
  }

  function ensureBgFocusTracking(): void {
    pushBgFocus(true)
    // The mask is off: nothing to observe, so no poll is started (and a
    // previous one stops here, since this runs on every appearance repaint).
    if (deps.readCfg().bgFocus === false) {
      stopBgFocusTracking()
      return
    }
    if (bgFocusTimer !== null) return
    bgFocusTimer = setInterval(() => {
      if (disposed) return
      pushBgFocus(false)
    }, BG_FOCUS_POLL_MS)
  }

  function stopBgFocusTracking(): void {
    if (bgFocusTimer !== null) {
      clearInterval(bgFocusTimer)
      bgFocusTimer = null
    }
    bgFocusObserver?.disconnect()
    bgFocusObserver = null
    bgFocusObserved = null
    bgFocusCache = null
  }

  function syncBackgroundLayer(verdict: BgFxVerdict): boolean {
    const mounted = applyBackgroundLayer(verdict)
    // A live renderer keeps a calm zone; without one there is nothing to mask.
    if (verdict.mount && mounted) ensureBgFocusTracking()
    else stopBgFocusTracking()
    return mounted
  }

  const SHADER_VEIL_LOOK_LIGHT: BgVeilLook = { alpha: '44%', blur: '15px', feather: '16px' }
  const SHADER_VEIL_LOOK_DARK: BgVeilLook = { alpha: '44%', blur: '20px', feather: '28px' }

  /** Publish the veil fill base and the per-family recipe for the renderer
   * that is live now. The shader tier paints the tint as its own background,
   * so it keeps the tint and the standard wash; the character tier reports the
   * visible base and the family-specific blur/alpha (ambient lights need a
   * much lighter touch than a bright painting). */
  function syncVeilBase(doc: BgLayerDocLike): void {
    if (bgRenderer === null) return
    const dark = deps.isDark()
    const base = bgRenderer.kind === 'scene'
      ? bgRenderer.handle.veilBase()
      : bgLayerTint(deps.readCfg().bg, dark)
    setBgVeilBase(doc, base)
    const look = bgRenderer.kind === 'scene'
      ? bgRenderer.handle.veilLook()
      : (dark ? SHADER_VEIL_LOOK_DARK : SHADER_VEIL_LOOK_LIGHT)
    setBgVeilLook(doc, look)
  }

  function applyBackgroundLayer(verdict: BgFxVerdict): boolean {
    const d = typeof document !== 'undefined' ? document : null
    if (d === null) return true
    if (!verdict.mount) {
      // Tear the renderer down before the host node: it owns the canvas,
      // rAF handle, listeners, observer, atlas and level buffer.
      destroyBgRenderer()
      unmountBgLayer(d as unknown as BgLayerDocLike)
      return true
    }
    const w = typeof window !== 'undefined' ? window : null
    if (w === null) return false
    const cfg = deps.readCfg()
    const host = mountBgLayer(d as unknown as BgLayerDocLike, verdict, bgLayerTint(cfg.bg, deps.isDark()))
    // The host already normalized the id against the closed tier list; the
    // active-tier lookup still uses the remembered preset when a shader-tier
    // request is degrading to its character renderer.
    if (verdict.tier === 'shader') {
      const style = activePresetForTier(cfg, 'shader')
      if (bgRenderer !== null && bgRenderer.kind === 'shader') {
        if (bgFxShaderFailedStyle === style) {
          // The old mount is still rendering this failed style's predecessor;
          // skip recompiling it on every appearance repaint.
          bgRenderer.handle.sync()
          syncVeilBase(d as unknown as BgLayerDocLike)
          return true
        }
        if (bgRenderer.handle.setStyle(style)) {
          bgFxShaderFailedStyle = null
          bgRenderer.handle.setParams(shaderParamsFromCfg(cfg, style))
          bgRenderer.handle.sync()
          syncVeilBase(d as unknown as BgLayerDocLike)
          return true
        }
        // Compile failure on a style switch: setStyle kept the old mount and
        // wrapper alive, so never destroy it for a character fallback here.
        bgFxShaderFailedStyle = style
        return true
      } else {
        const previous = bgRenderer?.handle ?? null
        let handle: SceneBackdrop | ShaderBackdrop | null
        try {
          handle = swapBgRenderer<SceneBackdrop | ShaderBackdrop>(previous, () =>
            createShaderBackdrop({
              doc: d as unknown as ShaderDocLike,
              win: w as unknown as ShaderWinLike,
              host: host as unknown as ShaderHostLike,
              style,
              params: shaderParamsFromCfg(cfg, style),
              onFallback: onShaderFallback,
            }))
        } catch {
          handle = previous
          bgFxShaderBlocked = true
          announceBgFallback(false)
        }
        if (handle !== null && handle !== previous) {
          bgFxShaderFailedStyle = null
          bgRenderer = { kind: 'shader', handle: handle as ShaderBackdrop }
          ;(handle as ShaderBackdrop).sync()
          syncVeilBase(d as unknown as BgLayerDocLike)
          return true
        }
        if (handle === null && previous === null) {
          // Probe said WebGL was available but context creation still failed.
          // Recompute the verdict with the tier blocked: this either mounts the
          // character fallback or restores the body fill, so the transparent body
          // never survives without a renderer.
          bgFxShaderBlocked = true
          announceBgFallback(false)
          destroyBgRenderer()
          if (!disposed) {
            setTimeout(() => {
              if (!disposed) apply()
            }, 0)
          }
          return false
        }
        // Build failed but a renderer is still live (the character tier): keep it.
        bgFxShaderBlocked = true
        announceBgFallback(false)
      }
    } else if (cfg.bgFx === 'shader') {
      // The WebGL2 probe failed before any context was created; the verdict
      // already chose the character tier, so make the fallback explicit to the user.
      announceBgFallback(false)
    }

    const preset = activePresetForTier(cfg, 'ascii')
    if (bgRenderer !== null && bgRenderer.kind === 'scene') {
      bgRenderer.handle.setPreset(preset)
      bgRenderer.handle.setLagoonInk(cfg.bgLagoonInk === true)
      bgRenderer.handle.setParams(asciiParamsFromCfg(cfg, preset))
      bgRenderer.handle.sync()
      syncVeilBase(d as unknown as BgLayerDocLike)
      return true
    }
    const previous = bgRenderer?.handle ?? null
    let handle: SceneBackdrop | ShaderBackdrop | null
    try {
      handle = swapBgRenderer<SceneBackdrop | ShaderBackdrop>(previous, () => createScene(host as unknown as SceneHostLike))
    } catch {
      // The 2D-context probe lied and engine construction threw. Stop trying
      // this tier for the page lifetime, tear down the host node/canvas and
      // let the caller restore the readable opaque body fill.
      bgFxCanvas2d = false
      destroyBgRenderer()
      unmountBgLayer(d as unknown as BgLayerDocLike)
      return false
    }
    if (handle === null) {
      destroyBgRenderer()
      unmountBgLayer(d as unknown as BgLayerDocLike)
      return false
    }
    bgRenderer = { kind: 'scene', handle: handle as SceneBackdrop }
    ;(handle as SceneBackdrop).sync()
    syncVeilBase(d as unknown as BgLayerDocLike)
    return true
  }

  function apply(): void {
    const cfg = deps.readCfg()
    const dark = deps.isDark()
    const d = typeof document !== 'undefined' ? document : null
    const dEl = d !== null ? d.documentElement : null
    const glassOn = cfg.glass === true
    const mode: GlassMode = resolveGlassMode(glassOn, cfg.glassMode, liquidUrlSupportedNow())
    const theme = deps.getTheme()
    // The layer verdict is computed before the token override: a layer behind
    // the shell's stacked translucent surfaces only transmits ~10% of its ink,
    // so the token set below is part of the renderer, not an appearance extra.
    const requestedMode = cfg.bgFx ?? 'none'
    const bgVerdict = decideBgFxLayer(requestedMode, bgFxCaps(requestedMode === 'shader'))
    // The page layer hosts every preset now; the old conversation-column
    // `ocean` scope was removed with the hand-drawn renderer.
    const pageVerdict: BgFxVerdict = bgVerdict
    // Only a page-level renderer sits behind the glass surfaces. Ocean's
    // column canvas must not switch the page material to the live variant:
    // there is no page texture behind the header/settings, and the class would
    // claim a layer that is not there.
    if (dEl !== null) {
      try { dEl.classList.toggle('vx-bg-live', pageVerdict.mount) } catch { /* classList unavailable */ }
    }
    // A mounted page renderer is behind every shell surface, and the stacked
    // translucent surfaces multiply the ink away (see BACKDROP_ALPHA_*). The
    // backdrop token set is what makes the layer visible at all — with or
    // without glass. `glass` only matters when no renderer is mounted.
    const backdrop = pageVerdict.mount
    const glassPlan = planGlassAppearance({
      mode,
      glassOn,
      globalGlass: cfg.globalGlass === true,
      bg: cfg.bg,
      dark,
      backdrop,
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
    if (d !== null) applyGlassDocument(d, glassPlan, [BG_LAYER_ID])
    const bgMounted = syncBackgroundLayer(pageVerdict)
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
    stopBgFocusTracking()
    if (tokenDisposer !== null) {
      try { tokenDisposer() } catch { /* best effort */ }
      tokenDisposer = null
    }
    lastTokenKey = null
    lastTokenTheme = undefined
    const d = typeof document !== 'undefined' ? document : null
    if (d !== null) {
      try { disposeGlassDocument(d) } catch { /* best effort */ }
      try { unmountAmbient(d) } catch { /* best effort */ }
    }
    if (bgLayerHealTimer !== null) {
      clearTimeout(bgLayerHealTimer)
      bgLayerHealTimer = null
    }
    destroyBgRenderer()
    if (d !== null) {
      try { unmountBgLayer(d as unknown as BgLayerDocLike) } catch { /* node already gone */ }
    }
  }

  return { apply, stopBgFocusTracking, dispose }
}
