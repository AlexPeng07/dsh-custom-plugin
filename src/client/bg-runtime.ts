/**
 * Background renderer runtime: capability probes, renderer swap/fallback and
 * the calm-zone geometry tracking. Pure background subsystem; it never imports
 * glass, features or the entry wiring. The appearance painter injects the
 * store reads and repaint callback.
 * @module @alexpeng/dsh-custom-plugin/client/bg-runtime
 */

import type { CustomPluginConfig } from '../protocol.ts'
import { applyBgVeil, bgLayerTint, decideBgFxLayer, mountBgLayer, setBgVeilBase, setBgVeilLook, unmountBgLayer, type BgFxCaps, type BgFxVerdict, type BgLayerDocLike, type BgVeilLook, type BgVeilRect } from './bg-layer.ts'
import { bgFocusRectFor, measureContentZone, sameBgVeilRect } from './bg-veil.ts'
import { createSceneBackdrop, type SceneBackdrop, type SceneDocLike, type SceneHostLike, type SceneWinLike } from './bg-scene.ts'
import { createShaderBackdrop, prewarmShaderStyle, SHADER_STYLE_IDS, type ShaderBackdrop, type ShaderDocLike, type ShaderHostLike, type ShaderStyle, type ShaderWinLike } from './bg-shader.ts'
import { activePresetForTier, asciiParamsFromCfg, sceneParamsResolver, shaderParamsFromCfg } from './bg-params.ts'
import type { ScenePreset } from '../protocol.ts'
import { prefetchSceneChunk } from './scene-loader.ts'

export interface BgRuntimeDeps {
  readCfg(): CustomPluginConfig
  isDark(): boolean
  reportDiag(message: string): void
  announce(message: string): void
  /** Schedule an appearance repaint on the next task. */
  requestRepaint(): void
  /** Schedule non-blocking warmup work; returns its cancel function. */
  scheduleIdle?(task: () => void): () => void
  /** Schedule one immediate idle slot (no initial boot delay) for chained
   * shader-style prewarm; returns its cancel function. */
  scheduleIdleSlot?(task: () => void): () => void
  /** Test seam: warm one scene chunk. Defaults to the package prefetcher. */
  warmScene?(preset: ScenePreset): void
  /** Test seam: precompile one shader style. Defaults to Paper prewarm. */
  warmShader?(style: ShaderStyle): void
}

export interface BgRuntime {
  /** Capability-gated tier verdict for the requested config mode. */
  verdictFor(mode: 'none' | 'ascii' | 'shader'): BgFxVerdict
  sync(verdict: BgFxVerdict): boolean
  /** Warm the configured scene chunk as soon as the config read resolves. */
  prefetch(cfg: Pick<CustomPluginConfig, 'bgFx' | 'bgFxPreset' | 'bgAsciiPreset' | 'bgShaderPreset'>): void
  stopFocusTracking(): void
  dispose(): void
}

/** Idle scheduler used for chunk warmup: let the boot shell settle first, then
 * run in an idle slot (requestIdleCallback) or a late task. Never runs
 * synchronously and stays cancellable until it starts. */
function scheduleIdleTask(task: () => void): () => void {
  let cancelled = false
  let cancelInner: (() => void) | null = null
  const start = (): void => {
    if (cancelled) return
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(() => { if (!cancelled) task() }, { timeout: 1500 })
      cancelInner = () => cancelIdleCallback(id)
    } else if (typeof setTimeout === 'function') {
      const id = setTimeout(() => { if (!cancelled) task() }, 120)
      cancelInner = () => clearTimeout(id)
    } else {
      task()
    }
  }
  const delay = setTimeout(start, 1600)
  return () => {
    cancelled = true
    clearTimeout(delay)
    cancelInner?.()
  }
}

/** One immediate idle slot without the boot settle delay, used to chain the
 * six shader-style precompiles one per idle callback. */
function scheduleIdleSlotTask(task: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(() => task(), { timeout: 1000 })
    return () => cancelIdleCallback(id)
  }
  if (typeof setTimeout === 'function') {
    const id = setTimeout(task, 16)
    return () => clearTimeout(id)
  }
  return () => {}
}

