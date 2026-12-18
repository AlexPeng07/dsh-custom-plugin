/**
 * Credential resolution chain and short-TTL status cache for dsh-custom-plugin.
 * The chain order is system store → legacy state key → environment → DSH
 * credentials file; it never returns the key to the browser, only its source.
 * @module @alexpeng/dsh-custom-plugin/credential-service
 */

import { isUsableDeepSeekCredential } from './credentials.ts'
import type { CredentialStorage, CustomPluginPublicState } from './protocol.ts'
import type { CredentialStore } from './system-credentials.ts'

export interface CredentialServiceOptions {
  readonly credentialStore: CredentialStore
  readonly readCredential: () => Promise<string>
  readonly stateApiKey: () => string
}

/** Resolves the DeepSeek key source with a 5-second status cache. */
export class CredentialService {
  private readonly credentialStore: CredentialStore
  private readonly readCredential: () => Promise<string>
  private readonly stateApiKey: () => string
  // The credential resolution hits the OS keychain plus a file read; both
  // /state GET and every save response report it, so the *source* verdict
  // (never the key) is cached briefly. applyEdit and the legacy migration
  // invalidate, which keeps a save response truthful about the edit just
  // applied.
  private cache: { at: number; status: Pick<CustomPluginPublicState, 'apiKeyConfigured' | 'credentialStorage'> } | null = null
  private static readonly CACHE_TTL_MS = 5000

  constructor(options: CredentialServiceOptions) {
    this.credentialStore = options.credentialStore
    this.readCredential = options.readCredential
    this.stateApiKey = options.stateApiKey
  }

  invalidate(): void {
    this.cache = null
  }

  /** Resolve the key and its source without returning either value to the browser. */
  async resolve(): Promise<{ key: string; source: CredentialStorage }> {
    try {
      const system = (await this.credentialStore.get()).trim()
      if (isUsableDeepSeekCredential(system)) return { key: system, source: 'system' }
    } catch {
      // OS credential store unavailable — continue through compatibility tiers.
    }
    const key = (this.stateApiKey() ?? '').trim()
    if (isUsableDeepSeekCredential(key)) return { key, source: 'legacy-state' }
    try {
      const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
      // First valid candidate wins: an unset, empty, non-sk or placeholder
      // value for one name must not shadow the next name (mirrors the
      // credential-file tier, where each ref is checked individually).
      for (const name of ['DEEPSEEK_API_KEY', 'DEEPSEEK_KEY', 'DEEPSEEK_TOKEN']) {
        const value = env?.[name]
        if (typeof value === 'string' && isUsableDeepSeekCredential(value)) return { key: value.trim(), source: 'environment' }
      }
    } catch {
      // environment unavailable
    }
    try {
      // DSH keeps model keys in $DSH_HOME/.credentials.yaml and never exports
      // them to the process environment; reuse the same file so a key
      // configured once in DSH is picked up automatically here.
      const candidate = await this.readCredential()
      if (isUsableDeepSeekCredential(candidate)) return { key: candidate.trim(), source: 'dsh' }
    } catch {
      // credential refs unavailable
    }
    return { key: '', source: 'none' }
  }

  /** Browser-safe credential status used by state and save responses. */
  async status(): Promise<Pick<CustomPluginPublicState, 'apiKeyConfigured' | 'credentialStorage'>> {
    const now = Date.now()
    if (this.cache !== null && now - this.cache.at < CredentialService.CACHE_TTL_MS) return this.cache.status
    const resolved = await this.resolve()
    const status = { apiKeyConfigured: resolved.key !== '', credentialStorage: resolved.source }
    this.cache = { at: now, status }
    return status
  }

  /** Whether any DeepSeek key source resolves. */
  async hasKey(): Promise<boolean> {
    return (await this.status()).apiKeyConfigured
  }
}
