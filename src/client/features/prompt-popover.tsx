/**
 * Quick prompt popover extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/prompt-popover
 */

import * as React from 'react'
import type { PromptItem } from '../../protocol.ts'
import { Popover } from '../ui/overlays.tsx'
import { Button, EmptyState, IconButton } from '../ui/primitives.tsx'
import { Icon } from '../ui/icons.tsx'

export interface PromptPopoverProps {
  open: boolean
  query: string
  prompts: PromptItem[]
  anchor: { current: HTMLElement | null }
  onClose: () => void
  onQueryChange: (value: string) => void
  onInsert: (prompt: PromptItem) => void
  onManage: () => void
}

export function PromptPopover(props: PromptPopoverProps): React.ReactElement {
  const { promptOpen, promptQuery, prompts } = {
    promptOpen: props.open,
    promptQuery: props.query,
    prompts: props.prompts,
  }
  const q = promptQuery.toLowerCase()
  const list = prompts.filter((x) => q === '' || String(x.name ?? '').toLowerCase().includes(q) || String(x.text ?? '').toLowerCase().includes(q) || (x.tags ?? []).some((tag) => tag.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.favorite === true) - Number(a.favorite === true) || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
  const favorites = list.filter((item) => item.favorite === true)
  const others = list.filter((item) => item.favorite !== true)
  const row = (x: PromptItem): React.ReactElement => React.createElement('button', {
    key: x.id,
    type: 'button',
    className: 'vx-prompt-row',
    title: x.text,
    onClick: () => props.onInsert(x),
  },
    React.createElement('span', { className: 'vx-prompt-row-name' }, x.name),
    React.createElement('span', { className: 'vx-prompt-row-text' }, x.text),
    (x.tags ?? []).length > 0
      ? React.createElement('span', { className: 'vx-prompt-row-tags' }, (x.tags ?? []).map((tag) => `#${tag}`).join(' '))
      : null,
  )
  const group = (label: string, items: PromptItem[]): React.ReactElement => React.createElement(React.Fragment, { key: label },
    React.createElement('div', { className: 'vx-pop-group' }, label),
    items.map(row),
  )
  return React.createElement(Popover, {
    open: promptOpen,
    anchor: props.anchor,
    onClose: props.onClose,
    ariaLabel: '提示词库',
    width: 340,
    maxHeight: 460,
    align: 'start',
    className: 'vx-prompt-pop',
    initialFocus: 'none',
  },
    React.createElement('div', { className: 'vx-pop-head' },
      React.createElement(Icon, { n: 'zap', size: 13 }),
      React.createElement('span', null, '提示词库'),
      React.createElement('span', { className: 'vx-badge' }, String(list.length)),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement(IconButton, {
        label: '关闭提示词面板',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'x', size: 12 }),
        onClick: props.onClose,
      }),
    ),
    React.createElement('div', { className: 'vx-pop-search' },
      React.createElement(Icon, { n: 'search', size: 13 }),
      React.createElement('input', {
        className: 'vx-input',
        placeholder: '搜索名称、内容或标签…',
        value: promptQuery,
        autoFocus: true,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => props.onQueryChange(event.target.value),
      }),
    ),
    React.createElement('div', { className: 'vx-pop-body' },
      React.createElement('div', { className: 'vx-list vx-prompt-list' },
        list.length === 0
          ? React.createElement(EmptyState, { title: '暂无匹配提示词', hint: '在设置 → 提示词中新增，或换个关键词。' })
          : React.createElement(React.Fragment, null,
            favorites.length > 0 ? group('收藏', favorites) : null,
            others.length > 0 ? group(favorites.length > 0 ? '最近使用' : '全部', others) : null,
          ),
      ),
    ),
    React.createElement('div', { className: 'vx-pop-foot' },
      React.createElement(Button, { variant: 'ghost', size: 'sm', onClick: props.onManage }, '管理提示词'),
    ),
  )
}
