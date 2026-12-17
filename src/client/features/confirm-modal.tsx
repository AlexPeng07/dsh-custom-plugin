/**
 * Confirmation dialog extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/confirm-modal
 */

import * as React from 'react'
import { Dialog } from '../ui/overlays.tsx'
import { Button } from '../ui/primitives.tsx'

export interface ConfirmRequest {
  message: string
  cb: (ok: boolean) => void
}

export interface ConfirmModalProps {
  request: ConfirmRequest | null
  onAnswer: (ok: boolean) => void
}

export function ConfirmModal(props: ConfirmModalProps): React.ReactElement | null {
  const request = props.request
  const answer = (ok: boolean): void => {
    if (request === null) return
    props.onAnswer(ok)
  }
  return React.createElement(Dialog, {
    open: request !== null,
    onClose: () => answer(false),
    title: '确认操作',
    size: 'sm',
    footer: request === null ? undefined : React.createElement(React.Fragment, null,
      React.createElement(Button, { variant: 'ghost', autoFocus: true, onClick: () => answer(false) }, '取消'),
      React.createElement(Button, { variant: 'danger', onClick: () => answer(true) }, '确定'),
    ),
  },
    request === null ? null : React.createElement('div', { className: 'vx-dialog-text' }, request.message),
  )
}
