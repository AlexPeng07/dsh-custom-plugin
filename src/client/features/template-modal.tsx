/**
 * Prompt-template variable dialog extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/template-modal
 */

import * as React from 'react'
import type { PromptItem } from '../../protocol.ts'
import { fillTemplateValues } from '../ui/template-model.ts'
import { Dialog } from '../ui/overlays.tsx'
import { Button, Field } from '../ui/primitives.tsx'

export interface TemplateModalProps {
  prompt: PromptItem | null
  values: Record<string, string>
  onClose: () => void
  onValueChange: (name: string, value: string) => void
  onSubmit: (prompt: PromptItem, text: string) => void
  onToast: (text: string, kind?: string) => void
}

export function TemplateModal(props: TemplateModalProps): React.ReactElement | null {
  const prompt = props.prompt
  const templateValues = props.values
  const fill = prompt === null ? null : fillTemplateValues(prompt.text, templateValues)
  const names = fill === null ? [] : fill.names
  const submit = (): void => {
    if (prompt === null || fill === null) return
    if (!fill.complete) { props.onToast('请填写所有变量', 'error'); return }
    props.onSubmit(prompt, fill.text)
  }
  return React.createElement(Dialog, {
    open: prompt !== null,
    onClose: props.onClose,
    title: prompt === null ? '填写变量' : `填写变量 · ${prompt.name}`,
    size: 'md',
    footer: prompt === null ? undefined : React.createElement(React.Fragment, null,
      React.createElement(Button, { variant: 'ghost', onClick: props.onClose }, '取消'),
      React.createElement(Button, { variant: 'primary', onClick: submit }, '插入'),
    ),
  },
    prompt === null ? null : names.map((name, index) => React.createElement(Field, { key: name, label: name, htmlFor: `vx-template-${index}` },
      React.createElement('input', {
        id: `vx-template-${index}`,
        className: 'vx-input',
        value: templateValues[name] ?? '',
        'data-autofocus': index === 0 ? true : undefined,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => props.onValueChange(name, event.currentTarget.value),
      }),
    )),
  )
}
