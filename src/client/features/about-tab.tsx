/**
 * About settings tab view extracted from custom.tsx. Debug-info fetch and
 * clipboard/toast calls stay in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/about-tab
 */

import * as React from 'react'
import { Button, IconButton, Spinner } from '../ui/primitives.tsx'
import { Icon } from '../ui/icons.tsx'

export interface AboutTabViewProps {
  info: Record<string, unknown> | null
  onRefresh: () => void
  onCopy: (value: string) => void
}

export function AboutTabView(props: AboutTabViewProps): React.ReactElement {
  const info = props.info
  const rows: Array<[string, string]> = []
  if (info?.ok === true) {
    rows.push(['状态文件', String(info.statePath ?? '')])
    rows.push(['Mermaid 引擎', `${String(info.mermaidBytes ?? 0)} 字节`])
    rows.push(['客户端诊断', Array.isArray(info.diagReports) ? `${info.diagReports.length} 条` : '0 条'])
  }
  return React.createElement('div', { className: 'vx-col' },
    React.createElement('div', { className: 'vx-muted' }, 'Custom 便利套件：外观与天气特效、项目文件夹、提示词、会话导出、Mermaid、额度与备份。'),
    info === null
      ? React.createElement('div', { className: 'vx-row vx-muted' }, React.createElement(Spinner, { label: '读取信息' }), ' 读取信息…')
      : (info.ok !== true
        ? React.createElement('div', { className: 'vx-error', role: 'alert' }, '调试信息不可用')
        : React.createElement('div', { className: 'vx-col' },
          rows.map(([label, value]) => React.createElement('div', { className: 'vx-row', key: label },
            React.createElement('span', { className: 'vx-param-label' }, label),
            React.createElement('span', { className: 'vx-flex1' }),
            React.createElement('span', { className: 'vx-muted vx-ellipsis', title: value }, value),
            React.createElement(IconButton, {
              label: '复制' + label,
              size: 'sm',
              icon: React.createElement(Icon, { n: 'copy', size: 11 }),
              onClick: () => props.onCopy(value),
            }),
          )),
        )),
    React.createElement('div', { className: 'vx-row' },
      React.createElement(Button, { variant: 'ghost', size: 'sm', onClick: props.onRefresh }, '刷新信息'),
    ),
  )
}
