/**
 * DSH credential refs reader for dsh-custom-plugin.
 *
 * DSH keeps model API keys in `$DSH_HOME/.credentials.yaml` as a flat
 * `refs:` block (`DEEPSEEK_API_KEY: sk-...`) and injects them per outgoing
 * request — they are NOT exported to the process environment. The balance
 * panel therefore reads the same file so a key configured once in DSH is
 * picked up automatically instead of requiring a second paste in the plugin.
 * @module @alexpeng/dsh-custom-plugin/credentials
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dshHome } from './dsh-home.ts'

/** File name of the DSH credential refs document. */
export const CREDENTIALS_FILE = '.credentials.yaml'

/** Environment/ref keys that may hold the DeepSeek balance credential. */
export const DEEPSEEK_REF_KEYS = ['DEEPSEEK_API_KEY', 'DEEPSEEK_KEY', 'DEEPSEEK_TOKEN'] as const

/** Parse one YAML scalar: strip surrounding quotes and an unquoted trailing comment. */
function parseRefScalar(raw: string): string {
  const text = raw.trim()
  if (text === '') return ''
  const quote = text[0]
  if (quote === '"' || quote === "'") {
    let out = ''
    let i = 1
    for (; i < text.length; i++) {
      const ch = text[i]
      if (quote === "'" && ch === "'" && text[i + 1] === "'") { out += "'"; i++; continue }
      if (quote === '"' && ch === '\\' && i + 1 < text.length) { out += text[i + 1]; i++; continue }
      if (ch === quote) break
      out += ch
    }
    return out.trim()
  }
  // YAML comments start at `#` preceded by whitespace (or at line start).
  const comment = text.search(/(^|\s)#/)
  return (comment >= 0 ? text.slice(0, comment) : text).trim()
}

/** Whether a credential candidate is a template/placeholder rather than a key. */
export function isPlaceholderCredential(value: string): boolean {
  const v = value.trim()
  if (v === '') return true
  if (/^(?:<.*>|\[.*\]|\{.*\}|\$\{.*\}|\$[A-Za-z_][A-Za-z0-9_]*)$/.test(v)) return true
  const body = v.startsWith('sk-') ? v.slice(3) : v
  if (body === '') return true
  if (/^[.\-_*xX·…]+$/.test(body)) return true
  if (/^(?:your|replace|change|placeholder|example|dummy|todo|insert|enter|paste|put)(?:[-_ ]*(?:api[-_ ]*)?(?:key|token)?[-_ ]*\d*)?$/i.test(body)) return true
  if (/^(?:api[-_ ]?key|token|key)$/i.test(body)) return true
  return /^sk-(?:your|replace|change|placeholder|example|dummy|todo|insert|enter|paste|put)(?:[-_ ]|$)/i.test(v)
}

/** A resolvable DeepSeek key: must carry the `sk-` prefix and not be a placeholder. */
export function isUsableDeepSeekCredential(value: string | undefined | null): boolean {
  if (typeof value !== 'string') return false
  const v = value.trim()
  return /^sk-/.test(v) && v.length > 3 && !isPlaceholderCredential(v)
}

/** Parse the `refs:` block of DSH's credentials YAML (flat `NAME: value`). */
export function parseCredentialsRefs(text: string): Record<string, string> {
  const refs: Record<string, string> = {}
  let inRefs = false
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    if (inRefs) {
      // A top-level key (no indentation) ends the refs block; comments and
      // blank lines are skipped inside it.
      if (line === '' || line.startsWith('#')) continue
      if (!/^\s/.test(line)) {
        inRefs = false
        continue
      }
      const match = /^\s*([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$/.exec(line)
      if (match !== null) {
        const value = parseRefScalar(match[2])
        if (value !== '') refs[match[1]] = value
      }
      continue
    }
    if (/^refs:\s*(?:#.*)?$/.test(line)) inRefs = true
  }
  return refs
}

/** Read the DeepSeek credential from DSH's credentials file ('' when absent). */
export async function readDeepSeekCredential(home: string = dshHome()): Promise<string> {
  try {
    const text = await readFile(join(home, CREDENTIALS_FILE), 'utf8')
    const refs = parseCredentialsRefs(text)
    // Each ref is checked individually: an empty/non-sk/placeholder entry for
    // the first name must not shadow a valid later candidate.
    for (const name of DEEPSEEK_REF_KEYS) {
      const value = (refs[name] ?? '').trim()
      if (isUsableDeepSeekCredential(value)) return value
    }
  } catch {
    // file missing or unreadable — no credential
  }
  return ''
}
