/**
 * Prompt library settings tab extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/prompts-tab
 */

import * as React from 'react'
import type { PromptItem } from '../../protocol.ts'
import { dayKey } from '../../shared/usage.ts'
import { normalizePromptItem, parsePromptsMarkdown, promptsMarkdown } from '../../shared/productivity.ts'
import { Dialog } from '../ui/overlays.tsx'
import { Button, EmptyState, IconButton, Segmented } from '../ui/primitives.tsx'
import { Icon } from '../ui/icons.tsx'
import {
  allTags,
  filterPrompts,
  mergePromptImport,
  sortPrompts,
  type PromptImportMode,
  type PromptSort,
} from '../ui/prompt-model.ts'
import { PromptEditorDialog } from './prompt-editor-dialog.tsx'

export interface PromptsTabProps {
  prompts: PromptItem[]
  getPrompts: () => PromptItem[]
  savePrompts: (next: PromptItem[]) => void
  insertPrompt: (prompt: PromptItem) => void
  copyText: (text: string) => Promise<boolean>
  downloadText: (content: string, fileName: string, mime: string) => void
  toast: (text: string, kind?: string, action?: { label: string; run: () => void } | null) => void
}

export function PromptsTab(props: PromptsTabProps): React.ReactElement {
  const prompts = props.prompts
  const [query, setQuery] = React.useState('')
  const [tag, setTag] = React.useState<string | null>(null)
  const [favoritesOnly, setFavoritesOnly] = React.useState(false)
  const [sort, setSort] = React.useState<PromptSort>('manual')
  const [editor, setEditor] = React.useState<PromptItem | 'new' | null>(null)
  const [importState, setImportState] = React.useState<{ fileName: string; incoming: PromptItem[]; invalid: number } | null>(null)
  const [importMode, setImportMode] = React.useState<PromptImportMode>('merge')
  const dragId = React.useRef<string | null>(null)
  const tags = allTags(prompts)
  const visible = sortPrompts(filterPrompts(prompts, { query, tag, favoritesOnly }), sort)
  const savePrompts = (next: PromptItem[]): void => {
    props.savePrompts(next)
  }
  const delPrompt = (prompt: PromptItem): void => {
    const index = props.getPrompts().findIndex((item) => item.id === prompt.id)
    savePrompts(props.getPrompts().filter((item) => item.id !== prompt.id))
    props.toast(`已删除「${prompt.name}」`, 'info', {
      label: '撤销',
      run: () => {
        const next = props.getPrompts().slice()
        next.splice(Math.max(0, Math.min(index, next.length)), 0, prompt)
        savePrompts(next)
      },
    })
  }
  const toggleFavorite = (prompt: PromptItem): void => {
    savePrompts(props.getPrompts().map((item) => item.id === prompt.id ? { ...item, favorite: item.favorite !== true } : item))
  }
  const parseImport = async (file: File): Promise<void> => {
    try {
      const text = await file.text()
      let incoming: PromptItem[]
      let invalid = 0
      if (/\.md$/i.test(file.name)) incoming = parsePromptsMarkdown(text)
      else {
        const doc = JSON.parse(text) as { format?: unknown; version?: unknown; prompts?: unknown }
        if (doc.format !== 'dsh-custom-plugin-prompts' || doc.version !== 1 || !Array.isArray(doc.prompts)) throw new Error('不支持的提示词文件')
        incoming = doc.prompts.map(normalizePromptItem).filter((item): item is PromptItem => item !== null)
        invalid = doc.prompts.length - incoming.length
      }
      // A portable file may repeat an id; keep the last occurrence once so
      // the conflict result is deterministic.
      incoming = [...new Map(incoming.map((item) => [item.id, item])).values()]
      setImportMode('merge')
      setImportState({ fileName: file.name, incoming, invalid })
    } catch (error) {
      props.toast('提示词导入失败: ' + String((error as Error)?.message ?? error), 'error')
    }
  }
  const confirmImport = (): void => {
    if (importState === null) return
    const result = mergePromptImport(props.getPrompts(), importState.incoming, importMode)
    savePrompts(result.next)
    setImportState(null)
    props.toast(importMode === 'replace' ? `已替换为 ${result.next.length} 条提示词` : `已导入 ${result.added} 条、更新 ${result.updated} 条`, 'info')
  }
  const movePrompt = (fromId: string, toId: string): void => {
    if (fromId === toId) return
    const next = props.getPrompts().slice()
    const oldIndex = next.findIndex((item) => item.id === fromId)
    const newIndex = next.findIndex((item) => item.id === toId)
    if (oldIndex < 0 || newIndex < 0) return
    const moved = next.splice(oldIndex, 1)[0]
    next.splice(newIndex, 0, moved)
    savePrompts(next)
  }
  const card = (p: PromptItem): React.ReactElement => React.createElement('div', {
    key: p.id,
    className: 'vx-prompt-card',
    draggable: sort === 'manual',
    onDragStart: () => { dragId.current = p.id },
    onDragOver: (event: React.DragEvent) => { if (sort === 'manual') event.preventDefault() },
    onDrop: (event: React.DragEvent) => {
      event.preventDefault()
      if (sort !== 'manual' || dragId.current === null) return
      movePrompt(dragId.current, p.id)
      dragId.current = null
    },
  },
    React.createElement('div', { className: 'vx-row' },
      React.createElement(IconButton, {
        label: p.favorite === true ? '取消收藏' : '收藏',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'star', size: 12, filled: p.favorite === true }),
        onClick: () => toggleFavorite(p),
      }),
      React.createElement('span', { className: 'vx-prompt-title' }, p.name),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement('span', { className: 'vx-muted' }, `使用 ${p.useCount ?? 0} 次`),
      React.createElement(Button, { variant: 'secondary', size: 'sm', onClick: () => props.insertPrompt(p) }, '插入'),
      React.createElement(IconButton, {
        label: '编辑',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'wrench', size: 12 }),
        onClick: () => setEditor(p),
      }),
      React.createElement(IconButton, {
        label: '复制',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'copy', size: 12 }),
        onClick: () => { void props.copyText(p.text).then((ok) => props.toast(ok ? '已复制提示词' : '复制失败', ok ? 'info' : 'error')) },
      }),
      React.createElement(IconButton, {
        label: '删除',
        size: 'sm',
        icon: React.createElement(Icon, { n: 'trash', size: 12 }),
        onClick: () => delPrompt(p),
      }),
    ),
    (p.tags ?? []).length > 0
      ? React.createElement('div', { className: 'vx-prompt-tags' }, (p.tags ?? []).map((value) => React.createElement('span', { key: value, className: 'vx-badge' }, `#${value}`)))
      : null,
    React.createElement('div', { className: 'vx-prompt-body' }, p.text),
  )
  return React.createElement('div', { className: 'vx-col' },
    React.createElement('div', { className: 'vx-toolbar' },
      React.createElement('input', {
        className: 'vx-input',
        placeholder: '搜索名称、内容或标签…',
        value: query,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.currentTarget.value),
      }),
      React.createElement(Button, {
        variant: favoritesOnly ? 'secondary' : 'ghost',
        size: 'sm',
        'aria-pressed': favoritesOnly,
        onClick: () => setFavoritesOnly(!favoritesOnly),
      }, '收藏'),
      React.createElement('select', {
        className: 'vx-input vx-select',
        value: tag ?? '',
        'aria-label': '按标签筛选',
        onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setTag(event.currentTarget.value === '' ? null : event.currentTarget.value),
      },
        React.createElement('option', { value: '' }, '全部标签'),
        tags.map((value) => React.createElement('option', { key: value, value }, value)),
      ),
      React.createElement('select', {
        className: 'vx-input vx-select',
        value: sort,
        'aria-label': '排序方式',
        onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setSort(event.currentTarget.value as PromptSort),
      },
        React.createElement('option', { value: 'manual' }, '手动排序'),
        React.createElement('option', { value: 'recent' }, '最近使用'),
        React.createElement('option', { value: 'used' }, '使用次数'),
        React.createElement('option', { value: 'name' }, '名称'),
      ),
      React.createElement(Button, { variant: 'primary', size: 'sm', onClick: () => setEditor('new') }, '新增'),
    ),
    visible.length === 0
      ? React.createElement(EmptyState, {
        title: prompts.length === 0 ? '还没有提示词' : '没有匹配的提示词',
        hint: prompts.length === 0 ? '新增第一条，或从 JSON / Markdown 导入。' : '换个关键词、标签或关掉收藏筛选。',
        action: React.createElement(Button, { variant: 'primary', size: 'sm', onClick: () => setEditor('new') }, '新增提示词'),
      })
      : React.createElement('div', { className: 'vx-prompt-grid' }, visible.map(card)),
    React.createElement('div', { className: 'vx-row wrap vx-pad-sm' },
      React.createElement(Button, {
        variant: 'ghost',
        size: 'sm',
        onClick: () => props.downloadText(JSON.stringify({ format: 'dsh-custom-plugin-prompts', version: 1, prompts: props.getPrompts() }, null, 2), `custom-prompts-${dayKey()}.json`, 'application/json'),
      }, '导出 JSON'),
      React.createElement(Button, {
        variant: 'ghost',
        size: 'sm',
        onClick: () => props.downloadText(promptsMarkdown(props.getPrompts()), `custom-prompts-${dayKey()}.md`, 'text/markdown'),
      }, '导出 Markdown'),
      React.createElement('label', { className: 'vx-button vx-button-ghost vx-button-sm' }, '导入文件',
        React.createElement('input', {
          type: 'file',
          accept: '.json,.md,application/json,text/markdown',
          style: { display: 'none' },
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            const file = event.currentTarget.files?.[0]
            if (file !== undefined) void parseImport(file)
            event.currentTarget.value = ''
          },
        }),
      ),
      React.createElement('span', { className: 'vx-flex1' }),
      React.createElement('span', { className: 'vx-muted' }, `共 ${prompts.length} 条 · 当前显示 ${visible.length} 条`),
    ),
    React.createElement(PromptEditorDialog, {
      open: editor !== null,
      item: editor === 'new' || editor === null ? null : editor,
      prompts: props.getPrompts(),
      onChangePrompts: savePrompts,
      onClose: () => setEditor(null),
    }),
    React.createElement(Dialog, {
      open: importState !== null,
      onClose: () => setImportState(null),
      title: '导入提示词',
      description: importState?.fileName,
      size: 'sm',
      footer: React.createElement(React.Fragment, null,
        React.createElement(Button, { variant: 'ghost', onClick: () => setImportState(null) }, '取消'),
        React.createElement(Button, { variant: 'primary', onClick: confirmImport }, importMode === 'replace' ? '替换导入' : '合并导入'),
      ),
    },
      importState === null ? null : React.createElement(React.Fragment, null,
        React.createElement('div', { className: 'vx-muted' }, `有效 ${importState.incoming.length} 条，跳过 ${importState.invalid} 条无效记录；同 ID 的记录会被更新。`),
        React.createElement(Segmented, {
          value: importMode,
          options: [{ value: 'merge', label: '合并' }, { value: 'replace', label: '替换现有' }],
          onChange: (value) => setImportMode(value as PromptImportMode),
          ariaLabel: '导入方式',
        }),
        React.createElement('div', { className: 'vx-muted' }, importMode === 'replace'
          ? `替换后库中将有 ${importState.incoming.length} 条提示词，现有 ${props.getPrompts().length} 条会全部移除。`
          : `合并后库中将有 ${mergePromptImport(props.getPrompts(), importState.incoming, 'merge').next.length} 条提示词。`),
      ),
    ),
  )
}
