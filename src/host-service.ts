/**
 * Host service for dsh-custom-plugin: owns the state document and every
 * browser-facing capability (timeline, export, balance, usage scan, Mermaid).
 * The routes in `routes.ts` are a thin HTTP fence over this class.
 * @module @alexpeng/dsh-custom-plugin/host-service
 */

import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import { readDeepSeekCredential } from './credentials.ts'
import { SystemCredentialStore, type CredentialStore } from './system-credentials.ts'
import type { BackupImportMode, ConversationSearchKind, ConversationSearchResult, CustomPluginBackupV1, CustomPluginPublicState, CustomPluginState, TimelineItem, UsageRow } from './protocol.ts'
import { aggregateDayUsage, createUsageRow, dayKey, foldUsageRecord, isPeakHour, mergeUsageRow, ownValue, pruneUsage, setOwnValue, type UsageRecord } from './usage.ts'
import { backupPreview, createBackup, importedState, parseBackup, writeRecoveryBackup } from './backup.ts'
import { normalizeCfg, normalizeFolders, normalizePrompt, normalizeStars } from './state-model.ts'
import { balanceResultFromOutcome, type AccountBalanceOutcome, type AccountBalanceResult } from './account-balance.ts'
import { CredentialService } from './credential-service.ts'
import { MermaidService, defaultLocalMermaidPath, type MermaidFetchResult } from './mermaid-service.ts'
import { SessionService } from './session-service.ts'

export { balanceFromAccountWallets, type AccountWalletLike, type AccountBalanceLike, type AccountLinksLike, type AccountBalanceOutcome } from './account-balance.ts'
export { defaultLocalMermaidPath } from './mermaid-service.ts'

const USAGE_SCAN_CONCURRENCY = 4

type UsageScanResult = { ok: true; day: string; usageToday: unknown; scannedSessions: number } | { ok: false; error: string }

interface ScanEntry {
  readable: boolean
  /** Live usage arrived before this session's read: the whole replay is
   * already invalidated, later sessions were not even read. */
  stale?: boolean
  usage: Record<string, UsageRow>
}

