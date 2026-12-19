/**
 * Settings search tab view extracted from custom.tsx. All debounced search,
 * session navigation and scroll orchestration stay in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/search-tab
 */

import * as React from 'react'
import type { ConversationSearchKind } from '../../protocol.ts'
import { Button, EmptyState, Segmented, Spinner } from '../ui/primitives.tsx'

export interface SearchTabRow {
  key: string
  sessionId: string
  snippet: string
  kind?: ConversationSearchKind
  time?: number
  anchorSeq?: number
  seq?: number
}

export type SearchTabStatus = 'idle' | 'loading' | 'done' | 'error'

export interface SearchTabViewProps {
  scope: 'current' | 'all'
  query: string
  kinds: ConversationSearchKind[]
  rows: SearchTabRow[]
  status: SearchTabStatus
  error: string
  hasMore: boolean
  scanned: boolean
  active: number
  onScopeChange: (scope: 'current' | 'all') => void
  onQueryChange: (query: string) => void
  onToggleKind: (kind: ConversationSearchKind) => void
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
  onActiveChange: (index: number) => void
  onOpenRow: (row: SearchTabRow) => void
  inputRef?: React.RefObject<HTMLInputElement | null>
}

export const SEARCH_KIND_NAMES: Record<ConversationSearchKind, string> = {
  user: '用户',
  assistant: '助手',
  tool: '工具',
}

export function toggleSearchKind(kinds: ConversationSearchKind[], kind: ConversationSearchKind): ConversationSearchKind[] {
  return kinds.includes(kind)
    ? (kinds.length > 1 ? kinds.filter((item) => item !== kind) : kinds)
    : [...kinds, kind]
}

export function nextSearchActive(key: string, active: number, rowCount: number): number {
  if (rowCount === 0) return active
  if (key === 'ArrowDown') return Math.min(rowCount - 1, active + 1)
  if (key === 'ArrowUp') return Math.max(0, active - 1)
  return active
}

function Highlight(props: { text: string; query: string }): React.ReactElement {
  const q = props.query.trim()
  const index = q === '' ? -1 : props.text.toLowerCase().indexOf(q.toLowerCase())
  if (index < 0) return React.createElement('span', null, props.text)
  return React.createElement('span', null, props.text.slice(0, index), React.createElement('mark', null, props.text.slice(index, index + q.length)), props.text.slice(index + q.length))
}

export function SearchTabView(props: SearchTabViewProps): React.ReactElement {
  const { scope, query, kinds, rows, status, error, hasMore, scanned, active } = props
  const names = SEARCH_KIND_NAMES
  return React.createElement('div', { className: 'vx-col' },
    React.createElement(Segmented, {
      value: scope,
      options: [{ value: 'current', label: '当前会话' }, { value: 'all', label: '全部会话' }],
      onChange: (value) => props.onScopeChange(value as 'current' | 'all'),
      ariaLabel: '搜索范围',
    }),
    React.createElement('input', {
      ref: props.inputRef,
      className: 'vx-input',
      autoFocus: true,
      placeholder: scope === 'all' ? '搜索全部会话…' : '搜索当前会话…',
      value: query,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => props.onQueryChange(event.currentTarget.value),
      onKeyDown: props.onKeyDown,
      role: 'combobox',
      'aria-expanded': rows.length > 0,
      'aria-controls': 'vx-search-results',
      'aria-activedescendant': rows.length > 0 ? `vx-search-row-${active}` : undefined,
    }),
    scope === 'current'
      ? React.createElement('div', { className: 'vx-row wrap' }, (['user', 'assistant', 'tool'] as const).map((kind) => React.createElement(Button, {
        key: kind,
        variant: kinds.includes(kind) ? 'secondary' : 'ghost',
        size: 'sm',
        'aria-pressed': kinds.includes(kind),
        onClick: () => props.onToggleKind(kind),
      }, names[kind])))
      : null,
    scanned ? React.createElement('div', { className: 'vx-muted' }, '本部署未开启事件全文索引，已改为直接扫描会话日志（最多 100 条）。') : null,
    status === 'loading' ? React.createElement('div', { className: 'vx-row vx-muted' }, React.createElement(Spinner, { label: '搜索中' }), ' 搜索中…') : null,
    status === 'error' ? React.createElement('div', { className: 'vx-error', role: 'alert' }, error) : null,
    React.createElement('div', { className: 'vx-list', id: 'vx-search-results', role: 'listbox', 'aria-label': '搜索结果' },
      rows.map((row, index) => React.createElement('button', {
        key: row.key,
        id: `vx-search-row-${index}`,
        type: 'button',
        role: 'option',
        'aria-selected': index === active,
        className: 'vx-list-item' + (index === active ? ' on' : ''),
        onMouseEnter: () => props.onActiveChange(index),
        onClick: () => props.onOpenRow(row),
      },
        React.createElement('div', { className: 'vx-row' },
          React.createElement('span', { className: 'vx-badge' }, scope === 'all' ? '会话' : names[row.kind ?? 'user']),
          row.time === undefined ? null : React.createElement('span', { className: 'vx-muted' }, new Date(row.time).toLocaleString('zh-CN')),
        ),
        React.createElement('div', { className: 'vx-prompt-body' }, React.createElement(Highlight, { text: row.snippet, query })),
      )),
    ),
    status === 'done' && rows.length === 0
      ? React.createElement(EmptyState, { title: '没有匹配结果', hint: scope === 'all' ? '换个关键词，或切回当前会话。' : '换个关键词或放宽角色筛选。' })
      : null,
    hasMore ? React.createElement('div', { className: 'vx-muted' }, '结果超过 100 条，请缩小搜索范围。') : null,
  )
}
