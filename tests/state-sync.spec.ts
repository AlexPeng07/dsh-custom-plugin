/**
 * Cross-window state sync regressions: a window saves only its changed
 * section, and BroadcastChannel updates keep the other window's snapshot fresh.
 * @module @alexpeng/dsh-custom-plugin/tests/state-sync
 */

import { describe, expect, it } from 'vitest'
import { applyBroadcastSections, buildStateEdit, snapshotStateSections, type SyncableState } from '../src/client/state-sync.ts'
import { CustomPluginHost } from '../src/host-service.ts'
import { defaultState } from '../src/state.ts'
import { DEFAULT_CONFIG, type FolderNode, type PromptItem } from '../src/protocol.ts'

const F1: FolderNode = { id: 'f1', name: '工作', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
const F2: FolderNode = { id: 'f2', name: '桌面', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
const P1: PromptItem = { id: 'p1', name: '周报', text: '写周报' }

function baseState(): SyncableState {
  return {
    cfg: { ...DEFAULT_CONFIG },
    folders: [F1],
    prompts: [P1],
    stars: { s1: { 1: true } },
  }
}

describe('partial state edits', () => {
  it('sends only the changed sections so a stale window cannot roll back another section', async () => {
    const base = baseState()
    const synced = snapshotStateSections(base)
    // Window A adds a folder; its save carries folders only.
    const windowA: SyncableState = { ...base, folders: [F1, F2] }
    const editA = buildStateEdit(synced, windowA)
    expect(editA.changed).toEqual(['folders'])
    expect(Object.keys(editA.edit)).toEqual(['folders'])
    // Window B still holds the stale folder list but only changed cfg; its
    // save must not resend folders/prompts/stars.
    const windowB: SyncableState = { ...base, cfg: { ...base.cfg, bg: '雾蓝' } }
    const editB = buildStateEdit(synced, windowB)
    expect(editB.changed).toEqual(['cfg'])
    expect(Object.keys(editB.edit)).toEqual(['cfg'])

    const initialState = defaultState()
    initialState.folders = [F1]
    initialState.prompts = [P1]
    initialState.stars = { s1: { 1: true } }
    const host = new CustomPluginHost({
      sessionQuery: {} as never,
      state: initialState,
      statePath: () => 'state.json',
      saveNow: async () => {},
      reportDiag: () => {},
      diagReports: [],
      credentialStore: { available: false, get: async () => '', set: async () => false, clear: async () => false },
    })
    await host.applyEdit(editA.edit)
    await host.applyEdit(editB.edit)
    const view = await host.stateView()
    expect(view.folders.map((f) => f.id)).toEqual(['f1', 'f2'])
    expect(view.cfg.bg).toBe('雾蓝')
    expect(view.prompts.map((p) => p.id)).toEqual(['p1'])
    expect(view.stars).toEqual({ s1: { 1: true } })
  })

  it('reports no edit when nothing changed', () => {
    const base = baseState()
    const synced = snapshotStateSections(base)
    const result = buildStateEdit(synced, { ...base })
    expect(result.changed).toEqual([])
    expect(result.edit).toEqual({})
  })
})

describe('broadcast section sync', () => {
  it('applies cfg, folders, prompts and stars from another window and rejects malformed sections', () => {
    const state = baseState()
    const applied = applyBroadcastSections(state, {
      type: 'cfg',
      cfg: { bg: '雾蓝' },
      folders: [F1, F2],
      prompts: [{ id: 'p2', name: '日报', text: '写日报' }],
      stars: { s2: { 4: true } },
    })
    expect(applied).toEqual(['cfg', 'folders', 'prompts', 'stars'])
    expect(state.cfg.bg).toBe('雾蓝')
    expect(state.folders.map((f) => f.id)).toEqual(['f1', 'f2'])
    expect(state.prompts.map((p) => p.id)).toEqual(['p2'])
    expect(state.stars).toEqual({ s2: { 4: true } })

    const ignored = applyBroadcastSections(state, { type: 'cfg', folders: 'nope', prompts: null, stars: [] })
    expect(ignored).toEqual([])
    expect(state.folders.map((f) => f.id)).toEqual(['f1', 'f2'])
  })

  it('keeps the receiver snapshot in step so its next save sends only its own change', () => {
    const base = baseState()
    const synced = snapshotStateSections(base)
    // Window A saved a new folder and broadcast it.
    const stateB: SyncableState = { ...base }
    const applied = applyBroadcastSections(stateB, { type: 'cfg', folders: [F1, F2] })
    expect(applied).toEqual(['folders'])
    const afterBroadcast = snapshotStateSections(stateB)
    for (const section of applied) synced[section] = afterBroadcast[section]
    // Window B now edits cfg; the stale folders of its original snapshot are
    // no longer part of the payload.
    stateB.cfg = { ...stateB.cfg, bg: '石板蓝' }
    const result = buildStateEdit(synced, stateB)
    expect(result.changed).toEqual(['cfg'])
    expect(result.edit.folders).toBeUndefined()
  })
})
