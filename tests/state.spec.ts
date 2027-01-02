/**
 * Unit tests for the state document: default shape, config normalization
 * (retired keys dropped), and merge semantics.
 * @module @alexpeng/dsh-custom-plugin/tests/state
 */

import { describe, expect, it } from 'vitest'
import { mkdir, readdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanupStaleTempFiles, defaultState, loadStateFile, mergeState, normalizeCfg, normalizeFolders, normalizeStars, saveStateFile, STATE_FILE, tempPathFor } from '../src/state.ts'
import { DEFAULT_CONFIG, type UsageRow } from '../src/protocol.ts'
import { dayKey } from '../src/shared/usage.ts'

/** A full ledger row; the sync arithmetic touches every counter. */
function fullRow(over: Partial<UsageRow>): UsageRow {
  return { in: 0, out: 0, cacheIn: 0, cacheW: 0, reason: 0, calls: 0, peakIn: 0, peakCacheIn: 0, peakCacheW: 0, peakOut: 0, peakSplitKnown: true, ...over }
}

describe('defaultState', () => {
  it('starts with the default config and empty collections', () => {
    const state = defaultState()
    expect(state.cfg).toEqual(DEFAULT_CONFIG)
    expect(state.folders).toEqual([])
    expect(state.prompts).toEqual([])
    expect(state.stars).toEqual({})
    expect(state.apiKey).toBe('')
    expect(state.usage).toEqual({})
  })
})

