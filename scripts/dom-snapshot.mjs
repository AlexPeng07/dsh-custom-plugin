#!/usr/bin/env node
/**
 * Rendered-DOM baseline harness for the client refactors.
 *
 * Boots a real dsh host (default 0.3.0-rc.4) with the plugin packed from the
 * current working tree, drives its web GUI in headless Chrome, and captures a
 * canonical tree (tag, sorted class set, selected attributes and text) for:
 * the default page, a real session page, every settings tab, the anchored
 * popovers, dialogs and toasts, and the three glass states (off / frost /
 * liquid).
 *
 *   node scripts/dom-snapshot.mjs                  # compare against the fixture
 *   node scripts/dom-snapshot.mjs --write-baseline # capture/replace the fixture
 *   node scripts/dom-snapshot.mjs --keep           # keep the scratch profile
 *
 * Requires Node 22+, npm and a Chromium-family browser (`SMOKE_BROWSER`, or
 * `/opt/google/chrome/chrome` / `google-chrome`).
 * @module dsh-custom-plugin/scripts/dom-snapshot
 */

import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const writeBaseline = args.includes('--write-baseline')
const keep = args.includes('--keep')
const fixtureArg = args.indexOf('--fixture')
const fixturePath = fixtureArg >= 0 && args[fixtureArg + 1] !== undefined
  ? resolve(args[fixtureArg + 1])
  : join(root, 'tests/fixtures/dom-baseline.json')
let dshVersion = '0.3.0-rc.4'
const versionArg = args.indexOf('--dsh-version')
if (versionArg >= 0 && args[versionArg + 1] !== undefined) dshVersion = args[versionArg + 1]

// Fixed snapshot clock: seeded usage rows, the browser UI's "today"/recent
// windows and the dsh server's session timestamps all use this base day, so
// the 30-state baseline never drifts when the system date changes.
const SNAPSHOT_DAY = '2026-12-20'
const SNAPSHOT_NOW = `${SNAPSHOT_DAY}T10:00:00+08:00`
const SNAPSHOT_NOW_MS = Date.parse(SNAPSHOT_NOW)

const require = createRequire(join(root, 'package.json'))
const puppeteer = require('puppeteer-core')

function run(command, commandArgs, options = {}) {
  return execFileSync(command, commandArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  })
}

function resolveBrowser() {
  const candidates = [
    process.env.SMOKE_BROWSER,
    '/opt/google/chrome/chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter((value) => typeof value === 'string' && value !== '')
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new Error('no Chromium-family browser found; set SMOKE_BROWSER')
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port
      probe.close(() => resolvePort(port))
    })
  })
}

