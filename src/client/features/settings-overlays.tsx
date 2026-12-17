/**
 * Global decision surfaces rendered inside the settings overlay while it is
 * mounted. The modal components stay wired in custom.tsx (they subscribe to the
 * store); this view only owns the stacking order.
 * @module @alexpeng/dsh-custom-plugin/client/features/settings-overlays
 */

import * as React from 'react'

export interface SettingsOverlaysViewProps {
  ask: React.ReactNode
  confirm: React.ReactNode
  template: React.ReactNode
  mermaid: React.ReactNode
  batch: React.ReactNode
  command: React.ReactNode
  toasts: React.ReactNode
}

export function SettingsOverlaysView(props: SettingsOverlaysViewProps): React.ReactElement {
  return React.createElement(React.Fragment, null,
    props.ask,
    props.confirm,
    props.template,
    props.mermaid,
    props.batch,
    props.command,
    props.toasts,
  )
}
