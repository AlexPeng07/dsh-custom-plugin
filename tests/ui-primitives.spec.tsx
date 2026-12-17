// @vitest-environment jsdom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Badge, Button, Card, EmptyState, Field, IconButton, Kbd, Segmented, Spinner, Switch, cx } from '../src/client/ui/primitives.tsx'

let root: Root | null = null
let container: HTMLDivElement | null = null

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

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  if (root !== null) act(() => { root!.unmount() })
  root = null
  container = null
  document.body.innerHTML = ''
})

describe('primitives: cx and buttons', () => {
  it('joins truthy class names only', () => {
    expect(cx('a', false, undefined, null, '', 'b')).toBe('a b')
    expect(cx()).toBe('')
  })

  it('renders a default button, wires clicks and keeps explicit type/classes', () => {
    const onClick = vi.fn()
    const view = mount(React.createElement(Button, { onClick, variant: 'primary', size: 'sm', block: true, className: 'extra', icon: React.createElement('i', null, '*') }, '保存'))
    const button = view.querySelector('button')!
    expect(button.type).toBe('button')
    expect(button.className).toContain('vx-button')
    expect(button.className).toContain('vx-button-primary')
    expect(button.className).toContain('vx-button-sm')
    expect(button.className).toContain('vx-button-block')
    expect(button.className).toContain('extra')
    expect(button.textContent).toBe('*保存')
    button.click()
    expect(onClick).toHaveBeenCalledTimes(1)

    rerender(React.createElement(Button, { type: 'submit', variant: 'danger' }, '删除'))
    const submit = view.querySelector('button')!
    expect(submit.type).toBe('submit')
    expect(submit.className).toContain('vx-button-danger')
  })

  it('makes an IconButton accessible and clickable', () => {
    const onClick = vi.fn()
    const view = mount(React.createElement(IconButton, { label: '刷新余额', icon: React.createElement('span', null, 'R'), size: 'sm', onClick }))
    const button = view.querySelector('button')!
    expect(button.getAttribute('aria-label')).toBe('刷新余额')
    expect(button.title).toBe('刷新余额')
    expect(button.className).toContain('vx-icon-button-sm')
    button.click()
    expect(onClick).toHaveBeenCalledTimes(1)

    rerender(React.createElement(IconButton, { label: '关闭', title: '关闭弹窗', icon: 'x' }))
    expect(view.querySelector('button')!.title).toBe('关闭弹窗')
  })
})

