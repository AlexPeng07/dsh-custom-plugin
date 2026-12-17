/**
 * Host-owned state store for dsh-custom-plugin.
 *
 * One JSON document at `$DSH_HOME/custom-plugin-state.json` holds the
 * appearance configuration, folder tree, prompt library, starred timeline
 * nodes, the per-day token usage ledger, and the legacy API key field kept
 * only for old documents (balance comes from the DSH account service). Writes
 * are atomic (temp file + rename), serialized (one in-flight write per path)
 * and fenced across processes, so a crash never truncates the document and
 * concurrent saves never race on the temp file.
 * @module @alexpeng/dsh-custom-plugin/state
 */

import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { dshHome } from './dsh-home.ts'
import { BG_FX_ASCII_PRESETS, BG_FX_SHADER_STYLES, DEFAULT_CONFIG, type BgFxPreset, type CustomPluginConfig, type CustomPluginState, type FolderNode, type PromptItem, type StarsMap, type UsageMap, type UsageRow } from './protocol.ts'
import { createUsageRow, normalizeUsageMap, ownValue, pruneUsage, setOwnValue } from './usage.ts'

/** State file name of this plugin. */
export const STATE_FILE = 'custom-plugin-state.json'

/** Default state document. */
export function defaultState(): CustomPluginState {
  return {
    cfg: { ...DEFAULT_CONFIG },
    folders: [],
    prompts: [],
    stars: {},
    apiKey: '',
    usage: {},
  }
}

/** Normalize a stored configuration: strip retired keys and fill defaults. */
export function normalizeCfg(raw: unknown): CustomPluginConfig {
  const cfg: CustomPluginConfig = { ...DEFAULT_CONFIG }
  if (raw === null || typeof raw !== 'object') return cfg
  const src = raw as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_CONFIG) as Array<keyof CustomPluginConfig>) {
    const value = src[key]
    if (value === undefined) continue
    const current = cfg[key]
    if (typeof current === 'boolean') {
      if (typeof value === 'boolean') (cfg as Record<string, unknown>)[key] = value
    } else if (typeof current === 'number') {
      if (typeof value === 'number' && Number.isFinite(value)) (cfg as Record<string, unknown>)[key] = value
    } else if (typeof current === 'string') {
      if (typeof value === 'string') (cfg as Record<string, unknown>)[key] = value
    }
  }
  // Background mode is an enum, not "any string". A missing key uses the
  // factory default (天青灰 + 鲨群 → 'ascii'); a Phase 1 archive stored it as a
  // boolean, so map that first; any other present value is not a mode and must
  // stay off rather than turning the layer on by accident.
  if (src.bgFx !== undefined) {
    if (typeof src.bgFx === 'boolean') cfg.bgFx = src.bgFx ? 'ascii' : 'none'
    else if (src.bgFx !== 'none' && src.bgFx !== 'ascii' && src.bgFx !== 'shader') cfg.bgFx = 'none'
  }
  // Preset ids are a closed set per tier. `bgFxPreset` is the active choice,
  // while `bgAsciiPreset` / `bgShaderPreset` remember each tier's last pick so
  // switching tiers does not throw the other selection away. An old document
  // has only `bgFxPreset`; seed the matching memory from it so the upgrade
  // keeps the user's current scene.
  const shaderTier = cfg.bgFx === 'shader'
  const isAsciiPreset = (value: unknown): value is BgFxPreset =>
    typeof value === 'string' && (BG_FX_ASCII_PRESETS as readonly string[]).includes(value)
  const isShaderPreset = (value: unknown): value is BgFxPreset =>
    typeof value === 'string' && (BG_FX_SHADER_STYLES as readonly string[]).includes(value)
  const legacy = src.bgFxPreset
  if (src.bgAsciiPreset === undefined && isAsciiPreset(legacy)) cfg.bgAsciiPreset = legacy
  if (src.bgShaderPreset === undefined && isShaderPreset(legacy)) cfg.bgShaderPreset = legacy
  if (!isAsciiPreset(cfg.bgAsciiPreset)) cfg.bgAsciiPreset = 'sharks'
  if (!isShaderPreset(cfg.bgShaderPreset)) cfg.bgShaderPreset = 'mesh'
  const allowed: readonly string[] = shaderTier ? BG_FX_SHADER_STYLES : BG_FX_ASCII_PRESETS
  const remembered = shaderTier ? cfg.bgShaderPreset : cfg.bgAsciiPreset
  if (typeof cfg.bgFxPreset !== 'string' || !allowed.includes(cfg.bgFxPreset)) cfg.bgFxPreset = remembered
  // Ink strength is a closed set regardless of tier: it scales the same
  // per-theme delta both renderers use, so an unknown value is the default.
  if (cfg.bgStrength !== 'soft' && cfg.bgStrength !== 'standard' && cfg.bgStrength !== 'strong') cfg.bgStrength = 'standard'
  // Weather FX is a closed enum too: an invalid value must not start an rAF
  // loop that draws nothing.
  if (cfg.weather !== 'none' && cfg.weather !== 'snow' && cfg.weather !== 'rain' && cfg.weather !== 'sakura') cfg.weather = 'none'
  // Background tunables are overrides, not absolute values: -1 means "follow
  // the preset". A negative or non-finite hand-edited value is that sentinel;
  // everything else stays as written and the renderer clamps it into the
  // active preset's declared `ranges` (the panel clamps on write as well).
  for (const key of ['bgDensity', 'bgSpeed', 'bgFps', 'bgFontPx', 'bgOpacity', 'bgIntensity'] as const) {
    const value = cfg[key]
    cfg[key] = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : -1
  }
  // Budget values are user-facing numeric settings. Keep malformed or stale
  // values inside the documented range even when they came from an older
  // state file or an external backup.
  cfg.monthlyBudgetCny = Math.max(0, cfg.monthlyBudgetCny ?? 0)
  cfg.budgetWarningPercent = Math.max(1, Math.min(100, cfg.budgetWarningPercent ?? 80))
  // The aurora preset was removed; migrate a stored value to "no color".
  if (cfg.bg === 'aurora') cfg.bg = 'default'
  // Retired keys (clouds / wind, and the timeline trio removed with the rail)
  // are dropped by construction: only the keys listed in DEFAULT_CONFIG are
  // ever copied.
  return cfg
}

