/**
 * Pure helpers for the turn-tail chips and composer draft bridge extracted
 * from custom.tsx: LaTeX / MathML / Mermaid block extraction, chip selection
 * and draft concatenation. DOM-free so the parsing rules stay unit-testable.
 * @module @alexpeng/dsh-custom-plugin/client/ui/turn-tail-model
 */

import type { TimelineItem } from '../../protocol.ts'

/** Extract `\[…\]`, `\(…\)`, `$$…$$` and inline `$…$` formulas from a turn. */
export function extractLatex(text: string): string[] {
  const out: string[] = []
  let i = 0
  const n = text.length
  while (i < n) {
    const a = text.indexOf('\\[', i)
    const b = text.indexOf('\\(', i)
    const c = text.indexOf('$$', i)
    let start = -1
    let endTok = ''
    if (a >= 0 && (b < 0 || a < b) && (c < 0 || a < c)) { start = a; endTok = '\\]' }
    else if (b >= 0 && (c < 0 || b < c)) { start = b; endTok = '\\)' }
    else if (c >= 0) { start = c; endTok = '$$' }
    if (start < 0) break
    const end = text.indexOf(endTok, start + 2)
    if (end < 0) { i = start + 2; continue }
    out.push(text.slice(start + 2, end).trim())
    i = end + endTok.length
  }
  const re2 = /\$([^$\n]{1,600}?)\$/g
  let m: RegExpExecArray | null
  while ((m = re2.exec(text)) !== null) out.push(m[1].trim())
  return out
}

/** Extract every `<math>…</math>` block from a turn. */
export function extractMathml(text: string): string[] {
  const out: string[] = []
  const lower = text.toLowerCase()
  let i = 0
  while (true) {
    const s = lower.indexOf('<math', i)
    if (s < 0) break
    const e = lower.indexOf('</math>', s)
    if (e < 0) break
    out.push(text.slice(s, e + 7))
    i = e + 7
  }
  return out
}

/** Extract fenced ` ```mermaid ` blocks from a turn. */
export function extractMermaid(text: string): string[] {
  const out: string[] = []
  const re = /```mermaid\s*\n([\s\S]*?)```/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.push(m[1].trim())
  return out
}

export type TurnTailChipKey = 'lx' | 'mm' | 'md'
export type TurnTailChipAction = 'copy-latex' | 'copy-mathml' | 'open-mermaid'

export interface TurnTailChip {
  readonly key: TurnTailChipKey
  readonly title: string
  readonly label: string
  readonly icon: 'copy' | 'gitBranch'
  readonly action: TurnTailChipAction
}

/** Chip descriptors for one turn, in the rendered order. */
export function turnTailChips(item: TimelineItem | null, formula: boolean, mermaid: boolean): TurnTailChip[] {
  const chips: TurnTailChip[] = []
  if (item !== null && formula) {
    if (item.hasLatex === true) chips.push({ key: 'lx', title: '复制 LaTeX 公式', label: 'LaTeX', icon: 'copy', action: 'copy-latex' })
    if (item.hasMathml === true) chips.push({ key: 'mm', title: '复制 MathML（可粘贴到 Word）', label: 'MathML', icon: 'copy', action: 'copy-mathml' })
  }
  if (item !== null && mermaid && item.hasMermaid === true) {
    chips.push({ key: 'md', title: '渲染 Mermaid 图表', label: 'Mermaid', icon: 'gitBranch', action: 'open-mermaid' })
  }
  return chips
}

/** Compose the next composer draft: append after a blank line or replace it. */
export function mergeDraftText(current: string, text: string, replace: boolean): string {
  if (replace) return text
  return current !== '' ? current + '\n\n' + text : text
}
