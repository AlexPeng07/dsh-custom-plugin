/**
 * Turn-tail chip wiring extracted from the client entry: store subscription,
 * LaTeX/MathML copy handlers and anchor registration for each rendered turn.
 * @module @alexpeng/dsh-custom-plugin/client/features/turn-tail-wiring
 */

import * as React from 'react'
import type { TimelineItem } from '../../protocol.ts'
import { findTurnTailItem, turnNumberOf } from '../timeline-diff.ts'
import { copyText } from '../ui/clipboard.ts'
import { extractLatex, extractMathml } from '../ui/turn-tail-model.ts'
import { TurnTailEntryView } from './turn-tail-entry.tsx'
import type { TurnTailProps } from './slot-props.ts'
import type { MermaidController } from './mermaid-controller.ts'
import type { TimelineController } from './timeline-controller.ts'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface TurnTailWiringDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
  readonly timeline: TimelineController
  readonly mermaid: MermaidController
}

export interface TurnTailWiring {
  TurnTailEntry(props: TurnTailProps): React.ReactElement
}

export function createTurnTailWiring(deps: TurnTailWiringDeps): TurnTailWiring {
  const { S, shallowEqual, useSSelector } = deps.store
  const { toast } = deps.actions
  const timeline = deps.timeline
  const mermaid = deps.mermaid
  const openMermaidOf = mermaid.openMermaidOf

  async function copyLatexOf(item: TimelineItem): Promise<void> {
    const codes = extractLatex(item.text)
    if (codes.length === 0) { toast('未找到 LaTeX 公式', 'error'); return }
    const ok = await copyText(codes.join('\n\n'))
    toast(ok ? `已复制 ${codes.length} 个 LaTeX 公式` : '复制失败', ok ? 'info' : 'error')
  }
  async function copyMathmlOf(item: TimelineItem): Promise<void> {
    const codes = extractMathml(item.text)
    if (codes.length === 0) { toast('未找到 MathML', 'error'); return }
    const ok = await copyText(codes.join('\n\n'))
    toast(ok ? `已复制 ${codes.length} 个 MathML（可粘贴到 Word）` : '复制失败', ok ? 'info' : 'error')
  }

  function TurnTailEntry(props: TurnTailProps): React.ReactElement {
    timeline.useViewedSession(props)
    const seq = typeof props.seq === 'number' ? props.seq : null
    const turn = props.turn
    const turnNumber = turnNumberOf(turn)
    const { item, formula, mermaid } = useSSelector((state) => ({
      item: (seq !== null || turnNumber !== null) && state.turns !== null && state.turns.sessionId === state.sessionId
        ? findTurnTailItem(state.turnsBySeq, state.turnsByTurn, seq, turnNumber)
        : null,
      formula: state.cfg.formula === true,
      mermaid: state.cfg.mermaid === true,
    }), shallowEqual)
    return React.createElement(TurnTailEntryView, {
      seq,
      item,
      formula,
      mermaid,
      onCopyLatex: (value) => { void copyLatexOf(value) },
      onCopyMathml: (value) => { void copyMathmlOf(value) },
      onOpenMermaid: openMermaidOf,
      onAnchor: (s, el) => { S.anchors.set(s, { el, turn: turn ?? null }) },
      // A session switch can unmount an old row after a new row with the same
      // sequence has mounted. Delete only the element this row registered,
      // never the replacement anchor.
      onAnchorGone: (s, el) => { if (S.anchors.get(s)?.el === el) S.anchors.delete(s) },
    })
  }

  return { TurnTailEntry }
}
