/**
 * Session export wiring extracted from the client entry: the export runner and
 * the settings export tab. Behaviour, abort handling and flash copy unchanged.
 * @module @alexpeng/dsh-custom-plugin/client/features/export-wiring
 */

import * as React from 'react'
import { apiExportRun } from '../api.ts'
import { downloadText } from '../ui/download.ts'
import { summarizeExportResult } from '../ui/flow-model.ts'
import { ExportTabView, type ExportFormat } from './export-tab.tsx'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface ExportWiringDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
}

export interface ExportWiring {
  runExport(format: string, signal?: AbortSignal): Promise<{ ok: boolean; fileName?: string; bytes?: number }>
  ExportTab(): React.ReactElement
}

export function createExportWiring(deps: ExportWiringDeps): ExportWiring {
  const { S, setS, useSSelector } = deps.store
  const { toast } = deps.actions

  function runExport(format: string, signal?: AbortSignal): Promise<{ ok: boolean; fileName?: string; bytes?: number }> {
    if (S.sessionId === null) { toast('当前没有打开的会话', 'error'); return Promise.resolve({ ok: false }) }
    setS({ exporting: true })
    return apiExportRun(S.sessionId, format, signal).then((result) => {
      const summary = summarizeExportResult(result, (content) => typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(content).length
        : content.length)
      if (result.ok !== true || !summary.ok) {
        if (signal?.aborted !== true) toast(summary.error ?? '导出失败', 'error')
        return { ok: false }
      }
      try {
        downloadText(result.content, result.fileName, result.mime)
        toast('已导出 ' + result.fileName, 'info')
        return { ok: true, fileName: result.fileName, bytes: summary.bytes ?? 0 }
      } catch (error) {
        toast('导出失败: ' + String((error as Error)?.message ?? error), 'error')
        return { ok: false }
      }
    }).catch((error) => {
      if (signal?.aborted !== true) toast('导出失败: ' + String((error as Error)?.message ?? error), 'error')
      return { ok: false }
    }).finally(() => setS({ exporting: false }))
  }

  function ExportTab(): React.ReactElement {
    const sessionId = useSSelector((state) => state.sessionId)
    const [format, setFormat] = React.useState<ExportFormat>('markdown')
    const [phase, setPhase] = React.useState<'idle' | 'running' | 'done' | 'error'>('idle')
    const [result, setResult] = React.useState<{ fileName: string; bytes: number } | null>(null)
    const [error, setError] = React.useState('')
    const controllerRef = React.useRef<AbortController | null>(null)
    React.useEffect(() => () => { controllerRef.current?.abort() }, [])
    const start = async (): Promise<void> => {
      if (sessionId === null) { setPhase('error'); setError('当前没有打开的会话'); return }
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller
      setPhase('running')
      setError('')
      setResult(null)
      const outcome = await runExport(format, controller.signal)
      if (controller.signal.aborted) { setPhase('idle'); return }
      if (outcome.ok && outcome.fileName !== undefined) {
        setResult({ fileName: outcome.fileName, bytes: outcome.bytes ?? 0 })
        setPhase('done')
      } else {
        setPhase('error')
        setError('导出失败，请重试')
      }
    }
    const cancel = (): void => {
      controllerRef.current?.abort()
      controllerRef.current = null
      setPhase('idle')
    }
    return React.createElement(ExportTabView, {
      sessionId,
      format,
      phase,
      result,
      error,
      onFormatChange: setFormat,
      onStart: () => { void start() },
      onCancel: cancel,
    })
  }

  return { runExport, ExportTab }
}
