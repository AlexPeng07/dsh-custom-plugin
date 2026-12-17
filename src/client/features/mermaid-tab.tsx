/**
 * Mermaid settings tab view extracted from custom.tsx. Engine preload and its
 * 300 ms probe timer stay in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/mermaid-tab
 */

import * as React from 'react'
import { Icon } from '../ui/icons.tsx'
import { Toggle } from './toggle.tsx'

export type MermaidEngineViewStatus = 'idle' | 'loading' | 'ready' | 'failed'

export interface MermaidTabViewProps {
  enabled: boolean
  engine: MermaidEngineViewStatus
  onToggle: (value: boolean) => void
  onSave: () => void
  onLoad: () => void
}

export function MermaidTabView(props: MermaidTabViewProps): React.ReactElement {
  const { engine } = props
  return React.createElement('div', { className: 'vx-col' },
    React.createElement('div', { className: 'vx-muted vx-pad-sm' }, '助手回复与用户消息中的 Mermaid 代码块会自动就地渲染为图表（支持思维导图、流程图等），可随时切回代码视图；渲染引擎优先取本地依赖，失败时回退 CDN，也可一键跳转 mermaid.live 在线编辑。'),
    React.createElement(Toggle, { label: '自动渲染 Mermaid 图表', checked: props.enabled, onChange: props.onToggle, onSave: props.onSave }),
    React.createElement('div', { className: 'vx-row' },
      React.createElement('button', { className: 'vx-btn', onClick: props.onLoad },
        React.createElement(Icon, { n: 'gitBranch', size: 12 }),
        engine === 'ready' ? ' 引擎已就绪' : (engine === 'loading' ? ' 加载中…' : ' 预加载渲染引擎')),
      React.createElement('span', { className: 'vx-muted' }, engine === 'failed' ? '加载失败（本地依赖缺失且网络不可达）' : ''),
    ),
  )
}
