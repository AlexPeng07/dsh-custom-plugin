/**
 * Session export settings tab view extracted from custom.tsx. Export start,
 * abort and unmount cleanup stay in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/export-tab
 */

import * as React from 'react'
import { Button, Spinner } from '../ui/primitives.tsx'
import { Icon } from '../ui/icons.tsx'
import { formatTokenCount } from './usage-model.ts'

export type ExportFormat = 'markdown' | 'json' | 'pdf'
export type ExportPhase = 'idle' | 'running' | 'done' | 'error'

export interface ExportResultView {
  fileName: string
  bytes: number
}

export interface ExportTabViewProps {
  sessionId: string | null
  format: ExportFormat
  phase: ExportPhase
  result: ExportResultView | null
  error: string
  onFormatChange: (format: ExportFormat) => void
  onStart: () => void
  onCancel: () => void
}

const FORMATS = [
  { value: 'markdown', label: 'Markdown', hint: '便于阅读与分享' },
  { value: 'json', label: 'JSON', hint: '可导入其他工具' },
  { value: 'pdf', label: 'HTML', hint: '内嵌图片，可打印为 PDF' },
] as const

export function ExportTabView(props: ExportTabViewProps): React.ReactElement {
  const { sessionId, format, phase, result, error } = props
  return React.createElement('div', { className: 'vx-col' },
    React.createElement('div', { className: 'vx-muted' }, '将当前会话导出为文件。Markdown 便于阅读分享；JSON 可导入其他工具；HTML 内嵌图片，用浏览器打开后可打印为 PDF。'),
    React.createElement('div', { className: 'vx-format-grid', role: 'radiogroup', 'aria-label': '导出格式' },
      FORMATS.map((item) => React.createElement('button', {
        key: item.value,
        type: 'button',
        role: 'radio',
        'aria-checked': format === item.value,
        className: 'vx-format-card' + (format === item.value ? ' on' : ''),
        onClick: () => props.onFormatChange(item.value),
      },
        React.createElement('span', { className: 'vx-format-title' }, item.label),
        React.createElement('span', { className: 'vx-format-hint' }, item.hint),
      )),
    ),
    React.createElement('div', { className: 'vx-row' },
      React.createElement(Button, {
        variant: 'primary',
        onClick: props.onStart,
        disabled: phase === 'running' || sessionId === null,
      }, phase === 'done' ? '再次导出' : '开始导出'),
      phase === 'running' ? React.createElement(Button, { variant: 'ghost', onClick: props.onCancel }, '取消') : null,
      React.createElement('span', { className: 'vx-flex1' }),
      sessionId === null ? React.createElement('span', { className: 'vx-muted' }, '当前没有打开的会话') : null,
    ),
    phase === 'running'
      ? React.createElement('div', { className: 'vx-export-progress', role: 'status' },
        React.createElement('div', { className: 'vx-row vx-muted' }, React.createElement(Spinner, { label: '导出中' }), ' 读取会话'),
        React.createElement('div', { className: 'vx-muted' }, '整理内容 → 生成文件'),
      )
      : null,
    phase === 'error'
      ? React.createElement('div', { className: 'vx-error', role: 'alert' }, error)
      : null,
    phase === 'done' && result !== null
      ? React.createElement('div', { className: 'vx-export-result' },
        React.createElement(Icon, { n: 'check', size: 14 }),
        React.createElement('div', { className: 'vx-export-result-copy' },
          React.createElement('div', { className: 'vx-prompt-title' }, result.fileName),
          React.createElement('div', { className: 'vx-muted' }, `${formatTokenCount(result.bytes)} 字节 · 已开始下载`),
        ),
      )
      : null,
  )
}
