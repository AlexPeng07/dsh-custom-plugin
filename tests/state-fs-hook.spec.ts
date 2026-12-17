/**
 * Deterministic fs-hook regressions for the state writer: a failed post-rename
 * stat must not discard the merge baseline.
 * @module @alexpeng/dsh-custom-plugin/tests/state-fs-hook
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const hook = vi.hoisted(() => ({ failStatAfterRename: false, afterRename: false }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rename: async (...args: Parameters<typeof actual.rename>) => {
      await actual.rename(...args)
      hook.afterRename = true
    },
    stat: async (...args: Parameters<typeof actual.stat>) => {
      if (hook.failStatAfterRename && hook.afterRename && String(args[0]).endsWith('custom-plugin-state.json')) {
        throw Object.assign(new Error('simulated stat failure'), { code: 'EIO' })
      }
      return actual.stat(args[0], args[1] as never)
    },
  }
})

import { defaultState, loadStateFile, saveStateFile, STATE_FILE } from '../src/state.ts'

afterEach(() => {
  hook.failStatAfterRename = false
  hook.afterRename = false
})

describe('state save baseline', () => {
  it('keeps merging after a failed post-rename stat', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-baseline-'))
    try {
      const statePath = join(home, STATE_FILE)
      const f1 = { id: 'f1', name: '工作', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
      const f2 = { id: 'f2', name: '桌面', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
      await writeFile(statePath, JSON.stringify({ folders: [f1], prompts: [] }), 'utf8')
      const state = defaultState()
      await loadStateFile(state, home, [])
      state.cfg.bg = '石板蓝'
      hook.failStatAfterRename = true
      hook.afterRename = false
      await saveStateFile(state, home)
      hook.failStatAfterRename = false
      hook.afterRename = false
      // Another host writes while this process runs (missing cfg keeps local).
      await writeFile(statePath, JSON.stringify({
        folders: [f1, f2],
        prompts: [],
        marker: 'external',
      }), 'utf8')
      state.prompts = [{ id: 'p1', name: '周报', text: '写周报' }]
      await saveStateFile(state, home)
      const saved = JSON.parse(await readFile(statePath, 'utf8')) as {
        cfg?: { bg?: string }
        folders?: Array<{ id: string }>
        prompts?: Array<{ id: string }>
      }
      expect(saved.folders?.map((f) => f.id)).toEqual(['f1', 'f2'])
      expect(saved.cfg?.bg).toBe('石板蓝')
      expect(saved.prompts?.map((p) => p.id)).toEqual(['p1'])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})
