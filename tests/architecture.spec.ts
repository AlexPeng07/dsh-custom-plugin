/**
 * Whole-repository architecture guard for the host + client import graph.
 *
 * The three decoupling phases (rendering, host, client features) have their
 * own narrow boundary specs; this one pins the full layering:
 *
 *  - protocol/neutral helpers stay independent;
 *  - host subsystems and client subsystems (background, glass, weather,
 *    mermaid) never import the coordination layer or an entry;
 *  - background / glass / weather are three-way isolated (scenes belong to the
 *    background subsystem), and mermaid stays isolated from them;
 *  - host subsystems only use the dependency directions already agreed by the
 *    host conventions (a documented allowlist);
 *  - neutral shared helpers stay independent and free of Node builtins, and the
 *    pure usage/pricing/productivity domain lives in `src/shared/`;
 *  - clients never reference Node builtins and never value-import a real Host
 *    subsystem;
 *  - UI (features/*, ui/*, styles) may use client subsystems and coordination,
 *    but no subsystem may import UI back, no UI module may import an entry or a
 *    Host subsystem, shared ui models never import features, and features only
 *    import within their own domain (or shared feature modules);
 *  - only the coordination layer may directly depend on both background and
 *    glass;
 *  - the whole relative import graph (import type, re-exports and dynamic
 *    imports included) is acyclic and every relative target resolves.
 *
 * Violations are always reported as `importer -> target` lines so a failure
 * names the exact file and offending module, never just a count.
 */
import { isBuiltin } from 'node:module'
import { describe, expect, it } from 'vitest'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { listSourceFiles, moduleImportsOf, relativeImportsOf } from './source-graph.ts'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src')

type Layer = 'neutral' | 'host-subsystem' | 'client-subsystem' | 'coordination' | 'ui' | 'entry'
type ClientSubsystem = 'background' | 'glass' | 'weather' | 'mermaid'
type HostSubsystem = 'state' | 'backup' | 'credentials' | 'extract' | 'account' | 'mermaid-service'
type FeatureDomain =
  | 'shared'
  | 'about'
  | 'appearance'
  | 'backup'
  | 'balance'
  | 'command'
  | 'export'
  | 'extensions'
  | 'folders'
  | 'input'
  | 'overlays'
  | 'prompts'
  | 'search'
  | 'session'
  | 'settings'
  | 'weather'

interface FileInfo {
  readonly layer: Layer
  readonly subsystem?: string
  readonly side?: 'host' | 'client' | 'shared'
  readonly area?: 'feature' | 'ui'
  readonly featureDomain?: FeatureDomain
}

const ENTRY_FILES = new Set([
  'index.ts',
  'routes.ts',
  'route-kit.ts',
  'client/index.ts',
  'client/custom.tsx',
])

const COORDINATION_HOST = new Set([
  'host-service.ts',
  'route-handlers.ts',
  'status-tool.ts',
])

const HOST_SUBSYSTEM_OF: Readonly<Record<string, HostSubsystem>> = {
  'state.ts': 'state',
  'state-model.ts': 'state',
  'state-merge.ts': 'state',
  'state-file.ts': 'state',
  'backup.ts': 'backup',
  'credentials.ts': 'credentials',
  'credential-service.ts': 'credentials',
  'system-credentials.ts': 'credentials',
  'extract.ts': 'extract',
  'session-service.ts': 'extract',
  'account-balance.ts': 'account',
  'mermaid-service.ts': 'mermaid-service',
}

const NEUTRAL_FILES: Readonly<Record<string, 'host' | 'client' | 'shared'>> = {
  'protocol.ts': 'host',
  'loopback.ts': 'host',
  'dsh-home.ts': 'host',
  'mount-once.ts': 'host',
  'temp-path.ts': 'host',
  'host-errors.ts': 'host',
  'package-version.ts': 'host',
  'pending-usage.ts': 'host',
  'usage.ts': 'shared',
  'pricing.ts': 'shared',
  'productivity.ts': 'shared',
  'client/shared/color.ts': 'client',
  'client/shared/root-classes.ts': 'client',
  'client/palette.ts': 'client',
  'client/api.ts': 'client',
  'client/state-sync.ts': 'client',
  'client/timeline-diff.ts': 'client',
  'client/anti-scroll.ts': 'client',
}

