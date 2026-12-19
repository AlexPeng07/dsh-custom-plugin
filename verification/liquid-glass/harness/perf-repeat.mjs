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
  try { po = new PerformanceObserver((list) => { for (const e of list.getEntries()) longTasks.push({ duration: e.duration }) }); po.observe({ entryTypes: ['longtask'] }) } catch {}
  const lens = []
  const timer = setInterval(() => { lens.push(document.querySelectorAll('[data-vx-glass-mode="liquid"]').length) }, 250)
  const intervals = []
  let last = start
  await new Promise((resolve) => {
    const tick = (now) => {
      if (now - start >= durationMs) { resolve(); return }
      intervals.push(now - last); last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const end = performance.now()
  clearInterval(timer); po?.disconnect()
  const sorted = intervals.slice().sort((a, b) => a - b)
  const pct = (p) => sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
  return {
    frames: intervals.length, durationMs: +(end - start).toFixed(0), fps: +(intervals.length / ((end - start) / 1000)).toFixed(2),
    p50: +pct(0.5).toFixed(2), p95: +pct(0.95).toFixed(2), p99: +pct(0.99).toFixed(2), max: +(sorted[sorted.length - 1] ?? 0).toFixed(2),
    frameGapsOver50: intervals.filter((v) => v > 50).length,
    longTasks: { count: longTasks.filter((e) => e.duration > 50).length, maxMs: +Math.max(0, ...longTasks.map((e) => e.duration)).toFixed(1) },
    lensMax: Math.max(0, ...lens), lensEnd: lens[lens.length - 1],
    memStart: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) : null,
  }
}
const moveLoop = async (points, ms) => {
  const t0 = Date.now(); let i = 0
  while (Date.now() - t0 < ms) { const p = points[i++ % points.length]; await page.mouse.move(p.x, p.y); await sleep(90) }
}

const results = {}
try {
  for (const mode of ['frost', 'liquid']) {
    await postState(h.origin, { cfg: { glass: true, glassMode: mode } })
    await h.reloadAndDismiss()
    await h.waitFor(() => document.querySelector('[contenteditable="true"][role="textbox"]') !== null, 10000, 'composer')
    await page.evaluate(() => { for (const b of Array.from(document.querySelectorAll('.vx-toast-close'))) b.click() })
    await page.mouse.move(5, 500); await sleep(1200)

    // command palette: static and moving x2
    for (let round = 0; round < 2; round++) {
      await page.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true, composed: true })) })
      await page.waitForSelector('.vx-command-dialog'); await sleep(1100)
      const r = await page.evaluate(() => { const b = document.querySelector('.vx-command-dialog').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } })
      const pts = [
        { x: Math.round(r.x + r.w * 0.3), y: Math.round(r.y + r.h * 0.3) },
        { x: Math.round(r.x + r.w * 0.7), y: Math.round(r.y + r.h * 0.5) },
        { x: Math.round(r.x + r.w * 0.4), y: Math.round(r.y + r.h * 0.7) },
      ]
      await page.mouse.move(pts[0].x, pts[0].y); await sleep(700); await page.bringToFront()
      const stat = await page.evaluate(measureInPage, 8000)
      results[`${mode}-command-static-${round}`] = stat
      console.log(mode, 'command-static', round, JSON.stringify(stat))
      await page.bringToFront()
      const mp = page.evaluate(measureInPage, 8000)
      await moveLoop(pts, 7600)
      const mov = await mp
      results[`${mode}-command-moving-${round}`] = mov
      console.log(mode, 'command-moving', round, JSON.stringify(mov))
      await page.keyboard.press('Escape'); await sleep(500)
    }

    // dialog static
    await page.click('.vx-foot-btn'); await page.waitForSelector('.vx-folders-pop'); await sleep(700)
    await page.click('.vx-folders-pop button[aria-label="新建文件夹"]'); await page.waitForSelector('.vx-dialog'); await sleep(1100)
    const d = await page.evaluate(() => { const b = document.querySelector('.vx-dialog').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } })
    await page.mouse.move(Math.round(d.x + d.w * 0.5), Math.round(d.y + d.h * 0.5)); await sleep(700); await page.bringToFront()
    const dlg = await page.evaluate(measureInPage, 8000)
    results[`${mode}-dialog-static`] = dlg
    console.log(mode, 'dialog-static', JSON.stringify(dlg))
    await page.keyboard.press('Escape'); await sleep(350); await page.keyboard.press('Escape'); await sleep(450)

    // settings card hover static
    await h.openSettingsPage(); await h.selectSettingsTab('外观'); await sleep(1200)
    const c = await page.evaluate(() => { const b = document.querySelector('.vx-settings-page .vx-card').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } })
    await page.mouse.move(Math.round(c.x + c.w * 0.4), Math.round(c.y + 300)); await sleep(800); await page.bringToFront()
    const set = await page.evaluate(measureInPage, 8000)
    results[`${mode}-settings-static`] = set
    console.log(mode, 'settings-static', JSON.stringify(set))
    await page.keyboard.press('Escape'); await sleep(400); await page.keyboard.press('Escape'); await sleep(500)
  }
} catch (e) {
  console.error('ERROR', e?.stack ?? e)
  results.error = String(e?.stack ?? e)
} finally {
  await h.stop()
}
writeFileSync(`${OUT}/perf-repeat.json`, JSON.stringify(results, null, 2))
console.log('done')
