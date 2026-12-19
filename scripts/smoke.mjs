#!/usr/bin/env node
/**
 * Post-change smoke test: verifies the built artifacts against the contracts
 * the harness actually depends on. CI runs the static half with
 * `--static-only`; the headless-browser handshake below stays a local step.
 *
 *  1. lib/client.js — loaded in headless Edge against a stubbed
 *     window.__ModuleLoader__, asserting the registration handshake: the
 *     bundle must REGISTER its factory ({id, factory}) at script execution
 *     without materializing (the lazy CJS model), with id == package name.
 *  2. lib/index.js — imports cleanly as ESM and exposes inject/apply.
 *  3. cordis.patch.yml — carries the expected insert row.
 *  4. package.json — the fields dsh reads before activating the bundle:
 *     dsh.client platform/exports, dsh.bundle.patch, the icon file, the
 *     locale display metadata, and peer ranges that agree with the dsh release
 *     this bundle was type-checked against.
 *  5. the local mermaid engine dependency resolves from the built tree.
 *
 * Run after `pnpm build` when touching the client bundle, the loader entry,
 * or the packaging config: `pnpm smoke`. Requires msedge.exe (Windows) or a
 * Chromium-family browser via SMOKE_BROWSER.
 * @module dsh-custom-plugin/scripts/smoke
 */

import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, delimiter } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
// The same library dsh's own peer gate uses, so this gate cannot disagree with
// the runtime about what a range admits (prerelease semantics included).
import semver from 'semver'
import ts from 'typescript'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const ID = '@alexpeng/dsh-custom-plugin'

// An unbuilt tree used to die below with a raw ENOENT stack; name the fix.
for (const artifact of ['lib/client.js', 'lib/index.js']) {
  if (!existsSync(join(root, artifact))) {
    console.error(`✗ ${artifact} is missing — run pnpm build before smoke`)
    process.exit(1)
  }
}

const failures = []
const ok = (message) => { console.log(`✓ ${message}`) }
const bad = (message) => { failures.push(message); console.error(`✗ ${message}`) }

// `--static-only` stops after the artifact/manifest checks; `--browser-only`
// skips them when CI already ran the static half as a fast-fail step.
const staticOnly = process.argv.includes('--static-only')
const browserOnly = process.argv.includes('--browser-only')
const singleFile = process.argv.includes('--single')
const clientJs = await readFile(join(root, 'lib/client.js'), 'utf8')
const localRequire = createRequire(join(root, 'lib/index.js'))
const sceneLoaderSource = await readFile(join(root, 'src/client/scene-loader.ts'), 'utf8')
const sceneIds = [...sceneLoaderSource.matchAll(/case '([a-z]+)': return import\('\.\/scenes\/[a-z]+\.ts'\)/g)].map((m) => m[1])
const libDir = join(root, 'lib')
const chunkFiles = readdirSync(libDir)
  .filter((name) => /^client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/.test(name))
  .sort()
const chunkBodies = new Map()
for (const name of chunkFiles) chunkBodies.set(name, await readFile(join(libDir, name), 'utf8'))

function parseRegistrationHeader(text) {
  const head = text.slice(0, text.indexOf('factory:'))
  const chunk = /chunk:\s*("(?:[^"\\]|\\.)*")/.exec(head)
  const deps = /deps:\s*(\[[^\]]*\])/.exec(head)
  return {
    id: /id:\s*("(?:[^"\\]|\\.)*")/.exec(head)?.[1],
    chunk: chunk === null ? undefined : JSON.parse(chunk[1]),
    deps: deps === null ? [] : JSON.parse(deps[1]),
  }
}

