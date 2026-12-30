#!/usr/bin/env node
/**
 * Visual A/B for the glass materials.
 *
 * Builds a host-shaped page (frame, sidebar, cards, a floating panel, a menu
 * and one of our popovers) over a striped backdrop, mounts the real stylesheet
 * plus the real glass engine, and captures the same page with glass off, frost
 * and liquid. It then reports how much the pixels actually moved, per region,
 * because "turning glass on changes nothing" is a pixel claim and cannot be
 * settled by reading CSS.
 *
 * Usage: `node scripts/glass-visual.mjs [outDir]` (default `<os tmpdir>/glass-visual`).
 * Requires msedge.exe / chrome.exe (or SMOKE_BROWSER).
 * @module dsh-custom-plugin/scripts/glass-visual
 */

import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { delimiter } from 'node:path'
import ts from 'typescript'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const outDir = resolve(process.argv[2] ?? join(tmpdir(), 'glass-visual'))
mkdirSync(outDir, { recursive: true })

/** Modules the page imports, in dependency order. */
const MODULES = [
  'client/shared/color',
  'client/palette',
  'client/glass/glass-tokens',
  'client/glass/liquid-filter',
  'client/glass/host-surfaces',
  'client/glass/glass-policy',
  'client/glass/glass-engine',
  'client/glass/ambient',
  'client/styles',
]

function transpile(name) {
  const source = readFileSync(join(root, 'src', `${name}.ts`), 'utf8')
  const out = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText
  return out.replace(/from ['"](\.\.?\/[^'"]+)\.ts['"]/g, "from '$1.js'")
}

const PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>glass visual</title>
<style>
  body {
    margin: 0; height: 100vh; overflow: hidden; font: 13px/20px 'Segoe UI', sans-serif; color: #1b1b1c;
    /* The host's own fills, exactly as the theme runtime would inline them. */
    --dsw-alias-bg-base: #ffffff;
    --dsw-alias-bg-layer-1: #ffffff;
    --dsw-alias-bg-layer-2: #ffffff;
    --dsw-alias-bg-layer-3: #ffffff;
    --dsw-alias-bg-overlay: rgb(233,236,242);
    --dsw-specific-sidebar-fill: rgb(249,250,251);
    --dsw-specific-input-major: #ffffff;
    --dsw-alias-card-fill: rgb(250,250,250);
    --dsw-alias-settings-card-fill: #ffffff;
    --dsw-alias-toast-bg: rgb(53,54,56);
    --dsw-alias-tooltip-bg: rgb(44,44,46);
    --dsw-menu-surface-fill: rgba(252,253,254,.7);
    --dsw-mask-blur: none;
    background: #f8f9fb;
  }
  .frame { position: fixed; inset: 0; display: grid; grid-template-columns: 260px 1fr; background: var(--dsw-alias-bg-base); }
  .sidebar { background: var(--dsw-specific-sidebar-fill); border-right: 1px solid rgba(0,0,0,.08); padding: 18px; }
  .center { background: var(--dsw-alias-bg-base); padding: 24px; position: relative; overflow: hidden; }
  .card { background: var(--dsw-alias-bg-layer-1); border-radius: 16px; padding: 16px; margin: 0 0 12px; max-width: 520px; }
  .stripes {
    position: absolute; left: 300px; top: 100px; width: 460px; height: 320px; border-radius: 12px;
    background: repeating-linear-gradient(115deg, #2563eb 0 14px, #f97316 14px 28px, #10b981 28px 42px, #ffffff 42px 56px);
  }
  .panel { position: fixed; right: 48px; top: 64px; width: 480px; height: 360px; padding: 22px; border-radius: 18px; background: var(--dsw-alias-bg-layer-2); z-index: 1000; }
  .menu { position: fixed; left: 760px; top: 470px; width: 220px; height: 170px; border-radius: 12px; background: var(--dsw-menu-surface-fill); padding: 12px; }
  [data-shell-overlay] { position: absolute; inset: 0; z-index: 20; pointer-events: none; }
  .vx-root { position: fixed; inset: 0; pointer-events: none; }
  .pop { position: fixed; left: 340px; top: 130px; width: 380px; height: 260px; border-radius: 16px; padding: 14px; }
  .pop p { margin: 0 0 8px; }
</style></head>
<body>
  <div class="frame">
    <div class="sidebar" id="sidebar">
      <strong>侧边栏</strong>
      <p>项目文件夹、会话列表与工作区切换。</p>
      <p>这段文字用来确认高级材质开启后侧边栏仍然可读。</p>
    </div>
    <div class="center">
      <div class="stripes" id="stripes"></div>
      <div class="card" id="card"><strong>会话卡片</strong><p>正文内容面，卡片本身不应叠加第二层高级材质。</p></div>
      <div class="card"><strong>第二张卡片</strong><p>高级材质开启后卡片应当透出底层的氛围色。</p></div>
    </div>
    <div data-shell-overlay>
      <div class="vx-root">
        <div class="pop vx-popover" id="pop" role="dialog" aria-modal="false" aria-label="个性化">
          <p><strong>个性化中心</strong></p>
          <p>液态高级材质应当在边缘折射背后的条纹，中心保持干净。</p>
          <p>雾面高级材质应当把条纹模糊成一片哑光。</p>
        </div>
      </div>
    </div>
  </div>
  <div class="panel" id="panel" role="dialog" aria-label="设置">
    <strong>宿主设置面板</strong><p>官方设置界面的浮层。</p>
    <div class="vx-settings-page" id="sheet">
      <div class="vx-card"><strong>个性化</strong><p>设置页材质与浮层同源。</p></div>
    </div>
  </div>
  <div class="menu" id="menu" role="menu"><strong>菜单</strong><p>宿主下拉菜单材质。</p></div>
<script type="module">
import { STATIC_CSS } from '/mod/client/styles.js'
import { glassTokenSet, glassFillColors } from '/mod/client/glass/glass-tokens.js'
import { syncGlassDocument, disposeGlassDocument } from '/mod/client/glass/glass-engine.js'
import { mountAmbient, unmountAmbient } from '/mod/client/glass/ambient.js'

const style = document.createElement('style')
style.textContent = STATIC_CSS
document.head.appendChild(style)
let extra = null
window.__setExtraCss = (css) => {
  if (extra === null) { extra = document.createElement('style'); document.head.appendChild(extra) }
  extra.textContent = css
}

const HOST_TOKENS = [
  '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-layer-3',
  '--dsw-alias-bg-overlay', '--dsw-specific-sidebar-fill', '--dsw-specific-input-major', '--dsw-alias-card-fill',
  '--dsw-alias-settings-card-fill', '--dsw-alias-toast-bg', '--dsw-alias-tooltip-bg', '--dsw-menu-surface-fill',
  '--dsw-mask-blur',
]
const HOST_VALUES = new Map(HOST_TOKENS.map((name) => [name, getComputedStyle(document.body).getPropertyValue(name)]))
/** The host's dark fills, from dsh 0.2.2-rc.5 design-platform.css. */
const HOST_DARK = {
  '--dsw-alias-bg-base': 'rgb(21,21,23)',
  '--dsw-alias-bg-layer-1': 'rgb(35,35,36)',
  '--dsw-alias-bg-layer-2': 'rgb(44,44,46)',
  '--dsw-alias-bg-layer-3': 'rgb(53,54,56)',
  '--dsw-alias-bg-overlay': 'rgb(97,102,107)',
  '--dsw-specific-sidebar-fill': 'rgb(27,27,28)',
  '--dsw-specific-input-major': 'rgb(44,44,46)',
  '--dsw-alias-card-fill': 'rgb(33,33,35)',
  '--dsw-alias-settings-card-fill': 'rgb(44,44,46)',
  '--dsw-alias-toast-bg': 'rgb(67,69,74)',
  '--dsw-alias-tooltip-bg': 'rgb(67,69,74)',
  '--dsw-menu-surface-fill': 'rgba(48,49,54,.64)',
  '--dsw-mask-blur': 'none',
}

window.__apply = (mode, hostSurfaces = true, options = {}) => {
  const root = document.documentElement
  const dark = options.dark === true
  for (const cls of ['vx-glass-on', 'vx-glass-off', 'vx-liquid', 'vx-dark']) root.classList.remove(cls)
  disposeGlassDocument(document)
  unmountAmbient(document)
  for (const [name, value] of HOST_VALUES) document.body.style.setProperty(name, value)
  for (const [name, value] of Object.entries(HOST_DARK)) {
    if (dark) document.body.style.setProperty(name, value)
  }
  document.body.style.background = dark ? '#151517' : '#f8f9fb'
  document.body.style.color = dark ? '#e8e9ea' : '#1b1b1c'
  if (options.sheet === 'on') {
    const sheet = document.getElementById('sheet')
    if (sheet !== null) sheet.className = 'vx-settings-page vx-glass-on' + (mode === 'liquid' ? ' vx-liquid' : '')
  }
  if (dark) root.classList.add('vx-dark')
  if (mode === 'off') { root.classList.add('vx-glass-off'); return 'off' }
  const material = mode === 'liquid' ? 'liquid' : 'frost'
  const set = glassTokenSet({ mode: material, family: null, backdrop: false, hostSurfaces })
  for (const [name, value] of Object.entries(set)) document.body.style.setProperty(name, dark ? value.dark : value.light)
  root.classList.add('vx-glass-on')
  if (options.classMode === 'force' || (options.classMode !== 'skip' && material === 'liquid')) root.classList.add('vx-liquid')
  if (options.noAmbient !== true) mountAmbient(document, dark ? '#151517' : '#f8f9fb', dark)
  if (options.noEngine !== true) {
    syncGlassDocument(document, { liquid: material === 'liquid', fills: glassFillColors(set, dark), dark, hostSurfaces })
  }
  return material
}

window.__patch = (what) => {
  if (what === 'nocanvas') HTMLCanvasElement.prototype.getContext = () => null
}

window.__regions = () => {
  const out = {}
  for (const id of ['pop', 'panel', 'menu', 'sidebar', 'card', 'stripes', 'sheet']) {
    const el = document.getElementById(id)
    const r = el.getBoundingClientRect()
    out[id] = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
  }
  out.viewport = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }
  // The popover's outer band and its centre, for the "only the edge lenses"
  // check.
  const pop = out.pop
  out.popEdge = { x: pop.x, y: pop.y, w: pop.w, h: 14 }
  out.popCentre = { x: pop.x + 60, y: pop.y + 60, w: pop.w - 120, h: pop.h - 120 }
  return out
}
window.__ready = true
</script>
</body></html>`

const server = createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0]
  if (url === '/' || url === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(PAGE)
    return
  }
  const match = /^\/mod\/(.+)\.js$/.exec(url)
  if (match !== null && MODULES.includes(match[1])) {
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
    res.end(transpile(match[1]))
    return
  }
  res.writeHead(404)
  res.end('not found')
})
server.listen(0, '127.0.0.1')
await new Promise((done) => server.once('listening', done))
const port = server.address().port

function findBrowser() {
  const configured = [
    process.env.SMOKE_BROWSER,
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'),
    process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  ].filter((item) => typeof item === 'string' && item !== '')
  const byPath = configured.find((item) => existsSync(item))
  if (byPath !== undefined) return byPath
  const names = process.platform === 'win32' ? ['msedge.exe', 'chrome.exe'] : ['google-chrome', 'chromium']
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    for (const name of names) {
      const candidate = join(dir, name)
      if (existsSync(candidate)) return candidate
    }
  }
  return null
}

const browserPath = findBrowser()
if (browserPath === null) {
  console.error('no msedge.exe/chrome.exe found — set SMOKE_BROWSER')
  server.close()
  process.exit(1)
}

const { default: puppeteer } = await import('puppeteer-core')
const extraArgs = (process.env.GLASS_ARGS ?? '').split(' ').filter((a) => a !== '')
const browser = await puppeteer.launch({
  executablePath: browserPath,
  headless: true,
  args: ['--no-first-run', ...extraArgs],
  protocolTimeout: 120000,
})
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 822, deviceScaleFactor: 1 })
const pageErrors = []
page.on('pageerror', (error) => pageErrors.push(String(error)))
page.on('console', (message) => { if (process.env.GLASS_DEBUG === '1') console.error('[page]', message.text()) })
const started = Date.now()
const stamp = (label) => console.error(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${label}`)
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' })
await page.waitForFunction('window.__ready === true', { timeout: 15000 })
// A background tab reports itself hidden, which both disables the glass engine
// and pushes Chromium onto a pathological raster path. Keep this page in front.
await page.bringToFront()
stamp('page ready')