/** Normalize one prompt while retaining its stable identity and order. */
export function normalizePrompt(raw: unknown): PromptItem | null {
  if (raw === null || typeof raw !== 'object') return null
  const src = raw as Record<string, unknown>
  if (typeof src.id !== 'string' || src.id === '' || typeof src.name !== 'string' || typeof src.text !== 'string') return null
  return {
    id: src.id,
    name: src.name,
    text: src.text,
    tags: Array.isArray(src.tags) ? [...new Set(src.tags.filter((tag): tag is string => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean))] : [],
    favorite: src.favorite === true,
    useCount: typeof src.useCount === 'number' && Number.isFinite(src.useCount) && src.useCount >= 0 ? Math.floor(src.useCount) : 0,
    lastUsedAt: typeof src.lastUsedAt === 'number' && Number.isFinite(src.lastUsedAt) && src.lastUsedAt > 0 ? src.lastUsedAt : undefined,
  }
}

/** Merge a persisted document into the default state, ignoring unknown shapes. */
export function mergeState(target: CustomPluginState, raw: unknown): void {
  if (raw === null || typeof raw !== 'object') return
  const src = raw as Record<string, unknown>
  if (src.cfg !== undefined) target.cfg = normalizeCfg(src.cfg)
  if (Array.isArray(src.folders)) {
    const folders = normalizeFolders(src.folders)
    if (folders !== null) target.folders = folders
  }
  if (Array.isArray(src.prompts)) target.prompts = src.prompts.map(normalizePrompt).filter((item): item is PromptItem => item !== null)
  if (src.stars !== null && typeof src.stars === 'object' && !Array.isArray(src.stars)) {
    const stars = normalizeStars(src.stars)
    if (stars !== null) target.stars = stars
  }
  if (typeof src.apiKey === 'string') target.apiKey = src.apiKey
  if (src.usage !== null && typeof src.usage === 'object' && !Array.isArray(src.usage)) target.usage = normalizeUsageMap(src.usage)
}