export function createBgRuntime(deps: BgRuntimeDeps): BgRuntime {
  let disposed = false
  let cancelWarmup: (() => void) | null = null
  let cancelShaderWarm: (() => void) | null = null
  let shaderWarmDone = false
  function clearWarmup(): void {
    if (cancelWarmup === null) return
    const cancel = cancelWarmup
    cancelWarmup = null
    cancel()
  }
  function clearShaderWarm(): void {
    if (cancelShaderWarm === null) return
    const cancel = cancelShaderWarm
    cancelShaderWarm = null
    cancel()
  }
  // Shader precompile is idle-only, shader-tier-only and cancellable: it never
  // starts at construction or while the background is off, re-checks the live
  // config before each style, and chains one style per idle slot so a slow GPU
  // compiler cannot turn six programs into one long task.
  function scheduleShaderWarm(): void {
    if (disposed || shaderWarmDone || cancelShaderWarm !== null) return
    const schedule = deps.scheduleIdle ?? scheduleIdleTask
    cancelShaderWarm = schedule(() => {
      cancelShaderWarm = null
      if (disposed) return
      const live = deps.readCfg()
      if (live.bgFx !== 'shader') return
      const active = activePresetForTier(live, 'shader')
      // The active style is already mounted (compiled) by the time idle runs;
      // prewarming the other styles makes the first switch to any of them pay
      // no compile/remount cost.
      const queue: ShaderStyle[] = SHADER_STYLE_IDS.filter((style) => style !== active)
      const warm = deps.warmShader ?? ((style: ShaderStyle) => {
        if (bgRenderer?.kind === 'shader' && bgRenderer.handle.prewarmStyle(style)) return
        prewarmShaderStyle(
          style,
          typeof document !== 'undefined' ? document : undefined,
          typeof window !== 'undefined' ? window as unknown as ShaderWinLike : undefined,
        )
      })
      const step = (): void => {
        cancelShaderWarm = null
        if (disposed) return
        if (deps.readCfg().bgFx !== 'shader') return
        const style = queue.shift()
        if (style === undefined) {
          shaderWarmDone = true
          return
        }
        warm(style)
        if (queue.length === 0) {
          shaderWarmDone = true
          return
        }
        const slot = deps.scheduleIdleSlot ?? scheduleIdleSlotTask
        cancelShaderWarm = slot(step)
      }
      step()
    })
  }
  // Warmup is idle-only and on-demand-safe: nothing is requested at runtime
  // construction or while the background is off, and the task re-checks the
  // live config before fetching so turning the background off (or switching
  // tier) cancels the request instead of loading a chunk nobody needs.
  function prefetch(cfg: Pick<CustomPluginConfig, 'bgFx' | 'bgFxPreset' | 'bgAsciiPreset' | 'bgShaderPreset'>): void {
    clearWarmup()
    clearShaderWarm()
    if (disposed) return
    if (cfg.bgFx === 'shader') {
      scheduleShaderWarm()
      return
    }
    if (cfg.bgFx !== 'ascii') return
    const schedule = deps.scheduleIdle ?? scheduleIdleTask
    cancelWarmup = schedule(() => {
      cancelWarmup = null
      if (disposed) return
      const live = deps.readCfg()
      if (live.bgFx !== 'ascii') return
      const preset = activePresetForTier(live, 'ascii')
      const warm = deps.warmScene ?? ((target: ScenePreset) => { void prefetchSceneChunk(target) })
      warm(preset)
    })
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
      win: (typeof window !== 'undefined' ? window : null) as unknown as SceneWinLike,
      host,
      preset,
      params: asciiParamsFromCfg(cfg, preset),
      resolveParams: sceneParamsResolver(() => deps.readCfg()),
      tint: bgLayerTint(cfg.bg, dark),
      dark,
      onDiag: deps.reportDiag,
      onFailure: (message) => {
        deps.reportDiag(message)
        if (disposed) return
        bgFxCanvas2d = false
        destroyBgRenderer()
        const d = typeof document !== 'undefined' ? document : null
        if (d !== null) unmountBgLayer(d as unknown as BgLayerDocLike)
        setTimeout(() => {
          deps.requestRepaint()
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
      deps.requestRepaint()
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
    if (verdict.mount && mounted && verdict.tier === 'shader') scheduleShaderWarm()
    else clearShaderWarm()
    return mounted
  }

  const SHADER_VEIL_LOOK_LIGHT: BgVeilLook = { alpha: '38%', blur: '12px', feather: '16px' }
  const SHADER_VEIL_LOOK_DARK: BgVeilLook = { alpha: '54%', blur: '16px', feather: '28px' }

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
        let created: ShaderBackdrop | null = null
        let threw = false
        try {
          created = createShaderBackdrop({
            doc: d as unknown as ShaderDocLike,
            win: w as unknown as ShaderWinLike,
            host: host as unknown as ShaderHostLike,
            style,
            params: shaderParamsFromCfg(cfg, style),
            onFallback: onShaderFallback,
          })
        } catch {
          threw = true
          bgFxShaderBlocked = true
          announceBgFallback(false)
        }
        if (created !== null) {
          bgFxShaderFailedStyle = null
          bgRenderer = { kind: 'shader', handle: created }
          created.sync()
          syncVeilBase(d as unknown as BgLayerDocLike)
          if (previous !== null) {
            // Cross-tier switch: keep the character canvas visible underneath
            // until the shader has painted, then fade the shader in over it.
            const old = previous
            created.crossfadeIn(() => {
              try { old.destroy() } catch { /* already gone */ }
            })
          }
          return true
        }
        if (previous === null) {
          // Probe said WebGL was available but context creation still failed.
          // Recompute the verdict with the tier blocked: this either mounts the
          // character fallback or restores the body fill, so the transparent body
          // never survives without a renderer.
          bgFxShaderBlocked = true
          if (!threw) announceBgFallback(false)
          destroyBgRenderer()
          if (!disposed) {
            setTimeout(() => {
              deps.requestRepaint()
            }, 0)
          }
          return false
        }
        // Build failed but a renderer is still live (the character tier): keep it.
        if (!threw) {
          bgFxShaderBlocked = true
          announceBgFallback(false)
        }
      }
    } else if (cfg.bgFx === 'shader') {
      // The WebGL2 probe failed before any context was created; the verdict
      // already chose the character tier, so make the fallback explicit to the user.
      announceBgFallback(false)
    }

    const preset = activePresetForTier(cfg, 'ascii')
    if (bgRenderer !== null && bgRenderer.kind === 'scene') {
      bgRenderer.handle.setPreset(preset)
      bgRenderer.handle.setParams(asciiParamsFromCfg(cfg, preset))
      bgRenderer.handle.sync()
      syncVeilBase(d as unknown as BgLayerDocLike)
      return true
    }
    const previousRenderer = bgRenderer
    const previous = previousRenderer?.handle ?? null
    let created: SceneBackdrop | null = null
    try {
      created = createScene(host as unknown as SceneHostLike)
    } catch {
      // The 2D-context probe lied and engine construction threw. Stop trying
      // this tier for the page lifetime, tear down the host node/canvas and
      // let the caller restore the readable opaque body fill.
      bgFxCanvas2d = false
      destroyBgRenderer()
      unmountBgLayer(d as unknown as BgLayerDocLike)
      return false
    }
    if (created === null) {
      destroyBgRenderer()
      unmountBgLayer(d as unknown as BgLayerDocLike)
      return false
    }
    bgRenderer = { kind: 'scene', handle: created }
    created.sync()
    syncVeilBase(d as unknown as BgLayerDocLike)
    if (previous !== null) {
      if (previousRenderer?.kind === 'shader') {
        // Cross-tier switch back: fade the character canvas in over the live
        // shader, then release the shader once the fade completes.
        const old = previous
        created.crossfadeIn(() => {
          try { old.destroy() } catch { /* already gone */ }
        })
      } else {
        try { previous.destroy() } catch { /* already gone */ }
      }
    }
    return true
  }
  function dispose(): void {
    disposed = true
    clearWarmup()
    clearShaderWarm()
    stopBgFocusTracking()
    destroyBgRenderer()
    const d = typeof document !== 'undefined' ? document : null
    if (d !== null) {
      try { unmountBgLayer(d as unknown as BgLayerDocLike) } catch { /* node already gone */ }
    }
  }

  function verdictFor(mode: 'none' | 'ascii' | 'shader'): BgFxVerdict {
    return decideBgFxLayer(mode, bgFxCaps(mode === 'shader'))
  }

  return { verdictFor, prefetch, sync: syncBackgroundLayer, stopFocusTracking: stopBgFocusTracking, dispose }
}
