import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire('/tmp/lg-verify/feat/package.json')
const puppeteer = require('puppeteer-core')
export const DSH_BIN = '/tmp/lg-verify/tools/node_modules/@deepseek-ai/dsh/lib/bin.js'
export const HOST_CWD = '/tmp/lg-verify/tools'
export const BROWSER = '/opt/google/chrome/chrome'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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

function run(command, commandArgs, options = {}) {
  return execFileSync(command, commandArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options })
}

function dayKey(offsetDays = 0) {
  const time = Date.now() + offsetDays * 86400000
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(time))
}

export function seedFixtures(home, wsDir) {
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
    in: 120000 * scale, out: 30000 * scale, cacheIn: 20000 * scale, cacheW: 0, reason: 0, calls: 4 * scale,
    peakIn: 60000 * scale, peakCacheIn: 10000 * scale, peakCacheW: 0, peakOut: 15000 * scale, peakSplitKnown: true,
  })
  writeFileSync(join(home, 'custom-plugin-state.json'), JSON.stringify({
    cfg: {
      bg: '天青灰', bgFx: 'none', bgFxPreset: 'sharks', bgAsciiPreset: 'sharks', bgShaderPreset: 'mesh',
      bgStrength: 'standard', bgDensity: -1, bgSpeed: -1, bgFps: -1, bgFontPx: -1, bgOpacity: -1, bgIntensity: -1,
      bgFocus: true, bgLagoonInk: false, weather: 'none', glass: true, glassMode: 'frost', globalGlass: true,
      antiScroll: false, formula: true, mermaid: true, monthlyBudgetCny: 100, budgetWarningPercent: 80,
    },
    folders: [
      { id: 'f1', name: '核心项目', children: [{ id: 'f2', name: '子任务', children: [], sessionIds: [], workspaceIds: [], prompts: [] }], sessionIds: [], workspaceIds: ['w1'], prompts: [] },
    ],
    prompts: [
      { id: 'p1', name: '代码审查', text: '请审查这段代码 {{language}}', tags: ['review'], favorite: true, useCount: 3, lastUsedAt: 1766100000000 },
      { id: 'p2', name: '总结要点', text: '总结以下内容', tags: ['summary'], favorite: false, useCount: 0 },
    ],
    stars: {}, apiKey: '',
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

export async function postState(origin, edit) {
  const response = await fetch(`${origin}/api/custom-plugin/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify(edit),
  })
  const body = await response.json()
  if (body.ok !== true) throw new Error(`state POST failed: ${JSON.stringify(body)}`)
  return body
}

export async function startHost({ tarball, keep = false, glassMode = 'frost', glass = true, viewport = { width: 1280, height: 822 } } = {}) {
  const workspace = mkdtempSync(join(tmpdir(), 'lg-live-'))
  const home = join(workspace, 'home')
  const wsDir = join(workspace, 'ws')
  mkdirSync(home, { recursive: true })
  seedFixtures(home, wsDir)
  // Override glass config in seeded doc before boot
  const statePath = join(home, 'custom-plugin-state.json')
  const doc = JSON.parse(readFileSync(statePath, 'utf8'))
  doc.cfg.glass = glass
  doc.cfg.glassMode = glassMode
  if (glassMode === 'liquid') delete doc.cfg.globalGlass
  writeFileSync(statePath, JSON.stringify(doc, null, 2))
  run(process.execPath, [DSH_BIN, 'plugin', '--profile', 'web', 'add', tarball], {
    cwd: HOST_CWD, env: { ...process.env, DSH_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const server = spawn(process.execPath, [DSH_BIN, '--profile', 'web', '--no-open', '--port', String(port)], {
    cwd: HOST_CWD, env: { ...process.env, DSH_HOME: home, BROWSER: 'none' }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const logs = []
  server.stdout?.on('data', (c) => logs.push(c.toString()))
  server.stderr?.on('data', (c) => logs.push(c.toString()))
  const { url: bootUrl } = await waitBootUrl(server, 90_000)
  const browser = await puppeteer.launch({
    executablePath: BROWSER,
    headless: true,
    userDataDir: join(workspace, 'chrome'),
    args: ['--disable-dev-shm-usage', '--hide-scrollbars'],
    defaultViewport: { ...viewport, deviceScaleFactor: 1 },
  })
  const page = await browser.newPage()
  await page.setViewport({ ...viewport, deviceScaleFactor: 1 })
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(String(e)))

  const waitFor = async (fn, timeout = 10000, label = 'condition', ...fnArgs) => {
    const handle = await page.waitForFunction(fn, { timeout, polling: 50 }, ...fnArgs).catch(() => null)
    if (handle === null) {
      const snippet = await page.evaluate(() => (document.body.innerText ?? '').slice(0, 500)).catch(() => '')
      throw new Error(`timed out waiting for ${label}; body: ${snippet}`)
    }
    await handle.dispose()
  }
  const dismissHostOnboarding = async () => {
    await waitFor(() => {
      const cont = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === '继续')
      const rootReady = document.querySelector('.vx-foot-btn') !== null
      return cont !== undefined || rootReady
    }, 60000, 'dsh shell boot')
    let quietRounds = 0
    for (let round = 0; round < 14; round++) {
      await sleep(350)
      const action = await page.evaluate(() => {
        const cont = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === '继续')
        if (cont !== undefined) { cont.click(); return 'continue' }
        const hostDialog = Array.from(document.querySelectorAll('[role="dialog"]')).find((d) => d.getAttribute('data-shortcut-modal') !== 'settings' && !(d.className ?? '').includes('vx-'))
        if (hostDialog !== undefined) return 'escape'
        return 'none'
      })
      if (action === 'none') { quietRounds++; if (quietRounds >= 2) break; continue }
      quietRounds = 0
      if (action === 'continue') { await sleep(550); continue }
      await page.keyboard.press('Escape')
      await sleep(500)
    }
    await waitFor(() => document.querySelector('.vx-foot-btn') !== null, 30000, 'plugin sidebar button')
    await sleep(300)
  }
  const reloadAndDismiss = async () => {
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 })
    await dismissHostOnboarding()
    await sleep(1100)
  }
  const openSettingsPage = async () => {
    const already = await page.evaluate(() => document.querySelector('.vx-settings-nav') !== null)
    if (already) return
    await page.evaluate(() => { document.querySelector('button[aria-label="账号菜单"], button[aria-label="Account menu"]')?.click() })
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
    await sleep(450)
  }
  const selectSettingsTab = async (label) => {
    await page.evaluate((wanted) => {
      const button = Array.from(document.querySelectorAll('.vx-settings-nav-item')).find((item) => (item.textContent ?? '').trim() === wanted)
      button?.click()
    }, label)
    await waitFor((wanted) => Array.from(document.querySelectorAll('.vx-settings-nav-item.on')).some((item) => (item.textContent ?? '').trim() === wanted), label === '外观' ? 2000 : 3000, `tab ${label}`, label).catch(() => {})
    await sleep(350)
  }

  await page.goto(bootUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await sleep(400)
  await dismissHostOnboarding()
  await sleep(800)
  // dismiss greeting toast if present
  await page.evaluate(() => { for (const b of Array.from(document.querySelectorAll('.vx-toast-close'))) b.click() })
  await sleep(400)

  const openSessionPage = async () => {
    await page.evaluate(() => {
      const button = Array.from(document.querySelectorAll('button'))
        .find((b) => (b.getAttribute('aria-label') ?? '').includes('中新建会话') || (b.getAttribute('aria-label') ?? '').includes('New session in'))
      button?.click()
    })
    await sleep(1500)
    await reloadAndDismiss()
    await waitFor(() => document.querySelector('[contenteditable="true"][role="textbox"]') !== null, 10000, 'composer')
    await page.evaluate(() => { for (const button of Array.from(document.querySelectorAll('.vx-toast-close'))) button.click() })
    await sleep(350)
    const composer = await page.$('[contenteditable="true"][role="textbox"]')
    await composer.click()
    await page.keyboard.type('请分析这个项目的测试结构')
    await sleep(250)
    await page.keyboard.press('Enter')
    await waitFor(() => document.querySelector('.vx-header-btn[title="个性化"]') !== null, 15000, 'session header actions')
    await waitFor(() => {
      const text = document.body.innerText ?? ''
      return text.includes('MISSING_CREDENTIAL') || text.includes('处理失败')
    }, 15000, 'failed turn row')
    await sleep(700)
    await waitFor(() => {
      const pill = document.querySelector('.vx-balance-text')
      return pill !== null && (pill.textContent ?? '').trim() !== ''
    }, 8000, 'balance pill')
    await sleep(600)
    await page.evaluate(() => { for (const b of Array.from(document.querySelectorAll('.vx-toast-close'))) b.click() })
    await sleep(300)
  }

  const stop = async () => {
    await browser.close().catch(() => {})
    if (server.exitCode === null) {
      const exited = new Promise((r) => server.once('exit', r))
      server.kill('SIGTERM')
      await Promise.race([exited, sleep(5000)])
      if (server.exitCode === null) server.kill('SIGKILL')
    }
    if (!keep) rmSync(workspace, { recursive: true, force: true })
    else console.log('kept', workspace)
  }

  return { page, browser, origin, workspace, home, stop, waitFor, dismissHostOnboarding, reloadAndDismiss, openSettingsPage, selectSettingsTab, openSessionPage, pageErrors, logs, bootUrl }
}