/** Rejection caps for browser-supplied documents. A shape beyond them is
 * rejected outright — never truncated — because the client owns the whole
 * document and a partial accept would silently drop the rest. The depth cap
 * is what keeps a hostile edit from making `JSON.stringify` throw
 * `RangeError` on every later save. */
const MAX_FOLDER_DEPTH = 32
const MAX_FOLDER_NODES = 2000
const MAX_STAR_ENTRIES = 10000

function safeKeyPart(value: string): boolean {
  return value !== '__proto__' && value !== 'constructor' && value !== 'prototype'
}

/**
 * Validate a folder tree from the browser against the persisted shape:
 * unique non-empty ids, string name, and string-only id lists, bounded in
 * depth and node count. Null on any violation — the caller rejects the edit.
 */
export function normalizeFolders(raw: unknown): FolderNode[] | null {
  if (!Array.isArray(raw)) return null
  const seen = new Set<string>()
  let count = 0
  const walk = (node: unknown, depth: number): FolderNode | null => {
    if (node === null || typeof node !== 'object') return null
    const src = node as Record<string, unknown>
    if (typeof src.id !== 'string' || src.id === '' || seen.has(src.id)) return null
    if (typeof src.name !== 'string') return null
    if (!Array.isArray(src.children) || !Array.isArray(src.sessionIds) || !Array.isArray(src.workspaceIds) || !Array.isArray(src.prompts)) return null
    const strings = (value: unknown[]): string[] | null => value.every((item) => typeof item === 'string') ? [...new Set(value as string[])] : null
    const sessionIds = strings(src.sessionIds)
    const workspaceIds = strings(src.workspaceIds)
    const prompts = strings(src.prompts)
    if (sessionIds === null || workspaceIds === null || prompts === null) return null
    if (depth >= MAX_FOLDER_DEPTH) return null
    if (++count > MAX_FOLDER_NODES) return null
    seen.add(src.id)
    const children: FolderNode[] = []
    for (const child of src.children) {
      const parsed = walk(child, depth + 1)
      if (parsed === null) return null
      children.push(parsed)
    }
    return { id: src.id, name: src.name, children, sessionIds, workspaceIds, prompts }
  }
  const out: FolderNode[] = []
  for (const node of raw) {
    const parsed = walk(node, 0)
    if (parsed === null) return null
    out.push(parsed)
  }
  return out
}

/**
 * Validate a star map from the browser: session ids as safe object keys,
 * digit-string sequence keys, `true` values only, bounded total. Null on any
 * violation.
 */
export function normalizeStars(raw: unknown): StarsMap | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: StarsMap = {}
  let total = 0
  for (const [sessionId, entries] of Object.entries(raw as Record<string, unknown>)) {
    if (!safeKeyPart(sessionId)) return null
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) return null
    const clean: Record<string, boolean> = {}
    for (const [seq, value] of Object.entries(entries as Record<string, unknown>)) {
      if (value !== true || !/^\d+$/.test(seq)) return null
      if (++total > MAX_STAR_ENTRIES) return null
      clean[seq] = true
    }
    out[sessionId] = clean
  }
  return out
}

/** Retry ladder for a transiently unreadable state file (AV scan, sync
 * client, a sharing violation racing the Desktop host's rename). Same
 * cadence as the browser half's load retries, so a slow-locking file heals
 * inside the window the client is still retrying its first read. */
const LOAD_RETRY_DELAYS = [1500, 3000, 6000]

/**
 * Reject a syntactically valid document whose collections cannot be persisted
 * safely. Browser edits already pass the same gates; a hand-edited or
 * half-written file must not bypass them, or one malformed tree makes every
 * later `JSON.stringify` throw while the plugin keeps "loading" it.
 * @returns a human-readable reason, or null when the shape is safe.
 */
