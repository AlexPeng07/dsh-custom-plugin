/**
 * Shared file-discovery and relative-import helpers for the static architecture
 * guards. Every relative `from` / `import` form is parsed, including
 * `import type`, re-exports and dynamic `import('…')`, and resolved against the
 * importing file.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, relative, resolve } from 'node:path'

/** TypeScript source files under `dir` (recursive unless `recursive` is false). */
export function listSourceFiles(dir: string, recursive = true): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (recursive) out.push(...listSourceFiles(full))
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

/** Resolved relative import/re-export targets of `file`, relative to `base`
 * with forward slashes. Non-relative (package) imports are ignored. */
export function relativeImportsOf(file: string, base: string): string[] {
  const text = readFileSync(file, 'utf8')
  const specs: string[] = []
  for (const match of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const spec = match[1]
    if (!spec.startsWith('.')) continue
    specs.push(normalize(relative(base, resolve(dirname(file), spec))).replaceAll('\\', '/'))
  }
  return [...new Set(specs)]
}
