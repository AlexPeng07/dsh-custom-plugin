/**
 * Minimal slot-prop data shapes declared locally on purpose: the harness
 * controller packages that own them rename and re-shape them across releases,
 * and importing their types would couple this bundle to modules it never loads
 * at runtime. Only the fields actually read are declared.
 * @module @alexpeng/dsh-custom-plugin/client/features/slot-props
 */

import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionListLike, WorkspaceListLike } from './session-hooks.ts'

/** Minimal input-state face the input dock owner provides. */
export interface InputStateLike {
  draft?: string
}

/** Minimal input-actions face the framework injects into input-region slots. */
export interface InputActionsLike {
  setDraft(text: string): void
}

/** Turn placement the Chat turnTail slot hands to its entries. */
export interface TurnLocationLike {
  readonly turn: number
  readonly status?: 'open' | 'closed' | 'unknown'
}

/** Standard prop every `scope: 'session'` slot entry receives. */
export interface SessionScopedProps {
  readonly sessionId?: string | null
}

/** Public component props (the product slot system injects these). */
export interface OverlayProps {
  useSessions: SnapshotSelectorHook<SessionListLike>
  useWorkspaces: SnapshotSelectorHook<WorkspaceListLike>
}

/** Bridges the host's input actions into `insertDraft` so prompts and the
 *  command palette can write into the composer. */
export interface InputBridgeProps extends SessionScopedProps {
  input: InputStateLike
  inputActions: InputActionsLike
}

export interface TurnTailProps extends SessionScopedProps {
  turn: TurnLocationLike
  seq: number
  openFile: (path: string) => void
}

/** Follow-the-viewed-session hook shared with session-scoped slot entries. */
export type ViewedSessionHook = (props: { sessionId?: string | null }) => void