function validateLoadedShape(raw: unknown): string | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return 'state document is not a JSON object'
  const src = raw as Record<string, unknown>
  if (src.folders !== undefined && normalizeFolders(src.folders) === null) return 'folders tree fails the shape gate'
  if (src.stars !== undefined && normalizeStars(src.stars) === null) return 'stars map fails the shape gate'
  return null
}

/**
 * Load and merge the persisted document into `state`.
 *
 * A missing file (ENOENT) is a fresh install and resolves with defaults. A
 * corrupt or permanently unreadable file is renamed aside before defaults
 * are adopted, so the caller's immediate save cannot destroy the previous
 * bytes. Only when the file is unreadable AND cannot be moved aside does
 * this reject — the caller must then suppress saves, because persisting
 * never-loaded defaults would clobber a document that may be intact.
 */
export async function loadStateFile(
  state: CustomPluginState,
  home: string = dshHome(),
  retryDelays: readonly number[] = LOAD_RETRY_DELAYS,
): Promise<string> {
  const statePath = join(home, STATE_FILE)
  await cleanupStaleTempFiles(statePath)
  let text: string | null = null
  let mtimeMs = 0
  let size = 0
  let needsSave = false
  for (let attempt = 0; ; attempt++) {
    try {
      // One handle for fstat + read: the baseline identity and the merged
      // bytes then describe the same document even if another host saves
      // between the two calls.
      const handle = await open(statePath, 'r')
      try {
        const st = await handle.stat()
        text = await handle.readFile('utf8')
        mtimeMs = st.mtimeMs
        size = st.size
      } finally {
        await handle.close()
      }
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
        // Fresh install: keep the default snapshot as the three-way base so a
        // host that writes first while we boot is not overwritten by our
        // untouched defaults.
        needsSave = false
        break
      }
      if (attempt < retryDelays.length) {
        await new Promise((resolve) => { setTimeout(resolve, retryDelays[attempt]) })
        continue
      }
      await quarantineStateFile(statePath, error)
      needsSave = true
      break
    }
  }
  let raw: unknown = null
  if (text !== null) {
    try {
      raw = JSON.parse(text)
    } catch (error) {
      // Unrecoverable in place; keep the bytes aside and start from defaults.
      await quarantineStateFile(statePath, error)
      needsSave = true
      text = null
      raw = null
    }
  }
  if (raw !== null) {
    const shapeError = validateLoadedShape(raw)
    if (shapeError !== null) {
      // Syntactically valid but impossible to persist safely: a tree deeper
      // than the serializer can handle, or a stars map that would poison
      // future folds. Preserve the bytes aside exactly like a parse failure
      // instead of adopting a document whose next save throws forever.
      await quarantineStateFile(statePath, new Error(shapeError))
      needsSave = true
      text = null
      raw = null
    }
  }
  if (raw !== null && text !== null) mergeState(state, raw)
  // Keep the JSON document bounded even when the user has not opened the
  // usage panel for a long time.
  pruneUsage(state.usage)
  const normalizedDoc = JSON.stringify(state)
  if (raw !== null && text !== null) {
    syncBaselines.set(state, { mtimeMs, size, doc: normalizedDoc })
    needsSave = normalizedDoc !== text
  } else {
    // No on-disk document was adopted: the baseline still carries the state we
    // actually loaded so a later external write is merged section-by-section
    // instead of being mistaken for a dirty-local overwrite.
    syncBaselines.set(state, { mtimeMs: -1, size: -1, doc: normalizedDoc })
  }
  bootSaveNeeded.set(state, needsSave)
  return statePath
}

/** Whether the last load for a state produced a document that should be
 * written back immediately (normalization, prune, quarantine). A fresh
 * install resolves false: an unconditional boot save races another host that
 * wrote first on an empty home. */
const bootSaveNeeded = new WeakMap<CustomPluginState, boolean>()

export function takeBootSaveNeeded(state: CustomPluginState): boolean {
  const needed = bootSaveNeeded.get(state) === true
  bootSaveNeeded.delete(state)
  return needed
}