describe('normalizeCfg', () => {
  it('drops retired keys and keeps typed defaults', () => {
    const cfg = normalizeCfg({ bg: '雾蓝', weather: 'snow', clouds: true, wind: 3, glass: 'yes' })
    expect(cfg.bg).toBe('雾蓝')
    expect(cfg.weather).toBe('snow')
    expect((cfg as Record<string, unknown>).clouds).toBeUndefined()
    expect((cfg as Record<string, unknown>).wind).toBeUndefined()
    // Non-boolean value for a boolean key falls back to the default.
    expect(cfg.glass).toBe(DEFAULT_CONFIG.glass)
  })

  it('accepts only known keys', () => {
    const cfg = normalizeCfg({ antiScroll: true, bogus: 'x' })
    expect(cfg.antiScroll).toBe(true)
    expect((cfg as Record<string, unknown>).bogus).toBeUndefined()
  })

  it('drops retired keys instead of persisting them', () => {
    const cfg = normalizeCfg({ timeline: false, timelineLeft: true, starsOnly: true, quote: true })
    expect((cfg as Record<string, unknown>).timeline).toBeUndefined()
    expect((cfg as Record<string, unknown>).timelineLeft).toBeUndefined()
    expect((cfg as Record<string, unknown>).starsOnly).toBeUndefined()
    expect((cfg as Record<string, unknown>).quote).toBeUndefined()
  })

  it('reads the retired globalGlass field into the unified glass switch and drops it', () => {
    // A full old document keeps its master glass choice; the retired key is
    // not persisted anymore and never resets other fields to defaults.
    const full = normalizeCfg({ bg: '雾蓝', glass: true, glassMode: 'liquid', globalGlass: false })
    expect(full.glass).toBe(true)
    expect(full.glassMode).toBe('liquid')
    expect(full.bg).toBe('雾蓝')
    expect((full as Record<string, unknown>).globalGlass).toBeUndefined()
    // A partial legacy document that only stored globalGlass keeps its intent.
    expect(normalizeCfg({ globalGlass: false }).glass).toBe(false)
    expect(normalizeCfg({ globalGlass: true }).glass).toBe(true)
    // Missing legacy fields use the shipped defaults without errors.
    expect(normalizeCfg({}).glass).toBe(true)
    expect(normalizeCfg({}).glassMode).toBe('frost')
  })

  it('normalizes numeric budget fields', () => {
    expect(normalizeCfg({ monthlyBudgetCny: 120, budgetWarningPercent: 75 })).toMatchObject({ monthlyBudgetCny: 120, budgetWarningPercent: 75 })
    expect(normalizeCfg({ monthlyBudgetCny: '120' }).monthlyBudgetCny).toBe(0)
    expect(normalizeCfg({ monthlyBudgetCny: -1, budgetWarningPercent: 0 }).budgetWarningPercent).toBe(1)
    expect(normalizeCfg({ monthlyBudgetCny: -1, budgetWarningPercent: 101 })).toMatchObject({ monthlyBudgetCny: 0, budgetWarningPercent: 100 })
  })

  it('migrates the old un-picked default 天青灰 to neutral once, preserving real picks', () => {
    // Legacy documents written by earlier versions carry the old factory
    // default without any user-pick marker: reset to 无颜色 / follow host.
    const legacy = normalizeCfg({ bg: '天青灰', glassMode: 'liquid' })
    expect(legacy.bg).toBe('default')
    expect(legacy.glassMode).toBe('liquid')
    // Idempotent: normalizing the migrated document again keeps 'default'.
    expect(normalizeCfg(legacy).bg).toBe('default')
    // An explicit pick (bgPicked: true) is never overwritten.
    const picked = normalizeCfg({ bg: '天青灰', bgPicked: true })
    expect(picked.bg).toBe('天青灰')
    expect(picked.bgPicked).toBe(true)
    // Other palette choices are preserved even without the new marker.
    expect(normalizeCfg({ bg: '雾蓝' }).bg).toBe('雾蓝')
    // Unknown palette names follow the host instead of staining the shell.
    expect(normalizeCfg({ bg: 'no-such-palette' }).bg).toBe('default')
    expect(normalizeCfg({ bg: 'no-such-palette', bgPicked: true }).bg).toBe('default')
  })

  it('defaults the background to 无颜色 + 鲨群 and accepts only the mode enum', () => {
    // A fresh document leaves the palette on neutral (no color) instead of
    // activating a coloured family the user never selected.
    const fresh = normalizeCfg({})
    expect(fresh.bg).toBe('default')
    expect(fresh.bgFx).toBe('ascii')
    expect(fresh.bgFxPreset).toBe('sharks')
    expect(fresh.bgAsciiPreset).toBe('sharks')
    expect(normalizeCfg({ bgFx: 'ascii' }).bgFx).toBe('ascii')
    expect(normalizeCfg({ bgFx: 'shader' }).bgFx).toBe('shader')
    expect(normalizeCfg({ bgFx: 'none' }).bgFx).toBe('none')
    // They may store a Phase 1 boolean; that on/off choice must survive.
    expect(normalizeCfg({ bgFx: true }).bgFx).toBe('ascii')
    expect(normalizeCfg({ bgFx: false }).bgFx).toBe('none')
    // Anything outside the enum is not a mode and must stay off.
    expect(normalizeCfg({ bgFx: 'yes' }).bgFx).toBe('none')
    expect(normalizeCfg({ bgFx: { preset: 'aurora' } }).bgFx).toBe('none')
  })

  it('accepts only the preset enum and defaults it to sharks', () => {
    expect(normalizeCfg({}).bgFxPreset).toBe('sharks')
    expect(normalizeCfg({ bgFxPreset: 'sharks' }).bgFxPreset).toBe('sharks')
    expect(normalizeCfg({ bgFxPreset: 'reef' }).bgFxPreset).toBe('reef')
    for (const preset of ['night', 'turtle', 'manta', 'dolphin', 'seahorse', 'hammerhead', 'koi', 'starlings', 'fireflies', 'city', 'servers']) {
      expect(normalizeCfg({ bgFxPreset: preset }).bgFxPreset).toBe(preset)
    }
    // Retired or foreign ids degrade to the default instead of mounting an
    // unknown scene.
    expect(normalizeCfg({ bgFxPreset: 'clouds' }).bgFxPreset).toBe('sharks')
    expect(normalizeCfg({ bgFxPreset: 'whale' }).bgFxPreset).toBe('sharks')
    expect(normalizeCfg({ bgFxPreset: 3 }).bgFxPreset).toBe('sharks')
    // Presets removed in 0.14.6 safely fall back to the default sharks.
    for (const removed of ['jellyfish', 'robots', 'dog', 'tang']) {
      expect(normalizeCfg({ bgFx: 'ascii', bgFxPreset: removed }).bgFxPreset, removed).toBe('sharks')
      expect(normalizeCfg({ bgAsciiPreset: removed }).bgAsciiPreset, removed).toBe('sharks')
    }
  })

  it('resets the flat preset into the active tier namespace', () => {
    // Shader tier defaults to mesh and accepts only its own styles.
    expect(normalizeCfg({ bgFx: 'shader' }).bgFxPreset).toBe('mesh')
    expect(normalizeCfg({ bgFx: 'shader', bgFxPreset: 'grain' }).bgFxPreset).toBe('grain')
    expect(normalizeCfg({ bgFx: 'shader', bgFxPreset: 'warp' }).bgFxPreset).toBe('warp')
    expect(normalizeCfg({ bgFx: 'shader', bgFxPreset: 'dither' }).bgFxPreset).toBe('dither')
    expect(normalizeCfg({ bgFx: 'shader', bgFxPreset: 'neuro' }).bgFxPreset).toBe('neuro')
    for (const removed of ['rays', 'swirl', 'metaballs', 'voronoi', 'spiral']) {
      expect(normalizeCfg({ bgFx: 'shader', bgFxPreset: removed }).bgFxPreset, removed).toBe('mesh')
      expect(normalizeCfg({ bgShaderPreset: removed }).bgShaderPreset, removed).toBe('mesh')
    }
    expect(normalizeCfg({ bgFx: 'shader', bgFxPreset: 'flow' }).bgFxPreset).toBe('mesh')
    expect(normalizeCfg({ bgFx: 'shader', bgFxPreset: 'liquid' }).bgFxPreset).toBe('mesh')
    expect(normalizeCfg({ bgFx: 'shader', bgFxPreset: 'clouds' }).bgFxPreset).toBe('mesh')
    // A character mode never carries a shader id, including the default mode.
    expect(normalizeCfg({ bgFx: 'ascii', bgFxPreset: 'grain' }).bgFxPreset).toBe('sharks')
    expect(normalizeCfg({ bgFxPreset: 'liquid' }).bgFxPreset).toBe('sharks')
  })

  it('accepts only the strength enum and defaults it to standard', () => {    // Documents written before the strength knob land on the calibrated value.
    expect(normalizeCfg({}).bgStrength).toBe('standard')
    for (const level of ['soft', 'standard', 'strong']) {
      expect(normalizeCfg({ bgStrength: level }).bgStrength).toBe(level)
    }
    expect(normalizeCfg({ bgStrength: 'loud' }).bgStrength).toBe('standard')
    expect(normalizeCfg({ bgStrength: 2 }).bgStrength).toBe('standard')
    // Strength is tier-independent: it scales the same per-theme ink delta.
    expect(normalizeCfg({ bgFx: 'none', bgStrength: 'strong' }).bgStrength).toBe('strong')
    expect(normalizeCfg({ bgFx: 'shader', bgStrength: 'soft' }).bgStrength).toBe('soft')
  })

  it('defaults the calm-zone toggle to on and only accepts a real boolean', () => {
    // A document written before the toggle existed keeps the shipped
    // behaviour, with no migration prompt and no write on first read.
    expect(normalizeCfg({}).bgFocus).toBe(true)
    expect(normalizeCfg({ bgFx: 'ascii' }).bgFocus).toBe(true)
    expect(normalizeCfg({ bgFocus: false }).bgFocus).toBe(false)
    // A hand-edited string or number is not a boolean: fall back to on rather
    // than letting `'false'` read as truthy and `0` as off.
    expect(normalizeCfg({ bgFocus: 'false' }).bgFocus).toBe(true)
    expect(normalizeCfg({ bgFocus: 0 }).bgFocus).toBe(true)
  })

  it('remembers each tier last preset and seeds it from legacy state', () => {
    expect(normalizeCfg({}).bgAsciiPreset).toBe('sharks')
    expect(normalizeCfg({}).bgShaderPreset).toBe('mesh')
    const ascii = normalizeCfg({ bgFxPreset: 'reef' })
    expect(ascii.bgAsciiPreset).toBe('reef')
    expect(ascii.bgShaderPreset).toBe('mesh')
    const shader = normalizeCfg({ bgFx: 'shader', bgFxPreset: 'grain' })
    expect(shader.bgShaderPreset).toBe('grain')
    expect(shader.bgAsciiPreset).toBe('sharks')
    // A valid active preset wins; an invalid one uses the tier's memory.
    expect(normalizeCfg({ bgFx: 'ascii', bgFxPreset: 'koi', bgAsciiPreset: 'turtle' }).bgFxPreset).toBe('koi')
    expect(normalizeCfg({ bgFx: 'ascii', bgFxPreset: 'mesh', bgAsciiPreset: 'turtle' }).bgFxPreset).toBe('turtle')
    expect(normalizeCfg({ bgAsciiPreset: 'nope' }).bgAsciiPreset).toBe('sharks')
    expect(normalizeCfg({ bgShaderPreset: 'warp' }).bgShaderPreset).toBe('warp')
  })

  it('defaults the lagoon duotone switch to off and only accepts booleans', () => {
    expect(normalizeCfg({}).bgLagoonInk).toBe(false)
    expect(normalizeCfg({ bgLagoonInk: true }).bgLagoonInk).toBe(true)
    expect(normalizeCfg({ bgLagoonInk: 'true' }).bgLagoonInk).toBe(false)
  })
})

