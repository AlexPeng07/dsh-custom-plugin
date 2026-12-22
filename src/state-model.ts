/**
 * Pure state-document model: defaults, shape validation and persistence
 * normalization for dsh-custom-plugin. No filesystem or Cordis access.
 * @module @alexpeng/dsh-custom-plugin/state-model
 */

import { BG_FX_ASCII_PRESETS, BG_FX_SHADER_STYLES, BG_PALETTE_NAMES, DEFAULT_CONFIG, type BgFxPreset, type CustomPluginConfig, type CustomPluginState, type FolderNode, type PromptItem, type StarsMap } from './protocol.ts'
import { normalizeUsageMap } from './shared/usage.ts'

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
  // Legacy `globalGlass` was folded into the single master `glass` switch:
  // host surfaces always follow glass now. Read an old document that only had
  // `globalGlass` so its on/off intent is kept, and drop the retired key from
  // the normalized document (it is not in DEFAULT_CONFIG). A missing legacy
  // field never resets the other stored values to defaults.
  if (src.glass === undefined && typeof src.globalGlass === 'boolean') cfg.glass = src.globalGlass
  // Background mode is an enum, not "any string". A missing key uses the
  // factory default (无颜色 + 鲨群 → 'ascii'); a Phase 1 archive stored it as a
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
  // One-time migration of the old factory-default palette: earlier installs
  // wrote '天青灰' into the document (even when the user never picked a color),
  // so a legacy document without the explicit user-pick marker resets to the
  // neutral 'default' (follows host theme). Idempotent: 'default' never matches
  // again; a real pick writes bgPicked:true and is preserved, and other palette
  // names are never touched.
  if (cfg.bg === '天青灰' && cfg.bgPicked !== true) cfg.bg = 'default'
  // Unknown palette names follow the host instead of silently staining the shell.
  if (cfg.bg !== 'default' && (cfg.bg === undefined || !(BG_PALETTE_NAMES as readonly string[]).includes(cfg.bg))) cfg.bg = 'default'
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