/**
 * Rename an unusable state document aside, pid-qualified like the atomic
 * save temp: `$DSH_HOME` is shared by every host under it, so two hosts
 * quarantining must not fight over one recovery name. A file that vanished
 * between the failed read and this rename needs no recovery copy; any other
 * rename failure propagates so the caller knows not to save defaults over a
 * document it could neither read nor preserve.
 */
async function quarantineStateFile(statePath: string, cause: unknown): Promise<void> {
  try {
    await rename(statePath, `${statePath}.corrupt-${process.pid}`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return
    throw new Error(`state file unreadable and could not be quarantined (read: ${String((cause as Error)?.message ?? cause)}; rename: ${String((error as Error)?.message ?? error)})`, { cause: error })
  }
}

/** In-flight save per state path: concurrent saves queue instead of racing on
 * the rename order. Two writers renaming one temp file is the Windows
 * EPERM/EBUSY source; queuing also coalesces naturally, because each turn
 * serializes the live document when it runs, not when it was requested. */
const saveQueues = new Map<string, Promise<void>>()

/**
 * Temp name for an atomic replace, qualified by the writing process.
 *
 * The queue above is per-process, but `$DSH_HOME` is not: dsh Web and dsh
 * Desktop both run hosts against one home (separate profiles, one `$DSH_HOME`),
 * so a fixed temp name would let the two hosts write and rename the same file
 * and hand each other a partially written document.
 */
export function tempPathFor(target: string, pid: number = process.pid): string {
  return `${target}.${pid}.tmp`
}

/** Remove pid-qualified temp files left behind by killed hosts. Only names
 * matching this exact state file (`<state>.<pid>.tmp`) are considered, and a
 * pid that is still alive is never touched, so a live host mid-save is safe. */
export async function cleanupStaleTempFiles(statePath: string): Promise<void> {
  const dir = dirname(statePath)
  const base = basename(statePath)
  const prefix = `${base}.`
  const names = await readdir(dir).catch(() => [] as string[])
  for (const name of names) {
    if (!name.startsWith(prefix) || !name.endsWith('.tmp')) continue
    const middle = name.slice(prefix.length, -4)
    if (!/^\d+$/.test(middle)) continue
    const pid = Number(middle)
    if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) continue
    if (processAlive(pid)) continue
    await rm(join(dir, name), { force: true, maxRetries: 5, retryDelay: 20 }).catch(() => { /* another cleanup won */ })
  }
}

/** Windows can hold the destination open for a moment (a virus scanner or the
 * other dsh host's read), which makes `rename` fail with EPERM/EBUSY even
 * though the temp file is complete. Retry those codes with backoff, but never
 * retry a directory in the target's place; after the last attempt write the
 * small document in place so the user's change is not lost. */
const RENAME_RETRY_MS = [30, 60, 120, 240, 480, 800] as const

interface FileIdentity { mtimeMs: number; size: number }
interface SyncBaseline {
  /** Last-seen stat identity of the document; -1 marks "was absent at load". */
  mtimeMs: number
  size: number
  /** Serialized state snapshot this process last loaded or wrote. */
  doc: string
}

async function fileIdentity(path: string): Promise<FileIdentity | null> {
  const st = await stat(path).catch(() => null)
  return st !== null ? { mtimeMs: st.mtimeMs, size: st.size } : null
}