describe('mergeState', () => {
  it('merges persisted documents into the default state', () => {
    const state = defaultState()
    mergeState(state, {
      cfg: { bg: '石板蓝' },
      folders: [{ id: 'f1', name: '工作', children: [], sessionIds: [], workspaceIds: [], prompts: [] }],
      prompts: [{ id: 'p1', name: '周报', text: '写周报' }],
      stars: { s1: { 12: true } },
      apiKey: 'sk-test',
      usage: { '2026-08-22': { 'deepseek-v4-flash': { in: 1, out: 2, cacheIn: 0, cacheW: 0, reason: 0, calls: 1 } } },
    })
    expect(state.cfg.bg).toBe('石板蓝')
    expect(state.folders).toHaveLength(1)
    expect(state.prompts[0].name).toBe('周报')
    expect(state.prompts[0]).toMatchObject({ tags: [], favorite: false, useCount: 0 })
    expect(state.stars.s1[12]).toBe(true)
    expect(state.apiKey).toBe('sk-test')
    expect(state.usage['2026-08-22']['deepseek-v4-flash'].in).toBe(1)
  })

  it('ignores malformed input without throwing', () => {
    const state = defaultState()
    mergeState(state, null)
    mergeState(state, 'garbage')
    mergeState(state, { cfg: 42, folders: 'nope' })
    expect(state.cfg).toEqual(DEFAULT_CONFIG)
    expect(state.folders).toEqual([])
  })

  it('rejects wrong collection shapes and non-string keys without touching defaults', () => {
    const state = defaultState()
    mergeState(state, {
      stars: ['not', 'a', 'map'],
      usage: ['not', 'a', 'map'],
      apiKey: 12345,
      prompts: 'nope',
      unknownTopLevel: { kept: false },
    })
    expect(state.stars).toEqual({})
    expect(state.usage).toEqual({})
    expect(state.apiKey).toBe('')
    expect(state.prompts).toEqual([])
    expect((state as unknown as Record<string, unknown>).unknownTopLevel).toBeUndefined()
  })
})

