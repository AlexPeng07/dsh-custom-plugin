/**
 * Backup export/import controls extracted from custom.tsx. File validation,
 * host requests and post-import reload stay in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/backup-controls
 */

import * as React from 'react'
import type { BackupImportMode, BackupImportPreview } from '../../protocol.ts'
import { Dialog } from '../ui/overlays.tsx'
import { Button, Segmented } from '../ui/primitives.tsx'

export interface BackupControlsViewProps {
  open: boolean
  preview: BackupImportPreview | null
  fileName?: string
  mode: BackupImportMode
  importing: boolean
  onModeChange: (mode: BackupImportMode) => void
  onExport: () => void
  onPickFile: (file: File) => void
  onConfirmImport: () => void
  onCancelPreview: () => void
  onClosePreview: () => void
}

export function BackupControlsView(props: BackupControlsViewProps): React.ReactElement {
  const { mode, importing, preview: p } = props
  return React.createElement('div', { className: 'vx-col' },
    React.createElement('div', { className: 'vx-muted' }, '备份包含外观、文件夹、提示词、星标、用量和预算；不会包含账号凭据。'),
    React.createElement('div', { className: 'vx-row wrap' },
      React.createElement(Button, { variant: 'secondary', size: 'sm', onClick: props.onExport }, '导出 JSON 备份'),
      React.createElement('label', { className: 'vx-button vx-button-secondary vx-button-sm' }, '选择备份文件',
        React.createElement('input', {
          type: 'file',
          accept: 'application/json,.json',
          style: { display: 'none' },
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            const file = event.currentTarget.files?.[0]
            if (file !== undefined) props.onPickFile(file)
            event.currentTarget.value = ''
          },
        }),
      ),
    ),
    React.createElement(Dialog, {
      open: props.open,
      onClose: props.onClosePreview,
      title: '导入备份',
      description: props.fileName,
      size: 'md',
      dismissible: !importing,
      footer: React.createElement(React.Fragment, null,
        React.createElement(Button, { variant: 'ghost', onClick: props.onCancelPreview, disabled: importing }, '取消'),
        React.createElement(Button, { variant: 'primary', onClick: props.onConfirmImport, disabled: importing }, importing ? '导入中…' : (mode === 'replace' ? '覆盖导入' : '合并导入')),
      ),
    },
      p === null ? null : React.createElement(React.Fragment, null,
        React.createElement('div', { className: 'vx-count-grid' },
          [['文件夹', p.folders], ['提示词', p.prompts], ['星标会话', p.starredSessions], ['用量天数', p.usageDays]].map(([label, value]) => React.createElement('div', { key: String(label), className: 'vx-count-cell' },
            React.createElement('div', { className: 'vx-count-value' }, String(value)),
            React.createElement('div', { className: 'vx-count-label' }, String(label)),
          )),
        ),
        React.createElement('div', { className: 'vx-muted' }, `冲突：文件夹 ${p.conflicts.folders}、提示词 ${p.conflicts.prompts}、用量 ${p.conflicts.usageDays}。合并会按 ID 更新；覆盖会移除现有非敏感状态。`),
        React.createElement(Segmented, {
          value: mode,
          options: [{ value: 'merge', label: '合并导入' }, { value: 'replace', label: '覆盖导入' }],
          onChange: (value) => props.onModeChange(value as BackupImportMode),
          ariaLabel: '导入方式',
        }),
        React.createElement('div', { className: 'vx-muted' }, '导入前会自动生成一份恢复副本；账号登录不受影响。'),
      ),
    ),
  )
}
