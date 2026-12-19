/**
 * Backup controls wiring extracted from the client entry: export download,
 * dry-run import preview and confirmed merge/replace with reload.
 * @module @alexpeng/dsh-custom-plugin/client/features/backup-wiring
 */

import * as React from 'react'
import type { BackupImportMode, BackupImportPreview } from '../../protocol.ts'
import { apiBackupExport, apiBackupImport } from '../api.ts'
import { dayKey } from '../../shared/usage.ts'
import { downloadText } from '../ui/download.ts'
import { BackupControlsView } from './backup-controls.tsx'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface BackupWiringDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
  readonly loadCfg: () => Promise<void>
}

export interface BackupWiring {
  BackupControls(): React.ReactElement
}

export function createBackupWiring(deps: BackupWiringDeps): BackupWiring {
  const { toast } = deps.actions
  const loadCfg = deps.loadCfg

  function BackupControls(): React.ReactElement {
    const [mode, setMode] = React.useState<BackupImportMode>('merge')
    const [preview, setPreview] = React.useState<{ document: unknown; preview: BackupImportPreview; fileName: string } | null>(null)
    const [importing, setImporting] = React.useState(false)
    const exportBackup = async (): Promise<void> => {
      try {
        const result = await apiBackupExport()
        if (!result.ok) { toast(result.error ?? '备份导出失败', 'error'); return }
        downloadText(JSON.stringify(result.data, null, 2), `custom-backup-${dayKey()}.json`, 'application/json')
        toast('已导出无密钥备份', 'info')
      } catch (error) { toast(String((error as Error)?.message ?? error), 'error') }
    }
    const importFile = async (file: File): Promise<void> => {
      if (file.size > 5 * 1024 * 1024) { toast('备份文件不能超过 5 MB', 'error'); return }
      let documentValue: unknown
      try { documentValue = JSON.parse(await file.text()) as unknown } catch { toast('备份文件不是有效 JSON', 'error'); return }
      try {
        const dry = await apiBackupImport(documentValue, 'merge', true)
        if (!dry.ok) { toast(dry.error ?? '备份校验失败', 'error'); return }
        setMode('merge')
        setPreview({ document: documentValue, preview: dry.preview, fileName: file.name })
      } catch (error) { toast(String((error as Error)?.message ?? error), 'error') }
    }
    const confirmImport = async (): Promise<void> => {
      if (preview === null) return
      setImporting(true)
      try {
        const result = await apiBackupImport(preview.document, mode, false)
        if (!result.ok) { toast(result.error ?? '备份导入失败', 'error'); return }
        await loadCfg()
        setPreview(null)
        toast('备份导入完成；原状态已生成恢复副本', 'info')
      } catch (error) {
        toast(String((error as Error)?.message ?? error), 'error')
      } finally {
        setImporting(false)
      }
    }
    return React.createElement(BackupControlsView, {
      open: preview !== null,
      preview: preview?.preview ?? null,
      fileName: preview?.fileName,
      mode,
      importing,
      onModeChange: setMode,
      onExport: () => { void exportBackup() },
      onPickFile: (file: File) => { void importFile(file) },
      onConfirmImport: () => { void confirmImport() },
      onCancelPreview: () => setPreview(null),
      onClosePreview: () => { if (!importing) setPreview(null) },
    })
  }

  return { BackupControls }
}
