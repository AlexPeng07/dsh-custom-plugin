/**
 * Session / workspace snapshot shapes and fail-soft slot hook adapters shared
 * by the extracted feature components and the custom plugin host.
 * @module @alexpeng/dsh-custom-plugin/client/features/session-hooks
 */

import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'

/** Minimal workspace row face (official WorkspaceView carries workspaceId). */
export interface WorkspaceRowLike {
  workspaceId: string
  title?: string
  path?: string
}

/**
 * The slot-prop data shapes below are declared locally on purpose: the harness
 * controller packages that own them rename and re-shape them across releases,
 * and importing their types would couple this bundle to modules it never loads
 * at runtime. Only the fields actually read are declared.
 */
/** One Session row of the `useSessions()` list snapshot. */
export interface SessionRowLike {
  readonly id: string
  readonly displayTitle?: string
  readonly title?: string
  readonly running?: boolean
}

/** The `useSessions()` snapshot. `phase` is monotone: `ready` never steps back. */
export interface SessionListLike {
  readonly ids: readonly string[]
  readonly byId: Readonly<Record<string, SessionRowLike>>
  readonly phase: 'pending' | 'ready'
}

/** The `useWorkspaces()` snapshot. */
export interface WorkspaceListLike {
  readonly items?: readonly WorkspaceRowLike[]
  readonly state: 'idle' | 'loading' | 'error'
}

export function useSessionsSafe(props: { useSessions: SnapshotSelectorHook<SessionListLike> }): SessionListLike | null {
  try { return props.useSessions(st => st) } catch { return null }
}

export function useWorkspacesSafe(props: { useWorkspaces: SnapshotSelectorHook<WorkspaceListLike> }): WorkspaceListLike | null {
  try { return props.useWorkspaces(st => st) } catch { return null }
}
