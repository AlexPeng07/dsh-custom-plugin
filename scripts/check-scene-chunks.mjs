/**
 * Live canary probes for the seventeen scene chunks and three shared chunks
 * emitted beside `lib/client.js`.
 *
 * The route probe derives the entry rev from the boot graph URL and fetches
 * every chunk at `plugins/<id>/client.<name>.js?rev=<rev>`, asserting HTTP 200,
 * a non-empty body and an executable `__ModuleLoader__.load` registration.
 * The optional browser probe loads the shell with the canary cookie jar and
 * asserts the default path requests only the entry + scene-core + sharks, then
 * switches one scene through the state document and asserts the new scene and
 * its shared chunk load on demand.
 *
 * Usage:
 *   node scripts/check-scene-chunks.mjs --base http://127.0.0.1:PORT \
 *     --entry "plugins/??...&rev=..." --id @alexpeng/dsh-custom-plugin \
 *     [--cookie-jar path] [--browser]
 *
 * Prints `OK <claim>` / `BAD <claim>` / `SKIP <claim>` lines (always exits 0;
 * the caller owns the verdict).
 */
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

export const SCENE_CHUNK_NAMES = [
  'sharks', 'jellyfish', 'robots', 'dog', 'reef', 'night', 'turtle', 'manta',
  'dolphin', 'seahorse', 'hammerhead', 'tang', 'koi', 'starlings', 'fireflies',
  'city', 'servers',
]

export const SHARED_CHUNK_NAMES = ['scene-core', 'scene-lagoon', 'scene-ambient']

/** Every chunk file the split build must serve from the live host. */
export function expectedChunkFiles() {
  return [
    ...SCENE_CHUNK_NAMES.map((name) => `client.${name}.js`),
    ...SHARED_CHUNK_NAMES.map((name) => `client.${name}.js`),
  ]
}

/** Extract `rev` from the entry URL printed by check-boot-graph.mjs. */
export function parseEntryRev(entryUrl) {
  if (typeof entryUrl !== 'string' || entryUrl === '') return ''
  const match = /(?:[?&])rev=([A-Za-z0-9._-]+)/.exec(entryUrl)
  return match === null ? '' : match[1]
}

export function chunkUrl(base, id, file, rev) {
  const root = String(base).replace(/\/+$/, '')
  return `${root}/plugins/${id}/${file}?rev=${encodeURIComponent(rev)}`
}

/** Read a Netscape cookie jar (curl's `-c` format) into puppeteer/fetch cookies. */
export function parseCookieJar(text) {
  const cookies = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (line === '' || line.startsWith('# ') || line.startsWith('#\t')) continue
    let raw = line
    let httpOnly = false
    if (raw.startsWith('#HttpOnly_')) {
      httpOnly = true
      raw = raw.slice('#HttpOnly_'.length)
    }
    if (raw.startsWith('#')) continue
    const parts = raw.split('\t')
    if (parts.length < 7) continue
    const [domain, , path, secure, expires, name, value] = parts
    cookies.push({ domain, path, secure: secure === 'TRUE', expires: Number(expires), name, value, httpOnly })
  }
  return cookies
}

export function cookieHeader(cookies) {
  return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ')
}

/** Validate one served chunk as a non-empty, executable registration script. */
export function validateChunkPayload(file, id, text) {
  if (typeof text !== 'string' || text.length === 0) return { ok: false, reason: 'empty body' }
  const trimmed = text.trimStart()
  if (trimmed.startsWith('<')) return { ok: false, reason: 'HTML/XML instead of a script' }
  if (!text.includes('window.__ModuleLoader__.load(')) return { ok: false, reason: 'missing __ModuleLoader__ registration banner' }
  if (!text.includes(`id: ${JSON.stringify(id)}`)) return { ok: false, reason: `registration id is not ${id}` }
  if (!text.includes(`chunk: ${JSON.stringify(file)}`)) return { ok: false, reason: `registration chunk does not match ${file}` }
  if (!text.includes('factory:') || !text.includes('return module.exports;')) return { ok: false, reason: 'missing factory body/footer' }
  try {
    new vm.Script(text, { filename: file })
  } catch (error) {
    return { ok: false, reason: `invalid JavaScript: ${error instanceof Error ? error.message : String(error)}` }
  }
  return { ok: true }
}