/** Pure domain helpers shared by the Host and the browser bundle. */
const SHARED_DOMAIN_FILES = ['shared/usage.ts', 'shared/pricing.ts', 'shared/productivity.ts']

const SHARED_DOMAIN_FORBIDDEN_TARGETS = new Set([
  'index.ts',
  'host-service.ts',
  'routes.ts',
  'route-kit.ts',
  'route-handlers.ts',
  'credentials.ts',
  'credential-service.ts',
  'system-credentials.ts',
  'session-service.ts',
  'extract.ts',
])

/** Feature modules grouped by the product area they own. A feature module may
 *  import other features only inside its own domain or from `shared`. */
const FEATURE_DOMAIN_OF: Readonly<Record<string, FeatureDomain>> = {
  'about-tab.tsx': 'about',
  'about-wiring.tsx': 'about',
  'appearance-section.tsx': 'appearance',
  'appearance-wiring.tsx': 'appearance',
  'quick-appearance-panel.tsx': 'appearance',
  'ask-modal.tsx': 'overlays',
  'confirm-modal.tsx': 'overlays',
  'overlays-wiring.tsx': 'overlays',
  'backup-controls.tsx': 'backup',
  'backup-wiring.tsx': 'backup',
  'balance-controller.ts': 'balance',
  'balance-header.tsx': 'balance',
  'balance-model.ts': 'balance',
  'balance-panel.tsx': 'balance',
  'balance-popover.tsx': 'balance',
  'balance-summary.tsx': 'balance',
  'balance-wiring.tsx': 'balance',
  'budget-meter.tsx': 'balance',
  'usage-history.tsx': 'balance',
  'usage-model.ts': 'balance',
  'usage-table.tsx': 'balance',
  'command-palette.tsx': 'command',
  'command-palette-wiring.tsx': 'command',
  'export-tab.tsx': 'export',
  'export-wiring.tsx': 'export',
  'batch-modal.tsx': 'extensions',
  'mermaid-controller.ts': 'extensions',
  'mermaid-modal.tsx': 'extensions',
  'mermaid-tab.tsx': 'extensions',
  'mermaid-wiring.tsx': 'extensions',
  'toggle.tsx': 'extensions',
  'tools-tab.tsx': 'extensions',
  'tools-wiring.tsx': 'extensions',
  'folder-node.tsx': 'folders',
  'folders-tab.tsx': 'folders',
  'folders-wiring.tsx': 'folders',
  'sidebar-folders-panel.tsx': 'folders',
  'input-bridge.tsx': 'input',
  'input-bridge-wiring.tsx': 'input',
  'prompt-editor-dialog.tsx': 'prompts',
  'prompt-popover.tsx': 'prompts',
  'prompts-tab.tsx': 'prompts',
  'prompts-wiring.tsx': 'prompts',
  'template-modal.tsx': 'prompts',
  'search-tab.tsx': 'search',
  'search-wiring.tsx': 'search',
  'settings-overlays.tsx': 'settings',
  'settings-page.tsx': 'settings',
  'settings-wiring.tsx': 'settings',
  'timeline-controller.ts': 'session',
  'turn-tail-entry.tsx': 'session',
  'turn-tail-wiring.tsx': 'session',
  'weather-wiring.tsx': 'weather',
  'host-navigation.ts': 'shared',
  'overlay-root.tsx': 'shared',
  'runtime.ts': 'shared',
  'session-hooks.ts': 'shared',
  'slot-props.ts': 'shared',
  'state-controller.ts': 'shared',
  'store-actions.ts': 'shared',
}

/** Cross-domain feature edges kept deliberately; new ones must move a shared
 *  symbol into `client/ui/*` or `client/features/*`'s shared infrastructure. */
const FEATURE_ALLOWED_CROSS_EDGES = new Set([
  // Turn-tail chips render Mermaid code blocks through the shared controller.
  'client/features/turn-tail-wiring.tsx->client/features/mermaid-controller.ts',
])