function ensureDsh(version) {
  const hostDir = join(tmpdir(), 'dsh-custom-plugin-dom-host', version)
  const dshBin = join(hostDir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
  if (!existsSync(dshBin)) {
    mkdirSync(hostDir, { recursive: true })
    if (!existsSync(join(hostDir, 'package.json'))) {
      writeFileSync(join(hostDir, 'package.json'), JSON.stringify({ name: 'dsh-dom-snapshot-host', private: true }))
    }
    console.log(`installing @deepseek-ai/dsh@${version} into ${hostDir}...`)
    run('npm', ['install', '--no-audit', '--no-fund', `@deepseek-ai/dsh@${version}`], { cwd: hostDir })
  }
  if (!existsSync(dshBin)) throw new Error(`dsh ${version} installed without lib/bin.js`)
  return { hostDir, dshBin }
}

function packPlugin(destination) {
  run(process.execPath, [join(root, 'scripts/pack.mjs'), '--destination', destination], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const tarball = readdirSync(destination).find((name) => name.endsWith('.tgz'))
  if (tarball === undefined) throw new Error('pack.mjs produced no tarball')
  return join(destination, tarball)
}

function dayKey(offsetDays = 0) {
  const time = SNAPSHOT_NOW_MS + offsetDays * 86400000
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(time))
}

/** A clock offset to SNAPSHOT_NOW that still advances with real elapsed time.
 *  Written to a preload file for the dsh server and injected into the page. */
function fixedClockSource() {
  return `
(() => {
  const RealDate = Date
  const base = ${SNAPSHOT_NOW_MS}
  const realStart = RealDate.now()
  const now = () => RealDate.now() + (base - realStart)
  function SnapshotDate(...args) {
    if (!new.target) return new RealDate(now()).toString()
    if (args.length === 0) return new RealDate(now())
    return new RealDate(...args)
  }
  SnapshotDate.prototype = RealDate.prototype
  SnapshotDate.now = now
  SnapshotDate.parse = RealDate.parse
  SnapshotDate.UTC = RealDate.UTC
  globalThis.Date = SnapshotDate
})()
`
}

function seedFixtures(home, wsDir) {
  const today = dayKey(0)
  const yesterday = dayKey(-1)
  const older = dayKey(-10)
  mkdirSync(join(home, 'storages'), { recursive: true })
  mkdirSync(wsDir, { recursive: true })
  writeFileSync(join(home, 'storages/workspace.json'), JSON.stringify({
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, workspaceIds: ['w1'], archivedSessionIds: [], pinnedSessionIds: [] },
    tables: {
      workspaces: {
        w1: {
          path: wsDir,
          title: 'dsh-dom-ws',
          sessionIds: [],
          createdAt: '2026-12-19T00:00:00.000Z',
          updatedAt: '2026-12-19T00:00:00.000Z',
        },
      },
    },
  }, null, 2))
  const row = (scale) => ({
    in: 120000 * scale,
    out: 30000 * scale,
    cacheIn: 20000 * scale,
    cacheW: 0,
    reason: 0,
    calls: 4 * scale,
    peakIn: 60000 * scale,
    peakCacheIn: 10000 * scale,
    peakCacheW: 0,
    peakOut: 15000 * scale,
    peakSplitKnown: true,
  })
  writeFileSync(join(home, 'custom-plugin-state.json'), JSON.stringify({
    cfg: {
      bg: '天青灰',
      // The fixture deliberately exercises a chosen palette; keep the explicit
      // user-pick marker so the legacy-default migration preserves 天青灰.
      bgPicked: true,
      bgFx: 'none',
      bgFxPreset: 'sharks',
      bgAsciiPreset: 'sharks',
      bgShaderPreset: 'mesh',
      bgStrength: 'standard',
      bgDensity: -1,
      bgSpeed: -1,
      bgFps: -1,
      bgFontPx: -1,
      bgOpacity: -1,
      bgIntensity: -1,
      bgFocus: true,
      bgLagoonInk: false,
      weather: 'snow',
      glass: true,
      glassMode: 'frost',
      antiScroll: false,
      formula: true,
      mermaid: true,
      monthlyBudgetCny: 100,
      budgetWarningPercent: 80,
    },
    folders: [
      {
        id: 'f1',
        name: '核心项目',
        children: [
          { id: 'f2', name: '子任务', children: [], sessionIds: [], workspaceIds: [], prompts: [] },
        ],
        sessionIds: [],
        workspaceIds: ['w1'],
        prompts: [],
      },
    ],
    prompts: [
      { id: 'p1', name: '代码审查', text: '请审查这段代码 {{language}}', tags: ['review'], favorite: true, useCount: 3, lastUsedAt: 1766100000000 },
      { id: 'p2', name: '总结要点', text: '总结以下内容', tags: ['summary'], favorite: false, useCount: 0 },
    ],
    stars: {},
    apiKey: '',
    usage: {
      [today]: {
        'deepseek-flash': row(1),
        'deepseek-v4-pro': { in: 50000, out: 12000, cacheIn: 5000, cacheW: 0, reason: 0, calls: 2, peakIn: 20000, peakCacheIn: 2000, peakCacheW: 0, peakOut: 5000, peakSplitKnown: true },
      },
      [yesterday]: { 'deepseek-flash': row(0.7) },
      [older]: { 'deepseek-v4-pro': row(0.4) },
    },
  }, null, 2))
}