/** Decode a PNG in a scratch page and return per-region luma statistics. */
let decoder = null
async function measure(png, regions) {
  if (decoder === null) decoder = await browser.newPage()
  const b64 = png.toString('base64')
  return decoder.evaluate(async (data, rects) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const out = {}
    for (const [name, r] of Object.entries(rects)) {
      const d = ctx.getImageData(r.x, r.y, Math.max(1, r.w), Math.max(1, r.h)).data
      const luma = new Float32Array(d.length / 4)
      let sum = 0
      for (let i = 0, k = 0; i < d.length; i += 4, k++) {
        const v = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
        luma[k] = v
        sum += v
      }
      out[name] = { luma: Array.from(luma), mean: sum / luma.length }
    }
    return out
  }, b64, regions)
}

const modes = (process.env.GLASS_MODES ?? 'off,frost,liquid').split(',').filter((m) => m !== '')
const shots = {}
const stats = {}
const regions = await page.evaluate('window.__regions()')
if (process.env.GLASS_EXTRA_CSS !== undefined) {
  await page.evaluate((css) => window.__setExtraCss(css), process.env.GLASS_EXTRA_CSS)
}
if (process.env.GLASS_PATCH !== undefined) {
  await page.evaluate((what) => window.__patch(what), process.env.GLASS_PATCH)
}
const applyOptions = {
  noAmbient: process.env.GLASS_NO_AMBIENT === '1',
  noEngine: process.env.GLASS_NO_ENGINE === '1',
  classMode: process.env.GLASS_CLASS ?? 'auto',
  dark: process.env.GLASS_DARK === '1',
  sheet: 'on',
}
for (const mode of modes) {
  stamp(`apply ${mode}`)
  await page.bringToFront()
  if (mode !== 'raw') {
    await page.evaluate((m, host, options) => window.__apply(m, host, options), mode, process.env.GLASS_HOST !== '0', applyOptions)
  }
  if (process.env.GLASS_PROBE === '1') {
    const snapshot = await page.evaluate(() => {
      const pop = document.querySelector('.pop')
      const rootStyle = getComputedStyle(document.documentElement)
      const popStyle = pop === null ? null : getComputedStyle(pop)
      return {
        html: document.documentElement.className,
        matFill: rootStyle.getPropertyValue('--vx-mat-fill').slice(0, 70),
        matFilter: rootStyle.getPropertyValue('--vx-mat-filter'),
        rim: JSON.stringify(rootStyle.getPropertyValue('--vx-rim')),
        noise: rootStyle.getPropertyValue('--vx-noise-display'),
        popFilter: popStyle === null ? null : popStyle.backdropFilter,
        popBg: popStyle === null ? null : popStyle.backgroundImage.slice(0, 70),
        afterContent: popStyle === null ? null : getComputedStyle(pop, '::after').content,
        beforeDisplay: popStyle === null ? null : getComputedStyle(pop, '::before').display,
      }
    })
    stamp(`snapshot ${JSON.stringify(snapshot)}`)
  }
  const installed = await page.evaluate(() => {
    const liquid = Array.from(document.querySelectorAll('[data-vx-glass-mode="liquid"]'))
    const ambient = document.getElementById('vx-ambient')
    const ambientStyle = ambient === null ? null : getComputedStyle(ambient)
    return {
      hidden: document.hidden,
      visibility: document.visibilityState,
      ambient: ambient === null ? null : {
        rect: (() => { const r = ambient.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}` })(),
        z: ambientStyle?.zIndex,
        bg: ambientStyle?.backgroundImage.slice(0, 90),
        inline: ambient.style.background.slice(0, 60),
      },
      filters: document.querySelectorAll('#vx-glass-defs filter').length,
      liquid: liquid.map((el) => ({
        tag: el.tagName.toLowerCase(),
        cls: el.className.toString().slice(0, 40),
        kind: el.getAttribute('data-vx-glass'),
        filter: el.style.getPropertyValue('backdrop-filter').slice(0, 60),
        rect: (() => { const r = el.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}` })(),
      })),
      tagged: Array.from(document.querySelectorAll('[data-vx-glass]')).map((el) => el.getAttribute('data-vx-glass')),
    }
  })
  stamp(`installed ${JSON.stringify(installed)}`)
  await new Promise((done) => setTimeout(done, 700))
  stamp(`screenshot ${mode}`)
  // A background tab reports itself hidden, which both disables the glass
  // engine and pushes Chromium onto a pathological raster path. Keep the page
  // in front for the whole measurement.
  await page.bringToFront()
  if (process.env.GLASS_PAUSE === '1') {
    // Locate a main-thread hang: pause the debugger and print the stack.
    const client = await page.createCDPSession()
    await client.send('Debugger.enable')
    const paused = new Promise((done) => client.once('Debugger.paused', done))
    await client.send('Debugger.pause')
    const event = await Promise.race([paused, new Promise((done) => setTimeout(() => done(null), 20000))])
    if (event === null) console.error('no pause event — the hang is not in JS')
    else {
      console.error('PAUSED at:\n  ' + event.callFrames.slice(0, 8).map((f) => `${f.functionName || '(anon)'} ${f.url}:${f.location.lineNumber}:${f.location.columnNumber}`).join('\n  '))
    }
    await client.send('Debugger.resume').catch(() => {})
    await browser.close()
    server.close()
    process.exit(0)
  }
  if (process.env.GLASS_PROBE === '1') {
    const frames = await page.evaluate(async () => {
      const out = []
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now()
        await new Promise((done) => requestAnimationFrame(done))
        out.push(Math.round(performance.now() - t0))
      }
      const filters = document.querySelectorAll('#vx-glass-defs filter').length
      const tagged = document.querySelectorAll('[data-vx-glass]').length
      const pop = document.querySelector('.pop')
      const rootStyle = getComputedStyle(document.documentElement)
      return {
        frames: out,
        filters,
        tagged,
        matFill: rootStyle.getPropertyValue('--vx-mat-fill').slice(0, 60),
        matFilter: rootStyle.getPropertyValue('--vx-mat-filter'),
        rim: JSON.stringify(rootStyle.getPropertyValue('--vx-rim')),
        noise: rootStyle.getPropertyValue('--vx-noise-display'),
        popFilter: pop === null ? null : getComputedStyle(pop).backdropFilter,
        popClasses: pop === null ? null : pop.className,
        htmlClasses: document.documentElement.className,
      }
    })
    stamp(`probe ${JSON.stringify(frames)}`)
  }
  const png = await page.screenshot({ type: 'png' })
  writeFileSync(join(outDir, `glass-${mode}.png`), png)
  shots[mode] = png
  stamp(`measure ${mode}`)
  stats[mode] = await measure(png, regions)
}

