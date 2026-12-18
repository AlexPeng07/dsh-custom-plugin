/**
 * Static client boundaries for the decoupled entry:
 * - custom.tsx owns install/store/slot registration/disposer only: no concrete
 *   feature component definitions and no direct glass-engine, background
 *   runtime or weather imports.
 * - the settings document glass sync lives in the glass coordination layer.
 * - feature and ui modules never import the entry module back.
 */
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLIENT = resolve(dirname(fileURLToPath(import.meta.url)), '../src/client')

function listFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listFiles(full))
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full)
  }
  return out
}

/** Relative import/re-export targets resolved against src/client. */
function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8')
  const specs: string[] = []
  for (const match of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const spec = match[1]
    if (!spec.startsWith('.')) continue
    specs.push(normalize(relative(CLIENT, resolve(dirname(file), spec))).replaceAll('\\', '/'))
  }
  return specs
}

const entryPath = join(CLIENT, 'custom.tsx')
const entry = readFileSync(entryPath, 'utf8')

describe('client entry boundaries', () => {
  it('keeps concrete feature component definitions out of custom.tsx', () => {
    expect(entry).not.toContain('React.createElement(')
    expect(entry).not.toMatch(/\bfunction\s+[A-Z][A-Za-z0-9]*\s*\(/)
    expect(entry).not.toMatch(/\bconst\s+[A-Z][A-Za-z0-9]*\s*(?::[^=]+)?=\s*\([^)]*\)\s*(?::[^=]+)?=>/)
  })

  it('keeps the entry free of glass-engine, background-runtime and weather imports/calls', () => {
    for (const dep of importsOf(entryPath)) {
      expect(dep, `custom.tsx -> ${dep}`).not.toMatch(/^(glass\/|bg-|scenes\/|scene-loader|weather\/)/)
    }
    expect(entry).not.toContain('syncGlassDocument')
    expect(entry).not.toContain('disposeGlassDocument')
    expect(entry).not.toContain('resolveGlassMode')
    expect(entry).not.toContain('liquidUrlSupportedNow')
  })

  it('moves settings-document glass sync into the glass coordination layer', () => {
    const coordination = readFileSync(join(CLIENT, 'glass/glass-coordination.ts'), 'utf8')
    expect(coordination).toContain('syncGlassDocument(doc, { liquid, fills: [], dark, hostSurfaces: false })')
    expect(coordination).toContain('disposeGlassDocument(doc)')
    expect(coordination).toContain('resolveGlassMode(glassOn, glassMode, liquidUrlSupportedNow())')
    const settingsWiring = readFileSync(join(CLIENT, 'features/settings-wiring.tsx'), 'utf8')
    expect(settingsWiring).toContain("from '../glass/glass-coordination.ts'")
    expect(settingsWiring).not.toContain('glass-engine')
    expect(settingsWiring).toContain('useSettingsGlassDocument(pageRef, glassOn, glassMode, dark)')
  })

  it('keeps feature and ui modules free of reverse imports of the entry', () => {
    for (const group of ['features/', 'ui/']) {
      const files = listFiles(join(CLIENT, group.slice(0, -1)))
      expect(files.length).toBeGreaterThan(10)
      for (const file of files) {
        const rel = relative(CLIENT, file).replaceAll('\\', '/')
        for (const dep of importsOf(file)) {
          expect(dep, `${rel} -> ${dep}`).not.toMatch(/^(custom\.tsx?$|index\.ts$|\.\.\/custom)/)
        }
      }
    }
  })
})