function waitBootUrl(child, timeoutMs) {
  let output = ''
  return new Promise((resolveUrl, reject) => {
    let timer
    const settle = (fn, value) => {
      clearTimeout(timer)
      child.stdout?.off('data', onData)
      child.stderr?.off('data', onData)
      fn(value)
    }
    const onData = (chunk) => {
      output += chunk.toString()
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?token=[A-Za-z0-9_-]+/)
      if (match !== null) settle(resolveUrl, { url: match[0], output })
    }
    timer = setTimeout(() => settle(reject, new Error(`dsh printed no boot URL within ${timeoutMs} ms\n${output}`)), timeoutMs)
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.once('exit', (code) => settle(reject, new Error(`dsh exited before printing a boot URL (code ${code})\n${output}`)))
  })
}

async function postState(origin, edit) {
  const response = await fetch(`${origin}/api/custom-plugin/state`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify(edit),
  })
  const body = await response.json()
  if (body.ok !== true) throw new Error(`state POST failed: ${JSON.stringify(body)}`)
}

/** Runs inside the page: canonical, deterministic DOM tree. */
function pageSnapshot() {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'NOSCRIPT', 'TEMPLATE', 'META'])
  const KEEP_ATTRS = new Set(['class', 'id', 'role', 'title', 'type', 'placeholder', 'disabled', 'hidden', 'src', 'href', 'value', 'checked', 'selected', 'open', 'scope', 'alt', 'lang', 'dir'])
  const hashText = (text) => {
    let h = 2166136261
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i)
      h = Math.imul(h, 16777619)
    }
    return (h >>> 0).toString(16)
  }
  const attrValue = (name, value) => {
    if (value.length > 240) return `long:${value.length}:${hashText(value)}`
    void name
    return value
  }
  const cleanText = (text) => text.replace(/\s+/g, ' ').trim()
  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = cleanText(node.nodeValue ?? '')
      return text === '' ? null : text
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null
    const el = node
    const tag = el.tagName.toLowerCase()
    if (SKIP.has(el.tagName)) return null
    const attributes = {}
    for (const attr of Array.from(el.attributes)) {
      if (attr.name === 'style' || attr.name.startsWith('aria-') || attr.name.startsWith('data-') || KEEP_ATTRS.has(attr.name)) {
        attributes[attr.name] = attrValue(attr.name, attr.value)
      }
    }
    if (el instanceof HTMLInputElement) {
      attributes['data-snap-value'] = el.type === 'checkbox' || el.type === 'radio' ? String(el.checked) : el.value
    } else if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      attributes['data-snap-value'] = el.value
    }
    const children = []
    for (const child of Array.from(el.childNodes)) {
      const serialized = walk(child)
      if (serialized !== null) children.push(serialized)
    }
    return { tag, attributes, children }
  }
  const html = document.documentElement
  return {
    htmlAttributes: Object.fromEntries(Array.from(html.attributes).filter((a) => a.name === 'class' || a.name === 'style' || a.name.startsWith('data-') || a.name.startsWith('aria-')).map((a) => [a.name, attrValue(a.name, a.value)])),
    body: walk(document.body),
    title: document.title,
  }
}

