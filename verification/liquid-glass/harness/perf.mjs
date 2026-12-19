import { writeFileSync, mkdirSync } from 'node:fs'
import { startHost, sleep, postState } from './host.mjs'

const OUT = '/tmp/lg-verify/out/perf'
mkdirSync(OUT, { recursive: true })
const h = await startHost({ tarball: '/tmp/lg-verify/pack/feat/alexpeng-dsh-custom-plugin-0.13.5.tgz', glassMode: 'frost', glass: true })
const page = h.page

const measureInPage = async (durationMs) => {
  const start = performance.now()
  const longTasks = []
  let po = null
  try {
    po = new PerformanceObserver((list) => { for (const e of list.getEntries()) longTasks.push({ start: e.startTime, duration: e.duration }) })
    po.observe({ entryTypes: ['longtask'] })
  } catch {}
  const memory = []
  const lensSamples = []
  const sample = () => {
    const t = +(performance.now() - start).toFixed(0)
    if (performance.memory) memory.push({ t, usedMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) })
    const lensed = document.querySelectorAll('[data-vx-glass-mode="liquid"]').length
    const inlineUrl = Array.from(document.querySelectorAll('[style*="backdrop-filter"]')).filter((el) => el.style.backdropFilter.includes('url(')).length
    lensSamples.push({ t, lensed, inlineUrl })
  }
  sample()
  const memTimer = setInterval(sample, 500)
  const intervals = []
  let last = start
  await new Promise((resolve) => {
    const tick = (now) => {
      if (now - start >= durationMs) { resolve(); return }
      intervals.push(now - last)
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const end = performance.now()
  clearInterval(memTimer)
  sample()
  po?.disconnect()
  const sorted = intervals.slice().sort((a, b) => a - b)
  const pct = (p) => sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
  const used = memory.map((m) => m.usedMB)
  return {
    frames: intervals.length,
    durationMs: +(end - start).toFixed(0),
    fps: +(intervals.length / ((end - start) / 1000)).toFixed(2),
    p50IntervalMs: +pct(0.5).toFixed(2),
    p95IntervalMs: +pct(0.95).toFixed(2),
    p99IntervalMs: +pct(0.99).toFixed(2),
    maxIntervalMs: +(sorted[sorted.length - 1] ?? 0).toFixed(2),
    frameGapsOver50: intervals.filter((v) => v > 50).length,
    longTasks: {
      count: longTasks.filter((e) => e.duration > 50).length,
      totalMs: +longTasks.reduce((a, e) => a + e.duration, 0).toFixed(1),
      maxMs: +Math.max(0, ...longTasks.map((e) => e.duration)).toFixed(1),
    },
    lensCountMax: Math.max(...lensSamples.map((s) => s.lensed)),
    inlineUrlMax: Math.max(...lensSamples.map((s) => s.inlineUrl)),
    lensSamples: lensSamples.filter((s, i, arr) => i === 0 || s.lensed !== arr[i - 1].lensed || s.inlineUrl !== arr[i - 1].inlineUrl),
    defsFilters: document.querySelectorAll('#vx-glass-defs filter').length,
    hidden: document.hidden,
    memory: {
      startMB: used[0] ?? null, endMB: used[used.length - 1] ?? null, peakMB: used.length ? Math.max(...used) : null,
      samples: memory,
    },
  }
}

const moveLoop = async (points, ms) => {
  const t0 = Date.now()
  let i = 0
  while (Date.now() - t0 < ms) {
    const p = points[i++ % points.length]
    await page.mouse.move(p.x, p.y)
    await sleep(90)
  }
}

const results = {}
try {
  for (const mode of ['frost', 'liquid']) {
    await postState(h.origin, { cfg: { glass: true, glassMode: mode } })
    await h.reloadAndDismiss()
    await h.waitFor(() => document.querySelector('[contenteditable="true"][role="textbox"]') !== null, 10000, 'composer')
    await page.evaluate(() => { for (const b of Array.from(document.querySelectorAll('.vx-toast-close'))) b.click() })
    await page.mouse.move(5, 500)
    await sleep(1200)
    await page.bringToFront()
    // 1. session page
    await sleep(500)
    const r1 = await page.evaluate(measureInPage, 8000)
    results[`${mode}-session`] = r1
    console.log(mode, 'session', JSON.stringify({ fps: r1.fps, p95: r1.p95IntervalMs, max: r1.maxIntervalMs, long: r1.longTasks, lens: r1.lensCountMax, inline: r1.inlineUrlMax, mem: [r1.memory.startMB, r1.memory.endMB, r1.memory.peakMB] }))
    await page.screenshot({ path: `${OUT}/${mode}-session.png` })

    // 2. settings card hover
    await h.openSettingsPage(); await h.selectSettingsTab('外观'); await sleep(1200)
    const cardRect = await page.evaluate(() => { const r = document.querySelector('.vx-settings-page .vx-card').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })
    const cardPoints = [
      { x: Math.round(cardRect.x + 120), y: Math.round(cardRect.y + 180) },
      { x: Math.round(cardRect.x + 360), y: Math.round(cardRect.y + 180) },
      { x: Math.round(cardRect.x + 360), y: Math.round(cardRect.y + 480) },
      { x: Math.round(cardRect.x + 120), y: Math.round(cardRect.y + 480) },
    ]
    await page.mouse.move(cardPoints[0].x, cardPoints[0].y)
    await sleep(600)
    await page.bringToFront()
    const p2 = page.evaluate(measureInPage, 8000)
    await moveLoop(cardPoints, 7600)
    const r2 = await p2
    results[`${mode}-settings-hover`] = r2
    console.log(mode, 'settings-hover', JSON.stringify({ fps: r2.fps, p95: r2.p95IntervalMs, max: r2.maxIntervalMs, long: r2.longTasks, lens: r2.lensCountMax, inline: r2.inlineUrlMax, mem: [r2.memory.startMB, r2.memory.endMB, r2.memory.peakMB] }))
    await page.screenshot({ path: `${OUT}/${mode}-settings-hover.png` })
    await page.keyboard.press('Escape'); await sleep(400); await page.keyboard.press('Escape'); await sleep(500)

    // 3. dialog open (folders popover + ask dialog)
    await page.click('.vx-foot-btn'); await page.waitForSelector('.vx-folders-pop'); await sleep(700)
    await page.click('.vx-folders-pop button[aria-label="新建文件夹"]'); await page.waitForSelector('.vx-dialog'); await sleep(1100)
    const dlgRect = await page.evaluate(() => { const r = document.querySelector('.vx-dialog').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })
    const dlgPoints = [
      { x: Math.round(dlgRect.x + dlgRect.w * 0.3), y: Math.round(dlgRect.y + dlgRect.h * 0.4) },
      { x: Math.round(dlgRect.x + dlgRect.w * 0.7), y: Math.round(dlgRect.y + dlgRect.h * 0.6) },
      { x: Math.round(dlgRect.x + dlgRect.w * 0.5), y: Math.round(dlgRect.y + dlgRect.h * 0.5) },
    ]
    await page.mouse.move(dlgPoints[0].x, dlgPoints[0].y)
    await sleep(600)
    await page.bringToFront()
    const p3 = page.evaluate(measureInPage, 8000)
    await moveLoop(dlgPoints, 7600)
    const r3 = await p3
    results[`${mode}-dialog-open`] = r3
    console.log(mode, 'dialog-open', JSON.stringify({ fps: r3.fps, p95: r3.p95IntervalMs, max: r3.maxIntervalMs, long: r3.longTasks, lens: r3.lensCountMax, inline: r3.inlineUrlMax, mem: [r3.memory.startMB, r3.memory.endMB, r3.memory.peakMB] }))
    await page.screenshot({ path: `${OUT}/${mode}-dialog-open.png` })
    await page.keyboard.press('Escape'); await sleep(350); await page.keyboard.press('Escape'); await sleep(450)

    // 4. command palette
    await page.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true, composed: true })) })
    await page.waitForSelector('.vx-command-dialog'); await sleep(1100)
    const cmdRect = await page.evaluate(() => { const r = document.querySelector('.vx-command-dialog').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })
    const cmdPoints = [
      { x: Math.round(cmdRect.x + cmdRect.w * 0.3), y: Math.round(cmdRect.y + cmdRect.h * 0.3) },
      { x: Math.round(cmdRect.x + cmdRect.w * 0.7), y: Math.round(cmdRect.y + cmdRect.h * 0.5) },
      { x: Math.round(cmdRect.x + cmdRect.w * 0.4), y: Math.round(cmdRect.y + cmdRect.h * 0.7) },
    ]
    await page.mouse.move(cmdPoints[0].x, cmdPoints[0].y)
    await sleep(600)
    await page.bringToFront()
    const p4 = page.evaluate(measureInPage, 8000)
    await moveLoop(cmdPoints, 7600)
    const r4 = await p4
    results[`${mode}-command-open`] = r4
    console.log(mode, 'command-open', JSON.stringify({ fps: r4.fps, p95: r4.p95IntervalMs, max: r4.maxIntervalMs, long: r4.longTasks, lens: r4.lensCountMax, inline: r4.inlineUrlMax, mem: [r4.memory.startMB, r4.memory.endMB, r4.memory.peakMB] }))
    await page.screenshot({ path: `${OUT}/${mode}-command-open.png` })
    await page.keyboard.press('Escape'); await sleep(400)
  }
} catch (e) {
  console.error('ERROR', e?.stack ?? e)
  results.error = String(e?.stack ?? e)
} finally {
  await h.stop()
}
writeFileSync(`${OUT}/perf.json`, JSON.stringify(results, null, 2))
console.log('done')
