/**
 * Mermaid preview dialog extracted from custom.tsx.
 * @module @alexpeng/dsh-custom-plugin/client/features/mermaid-modal
 */

import * as React from 'react'
import { Dialog } from '../ui/overlays.tsx'
import { Button, Spinner } from '../ui/primitives.tsx'

export interface MermaidModalState {
  title: string
  codes: string[]
  index: number
}

export interface MermaidRenderResult {
  ok: true
  svg: string
}

export interface MermaidRenderError {
  ok: false
  error: string
}

export interface MermaidModalProps {
  modal: MermaidModalState | null
  dark: boolean
  ensureMermaid: () => Promise<boolean>
  renderMermaid: (code: string, dark: boolean) => Promise<MermaidRenderResult | MermaidRenderError>
  mermaidLiveUrl: (code: string) => Promise<string>
  onClose: () => void
  onIndexChange: (next: MermaidModalState) => void
}

export function MermaidModal(props: MermaidModalProps): React.ReactElement | null {
  const mm = props.modal
  const [svg, setSvg] = React.useState<string | null>(null)
  const [err, setErr] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [liveUrl, setLiveUrl] = React.useState('#')
  React.useEffect(() => {
    if (mm === null) return
    let alive = true
    setSvg(null)
    setErr(null)
    setLoading(true)
    void (async () => {
      const url = await props.mermaidLiveUrl(mm.codes[mm.index])
      if (!alive) return
      setLiveUrl(url)
      const ready = await props.ensureMermaid()
      if (!alive) return
      if (!ready) { setErr('Mermaid 引擎加载失败（网络不可达？）。可点击下方按钮在 mermaid.live 打开'); setLoading(false); return }
      const r = await props.renderMermaid(mm.codes[mm.index], props.dark)
      if (!alive) return
      if (r.ok === true) setSvg(r.svg)
      else setErr(r.error)
      setLoading(false)
    })()
    return () => { alive = false }
  }, [mm])
  return React.createElement(Dialog, {
    open: mm !== null,
    onClose: props.onClose,
    title: mm === null ? 'Mermaid 图表' : `${mm.title} (${mm.index + 1}/${mm.codes.length})`,
    size: 'lg',
    footer: mm === null ? undefined : React.createElement('div', { className: 'vx-row' },
      mm.codes.length > 1 ? React.createElement(Button, { variant: 'ghost', size: 'sm', onClick: () => props.onIndexChange({ ...mm, index: (mm.index + mm.codes.length - 1) % mm.codes.length }) }, '上一个') : null,
      mm.codes.length > 1 ? React.createElement(Button, { variant: 'ghost', size: 'sm', onClick: () => props.onIndexChange({ ...mm, index: (mm.index + 1) % mm.codes.length }) }, '下一个') : null,
      React.createElement('a', { className: 'vx-button vx-button-secondary vx-button-sm vx-link', href: liveUrl, target: '_blank', rel: 'noopener noreferrer' }, '在 mermaid.live 打开'),
    ),
  },
    mm === null ? null : React.createElement(React.Fragment, null,
      loading ? React.createElement('div', { className: 'vx-row vx-muted' }, React.createElement(Spinner, { label: '渲染中' }), ' 渲染中…') : null,
      err !== null ? React.createElement('div', { className: 'vx-error', role: 'alert' }, err) : null,
      svg !== null ? React.createElement('div', { className: 'vx-svgbox', dangerouslySetInnerHTML: { __html: svg } }) : null,
    ),
  )
}