describe('loadStateFile', () => {
  it('loads and merges the persisted document', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'custom-plugin-state-'))
    try {
      const home = join(dir, 'home')
      await mkdir(home, { recursive: true })
      // The ledger prunes anything older than its 90-day window, so the fixture
      // day has to move with the calendar instead of sitting at a frozen date.
      const today = dayKey()
      await writeFile(join(home, 'custom-plugin-state.json'), JSON.stringify({
        cfg: { bg: '雾蓝' },
        usage: { [today]: { 'deepseek-chat': { in: 9, out: 9, cacheIn: 0, cacheW: 0, reason: 0, calls: 1 } } },
      }))
      const state = defaultState()
      const path = await loadStateFile(state, home)
      expect(path).toBe(join(home, 'custom-plugin-state.json'))
      expect(state.cfg.bg).toBe('雾蓝')
      expect(state.usage[today]['deepseek-chat'].in).toBe(9)
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('keeps defaults when no persisted document exists', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'custom-plugin-state-'))
    try {
      const state = defaultState()
      const path = await loadStateFile(state, join(dir, 'home'))
      expect(path).toBe(join(dir, 'home', 'custom-plugin-state.json'))
      expect(state.cfg).toEqual(DEFAULT_CONFIG)
      expect(state.folders).toEqual([])
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})