async function mapConcurrent<T, R>(items: readonly T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const run = async (): Promise<void> => {
    while (true) {
      const index = next++
      if (index >= items.length) return
      results[index] = await worker(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()))
  return results
}

/** Options the loader entry supplies to the host service. */
export interface CustomPluginHostOptions {
  sessionQuery: SessionQueryEngine
  /** Persisted state document (mutated in place; the loader owns saving). */
  state: CustomPluginState
  /** Resolve the absolute state file path for diagnostics. */
  statePath: () => string
  /** Persist the state document now. */
  saveNow: () => Promise<void>
  /** Record a bounded client diagnostic line. */
  reportDiag: (message: string) => void
  /** Bounded diagnostic ring for the status tool. */
  diagReports: string[]
  /** Optional attachment store used to embed images into PDF exports. */
  attachments?: AttachmentStore | undefined
  /** Test seam: return the local mermaid engine file path (or null). */
  localMermaidPath?: () => string | null
  /** Test seam: read the DeepSeek credential from DSH's credentials file. */
  readCredential?: () => Promise<string>
  /** Test seam and optional platform adapter for OS credential storage. */
  credentialStore?: CredentialStore
  /** DSH account balance source (the same service Settings → 账号与余额 uses).
   *  Resolves `undefined` when the account service is absent (web profile),
   *  otherwise a signed-out / pending / ready / failed outcome. */
  accountBalance?: () => Promise<AccountBalanceOutcome | undefined>
  /** Whether the host is running read-only (the state document could not be
   *  read or quarantined). Edits are rejected before mutating memory. */
  isReadOnly?: () => boolean
}

/** Error thrown when an edit is attempted while state persistence is
 *  unavailable. The routes map it to a read-only failure envelope. */
export class StateReadOnlyError extends Error {
  readonly code = 'STATE_READ_ONLY'
  readonly readOnly = true
  constructor(message = '状态文件只读，本次修改未保存') {
    super(message)
    this.name = 'StateReadOnlyError'
  }
}

export function isStateReadOnlyError(error: unknown): error is StateReadOnlyError {
  if (error instanceof StateReadOnlyError) return true
  const candidate = error as { code?: unknown; readOnly?: unknown } | null
  return candidate !== null && candidate !== undefined && (candidate.code === 'STATE_READ_ONLY' || candidate.readOnly === true)
}

/** Host capabilities behind the routes and the agent tool. */
export class CustomPluginHost {
  private readonly sessionQuery: SessionQueryEngine
  private readonly state: CustomPluginState
  private readonly statePath: () => string
  private readonly persistNow: () => Promise<void>
  private readonly diagReports: string[]
  private readonly credentialStore: CredentialStore
  private readonly credentials: CredentialService
  private readonly sessions: SessionService
  private readonly mermaid: MermaidService
  private readonly accountBalance: (() => Promise<AccountBalanceOutcome | undefined>) | undefined
  private readonly readOnlyCheck: (() => boolean) | undefined
  private readonly sessionModel = new Map<string, string | null>()
  /** Last model seen on any session; attributes events (title generation,
   *  synthetic turns) that arrive before their own `request/context`. */
  private lastKnownModel: string | null = null
  // Serialize asynchronous state mutations (edits, imports, and scans).
  // Session events are synchronous, so they are queued while an operation is
  // waiting on disk or session I/O and folded before the next operation.
  private stateOperation: Promise<void> = Promise.resolve()
  private stateOperationActive = false
  private stateOperationPending = 0
  private readonly queuedUsage: Array<{ usage: UsageRecord; time?: number; model: string }> = []
  private usageScanPromise: Promise<UsageScanResult> | null = null
  private usageRevision = 0
  private lastUsagePruneDay = ''

  constructor(options: CustomPluginHostOptions) {
    this.sessionQuery = options.sessionQuery
    this.state = options.state
    this.statePath = options.statePath
    this.persistNow = options.saveNow
    this.diagReports = options.diagReports
    this.credentialStore = options.credentialStore ?? new SystemCredentialStore()
    this.credentials = new CredentialService({
      credentialStore: this.credentialStore,
      readCredential: options.readCredential ?? readDeepSeekCredential,
      stateApiKey: () => this.state.apiKey,
    })
    this.sessions = new SessionService({ sessionQuery: options.sessionQuery, attachments: options.attachments })
    this.mermaid = new MermaidService(options.localMermaidPath ?? defaultLocalMermaidPath)
    this.accountBalance = options.accountBalance
    this.readOnlyCheck = options.isReadOnly
  }

  /** Whether the host cannot persist state (running in read-only fallback). */
  isReadOnly(): boolean {
    return this.readOnlyCheck?.() === true
  }

  /** Persisted state document (debounced by the loader entry). */
  async persist(): Promise<void> {
    if (this.isReadOnly()) throw new StateReadOnlyError()
    await this.persistNow()
  }

  /** Persist after all queued state mutations have reached a stable point. */
  async persistWhenIdle(): Promise<void> {
    await this.runStateOperation(() => this.persist())
  }

  private runStateOperation<T>(operation: () => Promise<T>): Promise<T> {
    this.stateOperationPending++
    // Mark the gate synchronously, before the promise continuation runs. A
    // session event delivered in the same turn as an import/edit must not
    // slip into a stale snapshot between scheduling and execution.
    this.stateOperationActive = true
    const run = this.stateOperation.catch(() => {}).then(async () => {
      try {
        return await operation()
      } finally {
        // Keep the gate closed while persisting the queued events. This
        // avoids a tiny window in which a new event could bypass the flush.
        while (this.queuedUsage.length > 0) {
          const pending = this.queuedUsage.splice(0)
          for (const item of pending) this.foldUsageNow(item.usage, item.time, item.model)
          try {
            await this.persist()
          } catch (error) {
            this.pushDiag(`queued usage save failed: ${String((error as Error)?.message ?? error)}`)
          }
        }
        this.stateOperationPending--
        if (this.stateOperationPending === 0) this.stateOperationActive = false
      }
    })
    this.stateOperation = run.then(() => {}, () => {})
    return run
  }

  /** Record a bounded client diagnostic line. */
  pushDiag(message: string): void {
    this.diagReports.push(String(message ?? '').slice(0, 400))
    if (this.diagReports.length > 20) this.diagReports.splice(0, this.diagReports.length - 20)
  }

  /** Track the model of each session's latest request. */
  rememberModel(sessionId: string, model: string | null): void {
    this.sessionModel.set(sessionId, model)
    if (model !== null && model !== '' && model !== 'unknown') this.lastKnownModel = model
  }

  forgetSession(sessionId: string): void {
    this.sessionModel.delete(sessionId)
  }

  /** Fold one assistant/message usage record into the ledger. The event time
   * decides the day bucket; the peak counters are legacy telemetry (the
   * current official tariff is flat). */
  foldUsage(sessionId: string, usage: UsageRecord, time?: number, modelOverride?: string | null): void {
    // A usage event can arrive before its own `request/context` (the title
    // generator runs in its own session), so fall back to the last model seen
    // anywhere before falling back to 'unknown'. Otherwise every such call
    // became a fake model row in the ledger.
    const model = modelOverride ?? this.sessionModel.get(sessionId) ?? this.lastKnownModel ?? 'unknown'
    if (this.stateOperationActive) {
      this.queuedUsage.push({ usage, time, model })
      // Count the arrival immediately so an in-flight replay cannot replace
      // the ledger with a snapshot that predates this event.
      this.usageRevision++
      return
    }
    this.foldUsageNow(usage, time, model)
  }

  private foldUsageNow(usage: UsageRecord, time: number | undefined, model: string): void {
    const at = time ?? Date.now()
    const dayName = dayKey(at)
    const day = ownValue(this.state.usage, dayName) ?? setOwnValue<Record<string, UsageRow>>(this.state.usage, dayName, {})
    if (this.lastUsagePruneDay !== dayName) {
      pruneUsage(this.state.usage, at)
      this.lastUsagePruneDay = dayName
    }
    const row = ownValue(day, model) ?? setOwnValue(day, model, createUsageRow())
    foldUsageRecord(row, usage, isPeakHour(at))
    this.usageRevision++
  }

  /** Snapshot of browser-safe state; the API key value never crosses this boundary. */
  async stateView(): Promise<CustomPluginPublicState> {
    const credential = await this.credentialStatus()
    return {
      cfg: this.state.cfg,
      folders: this.state.folders,
      prompts: this.state.prompts,
      stars: this.state.stars,
      usage: this.state.usage,
      readOnly: this.isReadOnly(),
      ...credential,
    }
  }

  /** Apply a browser-side state edit (config, folders, prompts, stars, api key). */
  async applyEdit(edit: { cfg?: Partial<CustomPluginState['cfg']>; folders?: CustomPluginState['folders']; prompts?: CustomPluginState['prompts']; stars?: CustomPluginState['stars']; apiKey?: string }): Promise<void> {
    if (this.isReadOnly()) throw new StateReadOnlyError()
    this.credentials.invalidate()
    await this.runStateOperation(async () => {
      // Only the edited sections can change, and every setter replaces its
      // section wholesale. A shallow snapshot is therefore a complete rollback
      // point; deep-cloning the usage ledger here made every toggle O(ledger)
      // and grew worse with retention.
      const previous = {
        cfg: this.state.cfg,
        folders: this.state.folders,
        prompts: this.state.prompts,
        stars: this.state.stars,
        apiKey: this.state.apiKey,
      }
      try {
        await this.applyEditNow(edit)
      } catch (error) {
        // A credential-store failure must not leave the non-sensitive fields
        // half-applied in memory while the route reports an error.
        Object.assign(this.state, previous)
        throw error
      }
    })
  }

  private async applyEditNow(edit: { cfg?: Partial<CustomPluginState['cfg']>; folders?: CustomPluginState['folders']; prompts?: CustomPluginState['prompts']; stars?: CustomPluginState['stars']; apiKey?: string }): Promise<void> {
    if (edit.cfg !== undefined && edit.cfg !== null && typeof edit.cfg === 'object') this.state.cfg = normalizeCfg({ ...this.state.cfg, ...edit.cfg })
    if (Array.isArray(edit.folders)) {
      const folders = normalizeFolders(edit.folders)
      // Reject rather than persist: a shape beyond the validators could make
      // every later save's JSON.stringify throw, and the client owns the full
      // document, so silent truncation would drop parts of it.
      if (folders === null) throw new Error('文件夹数据无效')
      this.state.folders = folders
    }
    if (Array.isArray(edit.prompts)) this.state.prompts = edit.prompts.map(normalizePrompt).filter((item): item is NonNullable<ReturnType<typeof normalizePrompt>> => item !== null)
    if (edit.stars !== undefined && edit.stars !== null && typeof edit.stars === 'object') {
      const stars = normalizeStars(edit.stars)
      if (stars === null) throw new Error('星标数据无效')
      this.state.stars = stars
    }
    if (typeof edit.apiKey === 'string') {
      const key = edit.apiKey.trim()
      if (key === '') {
        const cleared = await this.credentialStore.clear()
        if (this.credentialStore.available && !cleared) throw new Error('系统凭据清除失败，请重试')
        this.state.apiKey = ''
      } else {
        if (!/^sk-/.test(key)) throw new Error('DeepSeek API Key 必须以 sk- 开头')
        const stored = await this.credentialStore.set(key)
        // Mirror the clear path: a failed keychain write rejects the edit
        // (applyEdit rolls back) instead of falling back to plaintext state.
        if (this.credentialStore.available && !stored) throw new Error('系统凭据写入失败，请重试')
        this.state.apiKey = stored ? '' : key
      }
    }
  }

  /** Build the portable backup projection; credentials never enter it. */
  backupExport(): CustomPluginBackupV1 {
    return createBackup(this.state)
  }

  /** Validate/preview or atomically apply a portable backup. */
  async backupImport(raw: unknown, mode: BackupImportMode, dryRun: boolean): Promise<{ ok: true; preview: ReturnType<typeof backupPreview>; recoveryPath?: string } | { ok: false; error: string }> {
    return await this.runStateOperation(() => this.backupImportNow(raw, mode, dryRun))
  }

  private async backupImportNow(raw: unknown, mode: BackupImportMode, dryRun: boolean): Promise<{ ok: true; preview: ReturnType<typeof backupPreview>; recoveryPath?: string } | { ok: false; error: string }> {
    try {
      if (mode !== 'merge' && mode !== 'replace') return { ok: false, error: '导入模式无效' }
      const backup = parseBackup(raw)
      const preview = backupPreview(this.state, backup)
      if (dryRun) return { ok: true, preview }
      // Same shallow-rollback reasoning as applyEdit: importedState builds
      // fresh objects, so section references are enough to undo the commit.
      const previous = {
        cfg: this.state.cfg,
        folders: this.state.folders,
        prompts: this.state.prompts,
        stars: this.state.stars,
        usage: this.state.usage,
        apiKey: this.state.apiKey,
      }
      const recoveryPath = await writeRecoveryBackup(this.statePath(), previous)
      const next = importedState(previous, backup, mode)
      Object.assign(this.state, next)
      try {
        await this.persist()
      } catch (error) {
        Object.assign(this.state, previous)
        throw error
      }
      return { ok: true, preview, recoveryPath }
    } catch (error) {
      return { ok: false, error: String((error as Error)?.message ?? error) }
    }
  }

  /** Move a legacy plaintext state key into the OS store when available. */
  async migrateLegacyApiKey(): Promise<boolean> {
    this.credentials.invalidate()
    const key = (this.state.apiKey ?? '').trim()
    if (!/^sk-/.test(key) || !this.credentialStore.available) return false
    let existing = ''
    try {
      existing = (await this.credentialStore.get()).trim()
    } catch {
      // Do not overwrite a credential that could not be read safely.
      return false
    }
    if (existing !== '') {
      if (/^sk-/.test(existing)) {
        this.state.apiKey = ''
        return true
      }
      // Keep the legacy value as a compatibility fallback rather than
      // overwriting an unexpected non-empty OS-store entry.
      return false
    }
    if (!await this.credentialStore.set(key)) return false
    this.state.apiKey = ''
    return true
  }

  /** Timeline nodes for one session, capped to the 400-node tail. The tail cap
   * bounds the payload (each item carries up to 4k of preview text); 400 keeps
   * dots available when the GUI deep-loads history. */
  async timelineGet(sessionId: string): Promise<{ ok: true; sessionId: string; items: TimelineItem[] } | { ok: false; error: string }> {
    return await this.sessions.timelineGet(sessionId)
  }

  /** Export one session as JSON / Markdown / print-ready HTML. */
  async exportRun(sessionId: string, format: string): Promise<{ ok: true; content: string; fileName: string; mime: string } | { ok: false; error: string }> {
    return await this.sessions.exportRun(sessionId, format)
  }

  /** Search one session and bind hits to a user-turn anchor. */
  async conversationSearch(sessionId: string, query: string, kinds: readonly ConversationSearchKind[]): Promise<{ ok: true; } & ConversationSearchResult | { ok: false; error: string }> {
    return await this.sessions.conversationSearch(sessionId, query, kinds)
  }

  private async resolveApiKey(): Promise<string> {
    return (await this.credentials.resolve()).key
  }

  /** Browser-safe credential status used by state and save responses. */
  async credentialStatus(): Promise<Pick<CustomPluginPublicState, 'apiKeyConfigured' | 'credentialStorage'>> {
    return await this.credentials.status()
  }

  /**
   * Balance for the header card and the usage tab. The DSH account service is
   * the only source — it is the same recharge + bonus wallet query the
   * Settings 「账号与余额」 page renders, so a signed-in desktop needs no sk- key.
   * The result distinguishes signed-out / pending / failed so the UI can show
   * the right hint instead of a generic failure.
   */
  async balanceGet(): Promise<AccountBalanceResult> {
    const usageToday = this.state.usage[dayKey()] ?? {}
    if (this.accountBalance === undefined) return balanceResultFromOutcome(undefined, usageToday)
    try {
      return balanceResultFromOutcome(await this.accountBalance(), usageToday)
    } catch (error) {
      const message = String((error as Error)?.message ?? error)
      return { ok: false, accountError: message, error: message, usageToday }
    }
  }

  /** Re-scan the session logs and rebuild today's usage ledger. Every session
   * is replayed but only usage events whose own timestamp falls on today are
   * folded, so sessions created before midnight keep contributing the usage
   * they produced today. */
  async usageScan(): Promise<UsageScanResult> {
    if (this.usageScanPromise !== null) return await this.usageScanPromise
    const run = this.runStateOperation(() => this.usageScanImpl())
    this.usageScanPromise = run
    try {
      return await run
    } finally {
      if (this.usageScanPromise === run) this.usageScanPromise = null
    }
  }

  private async usageScanImpl(): Promise<UsageScanResult> {
    const revisionAtStart = this.usageRevision
    let records
    try {
      records = await this.sessionQuery.listSessions()
    } catch {
      return { ok: false, error: '列会话失败' }
    }
    const today = dayKey()
    const agg: Record<string, UsageRow> = {}
    let scanned = 0
    const entries = await mapConcurrent(records, USAGE_SCAN_CONCURRENCY, async (record): Promise<ScanEntry> => {
      // Live usage arriving mid-replay invalidates the whole snapshot anyway;
      // checking per item (not once at the end) stops paying for session
      // reads that are already doomed to be discarded — exactly the window
      // where a streaming conversation invites rescan retries.
      if (this.usageRevision !== revisionAtStart) return { readable: false, stale: true, usage: {} }
      try {
        const snapshot = await this.sessions.readLog(record.header.id)
        const dayUsage = aggregateDayUsage(snapshot.events, today, this.lastKnownModel)
        return { readable: true, usage: dayUsage }
      } catch {
        // skip unreadable session
        return { readable: false, usage: {} }
      }
    })
    let failedSessions = 0
    for (const entry of entries) {
      if (entry.stale === true) continue
      if (!entry.readable) {
        failedSessions++
        continue
      }
      scanned++
      const models = Object.keys(entry.usage)
      if (models.length === 0) continue
      for (const model of models) {
        const row = ownValue(agg, model) ?? setOwnValue(agg, model, createUsageRow())
        mergeUsageRow(row, ownValue(entry.usage, model) as UsageRow)
      }
    }
    // Never replace a complete live ledger with a partial replay. The caller
    // can retry after the unreadable sessions recover.
    if (failedSessions > 0) return { ok: false, error: '部分会话读取失败，未覆盖现有用量，请稍后重试' }
    // Live session events may arrive while the asynchronous replay is in
    // flight. Keep them rather than replacing them with an older snapshot.
    if (this.usageRevision !== revisionAtStart) return { ok: false, error: '扫描期间产生了新用量，未覆盖现有用量，请稍后重试' }
    const previousUsage = this.state.usage
    const previousToday = ownValue(previousUsage, today)
    // Shallow copy the day map (at most 90 keys) so pruning and replacing
    // today's row never mutates the previous ledger's rows; a failed persist
    // restores the old usage object and row by reference in O(1).
    const nextUsage = { ...previousUsage }
    pruneUsage(nextUsage)
    nextUsage[today] = agg
    this.state.usage = nextUsage
    try {
      await this.persist()
    } catch (error) {
      this.state.usage = previousUsage
      if (previousToday === undefined) delete this.state.usage[today]
      else this.state.usage[today] = previousToday
      return { ok: false, error: `用量保存失败: ${String((error as Error)?.message ?? error)}` }
    }
    return { ok: true, day: today, usageToday: this.state.usage[today] ?? {}, scannedSessions: scanned }
  }

  /** Resolve the Mermaid engine: the bundled `mermaid` dependency on disk
   * first (no runtime network), CDN mirrors only as a fallback (cached for
   * the host lifetime). */
  async mermaidFetch(): Promise<MermaidFetchResult> {
    return await this.mermaid.fetch()
  }

  /** The cached Mermaid engine script (served at the script path). */
  mermaidScript(): string {
    return this.mermaid.script()
  }

  /** Mermaid engine byte count for diagnostics. */
  mermaidBytes(): number {
    return this.mermaid.bytes()
  }

  /** Cache validator for the engine script ('' while unloaded). */
  mermaidEtag(): string {
    return this.mermaid.etag()
  }

  /** Where the engine came from: 'local', 'cdn', or '' while unloaded. */
  mermaidLoadedSource(): string {
    return this.mermaid.loadedSource()
  }

  /** Whether any DeepSeek key source resolves (state, environment, credential
   * file) — the honest answer behind the panel's "key configured" badge.
   * Goes through the 5s source cache: the status tool and About tab call this
   * independently of `/state`, and each miss hits the OS keychain plus a file. */
  async hasApiKey(): Promise<boolean> {
    return await this.credentials.hasKey()
  }

  /** Diagnostics snapshot for the status tool and the About tab. */
  async debugInfo(): Promise<{ statePath: string; today: string; usageToday: unknown; mermaidBytes: number; mermaidSource: string; apiKeySet: boolean; diagReports: string[] }> {
    return {
      statePath: this.statePath(),
      today: dayKey(),
      usageToday: this.state.usage[dayKey()] ?? {},
      mermaidBytes: this.mermaid.bytes(),
      mermaidSource: this.mermaid.loadedSource(),
      apiKeySet: await this.hasApiKey(),
      diagReports: [...this.diagReports],
    }
  }
}
