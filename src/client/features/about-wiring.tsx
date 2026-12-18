/**
 * About tab wiring extracted from the client entry: debug-info loading and
 * clipboard copy with toast feedback.
 * @module @alexpeng/dsh-custom-plugin/client/features/about-wiring
 */

import * as React from 'react'
import { apiDebugInfo } from '../api.ts'
import { copyText } from '../ui/clipboard.ts'
import { AboutTabView } from './about-tab.tsx'
import type { StoreActions } from './runtime.ts'

export interface AboutWiringDeps {
  readonly actions: StoreActions
}

export interface AboutWiring {
  AboutTab(): React.ReactElement
}

export function createAboutWiring(deps: AboutWiringDeps): AboutWiring {
  const { toast } = deps.actions
  function AboutTab(): React.ReactElement {
    const [info, setInfo] = React.useState<Record<string, unknown> | null>(null)
    const loadInfo = async (): Promise<void> => {
      try { setInfo(await apiDebugInfo()) } catch { setInfo({ ok: false }) }
    }
    React.useEffect(() => { void loadInfo() }, [])
    return React.createElement(AboutTabView, {
      info,
      onRefresh: () => { void loadInfo() },
      onCopy: (value: string) => { void copyText(value).then((ok) => toast(ok ? '已复制' : '复制失败', ok ? 'info' : 'error')) },
    })
  }
  return { AboutTab }
}
