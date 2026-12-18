/**
 * Self-contained tsdown config for the standalone dsh-custom-plugin bundle.
 *
 * The browser half emits a closure-factory artifact that calls
 * window.__ModuleLoader__.load({id, factory}) and resolves externals through
 * the loader's module table (react, cordis, ui-slots, ui-primitives); the
 * node half stays a plain ESM library.
 *
 * The 17 ascii-things background scenes are split into package-local chunks
 * (`client.<scene>.js`) in the default build. `VX_CLIENT_SINGLE_FILE=1` keeps
 * the pre-split single-file fallback (`codeSplitting: false`), inlining every
 * scene into `client.js`.
 * @module dsh-custom-plugin/tsdown.config
 */

import { existsSync, readdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import type { UserConfig } from 'tsdown'

/** Strip CSS comments and collapse insignificant whitespace while keeping the
 *  single spaces meaningful to values such as `rgba(255, 255, 255, .62)`. */
export function minifyStaticCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};,])\s*/g, '$1')
    .trim()
}

/** Rewrite the STATIC_CSS template in styles.ts during the build; the source
 *  file stays readable and the bundled client ships the compact literal. */
export function minifyStylesSource(code: string): string | null {
  const marker = 'export const STATIC_CSS = '
  const start = code.indexOf(marker)
  if (start < 0) return null
  const open = code.indexOf('`', start + marker.length)
  if (open < 0) return null
  const close = code.lastIndexOf('`')
  if (close <= open) return null
  const minified = minifyStaticCss(code.slice(open + 1, close))
  return `${code.slice(0, open + 1)}${minified}${code.slice(close)}`
}

function staticCssPlugin(): { name: string; transform(code: string, id: string): { code: string; map: null } | null } {
  return {
    name: 'dsh-minify-static-css',
    transform(code: string, id: string) {
      if (!/[\\/]src[\\/]client[\\/]styles\.ts$/.test(id)) return null
      const next = minifyStylesSource(code)
      return next === null ? null : { code: next, map: null }
    },
  }
}

/** Plugin id (package name), stamped into the __ModuleLoader__.load handoff. */
const ID = '@alexpeng/dsh-custom-plugin'

/** Browser platform modules the loader module table answers (dsh 0.3.0-rc.4 shell seed table, unchanged since 0.2.1). */
const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
] as const

const CHUNK_FILE = /^client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/

/** Shared ascii-things chunks get stable names so the runtime preload manifest
 *  (`SCENE_CHUNK_DEPS`) can address them on hosts that ignore `deps`. */
const SCENE_CHUNK_GROUPS = [
  {
    name: 'scene-core',
    test: /[\\/]node_modules[\\/]ascii-things[\\/]dist[\\/]chunk-(?:5XGN7UAV|GCSJO7AD|H5HCARNL|4F2MKE5K)\.js$/,
  },
  {
    name: 'scene-ambient',
    test: /[\\/]node_modules[\\/]ascii-things[\\/]dist[\\/]chunk-OPZHXEO7\.js$/,
  },
  {
    name: 'scene-lagoon',
    test: /[\\/]node_modules[\\/]ascii-things[\\/]dist[\\/]chunk-BENX7EUO\.js$/,
  },
] as const

/** Registration wrapper for one emitted client chunk (exported for tests).
 *  The entry never declares scene chunks in `deps`: on dsh 0.3 the host
 *  pre-arrives registration deps before materializing the entry, so a failed
 *  scene chunk (sharks included) would otherwise prevent the whole plugin
 *  from activating. Scene chunks still declare their shared-chunk deps for
 *  the host prefetch; the runtime loader preloads them explicitly on hosts
 *  that ignore `deps`. */
export function chunkBanner(chunk: {
  readonly fileName: string
  readonly isEntry: boolean
  readonly imports: readonly string[]
}): string {
  const deps = chunk.isEntry
    ? []
    : chunk.imports
      .filter((file) => CHUNK_FILE.test(file) && file !== chunk.fileName)
      .map((file) => `./${file}`)
  const fields = [
    `id: ${JSON.stringify(ID)}`,
    ...(chunk.isEntry ? [] : [`chunk: ${JSON.stringify(chunk.fileName)}`]),
    ...(deps.length > 0 ? [`deps: ${JSON.stringify(deps)}`] : []),
  ]
  return [
    `window.__ModuleLoader__.load({ ${fields.join(', ')}, factory: (require) => {`,
    'var module = { exports: {} }; var exports = module.exports; var __vxLoaderRequire = require;',
  ].join('\n')
}

