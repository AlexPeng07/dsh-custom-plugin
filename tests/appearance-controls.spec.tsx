// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG, type CustomPluginConfig } from '../src/protocol.ts'
import { AppearanceControls, type AppearanceControlsProps } from '../src/client/ui/appearance-controls.tsx'
import { PALETTE } from '../src/client/palette.ts'

let root: Root | null = null
let container: HTMLDivElement | null = null

type Handlers = Pick<AppearanceControlsProps, 'onSet' | 'onTier' | 'onPreset' | 'onStrength' | 'onFocus' | 'onLagoonInk' | 'onParam' | 'onRestoreParams'>

function makeHandlers(): Handlers {
  return {
    onSet: vi.fn(),
    onTier: vi.fn(),
    onPreset: vi.fn(),
    onStrength: vi.fn(),
    onFocus: vi.fn(),
    onLagoonInk: vi.fn(),
    onParam: vi.fn(),
    onRestoreParams: vi.fn(),
  }
}

function props(cfg: Partial<CustomPluginConfig> = {}, dark = false, handlers = makeHandlers()): AppearanceControlsProps & Handlers {
  return { cfg: { ...DEFAULT_CONFIG, ...cfg }, dark, ...handlers }
}

function mount(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root!.render(element) })
  return container
}

function rerender(element: React.ReactElement): void {
  act(() => { root!.render(element) })
}

function buttonByText(view: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(view.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === text)
  if (button === undefined) throw new Error(`button not found: ${text}`)
  return button
}

function switchByLabel(view: ParentNode, label: string): HTMLButtonElement {
  const row = Array.from(view.querySelectorAll<HTMLElement>('.vx-switch-row')).find((item) => item.textContent?.includes(label))
  if (row === undefined) throw new Error(`switch row not found: ${label}`)
  const button = row.querySelector<HTMLButtonElement>('button[role="switch"]')
  if (button === null) throw new Error(`switch not found: ${label}`)
  return button
}

function setRange(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  if (root !== null) act(() => { root!.unmount() })
  root = null
  container = null
  document.body.innerHTML = ''
})