describe('primitives: Switch and Segmented', () => {
  it('toggles through aria-checked, links its hint and honours disabled', () => {
    const onChange = vi.fn()
    const view = mount(React.createElement(Switch, { label: '启用玻璃', checked: false, hint: '提示文案', onChange }))
    const button = view.querySelector<HTMLButtonElement>('button[role="switch"]')!
    const label = view.querySelector('label')!
    const hint = view.querySelector('.vx-switch-hint')!
    expect(button.id).toBe(label.getAttribute('for'))
    expect(button.getAttribute('aria-checked')).toBe('false')
    expect(button.getAttribute('aria-describedby')).toBe(hint.id)
    expect(button.className).not.toContain('on')
    button.click()
    expect(onChange).toHaveBeenLastCalledWith(true)

    rerender(React.createElement(Switch, { label: '启用玻璃', checked: true, onChange }))
    const checked = view.querySelector<HTMLButtonElement>('button[role="switch"]')!
    expect(checked.getAttribute('aria-checked')).toBe('true')
    expect(checked.className).toContain('on')
    checked.click()
    expect(onChange).toHaveBeenLastCalledWith(false)

    onChange.mockClear()
    rerender(React.createElement(Switch, { label: '单色印刷', checked: false, disabled: true, onChange }))
    const disabled = view.querySelector<HTMLButtonElement>('button[role="switch"]')!
    expect(disabled.disabled).toBe(true)
    disabled.click()
    expect(onChange).not.toHaveBeenCalled()
    expect(view.querySelector('.vx-switch-row')!.className).toContain('is-disabled')
  })

  it('renders a radiogroup and emits the clicked option', () => {
    const onChange = vi.fn()
    const options = [
      { value: 'none', label: '无' },
      { value: 'snow', label: '飘雪' },
      { value: 'rain', label: '雨滴' },
    ] as const
    const view = mount(React.createElement(Segmented, { value: 'none', options, onChange, ariaLabel: '天气特效' }))
    const group = view.querySelector('[role="radiogroup"]')!
    expect(group.getAttribute('aria-label')).toBe('天气特效')
    const radios = Array.from(view.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
    expect(radios.map((radio) => radio.textContent)).toEqual(['无', '飘雪', '雨滴'])
    expect(radios[0].getAttribute('aria-checked')).toBe('true')
    expect(radios[0].className).toContain('on')
    expect(radios[1].getAttribute('aria-checked')).toBe('false')
    radios[1].click()
    expect(onChange).toHaveBeenCalledWith('snow')

    rerender(React.createElement(Segmented, { value: 'rain', options, onChange, label: '天气' }))
    const selected = Array.from(view.querySelectorAll<HTMLButtonElement>('[role="radio"]')).filter((radio) => radio.getAttribute('aria-checked') === 'true')
    expect(selected).toHaveLength(1)
    expect(selected[0].textContent).toBe('雨滴')
    expect(view.querySelector('.vx-field-label')!.textContent).toBe('天气')
  })
})

describe('primitives: layout and status', () => {
  it('renders Field hint or alert error, never both', () => {
    const view = mount(React.createElement(Field, { label: '名称', hint: '必填', htmlFor: 'name' }, React.createElement('input', { id: 'name' })))
    expect(view.querySelector('label')!.getAttribute('for')).toBe('name')
    expect(view.querySelector('.vx-field-hint')!.textContent).toBe('必填')
    expect(view.querySelector('[role="alert"]')).toBeNull()

    rerender(React.createElement(Field, { label: '名称', hint: '必填', error: '名称重复' }, React.createElement('input', { id: 'name' })))
    expect(view.querySelector('.vx-field-hint')).toBeNull()
    expect(view.querySelector('[role="alert"]')!.textContent).toBe('名称重复')
  })

  it('renders Card head actions and body only when provided', () => {
    const view = mount(React.createElement(Card, { title: '外观', description: '说明', actions: React.createElement('button', null, '操作'), className: 'extra', id: 'card-1' }, '内容'))
    const card = view.querySelector('section')!
    expect(card.id).toBe('card-1')
    expect(card.className).toContain('vx-card')
    expect(card.className).toContain('extra')
    expect(view.querySelector('.vx-card-title')!.textContent).toBe('外观')
    expect(view.querySelector('.vx-card-desc')!.textContent).toBe('说明')
    expect(view.querySelector('.vx-card-actions button')!.textContent).toBe('操作')
    expect(view.querySelector('.vx-card-body')!.textContent).toBe('内容')

    rerender(React.createElement(Card, null))
    expect(view.querySelector('.vx-card-head')).toBeNull()
    expect(view.querySelector('.vx-card-body')).toBeNull()
  })

  it('renders EmptyState, Spinner, Badge and Kbd', () => {
    const view = mount(React.createElement(React.Fragment, null,
      React.createElement(EmptyState, { title: '没有结果', hint: '换个关键词', icon: '!', action: React.createElement('button', null, '重试') }),
      React.createElement(Spinner, { label: '扫描中' }),
      React.createElement(Badge, { tone: 'danger' }, '失败'),
      React.createElement(Kbd, null, 'Ctrl'),
    ))
    expect(view.querySelector('.vx-empty-title')!.textContent).toBe('没有结果')
    expect(view.querySelector('.vx-empty-hint')!.textContent).toBe('换个关键词')
    expect(view.querySelector('.vx-empty-action button')!.textContent).toBe('重试')
    const spinner = view.querySelector('[role="status"]')!
    expect(spinner.getAttribute('aria-label')).toBe('扫描中')
    expect(spinner.querySelectorAll('.vx-spinner-dot')).toHaveLength(3)
    expect(view.querySelector('.vx-badge-danger')!.textContent).toBe('失败')
    expect(view.querySelector('kbd')!.textContent).toBe('Ctrl')

    rerender(React.createElement(EmptyState, { title: '空' }))
    expect(view.querySelector('.vx-empty-hint')).toBeNull()
    expect(view.querySelector('.vx-empty-action')).toBeNull()
  })
})
