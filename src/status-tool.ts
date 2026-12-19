/**
 * Agent-facing `custom_plugin_status` tool. Kept out of the loader entry so
 * the entry only wires services and lifecycle.
 * @module @alexpeng/dsh-custom-plugin/status-tool
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import type { CustomPluginHost } from './host-service.ts'
import type { CustomPluginState } from './protocol.ts'
import { dayKey } from './shared/usage.ts'

interface AgentsLike {
  currentInitiator?(): { id: unknown }
}

export interface StatusToolOptions {
  readonly host: CustomPluginHost
  readonly state: CustomPluginState
  readonly statePath: () => string
  readonly diagReports: string[]
  readonly stateReady: Promise<void>
  readonly getAgents: () => AgentsLike | undefined
}

/** Create the status tool definition for `ctx.tools.register`. */
export function createStatusTool(options: StatusToolOptions) {
  const { host, state, statePath, diagReports, stateReady, getAgents } = options
  return defineTool({
    name: 'custom_plugin_status',
    description: '查看 Custom 便利套件（dsh-custom-plugin）运行状态：外观配置、今日 token 用量（按模型）、DeepSeek 余额（DSH 账号余额）、当前会话时间线样本、Mermaid 引擎加载情况、客户端注入诊断。',
    parameters: {},
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => {
        const v = (value ?? {}) as Record<string, unknown>
        const lines: string[] = []
        lines.push(`Custom 便利套件状态 (今日 ${String(v.today ?? '?')})`)
        lines.push(`外观配置: ${JSON.stringify(v.cfg ?? {})}`)
        lines.push(`今日用量: ${JSON.stringify(v.usageToday ?? {})}`)
        if (v.balance !== undefined && v.balance !== null) {
          const balance = v.balance as { currency?: string; total?: string }
          lines.push(`余额: ${String(balance.currency ?? '')} ${String(balance.total ?? '')}`)
        }
        if (typeof v.balanceError === 'string' && v.balanceError !== '') lines.push(`余额错误: ${v.balanceError}`)
        if (Array.isArray(v.timelineSample)) lines.push(`时间线样本: ${JSON.stringify(v.timelineSample)}`)
        lines.push(`Mermaid 引擎: ${String(v.mermaidBytes ?? 0)} bytes; 状态文件: ${String(v.statePath ?? '')}`)
        if (Array.isArray(v.diagReports) && v.diagReports.length > 0) lines.push(`客户端诊断: ${v.diagReports.join(' | ')}`)
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async execute(): Promise<Record<string, any>> {
      await stateReady
      const out: Record<string, unknown> = {
        today: dayKey(),
        cfg: state.cfg,
        usageToday: state.usage[dayKey()] ?? {},
        mermaidBytes: host.mermaidBytes(),
        statePath: statePath(),
        apiKeyConfigured: await host.hasApiKey(),
        diagReports: [...diagReports],
      }
      const agents = getAgents()
      const agent = agents !== undefined && typeof agents.currentInitiator === 'function' ? agents.currentInitiator() : null
      const sessionId = agent !== null && agent !== undefined ? String(agent.id) : null
      if (sessionId !== null) {
        const timeline = await host.timelineGet(sessionId)
        out.timelineSample = timeline.ok
          ? (timeline.items ?? []).slice(0, 2).map((item) => ({ seq: item.seq, time: item.time, text: item.text.slice(0, 120) }))
          : timeline.error
      }
      const balance = await host.balanceGet()
      out.balance = balance.ok ? balance.balance : null
      out.balanceError = balance.ok ? null : balance.error
      return out
    },
  })
}
