/**
 * On-demand scene chunk loader for the character background tier.
 *
 * Every ascii-things scene ships as a package-local loader chunk
 * (`client.<scene>.js`), so the main client bundle carries only the UI and the
 * scene registry. The default scene (sharks) and its shared core are the only
 * chunks the default path requests; any other scene is fetched when selected.
 *
 * Host contract: `dsh-client-modules` has exposed package-local chunk
 * registration (`__ModuleLoader__.load({id, chunk, factory})`), the
 * `/plugins/<id>/client.<name>.js?rev=…` route and `require.async('./client.
 * <name>.js')` since 0.1.7-rc.2. dsh 0.3 additionally reads a registration's
 * `deps` to pre-arrive chunks; older hosts ignore that field, so this module
 * explicitly preloads the shared chunks through `require.async` before asking
 * for the scene chunk. A chunk-load failure falls back to the default scene
 * and records a diagnostic; if the default scene itself is unavailable the
 * caller is told so it can restore the opaque page instead of leaving a
 * transparent or blank background.
 * @module @alexpeng/dsh-custom-plugin/client/scene-loader
 */

import type { ScenePreset } from '../protocol.ts'

/** Runtime shape every scene chunk module exports. */
export interface SceneModule {
  create(canvas: HTMLCanvasElement, options: Record<string, unknown>): unknown
}

/** Result of loading one scene, including a fallback to the default scene. */
export interface SceneLoadResult {
  readonly preset: ScenePreset
  readonly module: SceneModule
  readonly fallback: boolean
}

/** Loader surface consumed by `bg-scene.ts`. */
export interface SceneModuleLoader {
  load(preset: ScenePreset): Promise<SceneLoadResult>
  cached(preset: ScenePreset): SceneModule | undefined
}

/** Injectable dependencies for {@link createSceneModuleLoader}. */
export interface SceneModuleLoaderOptions {
  readonly importScene: (preset: ScenePreset) => Promise<SceneModule>
  readonly preload?: (preset: ScenePreset) => Promise<void>
  readonly diag?: (message: string) => void
  readonly defaultPreset?: ScenePreset
}

/** Shared chunks emitted beside `lib/client.js`. `scene-core` carries the
 * ascii-things runtime used by the four ink scenes and the deterministic
 * hash/current helpers; `scene-glyph` carries the monochrome glyph runtime and
 * the thirteen distinct simulations. */
export const SCENE_SHARED_CHUNKS = {
  core: './client.scene-core.js',
  glyph: './client.scene-glyph.js',
} as const

/** Package-local chunk filename for one scene. */
export function sceneChunkFile(preset: ScenePreset): string {
  return `./client.${preset}.js`
}

const CORE = SCENE_SHARED_CHUNKS.core
const GLYPH = SCENE_SHARED_CHUNKS.glyph

/** Shared chunks a scene needs, in load order. The scene's own chunk is
 * requested by the dynamic import; these are the chunks its factory requires
 * synchronously, so they must be registered first on hosts without `deps`. */
export const SCENE_CHUNK_DEPS: Readonly<Record<ScenePreset, readonly string[]>> = {
  sharks: [CORE],
  jellyfish: [CORE],
  robots: [CORE],
  dog: [CORE],
  reef: [CORE, GLYPH],
  night: [CORE, GLYPH],
  turtle: [CORE, GLYPH],
  manta: [CORE, GLYPH],
  dolphin: [CORE, GLYPH],
  seahorse: [CORE, GLYPH],
  hammerhead: [CORE, GLYPH],
  tang: [CORE, GLYPH],
  koi: [CORE, GLYPH],
  starlings: [CORE, GLYPH],
  fireflies: [CORE, GLYPH],
  city: [CORE, GLYPH],
  servers: [CORE, GLYPH],
}

/** Default scene chunk, requested at runtime after its shared preload. The
 * entry registration deliberately carries no scene deps: dsh 0.3 would
 * pre-arrive them before materializing the entry, so a blocked sharks chunk
 * would stop the whole plugin from activating. */
export const DEFAULT_SCENE_CHUNK = sceneChunkFile('sharks')

/** Split build marker replaced by tsdown `define`; tests and the single-file
 * build keep it false, where the scene modules are inlined by the bundler. */
const SCENE_SPLIT = process.env.VX_SCENE_SPLIT === '1'

declare const __vxLoaderRequire: { async?: (specifier: string) => Promise<unknown> } | undefined

function hostLoaderRequire(): { async?: (specifier: string) => Promise<unknown> } | null {
  if (typeof __vxLoaderRequire === 'undefined') return null
  return __vxLoaderRequire ?? null
}

/** Preload the shared chunks a scene chunk synchronously requires. Older
 * hosts ignore registration `deps`, so this is the compatibility path; the
 * single-file build has no chunks and makes this a no-op. */
export async function preloadSceneChunks(preset: ScenePreset): Promise<void> {
  if (!SCENE_SPLIT) return
  const files = SCENE_CHUNK_DEPS[preset] ?? []
  if (files.length === 0) return
  const require = hostLoaderRequire()
  if (require === null || typeof require.async !== 'function') {
    throw new Error('host loader does not expose require.async for scene chunks')
  }
  for (const file of files) await require.async(file)
}

const importedSceneModules = new Map<ScenePreset, Promise<SceneModule>>()

/** Dynamic imports of the 17 scene chunks. Rolldown turns each branch into a
 * `client.<name>.js` chunk in the split build; the single-file build inlines
 * them into `client.js`. The promise is cached at module scope so a prefetch
 * performed during boot is reused by the later backdrop build (host
 * `require.async` implementations are not guaranteed to memoize). */
