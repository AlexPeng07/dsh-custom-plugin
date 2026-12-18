/**
 * Shared client store shape and runtime contracts. The entry module owns the
 * store instance and subscription hook; feature controllers receive these
 * interfaces so they never depend on the entry module itself.
 * @module @alexpeng/dsh-custom-plugin/client/features/runtime
 */

import { DEFAULT_CONFIG, type CustomPluginConfig, type FolderNode, type PromptItem, type TimelineItem, type UsageRow } from '../../protocol.ts'
import type { SessionListLike, WorkspaceListLike } from './session-hooks.ts'

/** Shared mutable store. */
export interface StoreState {
  cfg: CustomPluginConfig
  folders: FolderNode[]
  prompts: PromptItem[]
  stars: Record<string, Record<string, boolean>>
  usage: Record<string, Record<string, UsageRow>>
  sessionId: string | null
  turns: { sessionId: string; items: TimelineItem[] } | null
  /** seq → item index over `turns.items`, built once per fetch: one
   * TurnTailEntry per rendered turn reads it on every store change, and a
   * linear `find` per entry made each store event cost O(turns × entries). */
  turnsBySeq: Map<number, TimelineItem> | null
  /** turn number → user item in that turn, for hosts whose turnTail `seq` is
   * the closing assistant/turn-end event rather than the user-message seq. */
  turnsByTurn: Map<number, TimelineItem> | null
  anchors: Map<number, { el: HTMLElement; turn: { readonly turn: number; readonly status?: 'open' | 'closed' | 'unknown' } | null }>
  panelOpen: boolean
  /** Section shown by the settings-page hub (appearance/folders/prompts/…). */
  settingsSection: string
  /** Host session/workspace snapshots mirrored by the always-mounted overlay,
   *  so the settings page works even when its slot receives no hooks. */
  sessionIndex: SessionListLike | null
  workspaceIndex: WorkspaceListLike | null
  /** True while the host settings page (which hosts our hub) is mounted. */
  settingsSurfaceOpen: boolean
  foldersOpen: boolean
  folderAdd: string | null
  folderWsPick: string | null
  dragFolder: string | null
  dropHint: { id: string; zone: string } | null
  promptOpen: boolean
  promptQuery: string
  balanceOpen: boolean
  batchModal: boolean
  mermaidModal: { title: string; codes: string[]; index: number } | null
  ask: { title: string; value: string; cb: (text: string) => void; allowEmpty?: boolean } | null
  confirmAsk: { message: string; cb: (ok: boolean) => void } | null
  toasts: Array<{ id: number; text: string; kind: string; action: { label: string; run: () => void } | null }>
  booted: boolean
  dark: boolean
  balance: Record<string, unknown> | null
  balanceUpdatedAt: number | null
  exporting: boolean
  usageRange: 7 | 30 | 90
  templatePrompt: PromptItem | null
  templateValues: Record<string, string>
  commandOpen: boolean
  insertDraft: ((text: string, replace: boolean) => boolean) | null
  greeted: boolean
}

/** Initial store snapshot (factory defaults; no DOM or network reads). */
export function initialStoreState(): StoreState {
  return {
    cfg: { ...DEFAULT_CONFIG },
    folders: [],
    prompts: [],
    stars: {},
    usage: {},
    sessionId: null,
    turns: null,
    turnsBySeq: null,
    turnsByTurn: null,
    anchors: new Map(),
    panelOpen: false,
    settingsSection: 'appearance',
    sessionIndex: null,
    workspaceIndex: null,
    settingsSurfaceOpen: false,
    foldersOpen: false,
    folderAdd: null,
    folderWsPick: null,
    dragFolder: null,
    dropHint: null,
    promptOpen: false,
    promptQuery: '',
    balanceOpen: false,
    batchModal: false,
    mermaidModal: null,
    ask: null,
    confirmAsk: null,
    toasts: [],
    booted: false,
    dark: false,
    balance: null,
    balanceUpdatedAt: null,
    exporting: false,
    usageRange: 7,
    templatePrompt: null,
    templateValues: {},
    commandOpen: false,
    insertDraft: null,
    greeted: false,
  }
}

/** Store subscription primitives owned by the entry module. */
export interface PluginStore {
  readonly S: StoreState
  setS(patch: Partial<StoreState>): void
  shallowEqual<T extends object>(a: T, b: T): boolean
  useSSelector<T>(selector: (state: StoreState) => T, equal?: (a: T, b: T) => boolean): T
  useBridgedSessions<T>(selector: (state: SessionListLike) => T, equal?: (a: T, b: T) => boolean): T
  useBridgedWorkspaces<T>(selector: (state: WorkspaceListLike) => T, equal?: (a: T, b: T) => boolean): T
}

/** Lifecycle flag shared with controllers so timers/promises stop after teardown. */
export interface PluginLifecycle {
  disposed: boolean
}

/** Toast/ask helpers shared across feature controllers. */
export interface StoreActions {
  toast(text: string, kind?: string, action?: { label: string; run: () => void } | null): void
  dismissToast(id: number): void
  askText(title: string, value: string, cb: (text: string) => void, allowEmpty?: boolean): void
  askConfirm(message: string, cb: (ok: boolean) => void): void
}
