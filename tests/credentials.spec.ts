/**
 * Unit tests for the DSH credential refs reader: minimal YAML parsing of the
 * `refs:` block and the DeepSeek credential lookup.
 * @module @alexpeng/dsh-custom-plugin/tests/credentials
 */

import { describe, expect, it } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CREDENTIALS_FILE, parseCredentialsRefs, readDeepSeekCredential } from '../src/credentials.ts'

const SAMPLE = `version: 1
refs:
  DEEPSEEK_API_KEY: sk-test-fixture-key
  # another provider, ignored for DeepSeek
  OPENAI_API_KEY: sk-other
`

describe('parseCredentialsRefs', () => {
  it('extracts the refs block as a flat map', () => {
    const refs = parseCredentialsRefs(SAMPLE)
    expect(refs.DEEPSEEK_API_KEY).toBe('sk-test-fixture-key')
    expect(refs.OPENAI_API_KEY).toBe('sk-other')
  })

  it('strips surrounding quotes and ignores blank/comment lines', () => {
    const refs = parseCredentialsRefs('version: 1\nrefs:\n  A: "quoted"\n  B: \'single\'\n  C: plain\n  # comment\n\n')
    expect(refs.A).toBe('quoted')
    expect(refs.B).toBe('single')
    expect(refs.C).toBe('plain')
  })

  it('ignores keys outside the refs block', () => {
    const refs = parseCredentialsRefs('version: 1\nDEEPSEEK_API_KEY: sk-top\nrefs:\n  DEEPSEEK_API_KEY: sk-nested\n')
    expect(refs.DEEPSEEK_API_KEY).toBe('sk-nested')
  })

  it('skips empty values and tolerates garbage input', () => {
    const refs = parseCredentialsRefs('refs:\n  A:\n  B:   \nnot: yaml at all')
    expect(refs.A).toBeUndefined()
    expect(refs.B).toBeUndefined()
    expect(parseCredentialsRefs('')).toEqual({})
    expect(parseCredentialsRefs('no refs here')).toEqual({})
  })

  it('strips inline comments and quotes', () => {
    const refs = parseCredentialsRefs([
      'refs: # credentials',
      '  A: "sk-double" # trailing',
      "  B: 'sk-single' # trailing",
      '  C: sk-plain # trailing',
      '  D: "sk-hash#inside" # outside',
      '  E: sk-no#comment',
      '  F: sk-empty #',
    ].join('\n'))
    expect(refs.A).toBe('sk-double')
    expect(refs.B).toBe('sk-single')
    expect(refs.C).toBe('sk-plain')
    expect(refs.D).toBe('sk-hash#inside')
    expect(refs.E).toBe('sk-no#comment')
    expect(refs.F).toBe('sk-empty')
  })
})

describe('readDeepSeekCredential', () => {
  it('returns the DEEPSEEK_API_KEY ref from a real file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'custom-plugin-credentials-'))
    try {
      await writeFile(join(dir, CREDENTIALS_FILE), SAMPLE)
      expect(await readDeepSeekCredential(dir)).toBe('sk-test-fixture-key')
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('falls through the candidate ref keys', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'custom-plugin-credentials-'))
    try {
      await writeFile(join(dir, CREDENTIALS_FILE), 'version: 1\nrefs:\n  DEEPSEEK_TOKEN: sk-token-only\n')
      expect(await readDeepSeekCredential(dir)).toBe('sk-token-only')
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('returns an empty string when the file is missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'custom-plugin-credentials-'))
    try {
      expect(await readDeepSeekCredential(dir)).toBe('')
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('validates each ref individually and skips placeholders or non-sk values', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'custom-plugin-credentials-'))
    try {
      await writeFile(join(dir, CREDENTIALS_FILE), [
        'refs:',
        '  DEEPSEEK_API_KEY: sk-... # placeholder',
        '  DEEPSEEK_KEY: "sk-real-key" # real',
      ].join('\n'))
      expect(await readDeepSeekCredential(dir)).toBe('sk-real-key')

      await writeFile(join(dir, CREDENTIALS_FILE), [
        'refs:',
        '  DEEPSEEK_API_KEY: not-a-key',
        '  DEEPSEEK_KEY: sk-your-api-key',
        '  DEEPSEEK_TOKEN: sk-token-only # valid',
      ].join('\n'))
      expect(await readDeepSeekCredential(dir)).toBe('sk-token-only')
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})