if (!browserOnly) {
// ── static contract checks on the built artifacts ────────────────────────────
// Strip the trailing sourcemap comment before the footer check.
const clientBody = clientJs.replace(/\n*(?:\/\/[#@]\s*sourceMappingURL=[^\n]*)?\s*$/, '')
if (clientJs.startsWith('window.__ModuleLoader__.load(') && clientJs.includes(`id: ${JSON.stringify(ID)}`)) {
  ok('lib/client.js: loader banner present, id == package name')
} else {
  bad('lib/client.js: loader banner or registration id missing/wrong')
}
// Rolldown re-indents the footer into multiple lines; match both shapes.
if (/return\s+module\.exports;\s*\}\s*\}\s*\)\s*;\s*$/.test(clientBody)) {
  ok('lib/client.js: CJS factory footer present')
} else {
  bad('lib/client.js: factory footer missing — bundle is not a loader closure')
}

// ── externals contract: the bundle must not require beyond the seed table ─────
// The client bundle resolves its externals against the web shell's frozen
// seed table, and tsdown's neverBundle list (PLATFORM_MODULES) is the
// declaration of what that table is expected to answer. Nothing else
// cross-checks the two: a require() the declaration does not cover fails at
// runtime against the seed table and the bundle silently vanishes — the
// breakage class only a live host would reveal.
const tsdownSource = await readFile(join(root, 'tsdown.config.ts'), 'utf8')
const declaredBlock = /const PLATFORM_MODULES = \[([^\]]+)\]/s.exec(tsdownSource)
const declared = declaredBlock === null ? [] : [...declaredBlock[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1])
if (declared.length === 0) {
  bad('tsdown.config.ts: PLATFORM_MODULES could not be read — the externals cross-check is blind')
} else {
  const required = new Set([...clientBody.matchAll(/\brequire\((['"])([^'"]+)\1\)/g)].map((m) => m[2]))
  const undeclared = [...required].filter((id) => !declared.includes(id))
  if (undeclared.length > 0) {
    bad(`lib/client.js requires ${undeclared.join(', ')} — outside PLATFORM_MODULES, so the shell seed table would be asked for a specifier it was never declared to answer`)
  } else {
    ok(`lib/client.js externals stay within PLATFORM_MODULES (requires: ${[...required].join(', ') || 'none'})`)
  }
}

// ── scene chunk contract: entry + every chunk register with the host loader ──
{
  const entryHeader = parseRegistrationHeader(clientBody)
  if (singleFile) {
    if (chunkFiles.length > 0) bad(`single-file build left chunk files behind: ${chunkFiles.join(', ')}`)
    if (entryHeader.deps.length > 0) bad(`single-file build entry must not declare chunk deps (got ${JSON.stringify(entryHeader.deps)})`)
    if (clientBody.includes('require.async(')) bad('single-file build must not reference require.async')
    if (/\brequire\((["'])\.\/client\./.test(clientBody)) bad('single-file build still contains relative chunk requires')
    if (chunkFiles.length === 0 && entryHeader.deps.length === 0 && !clientBody.includes('require.async(')) {
      ok('single-file fallback: entry registers alone, all scenes inlined')
    }
  } else {
    if (sceneIds.length !== 17) {
      bad(`scene-loader declares ${sceneIds.length} scene imports — expected 17`)
    } else {
      ok(`scene-loader declares 17 scene chunk imports`)
    }
    const missingScenes = sceneIds.filter((id) => !chunkBodies.has(`client.${id}.js`))
    if (missingScenes.length > 0) {
      bad(`missing scene chunk files: ${missingScenes.map((id) => `client.${id}.js`).join(', ')}`)
    } else if (sceneIds.length === 17) {
      ok(`all 17 scene chunks emitted beside lib/client.js`)
    }
    for (const shared of ['client.scene-core.js', 'client.scene-lagoon.js', 'client.scene-ambient.js']) {
      if (!chunkBodies.has(shared)) bad(`shared scene chunk missing: ${shared}`)
    }
    if (chunkBodies.has('client.scene-core.js') && chunkBodies.has('client.scene-lagoon.js') && chunkBodies.has('client.scene-ambient.js')) {
      ok('shared scene chunks emitted (core / lagoon / ambient)')
    }
    if (entryHeader.deps.length > 0) {
      bad(`lib/client.js entry deps must not include scene chunks (got ${JSON.stringify(entryHeader.deps)})`)
    } else {
      ok('lib/client.js entry declares no scene chunk deps (default scene loads at runtime)')
    }
    const asyncTargets = [...clientBody.matchAll(/require\.async\((["'])\.\/(client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js)\1\)/g)].map((m) => m[2])
    const expectedAsync = sceneIds.map((id) => `client.${id}.js`).sort()
    if (JSON.stringify([...new Set(asyncTargets)].sort()) !== JSON.stringify(expectedAsync)) {
      bad(`lib/client.js require.async targets do not match the 17 scene chunks (got ${[...new Set(asyncTargets)].join(', ')})`)
    } else {
      ok('lib/client.js dynamically requests all 17 scene chunks via require.async')
    }
    for (const target of asyncTargets) {
      if (!chunkBodies.has(target)) bad(`lib/client.js require.async references missing chunk ${target}`)
    }
    if (/\brequire\((["'])\.\/client\./.test(clientBody)) {
      bad('lib/client.js still contains a synchronous relative chunk require — it would fail before chunks are registered')
    }
    const chunkErrors = []
    for (const [name, text] of chunkBodies) {
      const body = text.replace(/\n*(?:\/\/[#@]\s*sourceMappingURL=[^\n]*)?\s*$/, '')
      const header = parseRegistrationHeader(body)
      if (header.id !== JSON.stringify(ID)) chunkErrors.push(`${name}: id != ${ID}`)
      if (header.chunk !== name) chunkErrors.push(`${name}: chunk field ${JSON.stringify(header.chunk)} != filename`)
      if (!/return\s+module\.exports;\s*\}\s*\}\s*\)\s*;\s*$/.test(body)) chunkErrors.push(`${name}: factory footer missing`)
      for (const dep of header.deps) {
        const depName = dep.startsWith('./') ? dep.slice(2) : dep
        if (!chunkBodies.has(depName)) chunkErrors.push(`${name}: dep ${dep} missing`)
      }
      const syncRequires = [...body.matchAll(/\brequire\((["'])([^"']+)\1\)/g)].map((m) => m[2])
      for (const id of syncRequires) {
        if (id.startsWith(`${ID}/client.`)) {
          const file = id.slice(ID.length + 1)
          if (!chunkBodies.has(file)) chunkErrors.push(`${name}: requires missing chunk ${file}`)
          else if (!header.deps.includes(`./${file}`)) chunkErrors.push(`${name}: requires ${file} without declaring it in deps`)
        } else if (!declared.includes(id)) {
          chunkErrors.push(`${name}: requires undeclared external ${id}`)
        }
      }
      if (/\brequire\((["'])\.\//.test(body)) chunkErrors.push(`${name}: contains a relative sync require`)
    }
    if (chunkErrors.length > 0) {
      bad(`scene chunk registration/deps errors: ${chunkErrors.join(' | ').slice(0, 600)}`)
    } else if (chunkBodies.size > 0) {
      ok(`${chunkBodies.size} client chunks: registration id/chunk/footer/deps/requires valid`)
    }
    const pkgFiles = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).files ?? []
    if (!pkgFiles.includes('lib/client*.js')) {
      bad('package.json files: missing "lib/client*.js" (chunks must be publishable)')
    } else {
      ok('package.json files: includes "lib/client*.js"')
    }
  }
}

// A green smoke against a stale artifact certifies the previous build. The
// runbook says build-then-smoke; compare the artifact against everything
// that feeds it so the order is enforced, not assumed.
{
  const newestUnder = (dir) => {
    let newest = 0
    for (const item of readdirSync(dir, { withFileTypes: true, recursive: true })) {
      if (!item.isFile()) continue
      // Dirent.path was renamed parentPath in v20.12 and removed in v24.
      const mtime = statSync(join(item.parentPath ?? item.path, item.name)).mtimeMs
      if (mtime > newest) newest = mtime
    }
    return newest
  }
  const srcNewest = Math.max(newestUnder(join(root, 'src/client')), statSync(join(root, 'tsdown.config.ts')).mtimeMs)
  const libMtime = statSync(join(root, 'lib/client.js')).mtimeMs
  if (srcNewest > libMtime) {
    bad('lib/client.js is older than src/client or tsdown.config.ts — rebuild first: pnpm build')
  } else {
    ok('lib/client.js is up to date with src/client and tsdown.config.ts')
  }
}

const nodeHalf = await import(pathToFileURL(join(root, 'lib/index.js')).href)
if (Array.isArray(nodeHalf.inject) && typeof nodeHalf.apply === 'function') {
  ok(`lib/index.js: ESM import clean, exports inject/apply (${nodeHalf.inject.join(', ')})`)
} else {
  bad('lib/index.js: import succeeded but inject/apply are missing')
}

const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
if (/- id:\s*custom-plugin\b/.test(patch) && patch.includes(`name: '${ID}'`)) {
  ok('cordis.patch.yml: insert row references the package name')
} else {
  bad('cordis.patch.yml: insert row missing or not referencing the package name')
}

// ── manifest contract: fields dsh reads before it ever activates the plugin ──
// A wrong value here skips or hides the whole bundle with no runtime error, so
// these are checked from the files rather than trusted.

const manifestText = await readFile(join(root, 'package.json'), 'utf8')
const manifest = JSON.parse(manifestText)
// A duplicated key is valid-ish JSON that JSON.parse resolves by keeping the
// last value, so the manifest can silently carry a stale field. Count the
// top-level entries in the text and compare with what survived parsing.
{
  // Derive the indentation instead of hardcoding two spaces: a reindented
  // manifest would otherwise read as "0 keys in the text" and stay red for the
  // wrong reason.
  const firstKeyLine = (manifestText.split(/\r?\n/).find((l) => /^\s*"[^"]+"\s*:/.test(l)) ?? '')
  const indent = firstKeyLine.slice(0, firstKeyLine.length - firstKeyLine.trimStart().length)
  const parsedKeys = Object.keys(manifest).length
  if (!/^ +$/.test(indent)) {
    // "Cannot tell" is not a pass: say so instead of comparing nothing to itself.
    bad(`package.json: cannot tell which keys are top-level (first key line is indented ${JSON.stringify(indent)}) — the duplicate-key check is blind here`)
  } else {
    const rawKeys = (manifestText.match(new RegExp(`^${indent}"[^"]+"\\s*:`, 'gm')) ?? []).length
    if (rawKeys !== parsedKeys) {
      bad(`package.json: ${rawKeys} top-level keys in the text but ${parsedKeys} after parsing — a duplicated key is being silently overwritten`)
    } else if (rawKeys === 0) {
      bad('package.json: the duplicate-key check found no top-level keys at all — it is not looking at anything')
    } else {
      ok(`package.json: ${parsedKeys} top-level keys, no duplicates`)
    }
  }
}
const clientDecl = manifest.dsh?.client
if (clientDecl?.platform !== 'web') {
  bad(`package.json: dsh.client.platform must be "web" (got ${JSON.stringify(clientDecl?.platform)}) — the web shell skips rows for any other platform`)
} else {
  ok(`package.json: dsh.client declares platform web with ${clientDecl.inject?.length ?? 0} inject row(s)`)
}
const clientExport = manifest.exports?.['./client']?.default ?? manifest.exports?.['./client']
if (typeof clientExport !== 'string' || !existsSync(join(root, clientExport))) {
  bad('package.json: dsh.client is declared but exports["./client"] is missing or unbuildable — client-modules throws on this row')
} else {
  ok(`package.json: exports["./client"] resolves (${clientExport})`)
}
const patchDecl = manifest.dsh?.bundle?.patch
if (typeof patchDecl !== 'string' || !existsSync(join(root, patchDecl))) {
  bad(`package.json: dsh.bundle.patch points at a missing file (${JSON.stringify(patchDecl)})`)
} else {
  ok(`package.json: dsh.bundle.patch resolves (${patchDecl})`)
}
if (typeof manifest.icon === 'string') {
  const iconPath = join(root, manifest.icon)
  const iconBytes = existsSync(iconPath) ? (await readFile(iconPath)).byteLength : -1
  if (iconBytes < 0 || manifest.icon.startsWith('/') || /^[a-z]+:/.test(manifest.icon)) {
    bad(`package.json: icon must be a readable path inside the package (got ${JSON.stringify(manifest.icon)})`)
  } else if (iconBytes > 256 * 1024) {
    bad(`package.json: icon is ${iconBytes} bytes — dsh accepts at most 256 KiB`)
  } else {
    ok(`package.json: icon present (${manifest.icon}, ${iconBytes} bytes)`)
  }
} else {
  bad('package.json: no icon field — the plugin card shows the panel default artwork')
}
for (const localeFile of ['locale/en.json', 'locale/zh.json']) {
  let meta
  try {
    meta = JSON.parse(await readFile(join(root, localeFile), 'utf8')).meta
  } catch {
    bad(`package.json: ${localeFile} is missing or unparsable — plugin display text falls back to the package name`)
    continue
  }
  if (typeof meta?.title !== 'string' || typeof meta?.description !== 'string') {
    bad(`package.json: ${localeFile} needs meta.title and meta.description`)
  } else {
    ok(`package.json: ${localeFile} carries meta.title (${meta.title})`)
  }
}

// The runtime compatibility gate reads `engines.dsh` first on dsh 0.2.1-alpha.4+
// and falls back to the @deepseek-ai/dsh-* peer ranges when it is absent. Both
// declarations are one open lower bound: every dsh release at or above the
// measured floor is admitted, so a user never waits for a plugin release before
// a new host may load it. Smoke enforces the floor, the open upper bound, and
// lockstep between the two hosts' gate.
const gateOpts = { includePrerelease: true }
const dshPeers = Object.entries(manifest.peerDependencies ?? {}).filter(([name]) => name.startsWith('@deepseek-ai/dsh'))
if (dshPeers.length === 0) {
  bad('peerDependencies: no @deepseek-ai/dsh* peer is declared, so no dsh release would be gated')
}
for (const [name, range] of dshPeers) {
  let installed
  try {
    installed = JSON.parse(await readFile(join(root, 'node_modules', name, 'package.json'), 'utf8')).version
  } catch {
    bad(`peerDependencies: ${name} is declared but not installed, so its range cannot be checked`)
    continue
  }
  if (!semver.validRange(String(range), gateOpts)) {
    bad(`peerDependencies: ${name} range ${JSON.stringify(range)} is not a valid semver range — dsh reads that as incompatible and skips the bundle`)
  } else if (!semver.satisfies(installed, String(range), gateOpts)) {
    bad(`peerDependencies: the ${installed} build target this bundle was type-checked against does not satisfy the declared range ${JSON.stringify(range)} — dsh would refuse the very release this was built for`)
  } else if (!semver.satisfies('99.0.0', String(range), gateOpts)) {
    bad(`peerDependencies: ${name} range ${JSON.stringify(range)} has an upper bound, so a future dsh release would be refused — this package's support line is an open lower bound`)
  } else if (semver.satisfies('0.1.7-rc.1', String(range), gateOpts)) {
    bad(`peerDependencies: ${name} range ${JSON.stringify(range)} admits 0.1.7-rc.1, which is below the measured floor 0.1.7-rc.2`)
  } else {
    ok(`peerDependencies: the installed ${installed} build target satisfies the open range ${range}`)
  }
}

// Every @deepseek-ai/dsh-* devDependency is the build-and-test cohort. A mixed
// cohort type-checks against one release while running another, so require a
// single exact version across all of them.
{
  const dshDevDeps = Object.entries(manifest.devDependencies ?? {}).filter(([name]) => name.startsWith('@deepseek-ai/dsh'))
  const versions = [...new Set(dshDevDeps.map(([, version]) => String(version)))]
  if (dshDevDeps.length === 0) {
    bad('devDependencies: no @deepseek-ai/dsh-* package pins the build target')
  } else if (versions.length !== 1) {
    bad(`devDependencies: the @deepseek-ai/dsh-* cohort mixes ${versions.join(', ')} — one build target per release`)
  } else {
    ok(`devDependencies: the @deepseek-ai/dsh-* cohort is one exact version (${versions[0]})`)
  }
}

// dsh 0.2.1-alpha.4+ reads `engines.dsh` first; older hosts read the peers.
// Both are open lower bounds, and they must admit the same versions or the
// support line depends on which dsh version asks.
{
  const declared = String(manifest.engines?.dsh ?? '')
  const peer = String(manifest.peerDependencies?.['@deepseek-ai/dsh-tools'] ?? '')
  if (declared === '') {
    bad('engines.dsh: absent, so dsh 0.2.1-alpha.4+ falls back to the peer range instead of the declared support line')
  } else if (peer === '') {
    bad('engines.dsh: cannot be cross-checked — no @deepseek-ai/dsh-tools peer is declared')
  } else {
    // Compare verdicts across the release history, not just at the floor: an
    // `||` clause can drift in either direction while the floor still looks right.
    const probe = [
      '0.1.6', '0.1.7-rc.1', '0.1.7-rc.2', '0.1.8', '0.1.9',
      '0.2.0-rc.1', '0.2.0-rc.2', '0.2.0-rc.3', '0.2.0',
      '0.2.1-alpha.3', '0.2.1-alpha.5', '0.2.1-rc.1', '0.2.1-rc.2', '0.2.1-rc.3', '0.2.1-rc.4', '0.2.1-rc.5', '0.2.1',
      '0.2.2-alpha.1', '0.2.2', '0.3.0', '1.0.0', '99.0.0',
    ]
    const diverging = probe.filter(v => semver.satisfies(v, declared, gateOpts) !== semver.satisfies(v, peer, gateOpts))
    if (diverging.length > 0) {
      bad(`engines.dsh ${JSON.stringify(declared)} and the dsh-tools peer ${JSON.stringify(peer)} disagree on ${diverging.join(', ')}`)
    } else {
      ok(`engines.dsh agrees with the dsh-tools peer range across ${probe.length} probed versions`)
    }
  }
}

// What npm actually ships is decided by `files`; a pattern matching nothing
// publishes a bundle missing that piece (the class of breakage that shows up
// only on someone else's machine).
for (const entry of manifest.files ?? []) {
  const resolved = entry.includes('*')
    ? (() => {
        const [dir, suffix] = entry.includes('/') ? [entry.slice(0, entry.lastIndexOf('/')), entry.slice(entry.lastIndexOf('/') + 1)] : ['', entry]
        const base = join(root, dir)
        const re = new RegExp('^' + suffix.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$')
        try { return readdirSync(base).filter((item) => re.test(item)).length } catch { return -1 }
      })()
    : existsSync(join(root, entry)) ? 1 : 0
  if (resolved <= 0) bad(`package.json files: "${entry}" matches nothing in the working tree`)
  else ok(`package.json files: "${entry}" resolves (${resolved})`)
}

// Deep type paths that existed before the shared-module move must keep
// resolving for node10 consumers (`@alexpeng/dsh-custom-plugin/lib/types/usage`
// etc). Compatibility scope note: bundler deep imports were also unavailable in
// 0.13.4 because `exports` does not expose `./lib/types/*`; this fix restores
// node10 compatibility only and must not widen the public `exports` surface.
// Exercise it like a real consumer: npm pack, unpack into a temp project's
// node_modules, then compile with moduleResolution=node10 and no baseUrl/paths.
{
  const sharedTypeFacades = ['usage', 'pricing', 'productivity']
  const missingFacades = sharedTypeFacades.filter((name) => !existsSync(join(root, 'lib/types', `${name}.d.ts`)))
  if (missingFacades.length > 0) {
    bad(`lib/types deep paths missing: ${missingFacades.map((name) => `${name}.d.ts`).join(', ')}`)
  } else {
    const temp = mkdtempSync(join(tmpdir(), 'dsh-type-paths-'))
    try {
      const packDir = join(temp, 'pack')
      const consumerDir = join(temp, 'consumer')
      const packageDir = join(consumerDir, 'node_modules', '@alexpeng', 'dsh-custom-plugin')
      mkdirSync(packDir, { recursive: true })
      mkdirSync(packageDir, { recursive: true })
      const packed = spawnSync('npm', ['pack', '--pack-destination', packDir], { cwd: root, encoding: 'utf8' })
      const tarballName = packed.status === 0
        ? readdirSync(packDir).find((name) => name.endsWith('.tgz'))
        : undefined
      if (packed.status !== 0 || tarballName === undefined) {
        bad(`npm pack failed for the type-path consumer: ${packed.status} ${packed.stderr.trim()}`)
      } else {
        const extracted = spawnSync('tar', ['-xzf', join(packDir, tarballName), '-C', packageDir, '--strip-components=1'], { encoding: 'utf8' })
        if (extracted.status !== 0) {
          bad(`could not unpack the npm tarball: ${extracted.status} ${extracted.stderr.trim()}`)
        } else {
          const tarballFacades = sharedTypeFacades.filter((name) => !existsSync(join(packageDir, 'lib/types', `${name}.d.ts`)))
          if (tarballFacades.length > 0) {
            bad(`packed tarball lacks lib/types deep paths: ${tarballFacades.join(', ')}`)
          } else {
            writeFileSync(join(consumerDir, 'package.json'), JSON.stringify({ name: 'dsh-type-path-consumer', private: true }))
            writeFileSync(join(consumerDir, 'tsconfig.json'), JSON.stringify({
              compilerOptions: {
                target: 'ES2020',
                module: 'CommonJS',
                moduleResolution: 'node10',
                strict: true,
                noEmit: true,
                skipLibCheck: true,
              },
              include: ['index.ts'],
            }, null, 2))
            writeFileSync(join(consumerDir, 'index.ts'), [
              "import { packageVersion } from '@alexpeng/dsh-custom-plugin'",
              "import { dayKey, createUsageRow } from '@alexpeng/dsh-custom-plugin/lib/types/usage'",
              "import { priceOf, usageCostBreakdown } from '@alexpeng/dsh-custom-plugin/lib/types/pricing'",
              "import { usageCsv, promptVariables } from '@alexpeng/dsh-custom-plugin/lib/types/productivity'",
              'const row = createUsageRow()',
              "const cost = usageCostBreakdown(row, 'deepseek-flash')",
              "export const probe = { version: packageVersion(), day: dayKey(0), unit: priceOf('deepseek-flash'), csv: usageCsv({ [dayKey(0)]: { 'deepseek-flash': row } }), vars: promptVariables('hi {{name}}'), total: cost.totalCostCny }",
            ].join('\n'))
            const compiled = spawnSync(process.execPath, [
              localRequire.resolve('typescript/bin/tsc'),
              '-p',
              join(consumerDir, 'tsconfig.json'),
            ], { cwd: consumerDir, encoding: 'utf8' })
            if (compiled.status !== 0) {
              bad(`packed type paths fail TS node10 consumer compile: ${compiled.stdout.trim()} ${compiled.stderr.trim()}`)
            } else {
              ok('lib/types deep paths usage/pricing/productivity + package root compile under TS node10')
            }
          }
        }
      }
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  }
}

// Resolved once at module scope (below the early artifact check): the
// browser-only run skips the static block but still needs the engine path.
try {
  const engine = localRequire.resolve('mermaid/dist/mermaid.min.js')
  ok(`mermaid engine resolves locally: ${engine}`)
} catch {
  bad('mermaid/dist/mermaid.min.js does not resolve — run pnpm install')
}
}

// ── headless browser: the registration handshake ────────────────────────────

// `--static-only` stops after the artifact and manifest contract checks, so CI
// can run the checks that need no browser (a missing Chrome on a runner must not
// read as a packaging failure, and the handshake still runs via `pnpm smoke`).

function findBrowser() {
  const configured = [
    process.env.SMOKE_BROWSER,
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'),
    process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter((item) => typeof item === 'string' && item !== '')
  const byPath = configured.find((item) => existsSync(item))
  if (byPath !== undefined) return byPath
  // Bare executable names only resolve through PATH; on Windows they carry
  // the .exe suffix (probing bare "msedge" there can never hit).
  const names = process.platform === 'win32'
    ? ['msedge.exe', 'chrome.exe', 'chromium.exe']
    : ['google-chrome', 'chromium', 'chromium-browser', 'msedge']
  const dirs = (process.env.PATH ?? '').split(delimiter).filter((dir) => dir !== '')
  for (const name of names) {
    for (const dir of dirs) {
      const candidate = join(dir, name)
      if (existsSync(candidate)) return candidate
    }
  }
  return null
}

const browserPath = staticOnly ? null : findBrowser()
if (staticOnly) {
  ok('headless browser handshake skipped (--static-only)')
} else if (browserOnly) {
  ok('static contract checks skipped (--browser-only)')
}
if (staticOnly) {
  // nothing else to do
} else if (browserPath === null) {
  bad('no msedge.exe/chrome.exe found — set SMOKE_BROWSER to a Chromium-family executable')
} else {
  const { default: puppeteer } = await import('puppeteer-core')
  // The Mermaid DOM checks import the extracted modules directly. They stay
  // dependency-free so transpile-only is enough; relative `.ts` specifiers are
  // rewritten to the served `.js` names.
  const transpileClientModule = async (name) => ts.transpileModule(
    await readFile(join(root, 'src/client', `${name}.ts`), 'utf8'),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
  ).outputText.replace(/from ['"](\.\/[a-z0-9-]+)\.ts['"]/g, "from '$1.js'")
  const [mermaidRenderJs, mermaidScanJs, mermaidCodeJs, timelineDiffJs, mermaidUrlJs] = await Promise.all([
    transpileClientModule('mermaid-render'),
    transpileClientModule('mermaid-scan'),
    transpileClientModule('mermaid-code'),
    transpileClientModule('timeline-diff'),
    transpileClientModule('mermaid-url'),
  ])
  const mermaidEngineJs = await readFile(localRequire.resolve('mermaid/dist/mermaid.min.js'), 'utf8')
  const clientModules = {
    '/mermaid-render.js': mermaidRenderJs,
    '/mermaid-scan.js': mermaidScanJs,
    '/mermaid-code.js': mermaidCodeJs,
    '/timeline-diff.js': timelineDiffJs,
    '/mermaid-url.js': mermaidUrlJs,
  }
  const server = createServer(async (request, response) => {
    if (request.url === '/client.js') {
      response.writeHead(200, { 'content-type': 'application/javascript' })
      response.end(clientJs)
    } else if (request.url !== undefined && chunkBodies.has(request.url.slice(1))) {
      response.writeHead(200, { 'content-type': 'application/javascript' })
      response.end(chunkBodies.get(request.url.slice(1)))
    } else if (request.url === '/mermaid.js') {
      response.writeHead(200, { 'content-type': 'application/javascript' })
      response.end(mermaidEngineJs)
    } else if (request.url !== undefined && Object.hasOwn(clientModules, request.url)) {
      response.writeHead(200, { 'content-type': 'application/javascript' })
      response.end(clientModules[request.url])
    } else if (request.url === '/mermaid-test.html') {
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end('<!doctype html><html><body><script src="/mermaid.js"></script></body></html>')
    } else if (request.url === '/scan-test.html') {
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end('<!doctype html><html><body><div id="chat"></div></body></html>')
    } else {
      response.writeHead(404)
      response.end('not found')
    }
  })
  server.listen(0, '127.0.0.1')
  await new Promise((resolveListen) => server.once('listening', resolveListen))
  const port = server.address().port
  let browser
  try {
    const extraArgs = (process.env.SMOKE_ARGS ?? '').trim().split(/\s+/).filter((arg) => arg !== '')
    browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: ['--no-first-run', '--disable-gpu', ...extraArgs] })
    const page = await browser.newPage()
    const pageErrors = []
    page.on('pageerror', (error) => { pageErrors.push(String(error)) })
    const chunkScripts = singleFile
      ? ''
      : chunkFiles.map((name) => `<script src="http://127.0.0.1:${port}/${name}"></script>`).join('')
    await page.setContent(`<!doctype html><html><body><script>
window.__ModuleLoader__ = {
  mode: 'queue', pendingQueue: [], registrations: [],
  load(registration) { this.registrations.push(registration); window.__registered = registration },
  create() { throw new Error('smoke never materializes') },
};
</script><script src="http://127.0.0.1:${port}/client.js"></script>${chunkScripts}</body></html>`, { waitUntil: 'networkidle0' })
    // Functions do not survive CDP serialization — assert types in the page.
    const registrations = await page.evaluate(() => (window.__ModuleLoader__.registrations ?? []).map((reg) => ({
      id: reg.id,
      chunk: reg.chunk,
      deps: reg.deps,
      factoryType: typeof reg.factory,
    })))
    const entryRegistration = registrations.find((reg) => reg.chunk === undefined)
    const chunkRegistrations = registrations.filter((reg) => reg.chunk !== undefined)
    const expectedChunks = singleFile ? [] : chunkFiles
    const registeredChunks = chunkRegistrations.map((reg) => reg.chunk).sort()
    if (entryRegistration !== undefined && entryRegistration.id === ID && entryRegistration.factoryType === 'function'
      && JSON.stringify(registeredChunks) === JSON.stringify(expectedChunks)) {
      ok(`${browserPath.includes('msedge') ? 'headless Edge' : 'headless browser'}: entry + ${chunkRegistrations.length} chunk(s) registered (id/chunk/factory), no materialization`)
    } else {
      bad(`registration handshake failed: entry=${JSON.stringify(entryRegistration)} chunks=${JSON.stringify(registeredChunks)} expected=${JSON.stringify(expectedChunks)}`)
    }
    if (pageErrors.length === 0) {
      ok('no page errors during bundle script execution')
    } else {
      bad(`page errors: ${pageErrors.join(' | ').slice(0, 300)}`)
    }

    // Mermaid error path, with the real engine: an invalid block must fail
    // silently (raw code stays in the chat), a valid one must render, and
    // neither may leave Mermaid's <body> scratch/error nodes behind.
    const mermaidPage = await browser.newPage()
    const mermaidErrors = []
    mermaidPage.on('pageerror', (error) => { mermaidErrors.push(String(error)) })
    await mermaidPage.goto(`http://127.0.0.1:${port}/mermaid-test.html`, { waitUntil: 'networkidle0' })
    const mermaidResult = await mermaidPage.evaluate(async () => {
      const api = await import('/mermaid-render.js')
      const invalid = await api.renderMermaid('this is definitely not a mermaid diagram', false)
      const invalidState = {
        ok: invalid.ok,
        leftovers: [...document.querySelectorAll('body > div[id^="dvx-mmd-"]')].map((el) => el.id),
        syntax: document.body.innerText.includes('Syntax error in text'),
      }
      const valid = await api.renderMermaid('flowchart LR\nA-->B', false)
      const validState = {
        ok: valid.ok,
        svgLength: valid.ok ? valid.svg.length : 0,
        leftovers: document.querySelectorAll('body > div[id^="dvx-mmd-"]').length,
      }
      const legacy = document.createElement('div')
      legacy.id = 'dvx-mmd-legacy'
      legacy.textContent = 'Syntax error in text'
      document.body.appendChild(legacy)
      api.removeLegacyMermaidErrors(document)
      const legacyGone = document.getElementById('dvx-mmd-legacy') === null
      const saved = window.mermaid
      window.mermaid = undefined
      const missing = await api.renderMermaid('flowchart LR\nA-->B', false)
      window.mermaid = saved
      return { invalidState, validState, legacyGone, missingOk: missing.ok, missingError: missing.ok ? '' : missing.error }
    })
    if (mermaidResult.invalidState.ok === false && mermaidResult.invalidState.leftovers.length === 0 && !mermaidResult.invalidState.syntax) {
      ok('Mermaid DOM: invalid code fails silently and leaves no error card in <body>')
    } else {
      bad(`Mermaid DOM: invalid code leaked state: ${JSON.stringify(mermaidResult.invalidState)}`)
    }
    if (mermaidResult.validState.ok && mermaidResult.validState.svgLength > 100 && mermaidResult.validState.leftovers === 0) {
      ok(`Mermaid DOM: valid diagram renders (${mermaidResult.validState.svgLength} B SVG) and cleans its scratch node`)
    } else {
      bad(`Mermaid DOM: valid diagram state: ${JSON.stringify(mermaidResult.validState)}`)
    }
    if (mermaidResult.legacyGone === true) {
      ok('Mermaid DOM: legacy error cards are swept on scan')
    } else {
      bad('Mermaid DOM: legacy error-card sweep did not remove the node')
    }
    if (mermaidResult.missingOk === false && mermaidResult.missingError === '引擎未就绪') {
      ok('Mermaid DOM: missing engine returns a clean error')
    } else {
      bad(`Mermaid DOM: missing engine returned ${JSON.stringify(mermaidResult)}`)
    }
    if (mermaidErrors.length === 0) {
      ok('Mermaid DOM: no page errors')
    } else {
      bad(`Mermaid DOM page errors: ${mermaidErrors.join(' | ').slice(0, 300)}`)
    }
    await mermaidPage.close()

    // In-place scan behaviour (extracted module): one valid block gets a
    // wrapper and hides the fence, an invalid block keeps its fence with a
    // retry marker, a python block is untouched, the code/diagram toggle works,
    // a theme flip re-renders without duplicating wrappers, and restore() puts
    // the DOM back.
    const scanPage = await browser.newPage()
    const scanErrors = []
    scanPage.on('pageerror', (error) => { scanErrors.push(String(error)) })
    await scanPage.goto(`http://127.0.0.1:${port}/scan-test.html`, { waitUntil: 'networkidle0' })
    const scanResult = await scanPage.evaluate(async () => {
      const { createMermaidScanner } = await import('/mermaid-scan.js')
      const chat = document.getElementById('chat')
      const makeBlock = (lang, code) => {
        const block = document.createElement('div')
        block.className = 'md-code-block'
        const banner = document.createElement('div')
        const row = document.createElement('div')
        const info = document.createElement('div')
        info.textContent = lang
        row.append(info)
        banner.append(row)
        block.append(banner)
        const pre = document.createElement('pre')
        const codeEl = document.createElement('code')
        codeEl.textContent = code
        pre.append(codeEl)
        block.append(pre)
        chat.append(block)
        return block
      }
      const valid = makeBlock('mermaid', 'flowchart LR\n A-->B')
      const invalid = makeBlock('mermaid', 'not a diagram\nstill not')
      const python = makeBlock('python', 'print(1)')
      let renders = 0
      const scanner = createMermaidScanner({
        ensureMermaid: async () => true,
        renderMermaid: async (code) => {
          renders++
          return code.startsWith('flowchart')
            ? { ok: true, svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>ok</text></svg>' }
            : { ok: false, error: 'bad' }
        },
      })
      await scanner.scan(false)
      const validWrap = valid.previousElementSibling
      const invalidWrap = invalid.previousElementSibling
      const pythonWrap = python.previousElementSibling
      const after = {
        wraps: chat.querySelectorAll('.vx-mmd-wrap').length,
        validHidden: valid.style.display === 'none',
        invalidFail: invalid.dataset.vxMmdFail !== undefined,
        invalidNoWrap: invalidWrap === null || !invalidWrap.classList.contains('vx-mmd-wrap'),
        pythonNoWrap: pythonWrap === null || !pythonWrap.classList.contains('vx-mmd-wrap'),
        renders,
      }
      const buttons = validWrap.querySelectorAll('.vx-mmd-btn')
      buttons[1].click()
      const toggled = valid.style.display === '' && validWrap.querySelector('.vx-mmd-stage').style.display === 'none'
      buttons[0].click()
      const toggledBack = valid.style.display === 'none' && validWrap.querySelector('.vx-mmd-stage').style.display === ''
      await scanner.scan(true)
      const flipped = { wraps: chat.querySelectorAll('.vx-mmd-wrap').length, renders }
      scanner.restore()
      const restored = {
        wraps: chat.querySelectorAll('.vx-mmd-wrap').length,
        validVisible: valid.style.display === '',
        validMark: valid.dataset.vxMmd === undefined,
      }
      return { after, toggled, toggledBack, flipped, restored }
    })
    if (scanResult.after.wraps === 1 && scanResult.after.validHidden && scanResult.after.invalidFail
      && scanResult.after.invalidNoWrap && scanResult.after.pythonNoWrap && scanResult.after.renders === 2) {
      ok('Mermaid scan: valid block wrapped, invalid keeps fence+retry, python untouched')
    } else {
      bad(`Mermaid scan: initial state ${JSON.stringify(scanResult.after)}`)
    }
    if (scanResult.toggled && scanResult.toggledBack) {
      ok('Mermaid scan: diagram/code toggle works')
    } else {
      bad(`Mermaid scan: toggle state ${JSON.stringify(scanResult)}`)
    }
    if (scanResult.flipped.wraps === 1 && scanResult.flipped.renders > scanResult.after.renders) {
      ok('Mermaid scan: theme flip re-renders without duplicating wrappers')
    } else {
      bad(`Mermaid scan: theme flip ${JSON.stringify(scanResult.flipped)}`)
    }
    if (scanResult.restored.wraps === 0 && scanResult.restored.validVisible && scanResult.restored.validMark) {
      ok('Mermaid scan: restore removes wrappers, unhides code, clears markers')
    } else {
      bad(`Mermaid scan: restore ${JSON.stringify(scanResult.restored)}`)
    }
    if (scanErrors.length === 0) {
      ok('Mermaid scan: no page errors')
    } else {
      bad(`Mermaid scan page errors: ${scanErrors.join(' | ').slice(0, 300)}`)
    }
    await scanPage.close()
  } catch (error) {
    bad(`headless browser stage failed: ${String(error instanceof Error ? error.message : error)}`)
  } finally {
    if (browser !== undefined) await browser.close().catch(() => {})
    server.close()
    server.closeAllConnections?.()
  }
}

if (failures.length > 0) {
  console.error(`\nsmoke: ${failures.length} failure(s)`)
  process.exit(1)
}
console.log('\nsmoke: all checks passed')
