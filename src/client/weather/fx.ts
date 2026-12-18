/**
 * Weather particle engine extracted from custom.tsx.
 *
 * Pure canvas simulation state: no store subscription, requests, timers or
 * animation loop. The overlay's FxCanvas keeps the store selector, the rAF
 * loop and the reduced-motion gate in the custom.tsx wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/weather-fx
 */

export interface WeatherFx {
  init(weather: string, w: number, h: number): void
  frame(g: CanvasRenderingContext2D, cvs: HTMLCanvasElement, weather: string, time: number, light: boolean): void
}

interface FxParticle {
  x: number
  y: number
  radius: number
  opacity: number
  speedY: number
  drift: number
  driftFreq: number
  phase: number
  length: number
  speed: number
  lineWidth: number
  canSplash: boolean
  size: number
  swayFreq: number
  spin: number
  wobble: number
  spriteIndex: number
}

interface FxSplash {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  decay: number
  w: number
  h: number
}

interface FxState {
  snow: FxParticle[]
  rain: FxParticle[]
  sakura: FxParticle[]
  splashes: FxSplash[]
  rainWind?: { dx: number; dy: number }
}

const SAKURA_PALETTE = [
  'hsla(340, 45%, 90%, 0.8)', 'hsla(342, 50%, 91%, 0.8)', 'hsla(344, 55%, 92%, 0.8)', 'hsla(346, 60%, 93%, 0.8)',
  'hsla(348, 65%, 94%, 0.8)', 'hsla(350, 60%, 95%, 0.8)', 'hsla(352, 55%, 93%, 0.8)', 'hsla(348, 40%, 88%, 0.8)',
]
/** 浅色背景变体：90% 亮度的淡粉在近白的调色板背景上会消失，
 * 换成更深的玫瑰粉保持可辨识度。 */
const SAKURA_PALETTE_LIGHT = [
  'hsla(340, 60%, 72%, 0.9)', 'hsla(342, 64%, 70%, 0.9)', 'hsla(344, 66%, 68%, 0.9)', 'hsla(346, 68%, 66%, 0.9)',
  'hsla(348, 70%, 64%, 0.9)', 'hsla(350, 66%, 66%, 0.9)', 'hsla(352, 60%, 68%, 0.9)', 'hsla(348, 52%, 70%, 0.9)',
]

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a)
}

function tracePetal(g: CanvasRenderingContext2D, x: number, y: number, s: number, rot: number): void {
  g.save()
  g.translate(x, y)
  g.rotate(rot ?? 0)
  g.scale(s, s)
  g.beginPath()
  g.moveTo(0, -1)
  g.bezierCurveTo(0.85, -0.9, 0.8, 0.4, 0, 0.8)
  g.bezierCurveTo(-0.8, 0.4, -0.85, -0.9, 0, -1)
  g.closePath()
  g.restore()
}

