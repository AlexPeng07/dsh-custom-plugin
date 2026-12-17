import { afterEach, describe, expect, it } from 'vitest'
import { SCENE_PRESETS, createSceneBackdrop, type SceneHostLike } from '../src/client/bg-scene.ts'
import {
  DEFAULT_SCENE_CHUNKS,
  SCENE_CHUNK_DEPS,
  SCENE_SHARED_CHUNKS,
  createSceneModuleLoader,
  importSceneModule,
  preloadSceneChunks,
  sceneChunkFile,
  type SceneModule,
} from '../src/client/scene-loader.ts'
import tsdownConfig, { chunkBanner, rewriteChunkRequires } from '../tsdown.config.ts'

const ENV_KEY = 'VX_CLIENT_SINGLE_FILE'
const previousEnv = process.env[ENV_KEY]
afterEach(() => {
  if (previousEnv === undefined) delete process.env[ENV_KEY]
  else process.env[ENV_KEY] = previousEnv
})

function sceneModule(id: string, created?: string[]): SceneModule {
  return {
    create() {
      created?.push(id)
      return {
        resize() {},
        setOptions() {},
        pause() {},
        resume() {},
        destroy() {},
      }
    },
  }
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('scene chunk manifest and registration', () => {
  it('maps every scene preset to its own package-local chunk', () => {
    expect(Object.keys(SCENE_CHUNK_DEPS).sort()).toEqual(Object.keys(SCENE_PRESETS).sort())
    for (const id of Object.keys(SCENE_PRESETS) as (keyof typeof SCENE_PRESETS)[]) {
      expect(sceneChunkFile(id)).toBe(`./client.${id}.js`)
      expect(SCENE_CHUNK_DEPS[id][0]).toBe(SCENE_SHARED_CHUNKS.core)
      const kind = SCENE_PRESETS[id].kind
      if (kind === 'lagoon') expect(SCENE_CHUNK_DEPS[id]).toContain(SCENE_SHARED_CHUNKS.lagoon)
      if (kind === 'ambient') expect(SCENE_CHUNK_DEPS[id]).toContain(SCENE_SHARED_CHUNKS.ambient)
      if (kind === 'ink') expect(SCENE_CHUNK_DEPS[id]).toEqual([SCENE_SHARED_CHUNKS.core])
    }
    expect(DEFAULT_SCENE_CHUNKS).toEqual([SCENE_SHARED_CHUNKS.core, './client.sharks.js'])
  })

  it('declares entry deps only for the default path and chunk deps from imports', () => {
    const entry = chunkBanner({ fileName: 'client.js', isEntry: true, imports: [] }, true)
    expect(entry).toContain('id: "@alexpeng/dsh-custom-plugin"')
    expect(entry).toContain('deps: ["./client.scene-core.js","./client.sharks.js"]')
    expect(entry).not.toContain('chunk:')
    expect(entry).toContain('factory: (require) => {')

    const sharks = chunkBanner({
      fileName: 'client.sharks.js',
      isEntry: false,
      imports: ['client.scene-core.js'],
    }, true)
    expect(sharks).toContain('chunk: "client.sharks.js"')
    expect(sharks).toContain('deps: ["./client.scene-core.js"]')

    const reef = chunkBanner({
      fileName: 'client.reef.js',
      isEntry: false,
      imports: ['client.scene-lagoon.js'],
    }, true)
    expect(reef).toContain('deps: ["./client.scene-lagoon.js"]')

    const single = chunkBanner({ fileName: 'client.js', isEntry: true, imports: [] }, false)
    expect(single).not.toContain('deps:')
  })

  it('rewrites dynamic imports to require.async and chunk requires to absolute chunk ids', () => {
    const entryCode = 'const a = await Promise.resolve().then(() => require("./client.reef.js"));'
    expect(rewriteChunkRequires(entryCode, true)).toContain('require.async("./client.reef.js")')

    const chunkCode = 'const core = require("./client.scene-core.js"); require("react");'
    const rewritten = rewriteChunkRequires(chunkCode, false)
    expect(rewritten).toContain('require("@alexpeng/dsh-custom-plugin/client.scene-core.js")')
    expect(rewritten).toContain('require("react")')
    expect(() => rewriteChunkRequires('const core = require("./client.scene-core.js")', true)).toThrow()
  })

  it('switches between split chunks and the single-file fallback build', () => {
    const hasPlugin = (config: { plugins?: unknown } | undefined, name: string): boolean => {
      if (config === undefined || !Array.isArray(config.plugins)) return false
      const plugins = config.plugins as Array<{ name?: string } | null>
      return plugins.some((plugin) => plugin?.name === name)
    }
    delete process.env[ENV_KEY]
    const splitClient = tsdownConfig().find((config) => String(config.name).endsWith('/client'))
    expect(splitClient).toBeDefined()
    const splitOut = splitClient!.outputOptions as Record<string, unknown>
    expect(splitOut.codeSplitting).not.toBe(false)
    expect(hasPlugin(splitClient, 'dsh-scene-chunks')).toBe(true)
    expect(splitClient!.define?.['process.env.VX_SCENE_SPLIT']).toBe('"1"')
    const splitBanner = splitOut.banner as (chunk: { fileName: string; isEntry: boolean; imports: string[] }) => string
    expect(splitBanner({ fileName: 'client.js', isEntry: true, imports: [] })).toContain('deps:')

    process.env[ENV_KEY] = '1'
    const singleClient = tsdownConfig().find((config) => String(config.name).endsWith('/client'))
    expect(singleClient).toBeDefined()
    const singleOut = singleClient!.outputOptions as Record<string, unknown>
    expect(singleOut.codeSplitting).toBe(false)
    expect(hasPlugin(singleClient, 'dsh-scene-chunks')).toBe(false)
    expect(singleClient!.define?.['process.env.VX_SCENE_SPLIT']).toBe('"0"')
  })
})

describe('scene module loader', () => {
  it('loads only sharks and its preload on the default path', async () => {
    const imports: string[] = []
    const preloads: string[] = []
    const loader = createSceneModuleLoader({
      importScene: async (id) => { imports.push(id); return sceneModule(id) },
      preload: async (id) => { preloads.push(id) },
    })
    const first = await loader.load('sharks')
    expect(first.preset).toBe('sharks')
    expect(first.fallback).toBe(false)
    expect(imports).toEqual(['sharks'])
    expect(preloads).toEqual(['sharks'])
    expect(loader.cached('sharks')).toBeDefined()
    expect(loader.cached('reef')).toBeUndefined()

    await loader.load('sharks')
    expect(imports).toEqual(['sharks'])
    expect(preloads).toEqual(['sharks'])
  })

  it('loads another scene on demand and dedupes concurrent requests', async () => {
    const imports: string[] = []
    const preloads: string[] = []
    const loader = createSceneModuleLoader({
      importScene: async (id) => { imports.push(id); return sceneModule(id) },
      preload: async (id) => { preloads.push(id) },
    })
    await loader.load('sharks')
    const reef = await loader.load('reef')
    expect(reef.preset).toBe('reef')
    expect(imports).toEqual(['sharks', 'reef'])
    expect(preloads).toEqual(['sharks', 'reef'])

    await Promise.all([loader.load('koi'), loader.load('koi')])
    expect(imports.filter((id) => id === 'koi')).toHaveLength(1)
    expect(preloads.filter((id) => id === 'koi')).toHaveLength(1)
  })

  it('falls back to sharks and records a diagnostic when a chunk fails', async () => {
    const imports: string[] = []
    const diags: string[] = []
    const loader = createSceneModuleLoader({
      importScene: async (id) => {
        imports.push(id)
        if (id === 'reef') throw new Error('chunk 404')
        return sceneModule(id)
      },
      preload: async () => {},
      diag: (message) => diags.push(message),
    })
    const result = await loader.load('reef')
    expect(result.preset).toBe('sharks')
    expect(result.fallback).toBe(true)
    expect(imports).toEqual(['reef', 'sharks'])
    expect(diags.some((line) => line.includes('scene chunk failed: reef') && line.includes('chunk 404'))).toBe(true)
  })

  it('falls back when the preload fails and rejects with diagnostics when sharks fails too', async () => {
    const diags: string[] = []
    const preloadFailure = createSceneModuleLoader({
      importScene: async (id) => sceneModule(id),
      preload: async (id) => { if (id === 'reef') throw new Error('core missing') },
      diag: (message) => diags.push(message),
    })
    const fallback = await preloadFailure.load('reef')
    expect(fallback.preset).toBe('sharks')
    expect(fallback.fallback).toBe(true)
    expect(diags.some((line) => line.includes('scene chunk failed: reef') && line.includes('core missing'))).toBe(true)

    const bothDiags: string[] = []
    const broken = createSceneModuleLoader({
      importScene: async () => { throw new Error('network down') },
      preload: async () => {},
      diag: (message) => bothDiags.push(message),
    })
    await expect(broken.load('reef')).rejects.toThrow('network down')
    expect(bothDiags.some((line) => line.includes('scene chunk failed: reef'))).toBe(true)
    expect(bothDiags.some((line) => line.includes('scene fallback failed: sharks'))).toBe(true)
  })

  it('keeps the single-file path working without chunk loading', async () => {
    await expect(preloadSceneChunks('sharks')).resolves.toBeUndefined()
    const [sharks, reef, koi] = await Promise.all([
      importSceneModule('sharks'),
      importSceneModule('reef'),
      importSceneModule('koi'),
    ])
    expect(typeof sharks.create).toBe('function')
    expect(typeof reef.create).toBe('function')
    expect(typeof koi.create).toBe('function')
  })
})

describe('scene backdrop chunk fallback', () => {
  function fakeCanvas() {
    const canvas = {
      width: 0,
      height: 0,
      clientWidth: 0,
      clientHeight: 0,
      style: {} as Record<string, string>,
      getContext() { return {} },
      toDataURL() { return '' },
      remove() {},
    }
    return canvas
  }

  function fakeHost() {
    const appended: unknown[] = []
    const host: SceneHostLike & { style: Record<string, string> } = {
      style: {},
      appendChild(node: unknown) { appended.push(node); return node as never },
      getAttribute() { return null },
    }
    return { host, appended }
  }

  it('renders the default scene and records a diagnostic when a selected chunk fails', async () => {
    const created: string[] = []
    const diags: string[] = []
    const failures: string[] = []
    const loader = createSceneModuleLoader({
      importScene: async (id) => {
        if (id === 'reef') throw new Error('chunk 404')
        return sceneModule(id, created)
      },
      preload: async () => {},
      diag: (message) => diags.push(message),
    })
    const canvas = fakeCanvas()
    const { host, appended } = fakeHost()
    const handle = createSceneBackdrop({
      doc: { createElement: () => canvas } as never,
      host,
      preset: 'reef',
      params: {},
      tint: '#ffffff',
      dark: false,
      loader,
      onDiag: (message) => diags.push(message),
      onFailure: (message) => failures.push(message),
    })
    await flush()
    expect(appended).toHaveLength(1)
    expect(host.style.background).toBe('#ffffff')
    expect(created).toEqual(['sharks'])
    expect(failures).toEqual([])
    expect(diags.some((line) => line.includes('scene chunk failed: reef'))).toBe(true)
    handle.destroy()
    expect(host.style.background).toBe('')
  })

  it('reports a total failure when even the default scene cannot load', async () => {
    const diags: string[] = []
    const failures: string[] = []
    const loader = createSceneModuleLoader({
      importScene: async () => { throw new Error('offline') },
      preload: async () => {},
      diag: (message) => diags.push(message),
    })
    const canvas = fakeCanvas()
    const { host } = fakeHost()
    const handle = createSceneBackdrop({
      doc: { createElement: () => canvas } as never,
      host,
      preset: 'sharks',
      params: {},
      tint: '#ffffff',
      dark: false,
      loader,
      onDiag: (message) => diags.push(message),
      onFailure: (message) => failures.push(message),
    })
    await flush()
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('scene unavailable')
    expect(diags.some((line) => line.includes('scene chunk failed: sharks'))).toBe(true)
    handle.destroy()
  })
})