describe('AppearanceControls: palette, weather and glass', () => {
  it('renders all palette swatches and emits palette/weather changes', () => {
    const p = props()
    const view = mount(React.createElement(AppearanceControls, p))
    const swatches = view.querySelectorAll<HTMLButtonElement>('.vx-swatch')
    expect(swatches).toHaveLength(PALETTE.length + 1)
    const selected = view.querySelectorAll('.vx-swatch.on')
    expect(selected).toHaveLength(1)
    // Fresh installs select 无颜色 (default), never a coloured palette.
    expect(DEFAULT_CONFIG.bg).toBe('default')
    expect(selected[0].textContent).toContain('无颜色')

    buttonByText(view, '无颜色').click()
    expect(p.onSet).toHaveBeenLastCalledWith('bg', 'default')
    const target = PALETTE[1][0]
    const paletteButton = Array.from(view.querySelectorAll<HTMLButtonElement>('.vx-swatch')).find((item) => item.title.startsWith(target))
    expect(paletteButton).toBeDefined()
    paletteButton!.click()
    expect(p.onSet).toHaveBeenLastCalledWith('bg', target)

    const weatherGroup = view.querySelector('[role="radiogroup"][aria-label="天气特效"]')!
    const snow = Array.from(weatherGroup.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find((radio) => radio.textContent === '飘雪')!
    snow.click()
    expect(p.onSet).toHaveBeenLastCalledWith('weather', 'snow')
  })

  it('toggles glass controls and shows the mode selector only while glass is on', () => {
    const handlers = makeHandlers()
    const view = mount(React.createElement(AppearanceControls, props({ glass: true, glassMode: 'frost' }, false, handlers)))
    expect(view.querySelector('[role="radiogroup"][aria-label="高级材质模式"]')).not.toBeNull()
    const liquid = buttonByText(view, '液态')
    liquid.click()
    expect(handlers.onSet).toHaveBeenLastCalledWith('glassMode', 'liquid')

    const glassSwitch = switchByLabel(view, '启用高级材质')
    expect(glassSwitch.getAttribute('aria-checked')).toBe('true')
    glassSwitch.click()
    expect(handlers.onSet).toHaveBeenLastCalledWith('glass', false)

    // The old independent "global glass" toggle is folded into the single
    // glass switch; it must not render anymore.
    expect(view.textContent).not.toContain('全局界面玻璃')

    rerender(React.createElement(AppearanceControls, props({ glass: false, bgFx: 'none' }, false, handlers)))
    expect(view.querySelector('[role="radiogroup"][aria-label="高级材质模式"]')).toBeNull()
    expect(view.textContent).toContain('背景动效已关闭')
  })
})

describe('AppearanceControls: background tier, presets and parameters', () => {
  it('emits tier/preset/strength changes and marks the active choices', () => {
    const p = props()
    const view = mount(React.createElement(AppearanceControls, p))
    const tierGroup = view.querySelector('[role="radiogroup"][aria-label="背景动效档位"]')!
    const shader = Array.from(tierGroup.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find((radio) => radio.textContent === '光影')!
    shader.click()
    expect(p.onTier).toHaveBeenLastCalledWith('shader')

    const inkGroup = view.querySelector('[role="group"][aria-label="背景动效预设 · 墨色"]')!
    const current = buttonByText(inkGroup, '鲨群')
    expect(current.getAttribute('aria-pressed')).toBe('true')
    const tide = buttonByText(inkGroup, '潮纹')
    expect(tide.getAttribute('aria-pressed')).toBe('false')
    tide.click()
    expect(p.onPreset).toHaveBeenLastCalledWith('reef')
    expect(inkGroup.textContent).not.toContain('水母')
    expect(inkGroup.textContent).not.toContain('鱼群')

    const strengthGroup = view.querySelector('[role="group"][aria-label="背景墨色强度"]')!
    expect(buttonByText(strengthGroup, '标准').getAttribute('aria-pressed')).toBe('true')
    buttonByText(strengthGroup, '柔和').click()
    expect(p.onStrength).toHaveBeenLastCalledWith('soft')
  })

  it('wires parameter sliders to the active preset range and restores defaults', () => {
    const p = props()
    const view = mount(React.createElement(AppearanceControls, p))
    const density = view.querySelector<HTMLInputElement>('input[aria-label="背景密度"]')!
    expect(density.type).toBe('range')
    expect(Number(density.min)).toBeLessThan(Number(density.max))
    expect(density.value).toBe('0.65')
    setRange(density, '0.8')
    expect(p.onParam).toHaveBeenLastCalledWith('density', 0.8)

    const speed = view.querySelector<HTMLInputElement>('input[aria-label="背景速度"]')!
    setRange(speed, String(speed.min))
    expect(p.onParam).toHaveBeenLastCalledWith('speed', Number(speed.min))

    buttonByText(view, '恢复默认参数').click()
    expect(p.onRestoreParams).toHaveBeenCalledTimes(1)

    const focus = switchByLabel(view, '避让正文')
    expect(focus.getAttribute('aria-checked')).toBe('true')
    focus.click()
    expect(p.onFocus).toHaveBeenLastCalledWith(false)
  })

  it('retires the lagoon duotone switch and offers the 夜色 group in both themes', () => {
    const light = props({ bgFxPreset: 'reef' })
    const view = mount(React.createElement(AppearanceControls, light))
    expect(view.textContent).not.toContain('单色印刷')
    expect(view.querySelector('[role="group"][aria-label="背景动效预设 · 夜色"]')).not.toBeNull()
    // Reef is now an ink preset with density/speed/opacity sliders.
    expect(view.querySelector('input[aria-label="背景密度"]')).not.toBeNull()
    expect(view.querySelector('input[aria-label="背景浓度"]')).not.toBeNull()

    const dark = props({ bgFxPreset: 'reef' }, true)
    rerender(React.createElement(AppearanceControls, dark))
    expect(view.textContent).not.toContain('单色印刷')
    expect(view.querySelector('[role="group"][aria-label="背景动效预设 · 夜色"]')).not.toBeNull()
  })

  it('renders all sliders with their defaults at the range midpoint', () => {
    const view = mount(React.createElement(AppearanceControls, props()))
    for (const input of Array.from(view.querySelectorAll<HTMLInputElement>('.vx-param-row input[type="range"]'))) {
      const min = Number(input.min)
      const max = Number(input.max)
      expect(Number(input.value)).toBeCloseTo((min + max) / 2, 6)
    }
  })

  it('keeps an ambient preset active in light mode and explains its lighter ink variant', () => {
    const p = props({ bgFxPreset: 'koi' }, false)
    const view = mount(React.createElement(AppearanceControls, p))
    expect(view.textContent).toContain('浅色下为较淡的墨色变体')
    expect(view.textContent).not.toContain('只在深色主题显示')
    expect(view.querySelector('[role="group"][aria-label="背景动效预设 · 夜色"]')).not.toBeNull()
  })
})