function normalizeTree(value, replacements) {
  if (typeof value === 'string') {
    let text = value
    for (const [from, to] of replacements) text = text.split(from).join(to)
    text = text.replace(/session-[0-9a-f]{8}-[0-9a-f-]{27,}/g, 'session-<ID>')
    text = text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<UUID>')
    text = text.replace(/_r_[a-z0-9]+_/g, '_r_<ID>_')
    text = text.replace(/custom-conversation-\d{4}-\d{2}-\d{2}-\d+/g, 'custom-conversation-<STAMP>')
    // Export result byte counts depend on environment-specific paths/timestamps
    // in the exported conversation; normalize only the export-done result line
    // so the Mermaid engine byte sizes shown in settings-data / command palette
    // keep their real values.
    text = text.replace(/\b\d[\d,]* 字节(?=\s*·\s*已开始下载)/g, '<BYTES> 字节')
    text = text.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g, '<TIMESTAMP>')
    text = text.replace(/(?<!\d)\d{4}\/\d{2}\/\d{2}(?!\d)/g, '<DATE>')
    text = text.replace(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g, '<DATE>')
    text = text.replace(/(?<![\d-])\d{2}-\d{2}(?![\d-])/g, '<MD>')
    text = text.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, '<TIME>')
    text = text.replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<PORT>')
    return text
  }
  if (Array.isArray(value)) return value.map((item) => normalizeTree(item, replacements))
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value).sort()) out[key] = normalizeTree(value[key], replacements)
    return out
  }
  return value
}

function diffTrees(a, b, path = '', out = []) {
  if (a === b) return out
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    out.push({ path, expected: a, actual: b })
    return out
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    out.push({ path, expected: a, actual: b })
    return out
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length) out.push({ path: `${path}.length`, expected: a.length, actual: b.length })
    for (let i = 0; i < Math.min(a.length, b.length); i++) diffTrees(a[i], b[i], `${path}[${i}]`, out)
    return out
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) diffTrees(a[key], b[key], path === '' ? key : `${path}.${key}`, out)
  return out
}

const sleep = (ms) => new Promise((resolveTimeout) => setTimeout(resolveTimeout, ms))

/** Remove the scratch workspace; transient filesystem errors (for example
 * EAGAIN under resource pressure) are retried and never fail the comparison. */
async function removeWorkspace(dir) {
  const retryDelays = [120, 300, 800]
  for (let attempt = 0; ; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true })
      return
    } catch (error) {
      if (attempt >= retryDelays.length) {
        console.warn(`warning: could not remove scratch workspace ${dir}: ${error instanceof Error ? error.message : String(error)}`)
        return
      }
      await sleep(retryDelays[attempt])
    }
  }
}