/** Route-level probe: every scene/shared chunk is served 200 and executable. */
export async function runChunkProbe({ base, entryUrl, id, cookieJar, fetchImpl = fetch }) {
  const lines = []
  const rev = parseEntryRev(entryUrl)
  if (rev === '') {
    lines.push(`BAD scene chunks: entry URL carries no rev=... (${String(entryUrl ?? 'empty')})`)
    return lines
  }
  let cookies = []
  if (typeof cookieJar === 'string' && cookieJar !== '' && existsSync(cookieJar)) {
    try {
      cookies = parseCookieJar(readFileSync(cookieJar, 'utf8'))
    } catch {
      cookies = []
    }
  }
  const root = String(base).replace(/\/+$/, '')
  const headers = { 'Sec-Fetch-Site': 'same-origin', Origin: root }
  if (cookies.length > 0) headers.Cookie = cookieHeader(cookies)
  const files = expectedChunkFiles()
  const failed = []
  for (const file of files) {
    const url = chunkUrl(base, id, file, rev)
    let status = 0
    let text = ''
    let error = ''
    try {
      const response = await fetchImpl(url, { headers, redirect: 'manual' })
      status = response.status
      text = await response.text()
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
    const problems = []
    if (error !== '') problems.push(`request failed: ${error}`)
    else if (status !== 200) problems.push(`HTTP ${status}`)
    else {
      const check = validateChunkPayload(file, id, text)
      if (!check.ok) problems.push(check.reason)
    }
    if (problems.length > 0) {
      failed.push(file)
      lines.push(`BAD scene chunk ${file}: ${problems.join('; ')} (rev=${rev}, ${text.length} bytes)`)
    }
  }
  if (failed.length === 0) {
    lines.push(`OK all ${files.length} scene/shared chunks served 200, non-empty and executable (${SCENE_CHUNK_NAMES.length} scene + ${SHARED_CHUNK_NAMES.length} shared, rev=${rev})`)
  } else {
    lines.push(`BAD scene chunk probe failed for ${failed.length}/${files.length}: ${failed.join(', ')}`)
  }
  return lines
}

/** Shipped chunk name for one request URL, or null when it is another plugin. */
export function pluginChunkName(url, id) {
  try {
    const parsed = new URL(url)
    const path = decodeURIComponent(parsed.pathname)
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const direct = new RegExp(`/plugins/${escaped}/(client(?:\\.[A-Za-z0-9._-]+)?\\.js)$`).exec(path)
    if (direct !== null) return direct[1]
    const href = decodeURIComponent(url)
    if (new RegExp(`${escaped}/client\\.js(?:[,&?#]|$)`).test(href)) return 'client.js'
    const comboChunk = new RegExp(`${escaped}/(client\\.[A-Za-z0-9._-]+\\.js)(?:[,&?#]|$)`).exec(href)
    return comboChunk === null ? null : comboChunk[1]
  } catch {
    return null
  }
}

/** Locate a Chromium-family browser (same rules as scripts/smoke.mjs). */
export function findBrowser() {
  const configured = [
    process.env.SMOKE_BROWSER,
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'),
    process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/local/bin/google-chrome',
    '/opt/google/chrome/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter((item) => typeof item === 'string' && item !== '')
  const byPath = configured.find((item) => existsSync(item))
  if (byPath !== undefined) return byPath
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

async function readStateRoot(root) {
  const response = await fetch(`${root}/api/custom-plugin/state`, {
    headers: { Origin: root, 'Sec-Fetch-Site': 'same-origin' },
  })
  const body = await response.json().catch(() => null)
  return body?.ok === true ? body.data : null
}

async function postStatePatch(root, patch) {
  const response = await fetch(`${root}/api/custom-plugin/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: root, 'Sec-Fetch-Site': 'same-origin' },
    body: JSON.stringify(patch),
  })
  const body = await response.json().catch(() => null)
  return response.ok && body?.ok === true
}

async function waitForNames(requests, phase, wanted, timeoutMs) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const seen = requests.get(phase) ?? new Set()
    if (wanted.every((name) => seen.has(name))) return true
    await new Promise((resolveWait) => setTimeout(resolveWait, 100))
  }
  return false
}

/** Optional browser probe: default scene chunk set + one on-demand switch. */
export async function runBrowserProbe({ base, id, cookieJar, timeoutMs = 20_000 }) {
  const lines = []
  if (typeof cookieJar !== 'string' || cookieJar === '' || !existsSync(cookieJar)) {
    lines.push('SKIP scene chunk browser probe: no COOKIE_JAR for shell auth (route-level coverage only)')
    return lines
  }
  const browserPath = findBrowser()
  if (browserPath === null) {
    lines.push('SKIP scene chunk browser probe: no Chromium-family browser found (route-level coverage only)')
    return lines
  }
  let puppeteer
  try {
    puppeteer = (await import('puppeteer-core')).default
  } catch (error) {
    lines.push(`SKIP scene chunk browser probe: puppeteer-core unavailable (${error instanceof Error ? error.message : String(error)}); route-level coverage only`)
    return lines
  }
  const root = String(base).replace(/\/+$/, '')
  let cookies = []
  try {
    cookies = parseCookieJar(readFileSync(cookieJar, 'utf8'))
  } catch {
    cookies = []
  }
  if (cookies.length === 0) {
    lines.push('SKIP scene chunk browser probe: COOKIE_JAR carries no auth cookies (route-level coverage only)')
    return lines
  }
  let originalCfg = null
  try {
    const state = await readStateRoot(root)
    originalCfg = state !== null && typeof state.cfg === 'object' && state.cfg !== null ? state.cfg : null
  } catch {
    originalCfg = null
  }
  const switchPreset = originalCfg?.bgFxPreset === 'reef' ? 'koi' : 'reef'
  const switchShared = switchPreset === 'reef' ? 'client.scene-lagoon.js' : 'client.scene-ambient.js'
  let browser = null
  try {
    browser = await puppeteer.launch({
      executablePath: browserPath,
      headless: true,
      args: ['--no-first-run', '--disable-gpu', '--no-sandbox'],
    })
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 900 })
    await page.setCacheEnabled(false)
    await page.setCookie(...cookies)
    const requests = new Map()
    let phase = 'default'
    page.on('request', (request) => {
      const name = pluginChunkName(request.url(), id)
      if (name === null) return
      if (!requests.has(phase)) requests.set(phase, new Set())
      requests.get(phase).add(name)
    })
    await page.goto(`${root}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await waitForNames(requests, 'default', ['client.scene-core.js', 'client.sharks.js'], timeoutMs)
    await new Promise((resolveWait) => setTimeout(resolveWait, 500))
    const defaultSet = [...(requests.get('default') ?? new Set())].sort()
    const expectedDefault = ['client.js', 'client.scene-core.js', 'client.sharks.js'].sort()
    const missingDefault = expectedDefault.filter((name) => !defaultSet.includes(name))
    const extraDefault = defaultSet.filter((name) => !expectedDefault.includes(name))
    if (missingDefault.length > 0) {
      lines.push(`BAD scene chunk browser default path: missing ${missingDefault.join(', ')} (requested: ${defaultSet.join(', ') || 'none'})`)
    } else if (extraDefault.length > 0) {
      lines.push(`BAD scene chunk browser default path: unexpected eager chunk ${extraDefault.join(', ')} (requested: ${defaultSet.join(', ')})`)
    } else {
      lines.push(`OK browser default path requested only entry + scene-core + sharks (${defaultSet.join(', ')})`)
    }

    if (originalCfg === null) {
      lines.push('BAD scene chunk browser switch: could not read the state document')
    } else {
      const patched = await postStatePatch(root, { cfg: { bgFx: 'ascii', bgFxPreset: switchPreset } })
      if (!patched) {
        lines.push(`BAD scene chunk browser switch to ${switchPreset}: state update was rejected`)
      } else {
        phase = 'switch'
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 })
        const expectedSwitch = ['client.js', 'client.scene-core.js', switchShared, `client.${switchPreset}.js`].sort()
        await waitForNames(requests, 'switch', expectedSwitch, timeoutMs)
        await new Promise((resolveWait) => setTimeout(resolveWait, 500))
        const switchSet = [...(requests.get('switch') ?? new Set())].sort()
        const missingSwitch = expectedSwitch.filter((name) => !switchSet.includes(name))
        const extraSwitch = switchSet.filter((name) => !expectedSwitch.includes(name))
        if (missingSwitch.length > 0) {
          lines.push(`BAD scene chunk browser switch to ${switchPreset}: missing ${missingSwitch.join(', ')} (requested: ${switchSet.join(', ') || 'none'})`)
        } else if (extraSwitch.length > 0) {
          lines.push(`BAD scene chunk browser switch to ${switchPreset}: unexpected chunk ${extraSwitch.join(', ')} (requested: ${switchSet.join(', ')})`)
        } else {
          lines.push(`OK browser switch to ${switchPreset} loaded only ${expectedSwitch.join(', ')} on demand`)
        }
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (browser === null) {
      lines.push(`SKIP scene chunk browser probe: browser launch failed (${message}); route-level coverage only`)
    } else {
      lines.push(`BAD scene chunk browser probe: ${message}`)
    }
  } finally {
    try {
      await browser?.close()
    } catch {
      // best-effort teardown
    }
    if (originalCfg !== null) {
      try {
        await postStatePatch(root, { cfg: { bgFx: originalCfg.bgFx, bgFxPreset: originalCfg.bgFxPreset } })
      } catch {
        // best-effort restore
      }
    }
  }
  return lines
}

function parseArgs(argv) {
  const out = { base: '', entry: '', id: '', cookieJar: '', browser: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--browser') out.browser = true
    else if (arg === '--base') out.base = argv[++i] ?? ''
    else if (arg === '--entry') out.entry = argv[++i] ?? ''
    else if (arg === '--id') out.id = argv[++i] ?? ''
    else if (arg === '--cookie-jar') out.cookieJar = argv[++i] ?? ''
  }
  return out
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  const options = parseArgs(process.argv.slice(2))
  if (options.base === '' || options.id === '') {
    console.log('BAD usage: node scripts/check-scene-chunks.mjs --base <url> --entry <entry-url> --id <package> [--cookie-jar <path>] [--browser]')
  } else {
    const lines = await runChunkProbe({
      base: options.base,
      entryUrl: options.entry,
      id: options.id,
      cookieJar: options.cookieJar,
    })
    if (options.browser) {
      lines.push(...await runBrowserProbe({
        base: options.base,
        id: options.id,
        cookieJar: options.cookieJar,
      }))
    }
    for (const line of lines) console.log(line)
  }
}
