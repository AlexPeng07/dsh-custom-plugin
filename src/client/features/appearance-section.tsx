/**
 * Appearance settings section extracted from custom.tsx. The store subscription
 * and save bindings remain in the wiring layer; this view is explicit props in.
 * @module @alexpeng/dsh-custom-plugin/client/features/appearance-section
 */

import * as React from 'react'
import { AppearanceControls, type AppearanceControlsProps } from '../ui/appearance-controls.tsx'

export type AppearanceSectionViewProps = AppearanceControlsProps

export function AppearanceSectionView(props: AppearanceSectionViewProps): React.ReactElement {
  return React.createElement(AppearanceControls, props)
}