export function importSceneModule(preset: ScenePreset): Promise<SceneModule> {
  const cached = importedSceneModules.get(preset)
  if (cached !== undefined) return cached
  const task = importSceneModuleUncached(preset)
  importedSceneModules.set(preset, task)
  task.catch(() => {
    if (importedSceneModules.get(preset) === task) importedSceneModules.delete(preset)
  })
  return task
}

function importSceneModuleUncached(preset: ScenePreset): Promise<SceneModule> {
  switch (preset) {
    case 'sharks': return import('./scenes/sharks.ts')
    case 'jellyfish': return import('./scenes/jellyfish.ts')
    case 'robots': return import('./scenes/robots.ts')
    case 'dog': return import('./scenes/dog.ts')
    case 'reef': return import('./scenes/reef.ts')
    case 'night': return import('./scenes/night.ts')
    case 'turtle': return import('./scenes/turtle.ts')
    case 'manta': return import('./scenes/manta.ts')
    case 'dolphin': return import('./scenes/dolphin.ts')
    case 'seahorse': return import('./scenes/seahorse.ts')
    case 'hammerhead': return import('./scenes/hammerhead.ts')
    case 'tang': return import('./scenes/tang.ts')
    case 'koi': return import('./scenes/koi.ts')
    case 'starlings': return import('./scenes/starlings.ts')
    case 'fireflies': return import('./scenes/fireflies.ts')
    case 'city': return import('./scenes/city.ts')
    case 'servers': return import('./scenes/servers.ts')
  }
}

/** Injectable dependencies for {@link createScenePrefetcher}. */
export interface ScenePrefetchDeps {
  readonly preload: (preset: ScenePreset) => Promise<void>
  readonly importScene: (preset: ScenePreset) => Promise<SceneModule>
}

export type ScenePrefetcher = (preset?: ScenePreset) => Promise<void>

/**
 * Best-effort warmup for the default scene chunk while the config read and
 * shell boot are still in flight. It never mounts a layer or reports a
 * diagnostic: a background-off or offline boot must not show a side effect or
 * error. Failures are swallowed and not cached, so the real load path can
 * still diagnose/retry later.
 */
export function createScenePrefetcher(options: ScenePrefetchDeps): ScenePrefetcher {
  const warmed = new Set<ScenePreset>()
  const inflight = new Map<ScenePreset, Promise<void>>()
  return (preset: ScenePreset = 'sharks'): Promise<void> => {
    if (warmed.has(preset)) return Promise.resolve()
    const existing = inflight.get(preset)
    if (existing !== undefined) return existing
    const task = (async () => {
      // Best-effort: run both warmups together so a host that resolves chunk
      // deps from registration metadata (dsh 0.3+) fetches core and the scene
      // in parallel. Older hosts may reject the scene request before core is
      // registered; allSettled swallows that and the real loader still runs
      // the ordered preload path.
      const results = await Promise.allSettled([options.preload(preset), options.importScene(preset)])
      if (results.every((result) => result.status === 'fulfilled')) warmed.add(preset)
    })().catch(() => { /* best effort warmup */ }).finally(() => {
      if (inflight.get(preset) === task) inflight.delete(preset)
    })
    inflight.set(preset, task)
    return task
  }
}

/** Default-instance prefetch used by the background runtime. */
export const prefetchSceneChunk = createScenePrefetcher({
  preload: preloadSceneChunks,
  importScene: importSceneModule,
})

let corePrefetch: Promise<void> | null = null

/**
 * Warm the shared scene core while the config read is in flight. Every scene
 * needs this chunk, so it never violates the on-demand contract of the scene
 * chunks themselves. Failures are swallowed and not cached.
 */
export function prefetchSceneCore(): Promise<void> {
  if (corePrefetch !== null) return corePrefetch
  corePrefetch = preloadSceneChunks('sharks')
    .catch(() => { /* best effort warmup */ })
    .finally(() => { corePrefetch = null })
  return corePrefetch
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Build the scene module loader with caching, concurrent-request dedupe and
 * default-scene fallback. Kept free of DOM and dynamic imports so tests can
 * drive every path with fake modules.
 */
export function createSceneModuleLoader(options: SceneModuleLoaderOptions): SceneModuleLoader {
  const fallbackPreset = options.defaultPreset ?? 'sharks'
  const cache = new Map<ScenePreset, SceneModule>()
  const inflight = new Map<ScenePreset, Promise<SceneModule>>()

  function loadOne(preset: ScenePreset): Promise<SceneModule> {
    const cached = cache.get(preset)
    if (cached !== undefined) return Promise.resolve(cached)
    const pending = inflight.get(preset)
    if (pending !== undefined) return pending
    const task = (async () => {
      await options.preload?.(preset)
      const module = await options.importScene(preset)
      cache.set(preset, module)
      return module
    })()
    inflight.set(preset, task)
    return task.finally(() => {
      if (inflight.get(preset) === task) inflight.delete(preset)
    })
  }

  async function load(preset: ScenePreset): Promise<SceneLoadResult> {
    try {
      const module = await loadOne(preset)
      return { preset, module, fallback: false }
    } catch (error) {
      options.diag?.(`scene chunk failed: ${preset} (${errorText(error)})`)
      if (preset === fallbackPreset) throw error
      try {
        const module = await loadOne(fallbackPreset)
        return { preset: fallbackPreset, module, fallback: true }
      } catch (fallbackError) {
        options.diag?.(`scene fallback failed: ${fallbackPreset} (${errorText(fallbackError)})`)
        throw fallbackError
      }
    }
  }

  return {
    load,
    cached(preset: ScenePreset): SceneModule | undefined {
      return cache.get(preset)
    },
  }
}