async function main() {
  const browserPath = resolveBrowser()
  const { hostDir, dshBin } = ensureDsh(dshVersion)
  const workspace = mkdtempSync(join(tmpdir(), 'dsh-dom-snapshot-'))
  const home = join(workspace, 'home')
  const wsDir = join(workspace, 'ws')
  const packDir = join(workspace, 'pack')
  mkdirSync(packDir, { recursive: true })
  let server
  let browser
  const snapshots = {}
  const names = []
  const replacements = [
    [workspace, '<WORKSPACE>'],
    [home, '<DSH_HOME>'],
    [wsDir, '<WS>'],
  ]

  try {
    const tarball = packPlugin(packDir)
    mkdirSync(home, { recursive: true })
    seedFixtures(home, wsDir)
    run(process.execPath, [dshBin, 'plugin', '--profile', 'web', 'add', tarball], {
      cwd: hostDir,
      env: { ...process.env, DSH_HOME: home },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const port = await freePort()
    const origin = `http://127.0.0.1:${port}`
    const clockPreload = join(workspace, 'snapshot-clock.cjs')
    writeFileSync(clockPreload, fixedClockSource())
    const nodeOptions = [process.env.NODE_OPTIONS, `--require ${clockPreload}`].filter(Boolean).join(' ')
    server = spawn(process.execPath, [dshBin, '--profile', 'web', '--no-open', '--port', String(port)], {
      cwd: hostDir,
      env: { ...process.env, DSH_HOME: home, BROWSER: 'none', NODE_OPTIONS: nodeOptions },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const { url: bootUrl } = await waitBootUrl(server, 90_000)

    browser = await puppeteer.launch({
      executablePath: browserPath,
      headless: true,
      userDataDir: join(workspace, 'chrome'),
      args: ['--disable-dev-shm-usage', '--hide-scrollbars'],
      defaultViewport: { width: 1280, height: 822, deviceScaleFactor: 1 },
    })
    const page = await browser.newPage()
    await page.evaluateOnNewDocument(fixedClockSource())
    page.on('pageerror', (error) => console.log('PAGEERROR', error.message))
    try {
      const cdp = await page.createCDPSession()
      await cdp.send('Page.setDownloadBehavior', { behavior: 'deny' }).catch(() => {})
    } catch { /* old CDP */ }
    await page.setViewport({ width: 1280, height: 822, deviceScaleFactor: 1 })

    const wait = (ms) => sleep(ms)
    const waitFor = async (fn, timeout = 10000, label = 'condition', ...fnArgs) => {
      const handle = await page.waitForFunction(fn, { timeout, polling: 50 }, ...fnArgs).catch(() => null)
      if (handle === null) {
        const snippet = await page.evaluate(() => (document.body.innerText ?? '').slice(0, 600)).catch(() => '')
        console.error(`timed out waiting for ${label}; body: ${snippet}`)
        await page.screenshot({ path: '/tmp/dom-snapshot-failure.png' }).catch(() => {})
        throw new Error(`timed out waiting for ${label}`)
      }
      await handle.dispose()
    }

    async function dismissHostOnboarding() {
      await waitFor(() => {
        const cont = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === '继续')
        const rootReady = document.querySelector('.vx-foot-btn') !== null
        return cont !== undefined || rootReady
      }, 60000, 'dsh shell boot')
      let quietRounds = 0
      for (let round = 0; round < 14; round++) {
        await wait(350)
        const action = await page.evaluate(() => {
          const cont = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === '继续')
          if (cont !== undefined) { cont.click(); return 'continue' }
          const hostDialog = Array.from(document.querySelectorAll('[role="dialog"]')).find((dialog) => dialog.getAttribute('data-shortcut-modal') !== 'settings' && !(dialog.className ?? '').includes('vx-'))
          if (hostDialog !== undefined) return 'escape'
          return 'none'
        })
        if (action === 'none') {
          quietRounds++
          if (quietRounds >= 2) break
          continue
        }
        quietRounds = 0
        if (action === 'continue') { await wait(550); continue }
        await page.keyboard.press('Escape')
        await wait(500)
      }
      await waitFor(() => document.querySelector('.vx-foot-btn') !== null, 30000, 'plugin sidebar button')
      await wait(300)
    }

    async function snap(name) {
      const raw = await page.evaluate(pageSnapshot)
      snapshots[name] = normalizeTree(raw, replacements)
      names.push(name)
      console.log(`  snap ${name}`)
    }

    async function clickText(selector, text) {
      const clicked = await page.evaluate((sel, wanted) => {
        const nodes = Array.from(document.querySelectorAll(sel))
        const target = nodes.find((el) => (el.textContent ?? '').trim().includes(wanted))
        if (!target) return false
        target.click()
        return true
      }, selector, text)
      if (!clicked) throw new Error(`no ${selector} containing ${text}`)
    }

    async function clickSelector(selector) {
      const clicked = await page.evaluate((sel) => {
        const el = document.querySelector(sel)
        if (!(el instanceof HTMLElement)) return false
        el.click()
        return true
      }, selector)
      if (!clicked) throw new Error(`no element for ${selector}`)
    }

    async function openSettingsPage() {
      const already = await page.evaluate(() => document.querySelector('.vx-settings-nav') !== null)
      if (already) return
      await clickSelector('button[aria-label="账号菜单"], button[aria-label="Account menu"]')
      await waitFor(() => Array.from(document.querySelectorAll('[role="menuitem"]')).some((row) => /^(设置|Settings)/.test((row.textContent ?? '').trim())), 5000, 'settings menu item')
      await page.evaluate(() => {
        const row = Array.from(document.querySelectorAll('[role="menuitem"]')).find((item) => /^(设置|Settings)/.test((item.textContent ?? '').trim()))
        row?.click()
      })
      await waitFor(() => document.querySelector('[role="dialog"][data-shortcut-modal="settings"]') !== null, 5000, 'host settings dialog')
      await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"][data-shortcut-modal="settings"]')
        const cell = dialog === null ? undefined : Array.from(dialog.querySelectorAll('nav button')).find((button) => (button.textContent ?? '').trim().includes('个性化'))
        cell?.click()
      })
      await waitFor(() => document.querySelector('.vx-settings-nav') !== null, 5000, 'plugin settings page')
      await wait(450)
    }

    async function selectSettingsTab(label) {
      await page.evaluate((wanted) => {
        const button = Array.from(document.querySelectorAll('.vx-settings-nav-item')).find((item) => (item.textContent ?? '').trim() === wanted)
        button?.click()
      }, label)
      await waitFor((wanted) => Array.from(document.querySelectorAll('.vx-settings-nav-item.on')).some((item) => (item.textContent ?? '').trim() === wanted), label === '外观' ? 2000 : 3000, `tab ${label}`, label).catch(() => {})
      await wait(350)
    }

    async function reloadAndDismiss() {
      await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 })
      await dismissHostOnboarding()
      await wait(1100)
    }

    await page.goto(bootUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await wait(400)
    await dismissHostOnboarding()
    await waitFor(() => document.querySelector('.vx-toast') !== null, 8000, 'greeting toast')
    await wait(250)
    await snap('boot-toast')
    await page.evaluate(() => { document.querySelector('.vx-toast-close')?.click() })
    await wait(500)
    await snap('page-default')

    // A real session so header actions, turn tail and export/search have data.
    // The workspace row's New Session control is hover-revealed; trigger its
    // handler directly, then reload so the shell restores the blank inside its
    // Workspace with a live composer.
    await page.evaluate(() => {
      const button = Array.from(document.querySelectorAll('button'))
        .find((b) => (b.getAttribute('aria-label') ?? '').includes('中新建会话') || (b.getAttribute('aria-label') ?? '').includes('New session in'))
      button?.click()
    })
    await wait(1500)
    await reloadAndDismiss()
    await waitFor(() => document.querySelector('[contenteditable="true"][role="textbox"]') !== null, 10000, 'composer')
    await page.evaluate(() => { for (const button of Array.from(document.querySelectorAll('.vx-toast-close'))) button.click() })
    await wait(350)
    const composer = await page.$('[contenteditable="true"][role="textbox"]')
    await composer.click()
    await page.keyboard.type('请分析这个项目的测试结构')
    await wait(250)
    await page.keyboard.press('Enter')
    await waitFor(() => document.querySelector('.vx-header-btn[title="个性化"]') !== null, 15000, 'session header actions')
    await waitFor(() => {
      const text = document.body.innerText ?? ''
      return text.includes('MISSING_CREDENTIAL') || text.includes('处理失败')
    }, 15000, 'failed turn row')
    await wait(600)
    await waitFor(() => {
      const pill = document.querySelector('.vx-balance-text')
      return pill !== null && (pill.textContent ?? '').trim() !== ''
    }, 8000, 'balance pill')
    await wait(600)
    await snap('session-page')

    // Sidebar folders popover and the ask dialog it can open.
    await clickSelector('.vx-foot-btn')
    await waitFor(() => document.querySelector('.vx-folders-pop') !== null, 3000, 'folders popover')
    await wait(350)
    await snap('overlay-folders-popover')
    await clickSelector('.vx-folders-pop button[aria-label="新建文件夹"]')
    await waitFor(() => document.querySelector('.vx-dialog') !== null, 3000, 'ask dialog')
    await wait(300)
    await snap('modal-ask')
    await page.keyboard.press('Escape')
    await wait(350)
    await page.keyboard.press('Escape')
    await wait(400)

    await clickSelector('.vx-header-btn[title="个性化"]')
    await waitFor(() => document.querySelector('.vx-popover') !== null, 3000, 'quick appearance popover')
    await wait(350)
    await snap('overlay-quick-appearance')
    await page.keyboard.press('Escape')
    await wait(400)

    await clickSelector('.vx-header-btn[title="快速调用提示词"]')
    await waitFor(() => document.querySelector('.vx-prompt-pop') !== null, 3000, 'prompt popover')
    await wait(350)
    await snap('overlay-prompt-popover')
    await clickText('.vx-prompt-row', '代码审查')
    await waitFor(() => document.querySelector('.vx-dialog') !== null && (document.querySelector('.vx-dialog')?.textContent ?? '').includes('填写变量'), 3000, 'template dialog')
    await wait(300)
    await snap('modal-template')
    await page.keyboard.press('Escape')
    await wait(450)

    await clickSelector('.vx-balance-text')
    await waitFor(() => document.querySelector('.vx-balance-pop') !== null, 3000, 'balance popover')
    await wait(1200)
    await snap('overlay-balance-popover')
    await page.keyboard.press('Escape')
    await wait(450)

    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true, composed: true }))
    })
    await waitFor(() => document.querySelector('.vx-command-dialog') !== null, 3000, 'command palette')
    await wait(400)
    await snap('overlay-command-palette')
    await page.keyboard.press('Escape')
    await wait(450)

    await openSettingsPage()
    await selectSettingsTab('外观')
    await snap('settings-appearance')
    await selectSettingsTab('项目文件夹')
    await snap('settings-folders')
    await clickText('button', '新建文件夹')
    await waitFor(() => document.querySelector('.vx-dialog') !== null, 3000, 'folder ask dialog')
    await wait(300)
    await snap('modal-ask-settings')
    await page.keyboard.press('Escape')
    await wait(400)
    await selectSettingsTab('提示词')
    await snap('settings-prompts')
    await selectSettingsTab('搜索')
    await snap('settings-search-idle')
    await page.evaluate(() => {
      const input = document.querySelector('#vx-settings-page input[placeholder="搜索当前会话…"]')
      if (input instanceof HTMLInputElement) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
        setter?.call(input, '测试')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
    })
    await waitFor(() => document.querySelectorAll('#vx-search-results .vx-list-item').length > 0, 5000, 'search results')
    await wait(400)
    await snap('settings-search-results')
    await selectSettingsTab('导出')
    await snap('settings-export-idle')
    await clickText('button', '开始导出')
    await waitFor(() => document.querySelector('.vx-export-result') !== null, 5000, 'export result')
    await wait(400)
    await snap('settings-export-done')
    await page.evaluate(() => { for (const button of Array.from(document.querySelectorAll('.vx-toast-close'))) button.click() })
    await wait(500)
    await selectSettingsTab('扩展')
    await snap('settings-extensions')
    await clickText('button', '批量归档会话')
    await waitFor(() => document.querySelector('.vx-dialog') !== null && (document.querySelector('.vx-dialog')?.textContent ?? '').includes('批量归档'), 3000, 'batch dialog')
    await wait(350)
    await snap('modal-batch')
    await page.evaluate(() => {
      const box = document.querySelector('.vx-dialog input[type="checkbox"]')
      if (box instanceof HTMLInputElement) box.click()
    })
    await wait(200)
    await clickText('.vx-dialog button', '归档选中')
    await waitFor(() => Array.from(document.querySelectorAll('.vx-dialog')).some((d) => (d.textContent ?? '').includes('确认操作')), 3000, 'confirm dialog')
    await wait(350)
    await snap('modal-confirm')
    await page.evaluate(() => {
      const dialogs = Array.from(document.querySelectorAll('.vx-dialog'))
      const confirm = dialogs.find((dialog) => (dialog.textContent ?? '').includes('确认操作'))
      const button = confirm === undefined ? undefined : Array.from(confirm.querySelectorAll('button')).find((item) => (item.textContent ?? '').trim() === '取消')
      button?.click()
    })
    await wait(350)
    await page.keyboard.press('Escape')
    await wait(450)
    await selectSettingsTab('用量与额度')
    await snap('settings-usage')
    await selectSettingsTab('数据与关于')
    await snap('settings-data')

    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true, composed: true }))
    })
    await waitFor(() => document.querySelector('.vx-command-dialog') !== null, 3000, 'command palette in settings')
    await wait(400)
    await snap('overlay-command-in-settings')
    await page.keyboard.press('Escape')
    await wait(400)
    await page.keyboard.press('Escape')
    await wait(500)

    for (const mode of [
      { name: 'off', cfg: { glass: false } },
      { name: 'frost', cfg: { glass: true, glassMode: 'frost' } },
      { name: 'liquid', cfg: { glass: true, glassMode: 'liquid' } },
    ]) {
      await postState(origin, { cfg: mode.cfg })
      await reloadAndDismiss()
      await wait(700)
      await snap(`glass-${mode.name}-default`)
      await openSettingsPage()
      await selectSettingsTab('外观')
      await wait(600)
      await snap(`glass-${mode.name}-settings-appearance`)
      await page.keyboard.press('Escape')
      await wait(500)
      await page.keyboard.press('Escape')
      await wait(400)
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (server && server.exitCode === null) {
      const exited = new Promise((resolveExit) => server.once('exit', resolveExit))
      server.kill('SIGTERM')
      await Promise.race([exited, sleep(5000)])
      if (server.exitCode === null) server.kill('SIGKILL')
    }
    if (!keep) await removeWorkspace(workspace)
    else console.log(`kept workspace: ${workspace}`)
  }

  if (writeBaseline) {
    mkdirSync(dirname(fixturePath), { recursive: true })
    writeFileSync(fixturePath, JSON.stringify({ dshVersion, snapshots }, null, 2) + '\n')
    console.log(`wrote ${names.length} snapshots to ${fixturePath}`)
    return
  }

  if (!existsSync(fixturePath)) {
    console.error(`baseline fixture missing: ${fixturePath} (run with --write-baseline)`)
    process.exit(1)
  }
  const baseline = JSON.parse(readFileSync(fixturePath, 'utf8'))
  if (baseline.dshVersion !== dshVersion) {
    console.error(`baseline was captured on dsh ${baseline.dshVersion}, this run used ${dshVersion}`)
    process.exit(1)
  }
  const expected = baseline.snapshots ?? {}
  let totalDiffs = 0
  for (const name of Object.keys(expected)) {
    if (!(name in snapshots)) {
      console.error(`  missing snapshot: ${name}`)
      totalDiffs++
      continue
    }
    const diffs = diffTrees(expected[name], snapshots[name])
    if (diffs.length > 0) {
      totalDiffs += diffs.length
      console.error(`  DIFF ${name} (${diffs.length})`)
      for (const diff of diffs.slice(0, 5)) {
        console.error(`    ${diff.path}: expected ${JSON.stringify(diff.expected)?.slice(0, 180)} actual ${JSON.stringify(diff.actual)?.slice(0, 180)}`)
      }
    }
  }
  for (const name of Object.keys(snapshots)) {
    if (!(name in expected)) {
      console.error(`  extra snapshot: ${name}`)
      totalDiffs++
    }
  }
  if (totalDiffs > 0) {
    console.error(`DOM baseline FAILED: ${Object.keys(expected).length} snapshots compared, ${totalDiffs} difference(s)`)
    process.exit(1)
  }
  console.log(`DOM baseline OK: ${Object.keys(expected).length} snapshots compared, 0 differences`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exit(1)
})