export function createWeatherFx(): WeatherFx {
  const FX: FxState = { snow: [], rain: [], sakura: [], splashes: [] }
  const SAKURA_IMAGES: HTMLImageElement[] = []
  const SAKURA_IMAGES_LIGHT: HTMLImageElement[] = []

  function buildSakuraSpriteSet(palette: string[], target: HTMLImageElement[]): void {
    if (target.length > 0) return
    const d = typeof document !== 'undefined' ? document : null
    const cvs = d?.createElement('canvas')
    if (cvs === undefined || cvs === null) return
    cvs.width = 48
    cvs.height = 48
    const g = cvs.getContext('2d')
    if (g === null) return
    for (const color of palette) {
      g.clearRect(0, 0, 48, 48)
      g.fillStyle = color
      tracePetal(g, 24, 24, 10, 0)
      g.fill()
      try {
        const image = new Image()
        image.src = cvs.toDataURL()
        target.push(image)
      } catch { /* toDataURL 不可用；向量路径兜底 */ }
    }
  }
  function buildSakuraSprites(): void {
    buildSakuraSpriteSet(SAKURA_PALETTE, SAKURA_IMAGES)
    buildSakuraSpriteSet(SAKURA_PALETTE_LIGHT, SAKURA_IMAGES_LIGHT)
  }
  function initFx(weather: string, w: number, h: number): void {
    FX.snow = []
    FX.rain = []
    FX.sakura = []
    FX.splashes = []
    if (weather === 'snow') {
      const LAYERS = [
        { count: 100, radius: [0.15, 0.45], speed: [0.15, 0.4], opacity: [0.15, 0.35], drift: [0.05, 0.2] },
        { count: 80, radius: [0.5, 1.0], speed: [0.4, 1.0], opacity: [0.3, 0.6], drift: [0.15, 0.45] },
        { count: 60, radius: [1.2, 2.5], speed: [0.8, 1.6], opacity: [0.5, 0.8], drift: [0.25, 0.6] },
      ]
      for (const layer of LAYERS) {
        for (let i = 0; i < layer.count; i++) {
          FX.snow.push({ x: Math.random() * w, y: Math.random() * h, radius: rand(layer.radius[0], layer.radius[1]), opacity: rand(layer.opacity[0], layer.opacity[1]), speedY: rand(layer.speed[0], layer.speed[1]), drift: rand(layer.drift[0], layer.drift[1]), driftFreq: rand(0.0003, 0.0012), phase: Math.random() * Math.PI * 2 } as FxParticle)
        }
      }
      FX.snow.sort((a, b) => a.opacity - b.opacity)
    }
    if (weather === 'rain') {
      FX.rainWind = { dx: Math.sin(0.14), dy: Math.cos(0.14) }
      const LAYERS = [
        { count: 80, length: [6, 14], speed: [3, 6], opacity: [0.06, 0.14], width: [0.3, 0.6] },
        { count: 60, length: [14, 28], speed: [7, 13], opacity: [0.12, 0.25], width: [0.5, 1.0] },
        { count: 30, length: [26, 48], speed: [12, 20], opacity: [0.2, 0.38], width: [0.8, 1.5] },
      ]
      for (let li = 0; li < LAYERS.length; li++) {
        const layer = LAYERS[li]
        const canSplash = li >= 1
        for (let i = 0; i < layer.count; i++) {
          FX.rain.push({ x: Math.random() * (w + 100) - 50, y: Math.random() * h, length: rand(layer.length[0], layer.length[1]), speed: rand(layer.speed[0], layer.speed[1]), opacity: rand(layer.opacity[0], layer.opacity[1]), lineWidth: rand(layer.width[0], layer.width[1]), canSplash } as FxParticle)
        }
      }
    }
    if (weather === 'sakura') {
      buildSakuraSprites()
      const LAYERS = [
        { count: 40, size: [2.5, 4.5], speed: [0.1, 0.3], opacity: [0.1, 0.25], drift: [0.15, 0.4] },
        { count: 32, size: [4.5, 7.5], speed: [0.25, 0.55], opacity: [0.25, 0.5], drift: [0.35, 0.8] },
        { count: 16, size: [7.5, 11], speed: [0.4, 0.75], opacity: [0.4, 0.65], drift: [0.5, 1.0] },
      ]
      for (const layer of LAYERS) {
        for (let i = 0; i < layer.count; i++) {
          FX.sakura.push({
            x: Math.random() * w, y: Math.random() * h, size: rand(layer.size[0], layer.size[1]), opacity: rand(layer.opacity[0], layer.opacity[1]), speedY: rand(layer.speed[0], layer.speed[1]), drift: rand(layer.drift[0], layer.drift[1]), driftFreq: rand(0.0003, 0.001), swayFreq: rand(0.0004, 0.0014), phase: Math.random() * Math.PI * 2, spin: rand(-0.004, 0.004), wobble: rand(0.8, 1.2), spriteIndex: SAKURA_IMAGES.length > 0 ? Math.floor(Math.random() * SAKURA_IMAGES.length) : -1,
          } as FxParticle)
        }
      }
    }
  }
  function spawnSplash(x: number, y: number): void {
    if (FX.splashes.length >= 24) return
    const n = 2 + Math.floor(Math.random() * 4)
    for (let i = 0; i < n; i++) {
      FX.splashes.push({ x: x + rand(-5, 5), y: y - rand(0, 3), vx: rand(-0.9, 0.9), vy: rand(-1.6, -0.4), life: 1, decay: rand(0.02, 0.05), w: rand(0.6, 1.6), h: rand(0.4, 1.1) })
    }
  }
  function fxFrame(g: CanvasRenderingContext2D, cvs: HTMLCanvasElement, weather: string, time: number, light: boolean): void {
    const w = cvs.clientWidth || 0
    const h = cvs.clientHeight || 0
    if (w === 0 || h === 0) return
    if (cvs.width !== Math.round(w) || cvs.height !== Math.round(h)) {
      cvs.width = Math.round(w)
      cvs.height = Math.round(h)
      initFx(weather, w, h)
    }
    g.clearRect(0, 0, w, h)
    if (weather === 'snow') {
      let currentOpacity = -1
      for (const f of FX.snow) {
        f.y += f.speedY
        f.x += Math.sin(f.phase + time * f.driftFreq) * f.drift
        if (f.y > h + f.radius) { f.y = -f.radius; f.x = Math.random() * w }
        if (f.x > w + f.radius) f.x = -f.radius
        else if (f.x < -f.radius) f.x = w + f.radius
        // 浅色背景：纯白雪花换成冷调石板灰并抬高透明度下限——近白背景上
        // 15% 透明度的白色基本不可见。
        const q = Math.round((light ? Math.min(0.9, f.opacity + 0.15) : f.opacity) * 50) / 50
        if (q !== currentOpacity) { currentOpacity = q; g.fillStyle = light ? `rgba(125,146,170,${q})` : `rgba(255,255,255,${q})` }
        g.beginPath(); g.arc(f.x, f.y, f.radius, 0, Math.PI * 2); g.fill()
      }
    } else if (weather === 'rain') {
      const WIND = FX.rainWind ?? { dx: 0.14, dy: 0.99 }
      g.lineCap = 'round'
      let currentOpacity = -1
      let currentWidth = -1
      for (const d of FX.rain) {
        d.x += d.speed * WIND.dx
        d.y += d.speed * WIND.dy
        if (d.y > h + d.length) {
          if (d.canSplash && Math.random() < 0.35) spawnSplash(d.x, h - 1)
          d.y = -(d.length + Math.random() * h * 0.2)
          d.x = Math.random() * (w + 100) - 50
        }
        if (d.x > w + 50) d.x = -50
        const qo = Math.round((light ? Math.min(0.5, d.opacity + 0.08) : d.opacity) * 30) / 30
        if (qo !== currentOpacity) { currentOpacity = qo; g.strokeStyle = light ? `rgba(104,130,156,${qo})` : `rgba(180,200,220,${qo})` }
        const qw = Math.round(d.lineWidth * 4) / 4
        if (qw !== currentWidth) { currentWidth = qw; g.lineWidth = qw }
        g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x - d.length * WIND.dx, d.y - d.length * WIND.dy); g.stroke()
      }
      for (let i = FX.splashes.length - 1; i >= 0; i--) {
        const sp = FX.splashes[i]
        sp.x += sp.vx
        sp.y += sp.vy
        sp.vy += 0.06
        sp.life -= sp.decay
        if (sp.life <= 0) { FX.splashes.splice(i, 1); continue }
        g.save()
        g.globalAlpha = Math.max(0, sp.life)
        g.strokeStyle = light ? 'rgba(104,130,156,0.8)' : 'rgba(180,200,220,0.8)'
        g.lineWidth = 0.8
        g.beginPath(); g.ellipse(sp.x, sp.y, sp.w, sp.h, 0, 0, Math.PI * 2); g.stroke()
        g.restore()
      }
    } else if (weather === 'sakura') {
      const imgs = light ? SAKURA_IMAGES_LIGHT : SAKURA_IMAGES
      const alpha = (f: FxParticle): number => (light ? Math.min(1, f.opacity + 0.2) : f.opacity)
      for (const f of FX.sakura) {
        f.y += f.speedY
        f.x += Math.sin(f.phase + time * f.swayFreq) * f.drift
        if (f.y > h + f.size) { f.y = -f.size; f.x = Math.random() * w }
        if (f.x > w + f.size) f.x = -f.size
        else if (f.x < -f.size) f.x = w + f.size
        const rot = Math.sin(f.phase + time * f.swayFreq * 1.7) * 0.9 + time * f.spin
        const wob = 1 + 0.12 * Math.sin(f.phase * 2 + time * f.swayFreq * 2.3)
        const img = f.spriteIndex >= 0 ? imgs[f.spriteIndex] : undefined
        if (img !== undefined) {
          g.save()
          g.globalAlpha = alpha(f)
          g.translate(f.x, f.y)
          g.rotate(rot)
          g.scale((f.size * f.wobble * wob) / 18, (f.size * f.wobble) / 18)
          g.drawImage(img, -18, -18, 36, 36)
          g.restore()
        } else {
          g.save()
          g.globalAlpha = alpha(f)
          g.translate(f.x, f.y)
          g.rotate(rot)
          g.scale((f.size * f.wobble * wob) / 10, (f.size * f.wobble) / 10)
          g.fillStyle = light ? SAKURA_PALETTE_LIGHT[0] : SAKURA_PALETTE[0]
          tracePetal(g, 0, 0, 1, 0)
          g.fill()
          g.restore()
        }
      }
    }
  }
  return { init: initFx, frame: fxFrame }
}