const CLIENT_SUBSYSTEM_FILES: Readonly<Record<string, ClientSubsystem>> = {
  'client/mermaid-code.ts': 'mermaid',
  'client/mermaid-render.ts': 'mermaid',
  'client/mermaid-scan.ts': 'mermaid',
  'client/mermaid-url.ts': 'mermaid',
}

/**
 * Cross-subsystem host edges that existed before the subsystem split and are
 * part of the agreed host conventions (`host-boundaries.spec.ts`). Any new
 * cross-subsystem edge must be added here deliberately.
 */
const HOST_ALLOWED_CROSS_EDGES = new Set([
  'backup->state',
  'backup->usage',
  'extract->usage',
  'state->usage',
])

function classify(file: string): FileInfo | null {
  if (ENTRY_FILES.has(file)) return { layer: 'entry' }
  if (
    COORDINATION_HOST.has(file)
    || file.startsWith('client/appearance/')
    || file === 'client/glass/glass-coordination.ts'
  ) {
    return { layer: 'coordination' }
  }
  const hostSubsystem = HOST_SUBSYSTEM_OF[file]
  if (hostSubsystem !== undefined) return { layer: 'host-subsystem', subsystem: hostSubsystem, side: 'host' }
  if (file.startsWith('shared/')) return { layer: 'neutral', side: 'shared' }
  const neutralSide = NEUTRAL_FILES[file]
  if (neutralSide !== undefined) return { layer: 'neutral', side: neutralSide }
  if (file.startsWith('client/features/')) {
    return {
      layer: 'ui',
      area: 'feature',
      featureDomain: FEATURE_DOMAIN_OF[file.slice('client/features/'.length)],
    }
  }
  if (file.startsWith('client/ui/') || file === 'client/styles.ts') {
    return { layer: 'ui', area: 'ui' }
  }
  if (
    file.startsWith('client/bg-')
    || file === 'client/scene-loader.ts'
    || file.startsWith('client/scenes/')
    || file === 'client/noise-texture.ts'
    || file === 'client/shader-vertex.ts'
  ) {
    return { layer: 'client-subsystem', subsystem: 'background' }
  }
  if (file.startsWith('client/glass/')) return { layer: 'client-subsystem', subsystem: 'glass' }
  if (file.startsWith('client/weather/')) return { layer: 'client-subsystem', subsystem: 'weather' }
  const clientSubsystem = CLIENT_SUBSYSTEM_FILES[file]
  if (clientSubsystem !== undefined) return { layer: 'client-subsystem', subsystem: clientSubsystem }
  return null
}

const files = listSourceFiles(SRC)
  .map((full) => relative(SRC, full).replaceAll('\\', '/'))
  .sort()
const fileSet = new Set(files)

const info = new Map<string, FileInfo>()
const unclassified: string[] = []
for (const file of files) {
  const result = classify(file)
  if (result === null) unclassified.push(file)
  else info.set(file, result)
}

/** Raw relative targets (including unresolved ones), for the resolution test. */
const moduleImports = new Map(files.map((file) => [file, moduleImportsOf(join(SRC, file))]))
const rawEdges = new Map(files.map((file) => [file, relativeImportsOf(join(SRC, file), SRC)]))
/** Resolved in-repository edges used by the layering and cycle rules. */
const graph = new Map(files.map((file) => [file, (rawEdges.get(file) ?? []).filter((target) => fileSet.has(target))]))
/** Value (runtime) imports only: type-only edges are erased before bundling. */
const valueEdges = new Map(files.map((file) => [
  file,
  (moduleImports.get(file) ?? [])
    .filter((entry) => entry.value && entry.specifier.startsWith('.'))
    .map((entry) => relative(SRC, resolve(dirname(join(SRC, file)), entry.specifier)).replaceAll('\\', '/'))
    .filter((target) => fileSet.has(target)),
]))

function depsOf(file: string): readonly string[] {
  return graph.get(file) ?? []
}

function infoOf(file: string): FileInfo {
  const value = info.get(file)
  if (value === undefined) throw new Error(`unclassified target: ${file}`)
  return value
}

function label(file: string): string {
  const value = info.get(file)
  if (value === undefined) return file
  const kind = value.subsystem === undefined ? value.layer : `${value.layer}:${value.subsystem}`
  return `${file} [${kind}]`
}

