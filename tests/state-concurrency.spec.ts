/**
 * Cross-process persistence stress: two host processes save their own section
 * concurrently and the final document must contain both last updates.
 * @module @alexpeng/dsh-custom-plugin/tests/state-concurrency
 */

import { describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultState, loadStateFile, saveStateFile, STATE_FILE } from '../src/state.ts'

const CHILD_SCRIPT = `
const mod = await import(process.env.STATE_MODULE_URL)
const home = process.env.STATE_HOME
const role = process.env.STATE_ROLE
const state = mod.defaultState()
await mod.loadStateFile(state, home, [])
const startAt = Number(process.env.STATE_START_AT)
while (Date.now() < startAt) await new Promise((resolve) => setTimeout(resolve, 2))
for (let i = 0; i < 40; i++) {
  if (role === 'A') {
    state.cfg.monthlyBudgetCny = i
  } else {
    state.prompts = state.prompts.concat({ id: 'B-' + i, name: 'p' + i, text: 'x' })
  }
  await mod.saveStateFile(state, home)
}
`

function runChild(role: 'A' | 'B', home: string, startAt: number): Promise<{ stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', CHILD_SCRIPT], {
      env: {
        ...process.env,
        STATE_MODULE_URL: new URL('../src/state.ts', import.meta.url).href,
        STATE_HOME: home,
        STATE_ROLE: role,
        STATE_START_AT: String(startAt),
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => { stderr += chunk })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve({ stderr })
      else reject(new Error(`child ${role} exited ${String(code)}: ${stderr}`))
    })
  })
}

describe('state cross-process saves', () => {
  it('keeps both processes\' last updates across 40 concurrent rounds each', { timeout: 30_000 }, async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-multiproc-'))
    try {
      const initial = defaultState()
      await loadStateFile(initial, home, [])
      await saveStateFile(initial, home)
      const startAt = Date.now() + 300
      await Promise.all([runChild('A', home, startAt), runChild('B', home, startAt)])
      const saved = JSON.parse(await readFile(join(home, STATE_FILE), 'utf8')) as {
        cfg?: { monthlyBudgetCny?: number }
        prompts?: Array<{ id: string }>
      }
      expect(saved.cfg?.monthlyBudgetCny).toBe(39)
      expect(saved.prompts?.map((p) => p.id)).toEqual(Array.from({ length: 40 }, (_, i) => `B-${i}`))
      expect((await readdir(home)).filter((name) => name !== STATE_FILE)).toEqual([])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})
