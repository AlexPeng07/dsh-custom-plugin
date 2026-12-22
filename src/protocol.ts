/**
 * Wire protocol shared by the host routes and the browser transport.
 *
 * The browser talks to the host through plain same-origin fetch against
 * {@link CUSTOM_PLUGIN_API_PREFIX}; every handler answers with the `{ ok }`
 * envelope below so the client can surface host errors without coupling to
 * route details. Types here are the JSON currency only — no Cordis or React
 * objects cross this boundary.
 * @module @alexpeng/dsh-custom-plugin/protocol
 */

/** Prefix of every host route this plugin registers. */
export const CUSTOM_PLUGIN_API_PREFIX = '/api/custom-plugin'

/** Path the host serves the fetched Mermaid engine at (script src). */
export const MERMAID_SCRIPT_PATH = '/custom-plugin/mermaid.js'

/** Character-tier scene ids; every one is an open-source `ascii-things`
 * preset. Keep in sync with `SCENE_PRESETS` in `client/bg-scene.ts`. */
export const BG_FX_ASCII_PRESETS = [
  'sharks', 'jellyfish', 'robots', 'dog',
  'reef', 'night', 'turtle', 'manta', 'dolphin', 'seahorse', 'hammerhead', 'tang',
  'koi', 'starlings', 'fireflies', 'city', 'servers',
] as const

/** Shader-tier style ids; every one is a Paper Shaders fragment shader.
 * Keep in sync with `SHADER_STYLES` in `client/bg-shader.ts`. */
export const BG_FX_SHADER_STYLES = ['mesh', 'smoke', 'rays', 'dither', 'grain', 'warp', 'swirl', 'metaballs', 'voronoi', 'spiral', 'neuro'] as const

/** Character-tier scene id; the client scene registry keys match this union. */
export type ScenePreset = (typeof BG_FX_ASCII_PRESETS)[number]

/** The `bgFxPreset` value space: one flat string across both renderer tiers.
 * `normalizeCfg` narrows it to the set that matches the active `bgFx` mode. */
export type BgFxPreset = ScenePreset | (typeof BG_FX_SHADER_STYLES)[number]

/** Background ink-strength choices, soft → standard → strong. This is the
 * intuitive "it looks too faint / too loud" outlet; it only scales the ink's
 * lightness step and never touches density, speed or frame rate. */
/** The 20 supported background palette names (kept in sync with
 *  `client/palette.ts`; unknown names normalize to `'default'`). */
export const BG_PALETTE_NAMES = [
  '天青灰', '暖象牙', '雾灰绿', '烟熏玫瑰', '雾蓝', '薰衣草灰', '燕麦米', '薄荷雾', '裸桃', '石板蓝',
  '紫藤灰', '奶油黄', '鼠尾草', '腮红粉', '香草白', '青灰', '杏仁白', '尤加利', '珍珠灰', '淡金',
] as const

export const BG_STRENGTHS = ['soft', 'standard', 'strong'] as const

/** One of {@link BG_STRENGTHS}. */
export type BgStrength = (typeof BG_STRENGTHS)[number]

