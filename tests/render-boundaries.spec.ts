/**
 * Static import-graph guards for the rendering subsystems: background and
 * glass must stay independent, neither may import the entry wiring or the
 * feature views, and neutral modules stay neutral.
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

/** Every relative import/re-export target of a source file, resolved to a path
 * relative to `src/client` with forward slashes. */
function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8')
  const specs: string[] = []
  for (const match of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const spec = match[1]
    if (!spec.startsWith('.')) continue
    const target = normalize(relative(CLIENT, resolve(dirname(file), spec))).replaceAll('\\', '/')
    specs.push(target)
  }
  return specs
}

const files = listFiles(CLIENT).map((full) => ({
  rel: relative(CLIENT, full).replaceAll('\\', '/'),
  full,
}))

function graphFor(prefixes: string[]): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const file of files) {
    if (prefixes.some((prefix) => file.rel.startsWith(prefix))) map.set(file.rel, importsOf(file.full))
  }
  return map
}

const BACKGROUND = graphFor(['bg-', 'scenes/', 'scene-loader.ts'])
const GLASS = graphFor(['glass/'])
const WEATHER = graphFor(['weather/'])
const APPEARANCE = graphFor(['appearance/'])
const NEUTRAL = graphFor(['shared/', 'palette.ts', 'bg-columns.ts'])

describe('rendering subsystem import boundaries', () => {
  it('keeps the background subsystem free of glass, entry and feature imports', () => {
    expect(BACKGROUND.size).toBeGreaterThan(5)
    for (const [file, deps] of BACKGROUND) {
      for (const dep of deps) {
        expect(dep, `${file} -> ${dep}`).not.toMatch(/^(glass\/|custom\.tsx|features\/)/)
      }
    }
  })

  it('keeps the glass subsystem free of background, entry and feature imports', () => {
    expect(GLASS.size).toBeGreaterThan(4)
    for (const [file, deps] of GLASS) {
      for (const dep of deps) {
        expect(dep, `${file} -> ${dep}`).not.toMatch(/^(bg-|scenes\/|scene-loader|custom\.tsx|features\/)/)
      }
    }
  })

  it('keeps the weather and appearance modules free of entry and feature imports', () => {
    expect(WEATHER.size).toBeGreaterThan(0)
    expect(APPEARANCE.size).toBeGreaterThan(0)
    for (const group of [WEATHER, APPEARANCE]) {
      for (const [file, deps] of group) {
        for (const dep of deps) {
          expect(dep, `${file} -> ${dep}`).not.toMatch(/^(custom\.tsx|features\/)/)
        }
      }
    }
    for (const [file, deps] of WEATHER) {
      for (const dep of deps) {
        expect(dep, `${file} -> ${dep}`).not.toMatch(/^(glass\/|bg-|scenes\/|scene-loader)/)
      }
    }
  })

  it('keeps neutral shared modules independent of every subsystem', () => {
    expect(NEUTRAL.size).toBeGreaterThan(0)
    for (const [file, deps] of NEUTRAL) {
      for (const dep of deps) {
        expect(dep, `${file} -> ${dep}`).not.toMatch(/^(glass\/|bg-|weather\/|appearance\/|custom\.tsx|features\/|palette\.ts$)/)
      }
    }
  })

  it('keeps the glass engine from naming the background layer id', () => {
    const engine = readFileSync(join(CLIENT, 'glass/glass-engine.ts'), 'utf8')
    expect(engine).not.toContain("'vx-bg'")
    expect(engine).toContain('ignoreIds')
  })

  it('keeps renderer construction and token math out of custom.tsx', () => {
    const entry = readFileSync(join(CLIENT, 'custom.tsx'), 'utf8')
    expect(entry).not.toContain('createSceneBackdrop')
    expect(entry).not.toContain('createShaderBackdrop')
    expect(entry).not.toContain('glassTokenSet')
    expect(entry).not.toContain('NEUTRAL_BACKDROP_TOKENS')
    expect(entry).not.toContain('function applyBackgroundLayer')
    expect(entry).not.toContain('function pushBgFocus')
    expect(entry).not.toContain('function createWeatherFx')
    expect(entry).toContain('createAppearanceController')
    const controller = readFileSync(join(CLIENT, 'appearance/controller.ts'), 'utf8')
    expect(controller).toContain('createAppearancePainter')
  })
})
