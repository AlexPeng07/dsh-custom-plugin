/**
 * Cross-window state sync helpers: track which sections changed since the last
 * load/save so one window's save never resends a stale full snapshot over
 * another window's edits, and apply BroadcastChannel section updates.
 * @module @alexpeng/dsh-custom-plugin/client/state-sync
 */

import type { CustomPluginConfig, CustomPluginState, FolderNode, PromptItem, StarsMap } from '../protocol.ts'
import type { StateEdit } from './api.ts'

export const SYNC_SECTIONS = ['cfg', 'folders', 'prompts', 'stars'] as const

export type SyncSection = (typeof SYNC_SECTIONS)[number]

export type SyncableState = Pick<CustomPluginState, SyncSection>

export type SectionSnapshots = Record<SyncSection, string>

export function snapshotStateSections(state: SyncableState): SectionSnapshots {
  return {
    cfg: JSON.stringify(state.cfg),
    folders: JSON.stringify(state.folders),
    prompts: JSON.stringify(state.prompts),
    stars: JSON.stringify(state.stars),
  }
}

export interface BuiltStateEdit {
  edit: StateEdit
  changed: SyncSection[]
  snapshots: SectionSnapshots
}

/** Build a partial state edit containing only sections whose content differs
 * from the last synced snapshot. */
export function buildStateEdit(synced: SectionSnapshots, current: SyncableState): BuiltStateEdit {
  const snapshots = snapshotStateSections(current)
  const edit: StateEdit = {}
  const changed: SyncSection[] = []
  if (snapshots.cfg !== synced.cfg) {
    edit.cfg = current.cfg
    changed.push('cfg')
  }
  if (snapshots.folders !== synced.folders) {
    edit.folders = current.folders
    changed.push('folders')
  }
  if (snapshots.prompts !== synced.prompts) {
    edit.prompts = current.prompts
    changed.push('prompts')
  }
  if (snapshots.stars !== synced.stars) {
    edit.stars = current.stars
    changed.push('stars')
  }
  return { edit, changed, snapshots }
}

/** Apply the sections carried by a BroadcastChannel message in place and
 * return the names that were applied; malformed sections are ignored. */
export function applyBroadcastSections<T extends SyncableState>(state: T, data: unknown): SyncSection[] {
  if (data === null || typeof data !== 'object') return []
  const src = data as Record<string, unknown>
  const target = state as unknown as SyncableState
  const applied: SyncSection[] = []
  if (src.cfg !== null && typeof src.cfg === 'object' && !Array.isArray(src.cfg)) {
    target.cfg = { ...target.cfg, ...(src.cfg as Partial<CustomPluginConfig>) }
    applied.push('cfg')
  }
  if (Array.isArray(src.folders)) {
    target.folders = src.folders as FolderNode[]
    applied.push('folders')
  }
  if (Array.isArray(src.prompts)) {
    target.prompts = src.prompts as PromptItem[]
    applied.push('prompts')
  }
  if (src.stars !== null && typeof src.stars === 'object' && !Array.isArray(src.stars)) {
    target.stars = src.stars as StarsMap
    applied.push('stars')
  }
  return applied
}