async function replaceStateFile(tmpPath: string, statePath: string, doc: string): Promise<FileIdentity | null> {
  // Capture the temp identity before the rename. Renaming preserves it, and
  // stating the destination afterwards could observe a later external write
  // (or fail) and record a baseline that claims another file's version.
  const tmpStat = await fileIdentity(tmpPath)
  let lastError: unknown = null
  for (let attempt = 0; attempt <= RENAME_RETRY_MS.length; attempt++) {
    try {
      await rename(tmpPath, statePath)
      return tmpStat ?? await fileIdentity(statePath)
    } catch (error) {
      lastError = error
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') throw error
      const target = await stat(statePath).catch(() => null)
      if (target?.isDirectory() === true) throw error
      if (attempt === RENAME_RETRY_MS.length) break
      await new Promise((resolve) => setTimeout(resolve, RENAME_RETRY_MS[attempt]))
    }
  }
  try {
    await writeFile(statePath, doc, 'utf8')
    if (await readFile(statePath, 'utf8') !== doc) throw lastError
    await rm(tmpPath, { force: true }).catch(() => { /* nothing left to clean */ })
    return await fileIdentity(statePath) ?? tmpStat
  } catch (error) {
    throw lastError ?? error
  }
}

/** Cross-process lock around read-merge-write. `$DSH_HOME` is shared by dsh
 * Web and Desktop hosts, so the per-process queue alone cannot stop two hosts
 * from reading the same baseline and overwriting each other's updates. */
const LOCK_SUFFIX = '.lock'
const LOCK_STALE_MS = 30_000
const LOCK_TIMEOUT_MS = 30_000
const LOCK_RETRY_BASE_MS = 2
const LOCK_RETRY_CAP_MS = 30

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

function parseLockOwner(text: string): number | null {
  try {
    const parsed = JSON.parse(text) as { pid?: unknown }
    return typeof parsed?.pid === 'number' && Number.isInteger(parsed.pid) && parsed.pid > 0 ? parsed.pid : null
  } catch {
    return null
  }
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM'
  }
}

async function acquireStateLock(statePath: string): Promise<() => Promise<void>> {
  const lockPath = `${statePath}${LOCK_SUFFIX}`
  const deadline = Date.now() + LOCK_TIMEOUT_MS
  for (;;) {
    let handle
    try {
      handle = await open(lockPath, 'wx')
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error
      const st = await stat(lockPath).catch(() => null)
      if (st !== null) {
        let stale = Date.now() - st.mtimeMs > LOCK_STALE_MS
        if (!stale) {
          const owner = parseLockOwner(await readFile(lockPath, 'utf8').catch(() => ''))
          if (owner !== null && !processAlive(owner)) stale = true
        }
        if (stale) {
          await rm(lockPath, { force: true, maxRetries: 5, retryDelay: 20 }).catch(() => {})
          continue
        }
      }
      if (Date.now() >= deadline) throw new Error(`timed out waiting for state lock: ${lockPath}`)
      const delay = Math.min(LOCK_RETRY_CAP_MS, LOCK_RETRY_BASE_MS + Math.floor(Math.random() * (LOCK_RETRY_CAP_MS / 2)))
      await sleep(delay)
      continue
    }
    try {
      await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }), 'utf8')
    } catch (error) {
      await handle.close().catch(() => {})
      await rm(lockPath, { force: true, maxRetries: 5, retryDelay: 20 }).catch(() => {})
      throw error
    }
    await handle.close().catch(() => {})
    let released = false
    return async () => {
      if (released) return
      released = true
      await rm(lockPath, { force: true, maxRetries: 5, retryDelay: 20 }).catch(() => {})
    }
  }
}

export interface SaveStateOptions {
  /** Diagnostic sink for an external document that could not be merged. */
  onDiag?: (message: string) => void
}

/** Atomically persist the state document. Saves to the same path are
 * serialized: a caller awaits its own turn's completion, a failed turn never
 * poisons the queue behind it. A cross-process lock makes the
 * read-merge-write cycle atomic across hosts; before writing, another host's
 * changes since this process last loaded or saved are merged back in (see
 * `mergeExternalChanges`). */