function expectNoViolations(violations: string[], rule: string): void {
  if (violations.length > 0) {
    throw new Error(`${rule} (${violations.length} violation(s)):\n${violations.join('\n')}`)
  }
  expect(violations).toEqual([])
}

function findCycles(edges: Map<string, string[]>): string[] {
  const mark = new Map<string, 0 | 1 | 2>()
  const stack: string[] = []
  const cycles: string[] = []
  const seen = new Set<string>()
  const visit = (node: string): void => {
    mark.set(node, 1)
    stack.push(node)
    for (const dep of edges.get(node) ?? []) {
      if (!fileSet.has(dep)) continue
      const state = mark.get(dep) ?? 0
      if (state === 1) {
        const cycle = [...stack.slice(stack.indexOf(dep)), dep].join(' -> ')
        if (!seen.has(cycle)) {
          seen.add(cycle)
          cycles.push(cycle)
        }
      } else if (state === 0) {
        visit(dep)
      }
    }
    stack.pop()
    mark.set(node, 2)
  }
  for (const file of files) {
    if ((mark.get(file) ?? 0) === 0) visit(file)
  }
  return cycles
}

describe('whole-repository architecture', () => {
  it('classifies every source file into one declared layer', () => {
    expect(files.length).toBeGreaterThan(150)
    expect(unclassified).toEqual([])
    const count = (layer: Layer): number => files.filter((file) => infoOf(file).layer === layer).length
    expect(count('entry')).toBe(ENTRY_FILES.size)
    expect(count('coordination')).toBeGreaterThan(5)
    expect(count('host-subsystem')).toBeGreaterThan(10)
    expect(count('client-subsystem')).toBeGreaterThan(20)
    expect(count('ui')).toBeGreaterThan(50)
    expect(count('neutral')).toBeGreaterThan(10)
  })

  it('assigns every feature module to one feature domain', () => {
    const missing = files
      .filter((file) => file.startsWith('client/features/'))
      .filter((file) => infoOf(file).featureDomain === undefined)
    expect(missing).toEqual([])
  })

  it('resolves every relative import to a source file', () => {
    const unresolved = files.flatMap((file) =>
      (rawEdges.get(file) ?? [])
        .filter((target) => !fileSet.has(target))
        .map((target) => `${file} -> ${target}`),
    )
    expectNoViolations(unresolved, 'unresolved relative imports')
  })

  it('includes import type, re-export and dynamic import edges in the graph', () => {
    const loader = depsOf('client/scene-loader.ts')
    // Dynamic import of a scene chunk.
    expect(loader).toContain('client/scenes/sharks.ts')
    // Type-only import of the shared scene id union.
    expect(loader).toContain('protocol.ts')
    // Re-export chains are resolved too.
    expect(depsOf('state.ts')).toContain('state-model.ts')
  })

  it('tells type-only imports apart from runtime value imports via the AST', () => {
    const usage = moduleImports.get('shared/usage.ts') ?? []
    expect(usage.find((entry) => entry.specifier === '@deepseek-ai/dsh-session')?.value).toBe(false)
    expect(usage.find((entry) => entry.specifier === '../protocol.ts')?.value).toBe(false)
    const pricing = moduleImports.get('shared/pricing.ts') ?? []
    expect(pricing.find((entry) => entry.specifier === './usage.ts')?.value).toBe(true)
    expect(pricing.find((entry) => entry.specifier === '../protocol.ts')?.value).toBe(false)
  })

  it('keeps the whole src import graph acyclic', () => {
    expectNoViolations(findCycles(graph), 'import cycles')
  })

  it('keeps every subsystem off the coordination layer and entry files', () => {
    const violations: string[] = []
    for (const file of files) {
      const from = infoOf(file)
      if (from.layer !== 'host-subsystem' && from.layer !== 'client-subsystem') continue
      for (const dep of depsOf(file)) {
        const to = infoOf(dep)
        if (to.layer === 'coordination' || to.layer === 'entry') {
          violations.push(`${label(file)} -> ${label(dep)}`)
        }
      }
    }
    expectNoViolations(violations, 'subsystem -> coordination/entry dependencies')
  })

  it('keeps the background, glass and weather subsystems three-way isolated', () => {
    const render = new Set(['background', 'glass', 'weather'])
    const violations: string[] = []
    for (const file of files) {
      const from = infoOf(file)
      if (from.layer !== 'client-subsystem' || from.subsystem === undefined || !render.has(from.subsystem)) continue
      for (const dep of depsOf(file)) {
        const to = infoOf(dep)
        if (to.layer === 'client-subsystem' && to.subsystem !== undefined && render.has(to.subsystem) && to.subsystem !== from.subsystem) {
          violations.push(`${label(file)} -> ${label(dep)}`)
        }
      }
    }
    expectNoViolations(violations, 'background/glass/weather cross-subsystem dependencies')
  })

  it('keeps the mermaid subsystem isolated from the other client subsystems', () => {
    const violations: string[] = []
    for (const file of files) {
      const from = infoOf(file)
      if (from.layer !== 'client-subsystem') continue
      for (const dep of depsOf(file)) {
        const to = infoOf(dep)
        if (to.layer !== 'client-subsystem') continue
        if (from.subsystem === 'mermaid' && to.subsystem !== 'mermaid') {
          violations.push(`${label(file)} -> ${label(dep)}`)
        }
        if (to.subsystem === 'mermaid' && from.subsystem !== 'mermaid') {
          violations.push(`${label(file)} -> ${label(dep)}`)
        }
      }
    }
    expectNoViolations(violations, 'mermaid cross-subsystem dependencies')
  })

  it('keeps host subsystems on the documented dependency allowlist and off client files', () => {
    const violations: string[] = []
    for (const file of files) {
      const from = infoOf(file)
      if (from.layer !== 'host-subsystem') continue
      for (const dep of depsOf(file)) {
        const to = infoOf(dep)
        if (to.layer === 'neutral') continue
        if (to.layer === 'host-subsystem') {
          if (to.subsystem === from.subsystem) continue
          if (HOST_ALLOWED_CROSS_EDGES.has(`${from.subsystem}->${to.subsystem}`)) continue
        }
        violations.push(`${label(file)} -> ${label(dep)}`)
      }
    }
    expectNoViolations(violations, 'host subsystem dependency allowlist violations')
  })

  it('keeps client subsystems free of host subsystems and vice versa', () => {
    const violations: string[] = []
    for (const file of files) {
      const from = infoOf(file)
      if (from.layer === 'client-subsystem') {
        for (const dep of depsOf(file)) {
          const to = infoOf(dep)
          if (to.layer === 'host-subsystem') violations.push(`${label(file)} -> ${label(dep)}`)
        }
      }
      if (from.layer === 'host-subsystem') {
        for (const dep of depsOf(file)) {
          const to = infoOf(dep)
          if (to.layer === 'client-subsystem') violations.push(`${label(file)} -> ${label(dep)}`)
        }
      }
    }
    expectNoViolations(violations, 'client <-> host subsystem dependencies')
  })

  it('allows UI to depend on client subsystems but forbids host subsystems, entries and reverse UI edges', () => {
    const violations: string[] = []
    let uiToClientSubsystem = 0
    for (const file of files) {
      const from = infoOf(file)
      if (from.layer === 'ui') {
        for (const dep of depsOf(file)) {
          const to = infoOf(dep)
          if (to.layer === 'entry') violations.push(`${label(file)} -> ${label(dep)} [entry]`)
          if (to.layer === 'host-subsystem') violations.push(`${label(file)} -> ${label(dep)} [host subsystem]`)
          if (to.layer === 'client-subsystem') uiToClientSubsystem++
        }
        continue
      }
      if (from.layer !== 'host-subsystem' && from.layer !== 'client-subsystem') continue
      for (const dep of depsOf(file)) {
        const to = infoOf(dep)
        if (to.layer === 'ui') violations.push(`${label(file)} -> ${label(dep)} [reverse UI edge]`)
      }
    }
    expect(uiToClientSubsystem).toBeGreaterThan(0)
    expectNoViolations(violations, 'UI reverse dependency / UI -> entry / UI -> host subsystem violations')
  })

  it('keeps shared usage/pricing/productivity pure and off Node builtins and host services', () => {
    const violations: string[] = []
    for (const file of SHARED_DOMAIN_FILES) {
      expect(fileSet.has(file), `missing shared module ${file}`).toBe(true)
      for (const entry of moduleImports.get(file) ?? []) {
        if (entry.specifier.startsWith('node:') || isBuiltin(entry.specifier)) {
          violations.push(`${file} -> ${entry.specifier} [Node builtin]`)
        }
      }
      for (const dep of depsOf(file)) {
        if (SHARED_DOMAIN_FORBIDDEN_TARGETS.has(dep)) violations.push(`${file} -> ${dep} [host service]`)
      }
    }
    expectNoViolations(violations, 'shared domain purity violations')
  })

  it('keeps every client module free of Node builtins', () => {
    const violations: string[] = []
    for (const file of files) {
      if (!file.startsWith('client/')) continue
      for (const entry of moduleImports.get(file) ?? []) {
        if (entry.specifier.startsWith('node:') || isBuiltin(entry.specifier)) {
          violations.push(`${file} -> ${entry.specifier}`)
        }
      }
    }
    expectNoViolations(violations, 'client -> Node builtin dependencies')
  })

  it('forbids client value imports of real host subsystems', () => {
    const violations: string[] = []
    for (const file of files) {
      if (!file.startsWith('client/')) continue
      for (const dep of valueEdges.get(file) ?? []) {
        const to = infoOf(dep)
        if (to.layer === 'host-subsystem') violations.push(`${label(file)} =[value]=> ${label(dep)}`)
      }
    }
    expectNoViolations(violations, 'client value imports of host subsystems')
  })

  it('keeps feature modules inside their domain and shared ui models off features', () => {
    const violations: string[] = []
    for (const file of files) {
      const from = infoOf(file)
      if (from.layer !== 'ui') continue
      if (from.area === 'ui') {
        for (const dep of depsOf(file)) {
          if (infoOf(dep).area === 'feature') violations.push(`${label(file)} -> ${label(dep)} [ui -> feature]`)
        }
        continue
      }
      if (from.area !== 'feature') continue
      for (const dep of depsOf(file)) {
        const to = infoOf(dep)
        if (to.area !== 'feature') continue
        if (to.featureDomain === 'shared') continue
        if (from.featureDomain !== undefined && from.featureDomain === to.featureDomain) continue
        if (FEATURE_ALLOWED_CROSS_EDGES.has(`${file}->${dep}`)) continue
        violations.push(`${label(file)} [${from.featureDomain ?? 'unknown'}] -> ${label(dep)} [${to.featureDomain ?? 'unknown'}]`)
      }
    }
    expectNoViolations(violations, 'feature domain boundary violations')
  })

  it('keeps neutral modules independent of every other layer', () => {
    const violations: string[] = []
    for (const file of files) {
      const from = infoOf(file)
      if (from.layer !== 'neutral') continue
      for (const dep of depsOf(file)) {
        const to = infoOf(dep)
        if (to.layer !== 'neutral') violations.push(`${label(file)} -> ${label(dep)}`)
      }
    }
    expectNoViolations(violations, 'neutral-layer dependencies')
  })

  it('allows only the coordination layer to depend on both background and glass', () => {
    const violations: string[] = []
    const coordinators: string[] = []
    for (const file of files) {
      const from = infoOf(file)
      const background = depsOf(file).filter((dep) => {
        const to = infoOf(dep)
        return to.layer === 'client-subsystem' && to.subsystem === 'background'
      })
      const glass = depsOf(file).filter((dep) => {
        const to = infoOf(dep)
        return to.layer === 'client-subsystem' && to.subsystem === 'glass'
      })
      if (background.length === 0 || glass.length === 0) continue
      if (from.layer === 'coordination') {
        coordinators.push(file)
      } else {
        violations.push(`${label(file)} -> background:[${background.join(', ')}] glass:[${glass.join(', ')}]`)
      }
    }
    expect(coordinators.length).toBeGreaterThan(0)
    expectNoViolations(violations, 'non-coordination modules depending on both background and glass')
  })
})
