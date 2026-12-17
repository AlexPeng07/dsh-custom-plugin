/**
 * Prompt create/edit dialog extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/prompt-editor-dialog
 */

import * as React from 'react'
import type { PromptItem } from '../../protocol.ts'
import { Dialog } from '../ui/overlays.tsx'
import { Button, Field, Switch } from '../ui/primitives.tsx'
import { normalizeTags, validatePromptDraft } from '../ui/prompt-model.ts'

export interface PromptEditorDialogProps {
  open: boolean
  item: PromptItem | null
  prompts: PromptItem[]
  onClose: () => void
  onChangePrompts: (next: PromptItem[]) => void
}

export function PromptEditorDialog(props: PromptEditorDialogProps): React.ReactElement {
  const [name, setName] = React.useState('')
  const [text, setText] = React.useState('')
  const [tags, setTags] = React.useState('')
  const [favorite, setFavorite] = React.useState(false)
  const [errors, setErrors] = React.useState<string[]>([])
  const [confirmDiscard, setConfirmDiscard] = React.useState(false)
  React.useEffect(() => {
    if (!props.open) return
    setName(props.item?.name ?? '')
    setText(props.item?.text ?? '')
    setTags((props.item?.tags ?? []).join(', '))
    setFavorite(props.item?.favorite === true)
    setErrors([])
    setConfirmDiscard(false)
  }, [props.open, props.item?.id])
  const baseline = {
    name: props.item?.name ?? '',
    text: props.item?.text ?? '',
    tags: (props.item?.tags ?? []).join(', '),
    favorite: props.item?.favorite === true,
  }
  const dirty = name !== baseline.name || text !== baseline.text || tags !== baseline.tags || favorite !== baseline.favorite
  const requestClose = (): void => {
    if (!dirty) { props.onClose(); return }
    setConfirmDiscard(true)
  }
  const save = (): void => {
    const draft = { name: name.trim(), text, tags: normalizeTags(tags) }
    const issues = validatePromptDraft(draft)
    if (issues.length > 0) { setErrors(issues); return }
    const item: PromptItem = props.item === null
      ? { id: 'p' + Date.now() + Math.floor(Math.random() * 9999), ...draft, favorite, useCount: 0 }
      : { ...props.item, ...draft, favorite }
    props.onChangePrompts(props.item === null
      ? props.prompts.concat(item)
      : props.prompts.map((old) => old.id === item.id ? item : old))
    setConfirmDiscard(false)
    props.onClose()
  }
  return React.createElement(Dialog, {
    open: props.open,
    onClose: requestClose,
    title: props.item === null ? '新增提示词' : '编辑提示词',
    description: '支持 {{变量}} 模板；插入时会要求填写。',
    size: 'md',
    footer: React.createElement(React.Fragment, null,
      React.createElement(Button, { variant: 'ghost', onClick: requestClose }, '取消'),
      React.createElement(Button, { variant: 'primary', onClick: save }, '保存'),
    ),
  },
    confirmDiscard
      ? React.createElement('div', { className: 'vx-discard-bar', role: 'alert' },
        React.createElement('span', { className: 'vx-flex1' }, '有未保存的修改。'),
        React.createElement(Button, { variant: 'ghost', size: 'sm', onClick: () => setConfirmDiscard(false) }, '继续编辑'),
        React.createElement(Button, { variant: 'danger', size: 'sm', onClick: () => { setConfirmDiscard(false); props.onClose() } }, '放弃修改'),
      )
      : null,
    errors.length > 0 ? React.createElement('div', { className: 'vx-field-error', role: 'alert' }, errors.join('；')) : null,
    React.createElement(Field, { label: '名称', htmlFor: 'vx-prompt-name' },
      React.createElement('input', {
        id: 'vx-prompt-name',
        className: 'vx-input',
        value: name,
        autoFocus: true,
        'data-autofocus': true,
        placeholder: '例如：周报总结',
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.currentTarget.value),
      }),
    ),
    React.createElement(Field, { label: '内容', htmlFor: 'vx-prompt-content' },
      React.createElement('textarea', {
        id: 'vx-prompt-content',
        className: 'vx-input vx-textarea',
        rows: 8,
        value: text,
        placeholder: '输入提示词正文；可用 {{主题}} 这样的变量。',
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setText(event.currentTarget.value),
        onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); save() }
        },
      }),
    ),
    React.createElement(Field, { label: '标签', hint: '用逗号分隔，例如：写作, 周报', htmlFor: 'vx-prompt-tags' },
      React.createElement('input', {
        id: 'vx-prompt-tags',
        className: 'vx-input',
        value: tags,
        placeholder: '写作, 周报',
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTags(event.currentTarget.value),
      }),
    ),
    React.createElement(Switch, { label: '收藏', checked: favorite, onChange: setFavorite, hint: '收藏项会显示在快捷面板顶部。' }),
  )
}
