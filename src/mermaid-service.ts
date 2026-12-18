/**
 * Mermaid engine loader for dsh-custom-plugin: bundled dependency first, CDN
 * mirrors as fallback, cached for the host lifetime with an ETag validator.
 * @module @alexpeng/dsh-custom-plugin/mermaid-service
 */

import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

/** Result of loading the Mermaid engine. */
export type MermaidFetchResult = { ok: true; bytes: number } | { ok: false; error: string }

/** CDN fallback version: the exact package this build ships. A hardcoded
 * `mermaid@11.6.0` while the local dependency resolved 11.17.x made the
 * offline and fallback engines diverge in behavior. */
const MERMAID_CDN_VERSION = resolveMermaidVersion()

function resolveMermaidVersion(): string {
  try {
    const require = createRequire(import.meta.url)
    const pkg = JSON.parse(readFileSync(require.resolve('mermaid/package.json'), 'utf8')) as { version?: unknown }
    if (typeof pkg.version === 'string' && /^\d+\.\d+\.\d+/.test(pkg.version)) return pkg.version
  } catch {
    // dependency absent (e.g. an installed package missing the optional tree)
  }
  return '11.6.0'
}

/** A 200 from a mirror is not proof of the engine: captive portals and
 * misconfigured mirrors happily serve an HTML interstitial with status 200.
 * The real bundle is a multi-megabyte script that never starts with a
 * document tag; anything else must not poison the host-lifetime cache. */
function looksLikeMermaidBundle(text: string): boolean {
  const head = text.slice(0, 64).replace(/^\uFEFF/, '').trimStart()
  return text.length >= 1000 && !head.startsWith('<')
}

/** Resolve `mermaid/dist/mermaid.min.js` from the package's own dependency
 * tree (works for `link:` checkouts and registry installs alike); null when
 * the dependency is absent, which mermaidFetch falls back to the CDN. */
export function defaultLocalMermaidPath(): string | null {
  try {
    const require = createRequire(import.meta.url)
    return require.resolve('mermaid/dist/mermaid.min.js')
  } catch {
    return null
  }
}

/** Loads and caches the Mermaid engine script for the host. */
export class MermaidService {
  private readonly localMermaidPath: () => string | null
  private fetchPromise: Promise<MermaidFetchResult> | null = null
  private bytesValue = 0
  private js = ''
  private source = ''
  private etagValue = ''

  constructor(localMermaidPath: () => string | null = defaultLocalMermaidPath) {
    this.localMermaidPath = localMermaidPath
  }

  /** Resolve the Mermaid engine: the bundled `mermaid` dependency on disk
   * first (no runtime network), CDN mirrors only as a fallback (cached for
   * the host lifetime). */
  async fetch(): Promise<MermaidFetchResult> {
    if (this.bytesValue > 0) return { ok: true, bytes: this.bytesValue }
    if (this.fetchPromise !== null) return await this.fetchPromise
    const run = this.fetchImpl()
    this.fetchPromise = run
    try {
      return await run
    } finally {
      if (this.fetchPromise === run) this.fetchPromise = null
    }
  }

  private async fetchImpl(): Promise<MermaidFetchResult> {
    const localPath = this.localMermaidPath()
    if (localPath !== null && localPath !== '') {
      try {
        // Async read: the bundled engine is ~3.5 MB, and a synchronous read
        // here stalls every Host request behind it during boot.
        const text = await readFile(localPath, 'utf8')
        if (text.length > 0) {
          this.cache(text, 'local')
          return { ok: true, bytes: this.bytesValue }
        }
      } catch {
        // unreadable local bundle: fall through to the CDN mirrors
      }
    }
    const urls = [
      `https://cdn.jsdelivr.net/npm/mermaid@${MERMAID_CDN_VERSION}/dist/mermaid.min.js`,
      `https://fastly.jsdelivr.net/npm/mermaid@${MERMAID_CDN_VERSION}/dist/mermaid.min.js`,
      `https://unpkg.com/mermaid@${MERMAID_CDN_VERSION}/dist/mermaid.min.js`,
    ]
    let text = ''
    let lastError = ''
    for (const url of urls) {
      try {
        const result = await httpText(url)
        if (result.ok) {
          if (looksLikeMermaidBundle(result.text)) { text = result.text; break }
          lastError = `镜像返回了非脚本内容 (${result.text.length} bytes)`
          continue
        }
        lastError = result.error ?? ''
      } catch (error) {
        lastError = String((error as Error)?.message ?? error)
      }
    }
    if (text === '') return { ok: false, error: `无法获取 Mermaid 引擎: ${lastError}` }
    this.cache(text, 'cdn')
    return { ok: true, bytes: this.bytesValue }
  }

  /** Cache the engine and its validators. `bytes` is UTF-8 length, not the
   * JavaScript string length: the status/debug payloads call it bytes, and a
   * non-ASCII bundle would otherwise under-report the transfer size. */
  private cache(text: string, source: 'local' | 'cdn'): void {
    this.js = text
    this.bytesValue = Buffer.byteLength(text, 'utf8')
    this.source = source
    this.etagValue = createHash('sha256').update(text).digest('hex').slice(0, 32)
  }

  /** The cached Mermaid engine script (served at the script path). */
  script(): string {
    return this.js
  }

  /** Mermaid engine byte count for diagnostics. */
  bytes(): number {
    return this.bytesValue
  }

  /** Cache validator for the engine script ('' while unloaded). */
  etag(): string {
    return this.etagValue
  }

  /** Where the engine came from: 'local', 'cdn', or '' while unloaded. */
  loadedSource(): string {
    return this.source
  }
}

async function httpText(url: string): Promise<{ ok: true; text: string } | { ok: false; error?: string }> {
  try {
    const response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(15000) })
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) return { ok: false, error: `认证失败 (HTTP ${response.status})` }
      return { ok: false, error: `HTTP ${response.status}` }
    }
    return { ok: true, text: await response.text() }
  } catch (error) {
    return { ok: false, error: String((error as Error)?.message ?? error) }
  }
}
