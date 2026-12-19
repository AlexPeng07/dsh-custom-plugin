/**
 * Glass coordination layer for a settings surface that renders in its own
 * host document. The entry used to call the glass engine, the mode resolver and
 * the capability probe directly; those calls live here so the settings wiring
 * only asks for one hook and the glass subsystem stays the single owner of the
 * document-level material sync.
 * @module @alexpeng/dsh-custom-plugin/client/glass/glass-coordination
 */

import * as React from 'react'
import { disposeGlassDocument, syncGlassDocument } from './glass-engine.ts'
import { liquidUrlSupportedNow } from './glass-apply.ts'
import { resolveGlassMode } from './glass-tokens.ts'

/**
 * Resolve the settings surface material and keep a separate settings document
 * in step with it. The main document is owned by the appearance painter.
 * Behaviour matches the original SettingsPage effect exactly: the hook only
 * syncs when the page owner document differs from the main document and glass
 * is on, and disposes on unmount or dependency change.
 */
export function useSettingsGlassDocument(
  pageRef: React.RefObject<HTMLElement | null>,
  glassOn: boolean,
  glassMode: 'frost' | 'liquid',
  dark: boolean,
): boolean {
  const liquid = resolveGlassMode(glassOn, glassMode) === 'liquid'
  React.useEffect(() => {
    const doc = pageRef.current?.ownerDocument
    const main = typeof document !== 'undefined' ? document : null
    if (doc === undefined || doc === null || doc === main || !glassOn) return
    syncGlassDocument(doc, { liquid, displacement: liquidUrlSupportedNow(), fills: [], dark, hostSurfaces: false })
    return () => { disposeGlassDocument(doc) }
  }, [glassOn, liquid, dark])
  return liquid
}