/**
 * Rewrite the bundler's CJS dynamic-import helper to the host loader's
 * `require.async('./client.<name>.js')`, and make chunk-to-chunk sync requires
 * absolute chunk ids so hosts without relative sync resolution (0.2.1-rc.5)
 * can resolve an already-preloaded shared chunk.
 */
export function rewriteChunkRequires(code: string, isEntry: boolean): string {
  let next = code
  next = next.replace(
    /Promise\.resolve\(\)\.then\(\(\)\s*=>\s*require\((["'])\.\/(client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js)\1\)\)/g,
    (_match, quote: string, file: string) => `require.async(${quote}./${file}${quote})`,
  )
  next = next.replace(
    /Promise\.resolve\(\)\.then\(function\s*\(\)\s*\{\s*return\s+require\((["'])\.\/(client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js)\1\);?\s*\}\)/g,
    (_match, quote: string, file: string) => `require.async(${quote}./${file}${quote})`,
  )
  next = next.replace(
    /require\((["'])\.\/(client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js)\1\)/g,
    (_match, quote: string, file: string) => {
      if (isEntry) {
        throw new Error(`entry chunk synchronously requires ${file}; shared modules must stay out of the entry`)
      }
      return `require(${quote}${ID}/${file}${quote})`
    },
  )
  return next
}

function sceneChunkPlugin(): {
  name: string
  renderChunk(code: string, chunk: { fileName: string; isEntry: boolean }): { code: string; map: null } | null
} {
  return {
    name: 'dsh-scene-chunks',
    renderChunk(code, chunk) {
      if (!chunk.fileName.endsWith('.js')) return null
      const next = rewriteChunkRequires(code, chunk.isEntry)
      return next === code ? null : { code: next, map: null }
    },
  }
}

/** Drop chunks from a previous build so switching to `VX_CLIENT_SINGLE_FILE=1`
 *  (or removing a scene) cannot leave stale files for `files` to publish. */
function cleanClientChunksPlugin(): { name: string; buildStart(): void } {
  return {
    name: 'dsh-clean-client-chunks',
    buildStart() {
      const dir = resolve(process.cwd(), 'lib')
      if (!existsSync(dir)) return
      for (const name of readdirSync(dir)) {
        if (/^client\..+\.js(?:\.map)?$/.test(name)) rmSync(resolve(dir, name), { force: true })
      }
    },
  }
}

/**
 * Build the standalone package configs: the node-half library plus the
 * browser client bundle.
 * @returns tsdown config array for the current build.
 */
export default (): UserConfig[] => {
  const configs: UserConfig[] = [{
    name: ID,
    entry: ['src/index.ts'],
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    dts: false,
    clean: false,
    // The cordis framework and the dsh tool SDK resolve at runtime from the
    // dsh profile tree (both are peerDependencies — harness convention).
    deps: {
      neverBundle: ['@deepseek-ai/cordis', '@deepseek-ai/dsh-tools', 'keytar'],
    },
  }]

  if (existsSync(resolve(process.cwd(), 'src/client/index.ts'))) {
    const split = process.env.VX_CLIENT_SINGLE_FILE !== '1'
    const nodeEnv = process.env.NODE_ENV ?? 'production'
    configs.push({
      name: `${ID}/client`,
      entry: { client: 'src/client/index.ts' },
      outDir: 'lib',
      format: 'cjs',
      platform: 'browser',
      target: 'es2022',
      dts: false,
      sourcemap: true,
      clean: false,
      plugins: [cleanClientChunksPlugin(), staticCssPlugin(), ...(split ? [sceneChunkPlugin()] : [])],
      deps: {
        neverBundle: [...PLATFORM_MODULES],
        alwaysBundle: (id: string) => (PLATFORM_MODULES.includes(id as never) ? undefined : true),
      },
      define: {
        'process.env.NODE_ENV': JSON.stringify(nodeEnv),
        'process.env.VX_SCENE_SPLIT': JSON.stringify(split ? '1' : '0'),
        'import.meta.env.MODE': JSON.stringify(nodeEnv),
        'import.meta.env': JSON.stringify({ MODE: nodeEnv }),
      },
      // tsdown auto-externalizes package dependencies; anything NOT in the
      // loader module table must inline instead (wire layers, zod, etc.).
      outputOptions: {
        entryFileNames: 'client.js',
        chunkFileNames: 'client.[name].js',
        ...(split ? { codeSplitting: { groups: [...SCENE_CHUNK_GROUPS] } } : { codeSplitting: false }),
        banner: (chunk: { fileName: string; isEntry: boolean; imports: readonly string[] }) =>
          chunkBanner(chunk),
        footer: 'return module.exports; } });',
      },
    })
  }

  return configs
}