export function saveStateFile(state: CustomPluginState, home: string = dshHome(), options?: SaveStateOptions): Promise<void> {
  const statePath = join(home, STATE_FILE)
  const turn = (saveQueues.get(statePath) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      await mkdir(dirname(statePath), { recursive: true })
      const release = await acquireStateLock(statePath)
      try {
        await cleanupStaleTempFiles(statePath)
        await mergeExternalChanges(state, statePath, options?.onDiag)
        const doc = JSON.stringify(state)
        const tmpPath = tempPathFor(statePath)
        let identity: FileIdentity | null
        try {
          await writeFile(tmpPath, doc, 'utf8')
          identity = await replaceStateFile(tmpPath, statePath, doc)
        } catch (error) {
          // A pid-qualified temp would otherwise survive a failed turn and accumulate.
          await rm(tmpPath, { force: true }).catch(() => { /* the rename may have landed; nothing left to clean */ })
          throw error
        }
        // Record what this process just made the file look like, so the next
        // turn can tell its own writes from another host's. If the identity
        // cannot be observed, use a never-matching stat instead of `null` and
        // keep the doc snapshot: the next save must still merge against it.
        syncBaselines.set(state, identity !== null
          ? { mtimeMs: identity.mtimeMs, size: identity.size, doc }
          : { mtimeMs: -1, size: -1, doc })
      } finally {
        await release()
      }
    })
  saveQueues.set(statePath, turn)
  return turn.finally(() => {
    if (saveQueues.get(statePath) === turn) saveQueues.delete(statePath)
  })
}

/** Per-state-object view of the on-disk document this process last saw: its
 * stat identity and its serialized bytes. `$DSH_HOME` is shared by every dsh
 * host under it (Web + Desktop), so a save must first notice whether another
 * host wrote the file since. Keying by the state object keeps two in-process
 * host instances (tests, plugin reload) from sharing one baseline. No entry
 * at all marks "never loaded through this module", where a direct save keeps
 * the plain last-writer-wins behavior. */
const syncBaselines = new WeakMap<CustomPluginState, SyncBaseline>()

/**
 * Fold another host's writes back in before this process saves over them.
 *
 * Each host holds the whole document in memory, so an unchecked save is
 * last-writer-wins and silently discards the other host's usage folds and
 * config edits. When the file's stat identity no longer matches what this
 * process last wrote or loaded, the current bytes are re-read and three-way
 * merged against the last-saved snapshot: sections this process has not
 * touched adopt the external version, the usage ledger unions arithmetically
 * (`theirs + ours − base` per counter — exact for two hosts that both
 * started from `base`), and locally-dirty sections keep the local version.
 *
 * The stat fast path misses only a same-instant, same-length rewrite by
 * another host. An unreadable or undecodable external document falls back to
 * the plain overwrite — the boot-time quarantine remains the backstop for
 * the destructive case.
 */
async function mergeExternalChanges(state: CustomPluginState, statePath: string, onDiag?: (message: string) => void): Promise<void> {
  const baseline = syncBaselines.get(state)
  if (baseline === undefined) return
  const st = await stat(statePath).catch(() => null)
  if (st === null) return // absent (or vanishing mid-check): nothing to merge
  if (baseline.mtimeMs >= 0 && st.mtimeMs === baseline.mtimeMs && st.size === baseline.size) return
  const text = await readFile(statePath, 'utf8').catch(() => null)
  if (text === null) return
  let theirs: unknown
  try {
    theirs = JSON.parse(text)
  } catch {
    onDiag?.('external state document is not valid JSON; merge skipped')
    return
  }
  if (theirs === null || typeof theirs !== 'object') {
    onDiag?.('external state root is not an object; merge skipped')
    return
  }
  if (Array.isArray(theirs)) {
    onDiag?.('external state root is an array; merge skipped')
    return
  }
  mergeThreeWay(state, safeParse(baseline.doc), theirs as Record<string, unknown>, onDiag)
}

function safeParse(text: string): CustomPluginState | null {
  try {
    return JSON.parse(text) as CustomPluginState
  } catch {
    return null
  }
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function mergeThreeWay(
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

const USAGE_COUNTER_KEYS = ['in', 'out', 'cacheIn', 'cacheW', 'reason', 'calls', 'peakIn', 'peakCacheIn', 'peakCacheW', 'peakOut'] as const

function counterOf(row: UsageRow | undefined, key: (typeof USAGE_COUNTER_KEYS)[number]): number {
  const value = row?.[key]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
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
