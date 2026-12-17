/**
 * Text prompt dialog extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/ask-modal
 */

import * as React from 'react'
import { Dialog } from '../ui/overlays.tsx'
import { Button } from '../ui/primitives.tsx'

export interface AskRequest {
  title: string
  value: string
  cb: (text: string) => void
  allowEmpty?: boolean
}

export interface AskModalProps {
  ask: AskRequest | null
  onClose: () => void
  onSubmit: (text: string) => void
}

export function AskModal(props: AskModalProps): React.ReactElement | null {
  const ask = props.ask
  const [val, setVal] = React.useState('')
  React.useEffect(() => { if (ask !== null) setVal(ask.value ?? '') }, [ask?.title])
  const submit = (): void => {
    if (ask === null) return
    if (ask.allowEmpty !== true && val.trim() === '') { props.onClose(); return }
    props.onSubmit(ask.allowEmpty === true ? val : val.trim())
  }
  return React.createElement(Dialog, {
    open: ask !== null,
    onClose: props.onClose,
    title: ask?.title ?? '输入',
    size: 'sm',
    footer: ask === null ? undefined : React.createElement(React.Fragment, null,
      React.createElement(Button, { variant: 'ghost', onClick: props.onClose }, '取消'),
      React.createElement(Button, { variant: 'primary', onClick: submit }, '确定'),
    ),
  },
    ask === null ? null : React.createElement('input', {
      className: 'vx-input',
      value: val,
      autoFocus: true,
      'data-autofocus': true,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => setVal(event.currentTarget.value),
      onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') submit() },
    }),
  )
}
