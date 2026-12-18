/**
 * Weather FX canvas wiring extracted from the client entry: subscribes only to
 * the weather and dark fields and mounts the decorative canvas.
 * @module @alexpeng/dsh-custom-plugin/client/features/weather-wiring
 */

import * as React from 'react'
import { WeatherCanvasView, type WeatherKind } from '../weather/weather-canvas.tsx'
import { useReducedMotion } from '../ui/overlays.tsx'
import type { PluginStore } from './runtime.ts'

export interface WeatherWiringDeps {
  readonly store: PluginStore
}

export interface WeatherWiring {
  FxCanvas(): React.ReactElement
}

export function createWeatherWiring(deps: WeatherWiringDeps): WeatherWiring {
  const { shallowEqual, useSSelector } = deps.store
  function FxCanvas(): React.ReactElement {
    const { weather, dark } = useSSelector(
      (state) => {
        const value = state.cfg.weather
        return {
          weather: value === 'snow' || value === 'rain' || value === 'sakura' ? value : 'none',
          dark: state.dark === true,
        }
      },
      shallowEqual,
    )
    const reduced = useReducedMotion()
    return React.createElement(WeatherCanvasView, { weather: weather as WeatherKind, dark, reduced })
  }
  return { FxCanvas }
}
