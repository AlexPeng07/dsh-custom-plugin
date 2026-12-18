/**
 * Turn-tail chip row extracted from custom.tsx. The store subscription, the
 * anchor map and the copy/render side effects stay in the custom.tsx wiring
 * layer; this component renders the chips and reports clicks and anchor refs.
 * @module @alexpeng/dsh-custom-plugin/client/features/turn-tail-entry
 */

import * as React from 'react'
import type { TimelineItem } from '../../protocol.ts'
import { Icon } from '../ui/icons.tsx'
import { turnTailChips } from '../ui/turn-tail-model.ts'

export interface TurnTailEntryViewProps {
  seq: number | null
  item: TimelineItem | null
  formula: boolean
  mermaid: boolean
  onCopyLatex: (item: TimelineItem) => void
  onCopyMathml: (item: TimelineItem) => void
  onOpenMermaid: (item: TimelineItem) => void
  onAnchor: (seq: number, el: HTMLSpanElement) => void
  onAnchorGone: (seq: number, el: HTMLSpanElement) => void
}

export function TurnTailEntryView(props: TurnTailEntryViewProps): React.ReactElement {
  const seq = props.seq
  const item = props.item
  const btns: React.ReactElement[] = turnTailChips(item, props.formula, props.mermaid).map((chip) => React.createElement('button', {
    key: chip.key,
    className: 'vx-chip',
    title: chip.title,
    onClick: () => {
      if (item === null) return
      if (chip.action === 'copy-latex') props.onCopyLatex(item)
      else if (chip.action === 'copy-mathml') props.onCopyMathml(item)
      else props.onOpenMermaid(item)
    },
  }, React.createElement(Icon, { n: chip.icon, size: 11 }), ' ' + chip.label))
  let registered: HTMLSpanElement | null = null
  return React.createElement('span', {
    className: 'vx-anchor',
    'data-vx-seq': seq === null ? '' : String(seq),
    ref: (el: HTMLSpanElement | null): void => {
      if (el !== null && seq !== null) {
        registered = el
        props.onAnchor(seq, el)
      } else if (el === null && seq !== null) {
        if (registered !== null) props.onAnchorGone(seq, registered)
        registered = null
      }
    },
  }, btns.length > 0 ? React.createElement('span', { className: 'vx-turn-actions' }, btns) : null)
}
