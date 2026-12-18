/**
 * Base overlay wiring extracted from the client entry: ask/confirm dialogs and
 * the toast stack. Template/Mermaid/Batch/Command dialogs live in their own
 * feature wiring modules.
 * @module @alexpeng/dsh-custom-plugin/client/features/overlays-wiring
 */

import * as React from 'react'
import { ToastStack } from '../ui/overlays.tsx'
import { AskModal as AskModalView } from './ask-modal.tsx'
import { ConfirmModal as ConfirmModalView } from './confirm-modal.tsx'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface OverlaysWiringDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
}

export interface OverlaysWiring {
  AskModal(): React.ReactElement | null
  ConfirmModal(): React.ReactElement | null
  Toasts(): React.ReactElement
}

export function createOverlaysWiring(deps: OverlaysWiringDeps): OverlaysWiring {
  const { S, setS, useSSelector } = deps.store
  const { dismissToast } = deps.actions

  function AskModal(): React.ReactElement | null {
    const ask = useSSelector((state) => state.ask)
    return React.createElement(AskModalView, {
      ask,
      onClose: () => setS({ ask: null }),
      onSubmit: (text: string) => {
        const current = S.ask
        setS({ ask: null })
        if (current !== null) current.cb(text)
      },
    })
  }

  function ConfirmModal(): React.ReactElement | null {
    const c = useSSelector((state) => state.confirmAsk)
    return React.createElement(ConfirmModalView, {
      request: c,
      onAnswer: (ok: boolean) => {
        const current = S.confirmAsk
        setS({ confirmAsk: null })
        if (current !== null) current.cb(ok)
      },
    })
  }

  function Toasts(): React.ReactElement {
    const toasts = useSSelector((state) => state.toasts)
    return React.createElement(ToastStack, { items: toasts, onDismiss: dismissToast })
  }

  return { AskModal, ConfirmModal, Toasts }
}
