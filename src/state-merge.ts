/**
 * Pure three-way merge for the shared state document. Kept separate from the
 * file I/O in `state-file.ts` so the merge arithmetic and section rules can be
 * unit-tested without touching disk.
 * @module @alexpeng/dsh-custom-plugin/state-merge
 */

import type { CustomPluginState, PromptItem, UsageMap, UsageRow } from './protocol.ts'
import { normalizeCfg, normalizeFolders, normalizePrompt, normalizeStars } from './state-model.ts'
import { createUsageRow, ownValue, pruneUsage, setOwnValue } from './shared/usage.ts'

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

const USAGE_COUNTER_KEYS = ['in', 'out', 'cacheIn', 'cacheW', 'reason', 'calls', 'peakIn', 'peakCacheIn', 'peakCacheW', 'peakOut'] as const

function counterOf(row: UsageRow | undefined, key: (typeof USAGE_COUNTER_KEYS)[number]): number {
  const value = row?.[key]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/**
 * Fold another host's writes back into the local state document.
 *
 * Missing sections keep the local value. A section this process has not
 * touched (equal to `base`) adopts the external version; a locally-dirty
 * section keeps the local version. The usage ledger unions per counter
 * (`theirs + ours − base`, clamped at zero) so two hosts sharing one
 * `$DSH_HOME` do not lose each other's folds.
 */
export function mergeThreeWay(
  state: CustomPluginState,
  base: CustomPluginState | null,
  theirs: Record<string, unknown>,
  onDiag?: (message: string) => void,
): void {
  const b = base ?? null
  // Missing sections keep the local value. A partial external document (or a
  // non-object root) must never reset cfg to defaults or fold usage as zero.
  if (Object.prototype.hasOwnProperty.call(theirs, 'cfg') && theirs.cfg !== undefined) {
    if (theirs.cfg === null || typeof theirs.cfg !== 'object' || Array.isArray(theirs.cfg)) {
      onDiag?.('external state cfg is invalid; kept local cfg')
    } else if (b !== null && sameJson(state.cfg, b.cfg)) {
      state.cfg = normalizeCfg(theirs.cfg)
    }
  }
  if (Object.prototype.hasOwnProperty.call(theirs, 'folders') && theirs.folders !== undefined) {
    if (!Array.isArray(theirs.folders)) {
      onDiag?.('external state folders are invalid; kept local folders')
    } else {
      const folders = normalizeFolders(theirs.folders)
      if (folders === null) {
        onDiag?.('external state folders fail the shape gate; kept local folders')
      } else if (b !== null && sameJson(state.folders, b.folders)) {
        state.folders = folders
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(theirs, 'prompts') && theirs.prompts !== undefined) {
    if (!Array.isArray(theirs.prompts)) {
      onDiag?.('external state prompts are invalid; kept local prompts')
    } else if (b !== null && sameJson(state.prompts, b.prompts)) {
      state.prompts = theirs.prompts.map(normalizePrompt).filter((item): item is PromptItem => item !== null)
    }
  }
  if (Object.prototype.hasOwnProperty.call(theirs, 'stars') && theirs.stars !== undefined) {
    const stars = normalizeStars(theirs.stars)
    if (stars === null) {
      onDiag?.('external state stars fail the shape gate; kept local stars')
    } else if (b !== null && sameJson(state.stars, b.stars)) {
      state.stars = stars
    }
  }
  if (Object.prototype.hasOwnProperty.call(theirs, 'apiKey') && typeof theirs.apiKey === 'string' && b !== null && sameJson(state.apiKey, b.apiKey)) {
    state.apiKey = theirs.apiKey
  }
  if (Object.prototype.hasOwnProperty.call(theirs, 'usage') && theirs.usage !== undefined) {
    if (theirs.usage === null || typeof theirs.usage !== 'object' || Array.isArray(theirs.usage)) {
      onDiag?.('external state usage is invalid; kept local usage')
    } else {
      state.usage = mergeUsageThreeWay(state.usage, b?.usage ?? {}, theirs.usage)
    }
  }
}

/** Union two hosts' ledgers given the snapshot both last saved. For every
 * counter `theirs + ours − base` is exactly the combined progress when both
 * hosts started from `base` (their session streams are disjoint: separate
 * dsh profiles under one `$DSH_HOME`); clamped at zero so a tampered base
 * cannot drive a row negative. */
function mergeUsageThreeWay(ours: UsageMap, base: UsageMap, theirsRaw: unknown): UsageMap {
  const theirs = theirsRaw !== null && typeof theirsRaw === 'object' && !Array.isArray(theirsRaw) ? theirsRaw as UsageMap : {}
  const merged: UsageMap = {}
  for (const day of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
    const oursDay = ownValue(ours, day)
    const theirsDay = ownValue(theirs, day)
    const baseDay = ownValue(base, day)
    const mergedDay: Record<string, UsageRow> = {}
    for (const model of new Set([...Object.keys(oursDay ?? {}), ...Object.keys(theirsDay ?? {})])) {
      const om = ownValue(oursDay, model)
      const tm = ownValue(theirsDay, model)
      if (om === undefined && tm === undefined) continue
      const bm = ownValue(baseDay, model)
      const row = createUsageRow()
      for (const key of USAGE_COUNTER_KEYS) {
        ;(row as unknown as Record<string, number>)[key] = Math.max(0, counterOf(tm, key) + counterOf(om, key) - counterOf(bm, key))
      }
      row.peakSplitKnown = !(om?.peakSplitKnown === false || tm?.peakSplitKnown === false)
      setOwnValue(mergedDay, model, row)
    }
    if (Object.keys(mergedDay).length > 0) setOwnValue(merged, day, mergedDay)
  }
  pruneUsage(merged)
  return merged
}
