/**
 * Batch archive dialog extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/batch-modal
 */

import * as React from 'react'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import { archiveBatch } from '../../shared/productivity.ts'
import { Dialog } from '../ui/overlays.tsx'
import { Badge, Button } from '../ui/primitives.tsx'
import { Icon } from '../ui/icons.tsx'
import { useSessionsSafe, type SessionListLike } from './session-hooks.ts'

export interface BatchModalProps {
  open: boolean
  useSessions: SnapshotSelectorHook<SessionListLike>
  getArchiveSession: () => ((id: string) => Promise<void>) | undefined
  onClose: () => void
  onAskConfirm: (message: string, cb: (ok: boolean) => void) => void
  onToast: (text: string, kind?: string, action?: { label: string; run: () => void } | null) => void
}

export function BatchModal(props: BatchModalProps): React.ReactElement | null {
  const batchModal = props.open
  const [sel, setSel] = React.useState<Record<string, boolean>>({})
  const [q, setQ] = React.useState('')
  const sessions = useSessionsSafe(props)
  const ids = sessions !== null ? (sessions.ids ?? []) : []
  const byId = sessions !== null ? (sessions.byId as unknown as Record<string, { displayTitle?: string; title?: string; running?: boolean }>) : {}
  const filtered = ids.filter((id) => {
    const sum = byId[id]
    if (sum === undefined) return false
    if (q !== '') {
      const t = String(sum.displayTitle || sum.title || id).toLowerCase()
      if (!t.includes(q.toLowerCase())) return false
    }
    return true
  })
  const selCount = Object.keys(sel).length
  const batchArchive = async (targetIds: string[]): Promise<void> => {
    const archiveSession = props.getArchiveSession()
    if (archiveSession === undefined) { props.onToast('归档服务不可用', 'error'); return }
    const running = new Set(Object.keys(byId).filter((id) => byId[id]?.running === true))
    const { succeeded, failed, results } = await archiveBatch(targetIds, running, archiveSession)
    props.onClose()
    if (failed === 0) props.onToast(`已归档 ${succeeded} 个会话`, 'info')
    else {
      const details = results.filter((item) => !item.ok).slice(0, 3).map((item) => `${item.id}: ${item.error ?? '失败'}`).join('；')
      props.onToast(`归档完成：成功 ${succeeded}，失败 ${failed}${details === '' ? '' : `；${details}`}`, 'error')
    }
  }
  return React.createElement(Dialog, {
    open: batchModal,
    onClose: props.onClose,
    title: '批量归档会话',
    description: '运行中的会话不可选；DSH 当前未公开恢复接口，本插件不提供恢复入口。',
    size: 'lg',
    footer: React.createElement(React.Fragment, null,
      React.createElement(Button, { variant: 'ghost', onClick: props.onClose }, '取消'),
      React.createElement(Button, {
        variant: 'danger',
        disabled: selCount === 0,
        onClick: () => props.onAskConfirm(`确认归档选中的 ${selCount} 个会话？`, (ok) => { if (ok) void batchArchive(Object.keys(sel)) }),
      }, `归档选中 (${selCount})`),
    ),
  },
    React.createElement('div', { className: 'vx-toolbar' },
      React.createElement(Icon, { n: 'search', size: 13 }),
      React.createElement('input', { className: 'vx-input', placeholder: '搜索会话…', value: q, 'data-autofocus': true, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQ(event.currentTarget.value) }),
      React.createElement(Button, {
        variant: 'ghost',
        size: 'sm',
        onClick: () => { const all: Record<string, boolean> = {}; for (const id of filtered) if (byId[id]?.running !== true) all[id] = true; setSel(all) },
      }, '全选可归档'),
      React.createElement(Button, { variant: 'ghost', size: 'sm', onClick: () => setSel({}) }, '清空'),
    ),
    React.createElement('div', { className: 'vx-list' },
      filtered.map((id) => {
        const sum = byId[id]
        const running = sum?.running === true
        return React.createElement('label', { key: id, className: 'vx-check-row' },
          React.createElement('input', { type: 'checkbox', disabled: running, checked: sel[id] === true, onChange: (event: React.ChangeEvent<HTMLInputElement>) => { const next = { ...sel }; if (event.target.checked) next[id] = true; else delete next[id]; setSel(next) } }),
          React.createElement('span', { className: 'vx-check-title' }, sum !== undefined ? (sum.displayTitle || sum.title || id) : id),
          running ? React.createElement(Badge, { tone: 'neutral' }, '运行中，不可归档') : null,
        )
      }),
    ),
  )
}