/** Plugin appearance and behavior configuration, persisted in the host state file. */
export interface CustomPluginConfig {
  /** Background preset: 'default' (no color) or one of the 20 palette names.
   * The removed 'aurora' value migrates to 'default' on load. */
  bg?: string
  /** True once the user explicitly picked a background colour swatch in the
   * UI. Legacy documents without this flag that still carry the old factory
   * default ('天青灰') migrate once to 'default' (no color, follows host). */
  bgPicked?: boolean
  /** Animated page-background layer below the content surfaces. `'none'` is
   * off; `'ascii'` runs the character renderer; `'shader'` runs the WebGL2
   * full-screen fragment renderer (falling back to the character tier without
   * WebGL2). The factory default is the calibrated 无颜色 + 鲨群 pair; an
   * explicit `'none'` (or a legacy `false`) stays off. Flat string on purpose
   * because `normalizeCfg` drops nested values; a Phase 1 boolean migrates
   * (true → 'ascii', false → 'none'). */
  bgFx?: 'none' | 'ascii' | 'shader'
  /** Which piece runs in the active tier: the character-tier scene ids
   * ('sharks', 'jellyfish', 'robots', 'dog', 'reef', …) or the shader-tier
   * style ids ('mesh', 'smoke', 'rays', 'dither', 'grain', 'warp', 'swirl',
   * 'metaballs', 'voronoi', 'spiral', 'neuro'). One flat field for
   * both because the two tiers never coexist; `normalizeCfg` resets it into
   * the set that matches `bgFx`. Unknown values fall back to that tier's
   * remembered preset (`bgAsciiPreset` / `bgShaderPreset`). */
  bgFxPreset?: BgFxPreset
  /** Last character-tier scene, restored when the user switches back from the
   * shader tier. Normalized into `BG_FX_ASCII_PRESETS`. */
  bgAsciiPreset?: BgFxPreset
  /** Last shader-tier style, restored when the user switches back from the
   * character tier. Normalized into `BG_FX_SHADER_STYLES`. */
  bgShaderPreset?: BgFxPreset
  /** Ink strength: 'soft' | 'standard' | 'strong'. Default 'standard' (the
   * calibrated default feel, paired with each preset's authored opacity).
   * It scales the per-piece ink step only; density, speed and frame rate are
   * unaffected. Unknown values fall back to 'standard'. */
  bgStrength?: BgStrength
  /** Background tunable overrides. One flat numeric field per knob because
   * `normalizeCfg` drops nested values. `BG_PARAM_UNSET` (-1) means "follow
   * the active preset"; any other value is clamped into that preset's
   * declared `ranges` by the renderer and by the panel. The character tier
   * uses density/speed/opacity, the shader tier uses speed/intensity/opacity. */
  bgDensity?: number
  bgSpeed?: number
  bgFps?: number
  bgFontPx?: number
  bgOpacity?: number
  bgIntensity?: number
  /** Calm zone toggle ("避让正文"): when true the reading column keeps a faint
   * texture while the gutters stay at full strength; when false no mask is
   * computed at all and the whole page is uniform. Flat boolean because
   * `normalizeCfg` drops nested values; a document without the field is
   * treated as `true` (the shipped behaviour) with no migration prompt. */
  bgFocus?: boolean
  /** Whole-scene duotone for the lagoon paintings ("单色印刷"): when true the
   * authored colour art is grayscaled and composited against the page tint, so
   * it follows the palette instead of staying blue. Ignored by ink/ambient
   * scenes and the shader tier. */
  bgLagoonInk?: boolean
  /** Weather overlay: 'none' | 'snow' | 'rain' | 'sakura'. */
  weather?: string
  /** Master glass toggle for every glass surface (plugin and host). */
  glass?: boolean
  /** 'frost' matte acrylic or 'liquid' Apple-style clear glass. */
  glassMode?: 'frost' | 'liquid'
  /** Force `scroll-behavior: auto` to stop automatic jump-to-bottom. */
  antiScroll?: boolean
  /** Show LaTeX / MathML copy chips under matching messages. */
  formula?: boolean
  /** Show Mermaid render chips under matching messages. */
  mermaid?: boolean
  /** Monthly estimated-cost budget in CNY; zero disables it. */
  monthlyBudgetCny?: number
  /** Percentage at which the monthly budget enters warning state. */
  budgetWarningPercent?: number
}

/** Default configuration (also the composition-layer default). */
export const DEFAULT_CONFIG: CustomPluginConfig = {
  bg: 'default',
  bgPicked: false,
  bgFx: 'ascii',
  bgFxPreset: 'sharks',
  bgAsciiPreset: 'sharks',
  bgShaderPreset: 'mesh',
  bgStrength: 'standard',
  bgDensity: -1,
  bgSpeed: -1,
  bgFps: -1,
  bgFontPx: -1,
  bgOpacity: -1,
  bgIntensity: -1,
  bgFocus: true,
  bgLagoonInk: false,
  weather: 'none',
  glass: true,
  glassMode: 'frost',
  antiScroll: false,
  mermaid: true,
  formula: true,
  monthlyBudgetCny: 0,
  budgetWarningPercent: 80,
}