describe('loadStateFile failure handling', () => {
  it('quarantines a corrupt document aside instead of silently adopting defaults over it', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-corrupt-'))
    try {
      const statePath = join(home, STATE_FILE)
      const garbage = '{ "cfg": '
      await writeFile(statePath, garbage, 'utf8')
      const state = defaultState()
      expect(await loadStateFile(state, home, [])).toBe(statePath)
      // Defaults were adopted, but the original bytes survive aside,
      // pid-qualified so two hosts sharing one home cannot fight over the
      // recovery name — the caller may then save without destroying them.
      expect(state.cfg).toEqual(DEFAULT_CONFIG)
      expect(await readFile(`${statePath}.corrupt-${process.pid}`, 'utf8')).toBe(garbage)
      expect(await readdir(home)).toEqual([`${STATE_FILE}.corrupt-${process.pid}`])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('quarantines an unreadable document after the retry ladder exhausts', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-unreadable-'))
    try {
      // A directory at the state path fails readFile without ENOENT on every
      // platform (EISDIR on POSIX, EPERM on Windows) — the stand-in for an
      // AV-held or sync-client-locked file that never unlocks.
      const statePath = join(home, STATE_FILE)
      await mkdir(statePath)
      const state = defaultState()
      expect(await loadStateFile(state, home, [])).toBe(statePath)
      expect(state.cfg).toEqual(DEFAULT_CONFIG)
      expect(await readdir(home)).toEqual([`${STATE_FILE}.corrupt-${process.pid}`])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('quarantines a syntactically valid document whose folder tree fails the shape gate', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-shape-'))
    try {
      const statePath = join(home, STATE_FILE)
      // This is exactly the document that used to load and then make every
      // save throw: JSON is valid, but the depth exceeds MAX_FOLDER_DEPTH.
      let node: Record<string, unknown> = { id: 'leaf', name: 'leaf', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
      for (let i = 0; i < 40; i++) {
        node = { id: `f${i}`, name: `f${i}`, children: [node], sessionIds: [], workspaceIds: [], prompts: [] }
      }
      const document = JSON.stringify({ cfg: { bg: '雾蓝' }, folders: [node] })
      await writeFile(statePath, document, 'utf8')
      const state = defaultState()
      expect(await loadStateFile(state, home, [])).toBe(statePath)
      expect(state.cfg).toEqual(DEFAULT_CONFIG)
      expect(state.folders).toEqual([])
      expect(await readFile(`${statePath}.corrupt-${process.pid}`, 'utf8')).toBe(document)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('quarantines a syntactically valid document whose stars map fails the shape gate', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-stars-'))
    try {
      const statePath = join(home, STATE_FILE)
      const document = JSON.stringify({ stars: ['not', 'a', 'map'] })
      await writeFile(statePath, document, 'utf8')
      const state = defaultState()
      expect(await loadStateFile(state, home, [])).toBe(statePath)
      expect(state.stars).toEqual({})
      expect(await readFile(`${statePath}.corrupt-${process.pid}`, 'utf8')).toBe(document)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('retries a transient read failure and merges once the file recovers', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-transient-'))
    try {
      const statePath = join(home, STATE_FILE)
      await mkdir(statePath)
      // Heal the path (blocking directory -> valid document) well before the
      // one retry fires, so the ladder's second read finds real content.
      setTimeout(() => {
        void rm(statePath, { recursive: true, force: true })
          .then(() => writeFile(statePath, JSON.stringify({ cfg: { bg: '雾蓝' } }), 'utf8'))
          .catch(() => { /* a failed heal fails the merge assertion below */ })
      }, 10)
      const state = defaultState()
      await loadStateFile(state, home, [250])
      expect(state.cfg.bg).toBe('雾蓝')
      expect((await readdir(home)).filter((name) => name !== STATE_FILE)).toEqual([])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('rejects and leaves the document untouched when quarantine itself fails', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-quarantine-fail-'))
    try {
      const statePath = join(home, STATE_FILE)
      const garbage = '{ broken'
      await writeFile(statePath, garbage, 'utf8')
      // A non-empty directory squatting on the recovery name makes the
      // quarantine rename fail on every platform; the loader must then
      // reject so its caller keeps the host read-only instead of saving
      // defaults over the file it could not read.
      await mkdir(join(`${statePath}.corrupt-${process.pid}`, 'blocked'), { recursive: true })
      const state = defaultState()
      await expect(loadStateFile(state, home, [])).rejects.toThrow()
      expect(await readFile(statePath, 'utf8')).toBe(garbage)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})

describe('saveStateFile cross-host sync', () => {
  it('merges another host\'s writes back in instead of overwriting them', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-sync-'))
    try {
      const statePath = join(home, STATE_FILE)
      // Keep the ledger days inside the 90-day retention window relative to
      // today so the prune on load cannot age the fixture out.
      const dayA = dayKey(Date.now() - 2 * 86_400_000)
      const dayB = dayKey(Date.now() - 86_400_000)
      const f1 = { id: 'f1', name: '工作', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
      const f2 = { id: 'f2', name: '桌面', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
      // What this host booted from.
      await writeFile(statePath, JSON.stringify({ folders: [f1] }), 'utf8')
      const state = defaultState()
      await loadStateFile(state, home, [])
      // The other host saves while this one is running: its own usage day and
      // a folder created in its GUI.
      await writeFile(statePath, JSON.stringify({
        folders: [f1, f2],
        usage: { [dayA]: { 'deepseek-chat': fullRow({ in: 10, calls: 1 }) } },
      }), 'utf8')
      // Local progress: a config edit (dirty section) and a usage day of our own.
      state.cfg.bg = '石板蓝'
      state.usage[dayB] = { 'deepseek-chat': fullRow({ in: 7, calls: 1 }) }
      await saveStateFile(state, home)
      const saved = JSON.parse(await readFile(statePath, 'utf8')) as { cfg?: { bg?: string }; folders?: unknown[]; usage?: Record<string, Record<string, UsageRow>> }
      // The untouched folders section adopts the external version instead of
      // reverting it; the locally-dirty config keeps the local edit.
      expect(saved.folders).toHaveLength(2)
      expect(saved.cfg?.bg).toBe('石板蓝')
      // Both hosts' usage days survive the save.
      expect(saved.usage?.[dayA]?.['deepseek-chat']?.in).toBe(10)
      expect(saved.usage?.[dayB]?.['deepseek-chat']?.in).toBe(7)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('unions two hosts\' concurrent additions to the same usage row exactly', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-sync-row-'))
    try {
      const statePath = join(home, STATE_FILE)
      const day = dayKey(Date.now() - 86_400_000)
      // The shared base both hosts last saved.
      await writeFile(statePath, JSON.stringify({ usage: { [day]: { 'deepseek-chat': fullRow({ in: 10, calls: 2 }) } } }), 'utf8')
      const state = defaultState()
      await loadStateFile(state, home, [])
      // The other host folded +5 in / +1 call since the base. The extra
      // top-level field changes the file size: the save path's mtime+size
      // fast path intentionally skips same-size, same-instant rewrites (that
      // narrow window is documented on mergeExternalChanges), and a test must
      // not depend on two filesystem writes landing in different milliseconds.
      await writeFile(statePath, JSON.stringify({ usage: { [day]: { 'deepseek-chat': fullRow({ in: 15, calls: 3 }) } }, marker: 'external' }), 'utf8')
      // This host folded +3 in / +1 call since the base.
      const row = state.usage[day]['deepseek-chat']
      row.in = 13
      row.calls = 3
      await saveStateFile(state, home)
      const saved = JSON.parse(await readFile(statePath, 'utf8')) as { usage?: Record<string, Record<string, UsageRow>> }
      // theirs + ours − base per counter: (15+13−10) in, (3+3−2) calls.
      expect(saved.usage?.[day]?.['deepseek-chat']?.in).toBe(18)
      expect(saved.usage?.[day]?.['deepseek-chat']?.calls).toBe(4)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('saves over a fresh install without a merge attempt', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-sync-fresh-'))
    try {
      const state = defaultState()
      await loadStateFile(state, home, [])
      state.cfg.bg = '雾蓝'
      await saveStateFile(state, home)
      const saved = JSON.parse(await readFile(join(home, STATE_FILE), 'utf8')) as { cfg?: { bg?: string } }
      expect(saved.cfg?.bg).toBe('雾蓝')
      expect((await readdir(home)).filter((name) => name !== STATE_FILE)).toEqual([])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('does not let a host that booted from an empty home overwrite the first writer', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-sync-boot-'))
    try {
      const f1 = { id: 'f1', name: '工作', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
      const p1 = { id: 'p1', name: '周报', text: '写周报' }
      // Both hosts boot while the home is still empty (the dual-host startup race).
      const hostA = defaultState()
      const hostB = defaultState()
      await loadStateFile(hostA, home, [])
      await loadStateFile(hostB, home, [])
      hostA.cfg.bg = '雾蓝'
      hostA.folders = [f1]
      hostA.prompts = [p1]
      await saveStateFile(hostA, home)
      // B has not edited anything; saving its untouched defaults must adopt A's data.
      await saveStateFile(hostB, home)
      const saved = JSON.parse(await readFile(join(home, STATE_FILE), 'utf8')) as {
        cfg?: { bg?: string }
        folders?: Array<{ id: string }>
        prompts?: Array<{ id: string }>
      }
      expect(saved.cfg?.bg).toBe('雾蓝')
      expect(saved.folders?.map((f) => f.id)).toEqual(['f1'])
      expect(saved.prompts?.map((p) => p.id)).toEqual(['p1'])
      expect(hostB.cfg.bg).toBe('雾蓝')
      expect(hostB.folders.map((f) => f.id)).toEqual(['f1'])
      expect(hostB.prompts.map((p) => p.id)).toEqual(['p1'])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('keeps local cfg and usage when an external document omits those sections', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-sync-missing-'))
    try {
      const statePath = join(home, STATE_FILE)
      const today = dayKey()
      await writeFile(statePath, JSON.stringify({
        cfg: { bg: '雾蓝' },
        usage: { [today]: { 'deepseek-chat': fullRow({ in: 9, calls: 1 }) } },
      }), 'utf8')
      const state = defaultState()
      await loadStateFile(state, home, [])
      // Another host writes a partial document with only a folder section.
      const f2 = { id: 'f2', name: '桌面', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
      await writeFile(statePath, JSON.stringify({ folders: [f2], marker: 'external-doc' }), 'utf8')
      await saveStateFile(state, home)
      const saved = JSON.parse(await readFile(statePath, 'utf8')) as {
        cfg?: { bg?: string }
        folders?: Array<{ id: string }>
        usage?: Record<string, Record<string, UsageRow>>
      }
      expect(saved.cfg?.bg).toBe('雾蓝')
      expect(saved.usage?.[today]?.['deepseek-chat']?.in).toBe(9)
      expect(saved.folders?.map((f) => f.id)).toEqual(['f2'])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('rejects an external document with a non-object root and reports a diagnostic', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-sync-root-'))
    try {
      const statePath = join(home, STATE_FILE)
      const today = dayKey()
      await writeFile(statePath, JSON.stringify({
        cfg: { bg: '雾蓝' },
        usage: { [today]: { 'deepseek-chat': fullRow({ in: 5, calls: 1 }) } },
      }), 'utf8')
      const state = defaultState()
      await loadStateFile(state, home, [])
      await writeFile(statePath, '[]', 'utf8')
      const diags: string[] = []
      await saveStateFile(state, home, { onDiag: (line) => diags.push(line) })
      expect(diags.some((line) => line.includes('array') || line.includes('root'))).toBe(true)
      expect(state.cfg.bg).toBe('雾蓝')
      expect(state.usage[today]['deepseek-chat'].in).toBe(5)
      const saved = JSON.parse(await readFile(statePath, 'utf8')) as { cfg?: { bg?: string }; usage?: Record<string, Record<string, UsageRow>> }
      expect(saved.cfg?.bg).toBe('雾蓝')
      expect(saved.usage?.[today]?.['deepseek-chat']?.in).toBe(5)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('validates external folders and stars before merging them into memory', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-sync-dirty-'))
    try {
      const statePath = join(home, STATE_FILE)
      const f1 = { id: 'f1', name: '工作', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
      await writeFile(statePath, JSON.stringify({ folders: [f1], stars: { s1: { 1: true } } }), 'utf8')
      const state = defaultState()
      await loadStateFile(state, home, [])
      await writeFile(statePath, JSON.stringify({
        folders: [{ id: 'bad', name: 42 }],
        stars: { s1: { bad: true } },
        marker: 'dirty-external',
      }), 'utf8')
      const diags: string[] = []
      await saveStateFile(state, home, { onDiag: (line) => diags.push(line) })
      expect(state.folders).toEqual([f1])
      expect(state.stars).toEqual({ s1: { 1: true } })
      expect(diags.some((line) => line.includes('folders'))).toBe(true)
      expect(diags.some((line) => line.includes('stars'))).toBe(true)
      // The merged memory state stays loadable: a restart must not quarantine
      // the whole document because of dirty external collections.
      const reloaded = defaultState()
      await loadStateFile(reloaded, home, [])
      expect(reloaded.folders).toEqual([f1])
      expect(reloaded.stars).toEqual({ s1: { 1: true } })
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})

describe('normalizeFolders / normalizeStars (browser edit gate)', () => {
  const leaf = { id: 'f1', name: '工作', children: [], sessionIds: ['s1', 's1'], workspaceIds: [], prompts: [] }

  it('accepts a valid tree and dedupes string id lists', () => {
    const folders = normalizeFolders([leaf, { ...leaf, id: 'f2', name: '生活', children: [{ ...leaf, id: 'f3' }] }])
    expect(folders).toHaveLength(2)
    expect(folders![0].sessionIds).toEqual(['s1'])
    expect(folders![1].children[0].id).toBe('f3')
  })

  it('rejects duplicate ids, missing arrays, and non-string members', () => {
    expect(normalizeFolders([leaf, { ...leaf, id: 'f1' }])).toBeNull()
    expect(normalizeFolders([{ ...leaf, sessionIds: 'nope' }])).toBeNull()
    expect(normalizeFolders([{ ...leaf, sessionIds: [1] }])).toBeNull()
    expect(normalizeFolders([{ ...leaf, name: 42 }])).toBeNull()
    expect(normalizeFolders('nope')).toBeNull()
  })

  it('rejects a tree deeper than the cap instead of letting stringify blow up later', () => {
    const deep = (depth: number): unknown => {
      let node: unknown = { id: `leaf-${depth}`, name: 'x', children: [], sessionIds: [], workspaceIds: [], prompts: [] }
      for (let i = 0; i < depth; i++) node = { id: `n-${i}`, name: 'x', children: [node], sessionIds: [], workspaceIds: [], prompts: [] }
      return node
    }
    expect(normalizeFolders([deep(30)])).not.toBeNull()
    expect(normalizeFolders([deep(200)])).toBeNull()
  })

  it('accepts a well-formed star map and rejects unsafe keys and bad entries', () => {
    expect(normalizeStars({ s1: { 12: true }, s2: {} })).toEqual({ s1: { 12: true }, s2: {} })
    // JSON — the actual wire shape — makes __proto__ an own property; an
    // object literal would have set the prototype instead.
    expect(normalizeStars(JSON.parse('{"__proto__": {"1": true}}'))).toBeNull()
    expect(normalizeStars({ constructor: { 1: true } })).toBeNull()
    expect(normalizeStars({ prototype: { 1: true } })).toBeNull()
    expect(normalizeStars({ s1: { x: true } })).toBeNull()
    expect(normalizeStars({ s1: { 12: false } })).toBeNull()
    expect(normalizeStars({ s1: [true] })).toBeNull()
    expect(normalizeStars([])).toBeNull()
  })
})

describe('saveStateFile', () => {
  it('serializes concurrent saves: all settle, the document stays valid, no tmp residue', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-save-'))
    try {
      const state = defaultState()
      await Promise.all(Array.from({ length: 12 }, (_, index) => {
        state.cfg.bg = `色-${index}`
        return saveStateFile(state, home)
      }))
      const text = await readFile(join(home, STATE_FILE), 'utf8')
      expect(() => JSON.parse(text)).not.toThrow()
      // Any leftover counts, not just the pre-Desktop fixed name.
      expect((await readdir(home)).filter(name => name !== STATE_FILE)).toEqual([])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('drops its own temp when the write fails', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-save-fail-'))
    try {
      const statePath = join(home, STATE_FILE)
      // A non-empty directory in the rename target's place makes the rename fail.
      await mkdir(join(statePath, 'blocked'), { recursive: true })
      // Pin the rejection to the rename itself: a throw from the cleanup path
      // would satisfy a bare rejects.toThrow() and hide a leaked temp file.
      const failure = await saveStateFile(defaultState(), home).then(() => undefined, (error: unknown) => error as NodeJS.ErrnoException)
      expect(failure?.syscall).toBe('rename')
      expect((await readdir(home)).filter(name => name !== STATE_FILE)).toEqual([])
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
  it('leaves another host in-flight temp file alone instead of writing through it', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-tmpname-'))
    try {
      const statePath = join(home, STATE_FILE)
      const legacy = `${statePath}.tmp`
      // The name every dsh host used before the process qualifier. A second
      // host's unfinished write would land in our document through it.
      await writeFile(legacy, 'sentinel-from-another-host', 'utf8')
      await saveStateFile(defaultState(), home)
      expect(await readFile(legacy, 'utf8')).toBe('sentinel-from-another-host')
      const saved = JSON.parse(await readFile(statePath, 'utf8')) as { cfg?: unknown }
      expect(saved.cfg).toBeDefined()
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})

describe('normalizeCfg weather enum', () => {
  it('keeps valid weather values and normalizes invalid ones to none', () => {
    for (const weather of ['none', 'snow', 'rain', 'sakura'] as const) {
      expect(normalizeCfg({ weather }).weather).toBe(weather)
    }
    for (const weather of ['bogus', '', 'SNOW', null, 42, {}]) {
      expect(normalizeCfg({ weather } as never).weather).toBe('none')
    }
  })
})

describe('cleanupStaleTempFiles', () => {
  it('removes only this state file\'s dead-pid temp files and preserves live or lookalike files', async () => {
    const home = await mkdtemp(join(tmpdir(), 'custom-plugin-stale-'))
    try {
      const statePath = join(home, STATE_FILE)
      const deadPid = 2147483647
      const stale = tempPathFor(statePath, deadPid)
      const own = tempPathFor(statePath, process.pid)
      const nonNumeric = `${statePath}.abc.tmp`
      const legacy = `${statePath}.tmp`
      const otherState = join(home, 'other.json') + `.${deadPid}.tmp`
      for (const file of [stale, own, nonNumeric, legacy, otherState]) await writeFile(file, 'x', 'utf8')

      await cleanupStaleTempFiles(statePath)
      expect(await readdir(home)).not.toContain(stale.slice(home.length + 1))
      expect(await readdir(home)).toEqual(expect.arrayContaining([
        own.slice(home.length + 1), nonNumeric.slice(home.length + 1),
        legacy.slice(home.length + 1), otherState.slice(home.length + 1),
      ]))

      // Loading also triggers the cleanup before reading the document.
      await loadStateFile(defaultState(), home, [])
      expect(await readdir(home)).not.toContain(stale.slice(home.length + 1))
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})

describe('tempPathFor', () => {
  it('separates temp names per pid so two hosts sharing one $DSH_HOME cannot rename each other\'s partial write', () => {
    const target = '/home/.dsh/custom-plugin-state.json'
    expect(tempPathFor(target, 1111)).not.toBe(tempPathFor(target, 2222))
    // The fixed name is the collision this exists to avoid.
    expect(tempPathFor(target, 1111)).not.toBe(`${target}.tmp`)
    expect(tempPathFor(target, process.pid)).toBe(`${target}.${process.pid}.tmp`)
  })
})
