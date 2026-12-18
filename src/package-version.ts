/** Runtime package metadata for the Host half. */

import { readFileSync } from 'node:fs'

let cachedPackageVersion: string | null = null

/** Read this package's own version at runtime; `src/index.ts` and the built
 * `lib/index.js` are both one directory below the package root. */
export function packageVersion(): string {
  if (cachedPackageVersion !== null) return cachedPackageVersion
  try {
    const parsed = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: unknown }
    cachedPackageVersion = typeof parsed.version === 'string' && parsed.version !== '' ? parsed.version : '0.0.0'
  } catch {
    cachedPackageVersion = '0.0.0'
  }
  return cachedPackageVersion
}

/** Platform client version header. The desktop forwards its build version in
 * `DSH_CLIENT_VERSION`; the plugin version is a truthful fallback. */
export function accountClientVersion(): string {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  return env?.DSH_CLIENT_VERSION || packageVersion()
}
