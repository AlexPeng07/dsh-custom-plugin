/**
 * Prompt library UI wiring extracted from the client entry: quick header
 * button, anchored popover, settings tab, template-variable dialog and the
 * shared insert action (also used by the command palette).
 * @module @alexpeng/dsh-custom-plugin/client/features/prompts-wiring
 */

import * as React from 'react'
import type { PromptItem } from '../../protocol.ts'
import { promptVariables } from '../../shared/productivity.ts'
import { Icon } from '../ui/icons.tsx'
import { copyText } from '../ui/clipboard.ts'
import { downloadText } from '../ui/download.ts'
import { PromptPopover as PromptPopoverView } from './prompt-popover.tsx'
import { PromptsTab as PromptsTabView } from './prompts-tab.tsx'
import { TemplateModal as TemplateModalView } from './template-modal.tsx'
import type { SessionScopedProps, ViewedSessionHook } from './slot-props.ts'
import type { PluginStore, StoreActions } from './runtime.ts'

export interface PromptsWiringDeps {
  readonly store: PluginStore
  readonly actions: StoreActions
  readonly saveCfg: () => void
  readonly openHostSettings: (sectionLabel?: string) => void
  readonly useViewedSession: ViewedSessionHook
}

export interface PromptsWiring {
  PromptQuickButton(props: SessionScopedProps): React.ReactElement
  PromptPopover(): React.ReactElement
  PromptsTab(): React.ReactElement
  TemplateModal(): React.ReactElement | null
  insertPrompt(prompt: PromptItem): void
}

export function createPromptsWiring(deps: PromptsWiringDeps): PromptsWiring {
  const { S, setS, shallowEqual, useSSelector } = deps.store
  const { toast } = deps.actions
  const saveCfg = deps.saveCfg
  const openHostSettings = deps.openHostSettings
  const useViewedSession = deps.useViewedSession

  const promptAnchorRef: { current: HTMLElement | null } = { current: null }

  function PromptQuickButton(props: SessionScopedProps): React.ReactElement {
    useViewedSession(props)
    const open = useSSelector((state) => state.promptOpen === true)
    return React.createElement('button', {
      className: 'vx-header-btn',
      title: '快速调用提示词',
      'aria-haspopup': 'dialog',
      'aria-expanded': open,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        promptAnchorRef.current = event.currentTarget
        setS({ promptOpen: !S.promptOpen, promptQuery: '', panelOpen: false, foldersOpen: false, balanceOpen: false })
      },
    }, React.createElement(Icon, { n: 'zap', size: 13 }), React.createElement('span', null, '提示词'))
  }

  function PromptPopover(): React.ReactElement {
    const { promptOpen, promptQuery, prompts } = useSSelector(
      (state) => ({
        promptOpen: state.promptOpen === true,
        promptQuery: state.promptQuery ?? '',
        prompts: state.prompts,
      }),
      shallowEqual,
    )
    return React.createElement(PromptPopoverView, {
      open: promptOpen,
      query: promptQuery,
      prompts,
      anchor: promptAnchorRef,
      onClose: () => setS({ promptOpen: false }),
      onQueryChange: (value: string) => setS({ promptQuery: value }),
      onInsert: insertPrompt,
      onManage: () => { setS({ promptOpen: false, settingsSection: 'prompts' }); openHostSettings('提示词') },
    })
  }

  function insertPrompt(prompt: PromptItem): void {
    const vars = promptVariables(prompt.text)
    if (vars.length > 0) {
      const values: Record<string, string> = {}
      for (const name of vars) values[name] = ''
      setS({ templatePrompt: prompt, templateValues: values, promptOpen: false })
      return
    }
    const ok = S.insertDraft !== null ? S.insertDraft(prompt.text, false) : false
    if (!ok) { toast('请在会话输入框中重试', 'error'); return }
    S.prompts = S.prompts.map((item) => item.id === prompt.id ? { ...item, useCount: (item.useCount ?? 0) + 1, lastUsedAt: Date.now() } : item)
    setS({ prompts: S.prompts, promptOpen: false })
    saveCfg()
    toast('已插入提示词: ' + prompt.name, 'info')
  }

  function PromptsTab(): React.ReactElement {
    const prompts = useSSelector((state) => state.prompts)
    return React.createElement(PromptsTabView, {
      prompts,
      getPrompts: () => S.prompts,
      savePrompts: (next: PromptItem[]) => {
        S.prompts = next
        setS({ prompts: next })
        saveCfg()
      },
      insertPrompt,
      copyText,
      downloadText,
      toast,
    })
  }

  function TemplateModal(): React.ReactElement | null {
    const { templatePrompt: prompt, templateValues } = useSSelector(
      (state) => ({ templatePrompt: state.templatePrompt, templateValues: state.templateValues }),
      shallowEqual,
    )
    return React.createElement(TemplateModalView, {
      prompt,
      values: templateValues,
      onClose: () => setS({ templatePrompt: null, templateValues: {} }),
      onValueChange: (name: string, value: string) => setS({ templateValues: { ...S.templateValues, [name]: value } }),
      onSubmit: (prompt: PromptItem, text: string) => {
        const ok = S.insertDraft !== null ? S.insertDraft(text, false) : false
        if (!ok) { toast('请在会话输入框中重试', 'error'); return }
        S.prompts = S.prompts.map((item) => item.id === prompt.id ? { ...item, useCount: (item.useCount ?? 0) + 1, lastUsedAt: Date.now() } : item)
        setS({ prompts: S.prompts, templatePrompt: null, templateValues: {} }); saveCfg(); toast('已插入提示词: ' + prompt.name, 'info')
      },
      onToast: toast,
    })
  }

  return { PromptQuickButton, PromptPopover, PromptsTab, TemplateModal, insertPrompt }
}
