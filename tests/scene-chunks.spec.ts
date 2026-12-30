import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { SCENE_PRESETS, createSceneBackdrop, type SceneHostLike, type ScenePreset } from '../src/client/bg-scene.ts'
import {
  DEFAULT_SCENE_CHUNK,
  SCENE_CHUNK_DEPS,
  SCENE_SHARED_CHUNKS,
  createSceneModuleLoader,
  createScenePrefetcher,
  importSceneModule,
  preloadSceneChunks,
  sceneChunkFile,
  type SceneModule,
} from '../src/client/scene-loader.ts'
import tsdownConfig, { chunkBanner, rewriteChunkRequires } from '../tsdown.config.ts'
import { asciiParamsFromCfg, sceneParamsResolver, setParamInCfg } from '../src/client/bg-params.ts'
import { DEFAULT_CONFIG, type CustomPluginConfig } from '../src/protocol.ts'
// @ts-expect-error plain ESM packaging script without a declaration file
import { verifyPackShape } from '../scripts/pack.mjs'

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
    expect(DEFAULT_SCENE_CHUNK).toBe('./client.sharks.js')
  })

  it('prefetches the default scene chunk best-effort, dedupes and retries failures', async () => {
    let preloads = 0
    let imports = 0
    const prefetch = createScenePrefetcher({
      preload: async () => { preloads++ },
      importScene: async () => { imports++; return sceneModule('sharks') },
    })
    await Promise.all([prefetch(), prefetch('sharks')])
    await prefetch('sharks')
    expect(preloads).toBe(1)
    expect(imports).toBe(1)

    let attempts = 0
    const retrying = createScenePrefetcher({
      preload: async () => {},
      importScene: async () => {
        attempts++
        if (attempts === 1) throw new Error('offline')
        return sceneModule('sharks')
      },
    })
    await expect(retrying('sharks')).resolves.toBeUndefined()
    await expect(retrying('sharks')).resolves.toBeUndefined()
    expect(attempts).toBe(2)
  })

  it('keeps scene chunks out of entry deps and declares chunk deps from imports', () => {
    const entry = chunkBanner({ fileName: 'client.js', isEntry: true, imports: ['client.sharks.js'] })
    expect(entry).toContain('id: "@alexpeng/dsh-custom-plugin"')
    expect(entry).not.toContain('deps:')
    expect(entry).not.toContain('chunk:')
    expect(entry).toContain('factory: (require) => {')

    const sharks = chunkBanner({
      fileName: 'client.sharks.js',
      isEntry: false,
      imports: ['client.scene-core.js'],
    })
    expect(sharks).toContain('chunk: "client.sharks.js"')
    expect(sharks).toContain('deps: ["./client.scene-core.js"]')

    const reef = chunkBanner({
      fileName: 'client.reef.js',
      isEntry: false,
      imports: ['client.scene-lagoon.js'],
    })
    expect(reef).toContain('deps: ["./client.scene-lagoon.js"]')
  })

  it('activates the entry even when the default sharks chunk fails to arrive', async () => {
    const entry = chunkBanner({ fileName: 'client.js', isEntry: true, imports: ['client.sharks.js'] })
    const head = entry.slice(0, entry.indexOf('factory:'))
    const depsMatch = /deps:\s*(\[[^\]]*\])/.exec(head)
    const entryDeps = depsMatch === null ? [] : JSON.parse(depsMatch[1]) as string[]
    // dsh 0.3 pre-arrives registration deps before materializing the entry, so
    // the entry must carry no scene chunk deps: a blocked sharks chunk can
    // only fail the runtime scene load, never the plugin activation itself.
    expect(entryDeps).toEqual([])
    expect(entry).toContain('factory: (require) => {')

    const diags: string[] = []
    const loader = createSceneModuleLoader({
      importScene: async () => { throw new Error('blocked sharks chunk') },
      preload: async () => {},
      diag: (line) => diags.push(line),
    })
    await expect(loader.load('sharks')).rejects.toThrow('blocked sharks chunk')
    expect(diags.some((line) => line.includes('scene chunk failed: sharks'))).toBe(true)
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
    expect(splitBanner({ fileName: 'client.js', isEntry: true, imports: [] })).not.toContain('deps:')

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

  it('ships explicit single-file and split packaging scripts', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>
    }
    expect(pkg.scripts['pack:single']).toBe('node scripts/pack.mjs --single')
    expect(pkg.scripts['pack:split']).toBe('node scripts/pack.mjs')
  })

  it('verifies the single-file tarball shape has no chunk and split packs require chunks', () => {
    const single = verifyPackShape(['package/lib/client.js', 'package/lib/index.js'], true)
    expect(single.ok).toBe(true)
    expect(single.clientFiles).toEqual(['lib/client.js'])

    const leaked = verifyPackShape(['package/lib/client.js', 'package/lib/client.sharks.js'], true)
    expect(leaked.ok).toBe(false)
    expect(leaked.error).toContain('contains chunks')

    const sceneChunks = (Object.keys(SCENE_PRESETS) as string[]).map((id) => `package/lib/client.${id}.js`)
    const split = verifyPackShape([
      'package/lib/client.js',
      'package/lib/client.scene-core.js',
      ...sceneChunks,
    ], false)
    expect(split.ok).toBe(true)
    expect(verifyPackShape(['package/lib/client.js'], false).ok).toBe(false)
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

  it('keeps sharks defaults when a fallback reef chunk is configured with a flat opacity override', async () => {
    const canvas = fakeCanvas()
    const { host } = fakeHost()
    let cfg: CustomPluginConfig = { ...DEFAULT_CONFIG, bgFx: 'ascii', bgFxPreset: 'reef', bgOpacity: 0.55 }
    const loader = createSceneModuleLoader({
      importScene: async (id) => {
        if (id === 'reef') throw new Error('chunk 404')
        return sceneModule(id)
      },
      preload: async () => {},
    })
    const handle = createSceneBackdrop({
      doc: { createElement: () => canvas } as never,
      host,
      preset: 'reef',
      params: asciiParamsFromCfg(cfg, 'reef'),
      resolveParams: sceneParamsResolver(() => cfg),
      tint: '#ffffff',
      dark: false,
      loader,
    })
    await flush()
    // Cold start: the flat 0.55 belongs to the failed reef preset, not sharks.
    expect(canvas.style.opacity).toBe('0.7')
    // A slider move writes the same flat field and repaints the configured scene.
    cfg = setParamInCfg(cfg, 'ascii', 'reef', 'opacity', 0.55)
    handle.setParams(asciiParamsFromCfg(cfg, 'reef'))
    expect(canvas.style.opacity).toBe('0.7')
    handle.destroy()
  })

  it('ignores live updates for the failed preset while fallback sharks is mounted', async () => {
    const canvas = fakeCanvas()
    const { host } = fakeHost()
    let cfg: CustomPluginConfig = { ...DEFAULT_CONFIG, bgFx: 'ascii', bgFxPreset: 'sharks' }
    const loader = createSceneModuleLoader({
      importScene: async (id) => {
        if (id === 'reef') throw new Error('chunk 404')
        return sceneModule(id)
      },
      preload: async () => {},
    })
    const resolveParams = sceneParamsResolver(() => cfg)
    const handle = createSceneBackdrop({
      doc: { createElement: () => canvas } as never,
      host,
      preset: 'sharks',
      params: asciiParamsFromCfg(cfg, 'sharks'),
      resolveParams,
      tint: '#ffffff',
      dark: false,
      loader,
    })
    await flush()
    expect(canvas.style.opacity).toBe('0.7')
    cfg = { ...cfg, bgFxPreset: 'reef' }
    handle.setPreset('reef')
    handle.setParams(asciiParamsFromCfg(cfg, 'reef'))
    await flush()
    expect(canvas.style.opacity).toBe('0.7')
    // The reef slider writes cfg.bgOpacity = 0.55; sharks must keep 0.7.
    cfg = setParamInCfg(cfg, 'ascii', 'reef', 'opacity', 0.55)
    handle.setParams(asciiParamsFromCfg(cfg, 'reef'))
    expect(cfg.bgOpacity).toBe(0.55)
    expect(canvas.style.opacity).toBe('0.7')
    handle.destroy()
  })

  it('keeps normal slider updates and sharks defaults on a normal preset switch', async () => {
    const canvas = fakeCanvas()
    const { host } = fakeHost()
    let cfg: CustomPluginConfig = { ...DEFAULT_CONFIG, bgFx: 'ascii', bgFxPreset: 'reef', bgOpacity: 0.55 }
    const loader = createSceneModuleLoader({
      importScene: async () => sceneModule('ok'),
      preload: async () => {},
    })
    const handle = createSceneBackdrop({
      doc: { createElement: () => canvas } as never,
      host,
      preset: 'reef',
      params: asciiParamsFromCfg(cfg, 'reef'),
      resolveParams: sceneParamsResolver(() => cfg),
      tint: '#ffffff',
      dark: false,
      loader,
    })
    await flush()
    expect(canvas.style.opacity).toBe('0.55')
    cfg = setParamInCfg(cfg, 'ascii', 'reef', 'opacity', 0.8)
    handle.setParams(asciiParamsFromCfg(cfg, 'reef'))
    expect(canvas.style.opacity).toBe('0.8')
    // Switching back to sharks with no override resolves sharks' own default.
    cfg = { ...cfg, bgFxPreset: 'sharks', bgOpacity: -1 }
    handle.setPreset('sharks')
    handle.setParams(asciiParamsFromCfg(cfg, 'sharks'))
    await flush()
    expect(canvas.style.opacity).toBe('0.7')
    handle.destroy()
  })

  it('never acquires a context on the scene canvas before the engine does (all 17 scenes)', async () => {
    for (const id of Object.keys(SCENE_PRESETS) as ScenePreset[]) {
      const calls: Array<{ type: string; attrs?: unknown }> = []
      let created = 0
      const realCanvas = {
        width: 0,
        height: 0,
        clientWidth: 0,
        clientHeight: 0,
        style: {} as Record<string, string>,
        getContext(type: string, attrs?: unknown) { calls.push({ type, attrs }); return {} },
        toDataURL() { return '' },
        remove() {},
      }
      const probeCanvas = {
        style: {} as Record<string, string>,
        getContext() { return {} },
        remove() {},
      }
      const host = {
        style: {} as Record<string, string>,
        appendChild(node: unknown) { return node },
        getAttribute() { return null },
      }
      const kind = SCENE_PRESETS[id].kind
      const module: SceneModule = {
        create() {
          expect(calls, id).toHaveLength(0)
          if (kind === 'ink') realCanvas.getContext('2d', { alpha: false })
          else if (kind === 'ambient') realCanvas.getContext('webgl', { alpha: true })
          else realCanvas.getContext('2d')
          return { resize() {}, setOptions() {}, pause() {}, resume() {}, destroy() {} }
        },
      }
      const loader = createSceneModuleLoader({ importScene: async () => module, preload: async () => {} })
      const handle = createSceneBackdrop({
        doc: { createElement: () => (created++ === 0 ? realCanvas : probeCanvas) } as never,
        host: host as never,
        preset: id,
        params: {},
        tint: '#ffffff',
        dark: true,
        loader,
      })
      await flush()
      expect(calls.length, id).toBeGreaterThan(0)
      expect(calls[0]!.type, id).toBe(kind === 'ambient' ? 'webgl' : '2d')
      if (kind === 'ink') expect((calls[0]!.attrs as { alpha?: boolean }).alpha, id).toBe(false)
      handle.destroy()
    }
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
