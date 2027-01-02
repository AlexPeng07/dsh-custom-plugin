#!/usr/bin/env node
/**
 * Deterministic package builder for the split and single-file client shapes.
 *
 * npm 10.9.9 still runs `prepare` for `npm pack --ignore-scripts`, so packing
 * after `VX_CLIENT_SINGLE_FILE=1 pnpm build` would otherwise rebuild the split
 * bundle and overwrite the single-file artifact. This wrapper sets the build
 * env for the whole `npm pack` invocation (and runs the build explicitly
 * first), then verifies the tarball's client entries before reporting it.
 *
 * Usage:
 *   node scripts/pack.mjs --single [--destination <dir>]
 *   node scripts/pack.mjs [--destination <dir>]     # split (default)
 * @module dsh-custom-plugin/scripts/pack
 */

import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** List file paths in a gzip-compressed tar archive. */
export function listTarEntries(buffer) {
  const tar = gunzipSync(buffer)
  const entries = []
  let offset = 0
  let pendingPath = null
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '')
    const sizeText = header.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim()
    const size = sizeText === '' ? 0 : parseInt(sizeText, 8)
    const type = String.fromCharCode(header[156] || 48)
    const dataStart = offset + 512
    const dataEnd = dataStart + size
    if (type === 'x' || type === 'X') {
      const pax = tar.subarray(dataStart, dataEnd).toString('utf8')
      const match = /(?:^|\n)\d+ path=([^\n]+)/.exec(pax)
      if (match !== null) pendingPath = match[1]
    } else if (type === 'L') {
      pendingPath = tar.subarray(dataStart, dataEnd).toString('utf8').replace(/\0.*$/s, '')
    } else if (type === '0' || type === '\0') {
      const name = pendingPath ?? (prefix === '' ? rawName : `${prefix}/${rawName}`)
      if (!name.endsWith('/')) entries.push(name.replace(/^\.\//, ''))
      pendingPath = null
    } else {
      pendingPath = null
    }
    offset = dataStart + Math.ceil(size / 512) * 512
  }
  return entries
}

/** Verify the client entries of a package tarball for one build shape. */
export function verifyPackShape(entries, single) {
  const clientFiles = entries
    .filter((entry) => /^package\/lib\/client[^/]*\.js$/.test(entry))
    .map((entry) => entry.slice('package/'.length))
    .sort()
  const hasMain = clientFiles.includes('lib/client.js')
  const chunks = clientFiles.filter((file) => file !== 'lib/client.js')
  if (!hasMain) {
    return { ok: false, clientFiles, error: 'lib/client.js missing from tarball' }
  }
  if (single) {
    if (chunks.length > 0) {
      return { ok: false, clientFiles, error: `single-file tarball contains chunks: ${chunks.join(', ')}` }
    }
    return { ok: true, clientFiles }
  }
  if (chunks.length < 15) {
    return { ok: false, clientFiles, error: `split tarball has only ${chunks.length} client chunks (expected >= 15)` }
  }
  if (!chunks.includes('lib/client.scene-core.js')) {
    return { ok: false, clientFiles, error: 'split tarball is missing lib/client.scene-core.js' }
  }
  if (!chunks.includes('lib/client.scene-glyph.js')) {
    return { ok: false, clientFiles, error: 'split tarball is missing lib/client.scene-glyph.js' }
  }
  return { ok: true, clientFiles }
}

function run(command, args, env) {
  const result = spawnSync(command, args, { cwd: ROOT, env, encoding: 'utf8' })
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? '')
    process.stderr.write(result.stderr ?? '')
    throw new Error(`${command} ${args.join(' ')} failed with status ${result.status}`)
  }
  return result
}

function main(argv) {
  const single = argv.includes('--single') || process.env.VX_CLIENT_SINGLE_FILE === '1'
  const destIndex = argv.indexOf('--destination')
  const destination = destIndex >= 0 && argv[destIndex + 1] !== undefined
    ? resolve(argv[destIndex + 1])
    : process.cwd()
  const env = { ...process.env }
  if (single) env.VX_CLIENT_SINGLE_FILE = '1'
  else delete env.VX_CLIENT_SINGLE_FILE

  // Build explicitly with the requested shape, then let npm pack's prepare
  // run again with the same env so it reproduces the identical artifact.
  run('npm', ['run', 'build'], env)
  const temp = mkdtempSync(join(tmpdir(), 'dsh-custom-plugin-pack-'))
  try {
    run('npm', ['pack', '--pack-destination', temp], env)
    const tgzName = readdirSync(temp).find((name) => name.endsWith('.tgz'))
    if (tgzName === undefined) throw new Error('npm pack produced no tarball')
    const source = join(temp, tgzName)
    const entries = listTarEntries(readFileSync(source))
    const shape = verifyPackShape(entries, single)
    if (!shape.ok) throw new Error(`packed artifact shape invalid: ${shape.error}`)
    const target = join(destination, tgzName)
    copyFileSync(source, target)
    process.stdout.write(`${single ? 'single-file' : 'split'} tarball: ${target}\n`)
    process.stdout.write(`client entries: ${shape.clientFiles.join(', ')}\n`)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
}
