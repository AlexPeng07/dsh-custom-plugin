/**
 * Composer input bridge extracted from custom.tsx: exposes an `insertDraft`
 * callback backed by the host input's draft actions. The store assignment
 * stays in the custom.tsx wiring layer; this component receives `onBind`.
 * @module @alexpeng/dsh-custom-plugin/client/features/input-bridge
 */

import * as React from 'react'
import { mergeDraftText } from '../ui/turn-tail-model.ts'

/** Minimal input-state face the input dock owner provides. */
export interface DraftInputLike {
  draft?: string
}

/** Minimal input-actions face the framework injects into input-region slots. */
export interface DraftActionsLike {
  setDraft(text: string): void
}

/** The composer insertion callback the wiring layer publishes. */
export type DraftInserter = (text: string, replace: boolean) => boolean

export interface InputBridgeViewProps {
  input: DraftInputLike
  inputActions: DraftActionsLike
  onBind: (insert: DraftInserter | null) => void
}

export function InputBridgeView(props: InputBridgeViewProps): null {
  const inputRef = React.useRef(props.input)
  inputRef.current = props.input
  const actionsRef = React.useRef(props.inputActions)
  actionsRef.current = props.inputActions
  const onBindRef = React.useRef(props.onBind)
  onBindRef.current = props.onBind
  React.useEffect(() => {
    onBindRef.current((text: string, replace: boolean): boolean => {
      const actions = actionsRef.current
      if (actions === undefined || typeof actions.setDraft !== 'function') return false
      try {
        const current = (inputRef.current?.draft ?? '') as string
        actions.setDraft(mergeDraftText(current, text, replace))
        return true
      } catch (error) {
        console.error('[custom-plugin] insertDraft', error)
        return false
      }
    })
    return () => { onBindRef.current(null) }
  }, [])
  return null
}
