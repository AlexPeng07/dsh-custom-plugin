/**
 * Efficiency-tools settings tab view extracted from custom.tsx. Config writes
 * and modal opens stay in the wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/tools-tab
 */

import * as React from 'react'
import { Icon } from '../ui/icons.tsx'
import { Toggle } from './toggle.tsx'

export interface ToolsTabViewProps {
  antiScroll: boolean
  formula: boolean
  onToggle: (key: 'antiScroll' | 'formula', value: boolean) => void
  onSave: () => void
  onOpenCommand: () => void
  onOpenBatch: () => void
}

export function ToolsTabView(props: ToolsTabViewProps): React.ReactElement {
  return React.createElement('div', { className: 'vx-col' },
    React.createElement('div', { className: 'vx-section-title' }, '效率工具'),
    React.createElement(Toggle, { label: '防自动跳转', checked: props.antiScroll, onChange: (v) => props.onToggle('antiScroll', v), onSave: props.onSave, hint: '拦截发送后强制滚动到底部' }),
    React.createElement(Toggle, { label: '公式复制', checked: props.formula, onChange: (v) => props.onToggle('formula', v), onSave: props.onSave, hint: '消息下方显示 LaTeX/MathML 复制按钮' }),
    React.createElement('div', { className: 'vx-row vx-pad-sm' },
      React.createElement('button', { className: 'vx-btn', onClick: props.onOpenCommand }, React.createElement(Icon, { n: 'search', size: 13 }), ' 打开快捷面板（Ctrl/⌘ K）'),
      React.createElement('button', { className: 'vx-btn vx-btn-danger', onClick: props.onOpenBatch },
        React.createElement(Icon, { n: 'trash', size: 13 }), ' 批量归档会话'),
    ),
  )
}
