/**
 * Input dock bridge wiring extracted from the client entry: forwards the
 * host's input actions to the existing InputBridgeView and records the draft
 * inserter in the store.
 * @module @alexpeng/dsh-custom-plugin/client/features/input-bridge-wiring
 */

import * as React from 'react'
import { InputBridgeView } from './input-bridge.tsx'
import type { InputBridgeProps, ViewedSessionHook } from './slot-props.ts'
import type { PluginStore } from './runtime.ts'

export interface InputBridgeWiringDeps {
  readonly store: PluginStore
  readonly useViewedSession: ViewedSessionHook
}

export interface InputBridgeWiring {
  InputBridge(props: InputBridgeProps): React.ReactElement | null
}

export function createInputBridgeWiring(deps: InputBridgeWiringDeps): InputBridgeWiring {
  const { setS } = deps.store
  const useViewedSession = deps.useViewedSession
  function InputBridge(props: InputBridgeProps): React.ReactElement | null {
    useViewedSession(props)
    return React.createElement(InputBridgeView, {
      input: props.input,
      inputActions: props.inputActions,
      onBind: (insert) => { setS({ insertDraft: insert }) },
    })
  }
  return { InputBridge }
}
