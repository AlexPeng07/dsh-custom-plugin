/**
 * Checkbox row shared by the settings tabs; the wiring layer owns persistence.
 * @module @alexpeng/dsh-custom-plugin/client/features/toggle
 */

import * as React from 'react'

export interface ToggleProps {
  label: string
  checked: boolean
  onChange: (value: boolean) => void
  onSave?: () => void
  hint?: string
}

export function Toggle(props: ToggleProps): React.ReactElement {
  return React.createElement('label', { className: 'vx-toggle-row' },
    React.createElement('span', null, props.label),
    React.createElement('input', {
      type: 'checkbox',
      checked: props.checked === true,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        props.onChange(e.target.checked)
        props.onSave?.()
      },
    }),
    props.hint !== undefined ? React.createElement('span', { className: 'vx-muted' }, props.hint) : null,
  )
}
