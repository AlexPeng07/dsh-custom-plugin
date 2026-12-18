/**
 * Public state facade for dsh-custom-plugin.
 *
 * The document model (`state-model.ts`), pure three-way merge
 * (`state-merge.ts`) and file I/O (`state-file.ts`) live in separate modules;
 * this module keeps the existing import surface for callers and tests.
 * @module @alexpeng/dsh-custom-plugin/state
 */

export { defaultState, mergeState, normalizeCfg, normalizeFolders, normalizePrompt, normalizeStars } from './state-model.ts'
export { cleanupStaleTempFiles, loadStateFile, saveStateFile, STATE_FILE, takeBootSaveNeeded, type SaveStateOptions } from './state-file.ts'
export { tempPathFor } from './temp-path.ts'
