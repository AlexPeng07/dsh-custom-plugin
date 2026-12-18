/**
 * Weather overlay canvas view. The store selector and reduced-motion hook stay
 * in the custom.tsx wiring layer; this component owns only the canvas refs and
 * the animation loop.
 * @module @alexpeng/dsh-custom-plugin/client/weather/weather-canvas
 */

import * as React from 'react'
import { createWeatherFx } from './fx.ts'

export type WeatherKind = 'none' | 'snow' | 'rain' | 'sakura'

export interface WeatherCanvasViewProps {
  readonly weather: WeatherKind
  readonly dark: boolean
  readonly reduced: boolean
}

export function WeatherCanvasView(props: WeatherCanvasViewProps): React.ReactElement {
  const { weather, dark, reduced } = props
  const ref = React.useRef<HTMLCanvasElement | null>(null)
  const [fx] = React.useState(createWeatherFx)
  /** 粒子配色跟随背景亮度：浅色主题需要更深的粒子颜色才可辨识。
   * ref 让 RAF 循环每帧读到最新值，主题/背景切换时无需重建粒子场。 */
  const lightRef = React.useRef(!dark)
  React.useEffect(() => { lightRef.current = !dark }, [dark])
  React.useEffect(() => {
    const cvs = ref.current
    if (cvs === null) return
    const g = cvs.getContext('2d')
    if (g === null) return
    const w = cvs.clientWidth || 0
    const h = cvs.clientHeight || 0
    if (!reduced) fx.init(weather, w, h)
    let raf = 0
    const t0 = Date.now()
    const loop = (): void => {
      if (weather === 'none' || reduced) {
        // Off and reduce-motion both wipe the last painted frame instead of
        // leaving it frozen; neither schedules another frame.
        try { g.clearRect(0, 0, cvs.width, cvs.height) } catch { /* context lost */ }
        return
      }
      raf = requestAnimationFrame(loop)
      fx.frame(g, cvs, weather, Date.now() - t0, lightRef.current)
    }
    loop()
    return () => { try { cancelAnimationFrame(raf) } catch { /* already cancelled */ } }
  }, [weather, reduced])
  return React.createElement('canvas', { ref, className: 'vx-fx', 'aria-hidden': true })
}
