/**
 * Settings-page shell extracted from custom.tsx.
 *
 * Presentational only: the active section, material flags and already-wired
 * section nodes come in as props; store subscriptions, document theme/glass
 * effects and host-overlay stacking stay in the custom.tsx wiring layer.
 * @module @alexpeng/dsh-custom-plugin/client/features/settings-page
 */

import * as React from 'react'
import { ROOT_CLASS } from '../shared/root-classes.ts'
import { Icon } from '../ui/icons.tsx'
import { Card } from '../ui/primitives.tsx'

/** Settings sections, in navigation order. */
export const SETTINGS_SECTIONS: Array<[string, string, string]> = [
  ['appearance', 'sliders', '外观'],
  ['folders', 'folder', '项目文件夹'],
  ['prompts', 'zap', '提示词'],
  ['search', 'search', '搜索'],
  ['export', 'download', '导出'],
  ['extensions', 'wrench', '扩展'],
  ['usage', 'wallet', '用量与额度'],
  ['data', 'info', '数据与关于'],
]

export interface SettingsSectionNodes {
  appearance: React.ReactNode
  folders: React.ReactNode
  prompts: React.ReactNode
  search: React.ReactNode
  export: React.ReactNode
  mermaid: React.ReactNode
  tools: React.ReactNode
  usage: React.ReactNode
  backup: React.ReactNode
  about: React.ReactNode
}

export interface SettingsPageViewProps {
  section: string
  glassOn: boolean
  liquid: boolean
  bgLive: boolean
  pageRef: React.RefObject<HTMLDivElement | null>
  onSelect: (section: string) => void
  sections: SettingsSectionNodes
}

function sectionCard(cardProps: React.ComponentProps<typeof Card>, child: React.ReactNode): React.ReactElement {
  return React.createElement(Card, cardProps, child)
}

/** The settings-page hub: left navigation plus the active section's cards. */
export function SettingsPageView(props: SettingsPageViewProps): React.ReactElement {
  const { section, sections } = props
  const content = (): React.ReactElement => {
    if (section === 'folders') {
      return sectionCard({
        title: '项目文件夹',
        description: '跨工作区共享的会话与工作区收藏夹，支持多级嵌套与拖拽排序。',
      }, sections.folders)
    }
    if (section === 'prompts') {
      return sectionCard({
        title: '提示词',
        description: '收藏、标签与变量模板；插入到当前输入框。',
      }, sections.prompts)
    }
    if (section === 'search') {
      return sectionCard({
        title: '会话搜索',
        description: '搜索当前会话的消息与工具记录。',
      }, sections.search)
    }
    if (section === 'export') {
      return sectionCard({
        title: '导出与备份',
        description: '把当前会话导出为 JSON、Markdown 或 HTML；备份非敏感状态。',
      }, sections.export)
    }
    if (section === 'extensions') {
      return React.createElement(React.Fragment, null,
        sectionCard({ title: 'Mermaid', description: '助手回复中的图表代码块自动就地渲染。' }, sections.mermaid),
        sectionCard({ title: '效率工具', description: '防自动跳转、公式复制与批量归档。' }, sections.tools),
      )
    }
    if (section === 'usage') {
      return sectionCard({
        title: '用量与额度',
        description: '本机会话记录统计；费用为按官方价目表折算的估算值。',
      }, sections.usage)
    }
    if (section === 'data') {
      return React.createElement(React.Fragment, null,
        sectionCard({ title: '备份', description: '导出或导入不含账号凭据的本地状态。' }, sections.backup),
        sectionCard({ title: '关于', description: '版本、状态文件与诊断信息。' }, sections.about),
      )
    }
    return sectionCard({
      title: '外观',
      description: '主题背景、天气特效、背景动效与玻璃质感，选择后即时生效。',
    }, sections.appearance)
  }
  return React.createElement('div', {
    ref: props.pageRef,
    className: 'vx-settings-page vx-settings-shell'
      + (props.glassOn ? ` ${ROOT_CLASS.glassOn}` : ` ${ROOT_CLASS.glassOff}`)
      + (props.liquid ? ` ${ROOT_CLASS.liquid}` : '')
      + (props.bgLive ? ` ${ROOT_CLASS.bgLive}` : ''),
    id: 'vx-settings-page',
  },
    React.createElement('nav', { className: 'vx-settings-nav', 'aria-label': '个性化设置分区' },
      SETTINGS_SECTIONS.map(([id, iconName, label]) => React.createElement('button', {
        key: id,
        type: 'button',
        className: 'vx-settings-nav-item' + (section === id ? ' on' : ''),
        'aria-current': section === id ? 'page' : undefined,
        onClick: () => props.onSelect(id),
      }, React.createElement(Icon, { n: iconName, size: 14 }), label)),
    ),
    React.createElement('div', { className: 'vx-settings-content' },
      React.createElement('div', { key: section, className: 'vx-section-in' }, content())),
  )
}
