/**
 * Static import-graph guards for the Host subsystems. Mirrors
 * `render-boundaries.spec.ts`: neutral modules stay neutral, each subsystem
 * stays independent, and no subsystem may import the entry or the route layer.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { listSourceFiles, relativeImportsOf } from './source-graph.ts'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src')

const files = [
  ...listSourceFiles(SRC, false)
    .map((file) => relative(SRC, file).replaceAll('\\', '/'))
    .filter((name) => name.endsWith('.ts')),
  ...listSourceFiles(join(SRC, 'shared'))
    .map((file) => relative(SRC, file).replaceAll('\\', '/')),
]

/** Every relative import/re-export target of a top-level host module, resolved
 * to the sibling file name (`x.ts`). */
function importsOf(name: string): string[] {
  return relativeImportsOf(join(SRC, name), SRC)
}

const graph = new Map<string, string[]>(files.map((name) => [name, importsOf(name)]))

const SUBSYSTEMS = [
  'extract.ts',
  'credentials.ts',
  'system-credentials.ts',
  'backup.ts',
  'state-model.ts',
  'state-merge.ts',
  'state-file.ts',
  'temp-path.ts',
  'account-balance.ts',
  'credential-service.ts',
  'mermaid-service.ts',
  'session-service.ts',
  'package-version.ts',
  'pending-usage.ts',
  'host-errors.ts',
  'loopback.ts',
  'protocol.ts',
  'dsh-home.ts',
  'mount-once.ts',
]

const ROUTE_LAYER = ['route-kit.ts', 'route-handlers.ts', 'routes.ts']
const SHARED_DOMAIN = ['shared/usage.ts', 'shared/pricing.ts', 'shared/productivity.ts']

function deps(name: string): string[] {
  const list = graph.get(name)
  if (list === undefined) throw new Error(`missing host module: ${name}`)
  return list
}

function expectNoDeps(name: string, forbidden: RegExp): void {
  for (const dep of deps(name)) {
    expect(dep, `${name} -> ${dep}`).not.toMatch(forbidden)
  }
}

describe('host subsystem import boundaries', () => {
  it('keeps every subsystem free of entry, route-layer and host-service imports', () => {
    for (const name of SUBSYSTEMS) {
      expectNoDeps(name, /^(index|routes|route-handlers|route-kit|host-service)\.ts$/)
    }
  })

  it('keeps neutral core modules dependency-free and shared usage/pricing/productivity pure', () => {
    for (const name of ['protocol.ts', 'loopback.ts', 'dsh-home.ts', 'mount-once.ts', 'temp-path.ts']) {
      expect(deps(name), name).toEqual([])
    }
    for (const dep of deps('shared/usage.ts')) expect(['protocol.ts']).toContain(dep)
    for (const dep of deps('shared/pricing.ts')) expect(['shared/usage.ts', 'protocol.ts']).toContain(dep)
    for (const dep of deps('shared/productivity.ts')) expect(['shared/pricing.ts', 'protocol.ts']).toContain(dep)
    for (const dep of deps('extract.ts')) expect(['protocol.ts']).toContain(dep)
    for (const dep of deps('account-balance.ts')) expect(['protocol.ts']).toContain(dep)
    expect(deps('mermaid-service.ts')).toEqual([])
  })

  it('keeps credentials, backup and extract independent of each other and of the state I/O', () => {
    for (const dep of deps('credentials.ts')) expect(['dsh-home.ts']).toContain(dep)
    for (const dep of deps('extract.ts')) expect(dep).not.toMatch(/^(credentials|backup|state-|system-credentials)/)
    for (const dep of deps('backup.ts')) {
      expect(['protocol.ts', 'state-model.ts', 'temp-path.ts', 'shared/usage.ts']).toContain(dep)
    }
    for (const dep of deps('credential-service.ts')) {
      expect(['credentials.ts', 'protocol.ts', 'system-credentials.ts']).toContain(dep)
    }
  })

  it('keeps the state model, merge and file layers in one direction', () => {
    for (const dep of deps('state-model.ts')) expect(['protocol.ts', 'shared/usage.ts']).toContain(dep)
    for (const dep of deps('state-merge.ts')) expect(['protocol.ts', 'state-model.ts', 'shared/usage.ts']).toContain(dep)
    for (const dep of deps('state-file.ts')) {
      expect(['dsh-home.ts', 'protocol.ts', 'state-model.ts', 'state-merge.ts', 'temp-path.ts', 'shared/usage.ts']).toContain(dep)
    }
    for (const dep of deps('session-service.ts')) expect(['extract.ts', 'protocol.ts', 'shared/usage.ts']).toContain(dep)
  })

  it('keeps host-service off the route layer and entry, and route registration off business modules', () => {
    expectNoDeps('host-service.ts', /^(index|routes|route-handlers|route-kit|extract)\.ts$/)
    expectNoDeps('status-tool.ts', /^(index|routes|route-handlers|route-kit)\.ts$/)

    for (const dep of deps('route-kit.ts')) expect(['loopback.ts']).toContain(dep)
    for (const dep of deps('route-handlers.ts')) {
      expect(['host-service.ts', 'host-errors.ts', 'backup.ts', 'route-kit.ts']).toContain(dep)
    }
    expectNoDeps('route-handlers.ts', /^(index|routes)\.ts$/)
    for (const dep of deps('routes.ts')) {
      expect(['host-service.ts', 'protocol.ts', 'route-kit.ts', 'route-handlers.ts']).toContain(dep)
    }
    expectNoDeps('routes.ts', /^index\.ts$/)
  })

  it('keeps entry coordination out of feature implementation modules', () => {
    for (const dep of deps('index.ts')) {
      expect([
        'account-balance.ts',
        'dsh-home.ts',
        'host-errors.ts',
        'host-service.ts',
        'mount-once.ts',
        'package-version.ts',
        'pending-usage.ts',
        'routes.ts',
        'state-file.ts',
        'state-model.ts',
        'status-tool.ts',
      ]).toContain(dep)
    }
    const entry = readFileSync(join(SRC, 'index.ts'), 'utf8')
    expect(entry).not.toContain('defineTool(')
    expect(entry).not.toContain('defineRoute(')
    expect(entry).not.toContain('applyEdit')
    const routes = readFileSync(join(SRC, 'routes.ts'), 'utf8')
    expect(routes).not.toContain('.applyEdit(')
    expect(routes).not.toContain('.conversationSearch(')
    expect(routes).not.toContain('.balanceGet(')
  })

  it('keeps the host import graph acyclic', () => {
    const visiting = new Set<string>()
    const visited = new Set<string>()
    const visit = (name: string, trail: string[]): void => {
      if (visited.has(name)) return
      if (visiting.has(name)) throw new Error(`cycle: ${[...trail, name].join(' -> ')}`)
      visiting.add(name)
      for (const dep of deps(name)) {
        if (graph.has(dep)) visit(dep, [...trail, name])
      }
      visiting.delete(name)
      visited.add(name)
    }
    for (const name of files) visit(name, [])
    expect(SUBSYSTEMS.every((name) => graph.has(name))).toBe(true)
    expect(ROUTE_LAYER.every((name) => graph.has(name))).toBe(true)
    expect(SHARED_DOMAIN.every((name) => graph.has(name))).toBe(true)
  })
})