/** Mean absolute luma difference between two captures, per region. */
function diff(a, b) {
  const out = {}
  for (const name of Object.keys(regions)) {
    const x = stats[a][name].luma
    const y = stats[b][name].luma
    let sum = 0
    for (let i = 0; i < x.length; i++) sum += Math.abs(x[i] - y[i])
    out[name] = Number((sum / x.length).toFixed(2))
  }
  return out
}

/** Local contrast (mean |luma - neighbour|) — how much texture survives. */
function contrast(mode, name) {
  const { luma } = stats[mode][name]
  const w = Math.max(1, regions[name].w)
  let sum = 0
  let count = 0
  for (let i = 1; i < luma.length; i++) {
    if (i % w === 0) continue
    sum += Math.abs(luma[i] - luma[i - 1])
    count++
  }
  return Number((sum / Math.max(1, count)).toFixed(2))
}

const has = (mode) => modes.includes(mode)
const report = {
  browser: browserPath,
  outDir,
  dark: applyOptions.dark,
  modes,
  regions,
  meanLuma: Object.fromEntries(modes.map((m) => [m, Object.fromEntries(Object.keys(regions).map((n) => [n, Number(stats[m][n].mean.toFixed(1))]))])),
  offVsFrost: has('off') && has('frost') ? diff('off', 'frost') : null,
  offVsLiquid: has('off') && has('liquid') ? diff('off', 'liquid') : null,
  frostVsLiquid: has('frost') && has('liquid') ? diff('frost', 'liquid') : null,
  contrast: Object.fromEntries(modes.map((m) => [m, Object.fromEntries(['pop', 'popEdge', 'popCentre', 'sidebar', 'panel', 'menu'].map((n) => [n, contrast(m, n)]))])),
  pageErrors,
}
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))

await browser.close()
server.close()