/** One folder node in the multi-level project tree. */
export interface FolderNode {
  id: string
  name: string
  children: FolderNode[]
  sessionIds: string[]
  workspaceIds: string[]
  prompts: string[]
}

/** One saved prompt. */
export interface PromptItem {
  id: string
  name: string
  text: string
  tags?: string[]
  favorite?: boolean
  useCount?: number
  lastUsedAt?: number
}

/** Portable, secret-free backup document. */
export interface CustomPluginBackupV1 {
  format: 'dsh-custom-plugin-backup'
  version: 1
  exportedAt: string
  data: Pick<CustomPluginState, 'cfg' | 'folders' | 'prompts' | 'stars' | 'usage'>
}

export type BackupImportMode = 'merge' | 'replace'

export interface BackupConflictStats {
  folders: number
  prompts: number
  usageDays: number
}

export interface BackupImportPreview {
  folders: number
  prompts: number
  starredSessions: number
  usageDays: number
  conflicts: BackupConflictStats
}

/** Starred timeline nodes, keyed by session id then by user-message seq. */
export type StarsMap = Record<string, Record<string, boolean>>

/** Per-model token counters for one day. */
export interface UsageRow {
  in: number
  out: number
  cacheIn: number
  cacheW: number
  reason: number
  calls: number
  /** Peak-hour (Beijing Monday-Friday 09-12 / 14-18) portion of each counter;
   * the rest, including weekends, is off-peak. Optional because rows persisted
   * before the peak/off-peak split predate these fields. */
  peakIn?: number
  peakCacheIn?: number
  peakCacheW?: number
  peakOut?: number
  /** True when the complete row was rebuilt or recorded with an exact
   * peak/off-peak split. Omitted/false marks legacy rows whose historical
   * portion cannot be assigned to either tariff from persisted counters. */
  peakSplitKnown?: boolean
}

/** Day -> model -> counters. */
export type UsageMap = Record<string, Record<string, UsageRow>>

/** Where the balance API key was resolved from, without exposing its value. */
export type CredentialStorage = 'system' | 'legacy-state' | 'environment' | 'dsh' | 'none'

/** The complete persisted state file shape. */
export interface CustomPluginState {
  cfg: CustomPluginConfig
  folders: FolderNode[]
  prompts: PromptItem[]
  stars: StarsMap
  /** DeepSeek API key for the balance panel; kept out of settings config. */
  apiKey: string
  usage: UsageMap
}

/** Browser-safe state projection; the API key itself never crosses this boundary. */
export type CustomPluginPublicState = Omit<CustomPluginState, 'apiKey'> & {
  apiKeyConfigured: boolean
  credentialStorage: CredentialStorage
  /** True while the host cannot persist state (load failed read-only). */
  readOnly?: boolean
}

/** One timeline node: one direct user message in a session. */
export interface TimelineItem {
  seq: number
  time: number
  turn: number
  text: string
  imageCount: number
  hasLatex: boolean
  hasMathml: boolean
  hasMermaid: boolean
}

export type ConversationSearchKind = 'user' | 'assistant' | 'tool'

export interface ConversationSearchRequest {
  sessionId: string
  query: string
  kinds?: ConversationSearchKind[]
}

export interface ConversationSearchItem {
  /** Session used for the indexed hit; protects against stale cross-session clicks. */
  sessionId: string
  seq: number
  anchorSeq: number
  kind: ConversationSearchKind
  time: number
  snippet: string
}

export interface ConversationSearchResult {
  items: ConversationSearchItem[]
  hasMore: boolean
  /** 'index' when dsh's event index answered, 'scan' when the session log was searched directly. */
  source: 'index' | 'scan'
}

/** Balance payload returned by the DeepSeek balance endpoint. */
export interface BalanceInfo {
  currency: string
  total: string
  granted: string
  toppedUp: string
}
