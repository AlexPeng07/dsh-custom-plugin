/**
 * Regression tests for the live scene-chunk canary probe: route URLs, payload
 * validation and per-chunk failure attribution.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCENE_SHARED_CHUNKS } from '../src/client/scene-loader.ts'
// @ts-expect-error plain ESM packaging script without a declaration file
import { SCENE_CHUNK_NAMES, SHARED_CHUNK_NAMES, expectedChunkFiles, parseEntryRev, pluginChunkName, runChunkProbe, validateChunkPayload } from '../scripts/check-scene-chunks.mjs'

const ID = '@alexpeng/dsh-custom-plugin'

function payload(file: string, body = 'var module = { exports: {} }; return module.exports;'): string {
  return [
    'window.__ModuleLoader__.load({',
    `  id: ${JSON.stringify(ID)},`,
    `  chunk: ${JSON.stringify(file)},`,
    `  factory: (require) => { ${body} }`,
    '});',
  ].join('\n')
}

describe('scene chunk probe manifest', () => {
  it('covers every scene preset chunk plus the three shared chunks', () => {
    expect(SCENE_CHUNK_NAMES).toHaveLength(17)
    expect(SHARED_CHUNK_NAMES).toEqual(['scene-core', 'scene-lagoon', 'scene-ambient'])
    expect(expectedChunkFiles()).toHaveLength(20)
    expect(new Set(expectedChunkFiles()).size).toBe(20)
    const source = readFileSync(new URL('../src/client/scene-loader.ts', import.meta.url), 'utf8')
    const ids = [...source.matchAll(/case '([a-z]+)': return import\('\.\/scenes\/[a-z]+\.ts'\)/g)].map((match) => match[1]).sort()
    expect(ids).toEqual([...SCENE_CHUNK_NAMES].sort())
    expect(SCENE_SHARED_CHUNKS).toEqual({
      core: './client.scene-core.js',
      lagoon: './client.scene-lagoon.js',
      ambient: './client.scene-ambient.js',
    })
  })
})

describe('parseEntryRev and pluginChunkName', () => {
  it('reads rev from the combo entry URL but not from unrelated params', () => {
    expect(parseEntryRev('plugins/??@alexpeng/dsh-custom-plugin/client.js&rev=b2a86691b3a1')).toBe('b2a86691b3a1')
    expect(parseEntryRev('/plugins/??a/client.js,other/client.js&rev=abc_1-2')).toBe('abc_1-2')
    expect(parseEntryRev('/plugins/@alexpeng/dsh-custom-plugin/client.js?rev=c079b71ff0d0')).toBe('c079b71ff0d0')
    expect(parseEntryRev('/plugins/@alexpeng/dsh-custom-plugin/client.js')).toBe('')
    expect(parseEntryRev('')).toBe('')
  })

  it('classifies entry and chunk requests without matching other plugins', () => {
    expect(pluginChunkName('http://127.0.0.1:1/plugins/@alexpeng/dsh-custom-plugin/client.sharks.js?rev=x', ID)).toBe('client.sharks.js')
    expect(pluginChunkName('http://127.0.0.1:1/plugins/??@deepseek-ai/x/client.js,@alexpeng/dsh-custom-plugin/client.js&rev=x', ID)).toBe('client.js')
    expect(pluginChunkName('http://127.0.0.1:1/plugins/??@deepseek-ai/x/client.js&rev=x', ID)).toBeNull()
    expect(pluginChunkName('http://127.0.0.1:1/plugins/@alexpeng/dsh-custom-plugin-other/client.js?rev=x', ID)).toBeNull()
  })
})

describe('validateChunkPayload', () => {
  it('accepts an executable loader registration and names each defect on reject', () => {
    expect(validateChunkPayload('client.sharks.js', ID, payload('client.sharks.js'))).toEqual({ ok: true })
    expect(validateChunkPayload('client.sharks.js', ID, '').ok).toBe(false)
    expect(validateChunkPayload('client.sharks.js', ID, '<!doctype html>').reason).toContain('HTML')
    expect(validateChunkPayload('client.sharks.js', ID, payload('client.reef.js')).reason).toContain('does not match')
    expect(validateChunkPayload('client.sharks.js', 'other', payload('client.sharks.js')).reason).toContain('registration id')
    expect(validateChunkPayload('client.sharks.js', ID, payload('client.sharks.js', 'var = ; return module.exports;')).reason).toContain('invalid JavaScript')
  })
})

describe('runChunkProbe', () => {
  it('fetches all 20 chunks at the entry rev and reports a clean pass', async () => {
    const urls: string[] = []
    const lines = await runChunkProbe({
      base: 'http://127.0.0.1:1234/',
      entryUrl: 'plugins/??@alexpeng/dsh-custom-plugin/client.js&rev=abc123',
      id: ID,
      fetchImpl: async (url: string) => {
        urls.push(url)
        const file = /\/client\.[A-Za-z0-9_-]+\.js/.exec(url)![0].slice(1)
        return new Response(payload(file), { status: 200 })
      },
    })
    expect(urls).toHaveLength(20)
    expect(urls.every((url) => url.startsWith('http://127.0.0.1:1234/plugins/@alexpeng/dsh-custom-plugin/client.') && url.endsWith('?rev=abc123'))).toBe(true)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('OK all 20 scene/shared chunks')
    expect(lines[0]).toContain('17 scene + 3 shared')
  })

  it('names each failing chunk when it is missing, HTML or not executable', async () => {
    const lines = await runChunkProbe({
      base: 'http://127.0.0.1:1234',
      entryUrl: '/plugins/??@alexpeng/dsh-custom-plugin/client.js&rev=abc123',
      id: ID,
      fetchImpl: async (url: string) => {
        const file = /\/client\.[A-Za-z0-9_-]+\.js/.exec(url)![0].slice(1)
        if (file === 'client.reef.js') return new Response('missing', { status: 404 })
        if (file === 'client.koi.js') return new Response('<html>login wall</html>', { status: 200 })
        if (file === 'client.tang.js') return new Response(payload(file, 'var = ; return module.exports;'), { status: 200 })
        if (file === 'client.scene-lagoon.js') return new Response('', { status: 200 })
        return new Response(payload(file), { status: 200 })
      },
    })
    expect(lines.some((line: string) => line.includes('BAD scene chunk client.reef.js') && line.includes('HTTP 404'))).toBe(true)
    expect(lines.some((line: string) => line.includes('BAD scene chunk client.koi.js') && line.includes('HTML'))).toBe(true)
    expect(lines.some((line: string) => line.includes('BAD scene chunk client.tang.js') && line.includes('invalid JavaScript'))).toBe(true)
    expect(lines.some((line: string) => line.includes('BAD scene chunk client.scene-lagoon.js') && line.includes('empty body'))).toBe(true)
    const summary = lines[lines.length - 1]
    expect(summary).toContain('BAD scene chunk probe failed for 4/20')
    for (const file of ['client.reef.js', 'client.koi.js', 'client.tang.js', 'client.scene-lagoon.js']) {
      expect(summary).toContain(file)
    }
  })

  it('fails loudly when the entry URL carries no rev to request chunks with', async () => {
    const lines = await runChunkProbe({
      base: 'http://127.0.0.1:1234',
      entryUrl: 'plugins/??@alexpeng/dsh-custom-plugin/client.js',
      id: ID,
      fetchImpl: async () => { throw new Error('must not fetch without a rev') },
    })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('BAD scene chunks')
    expect(lines[0]).toContain('no rev')
  })
})
