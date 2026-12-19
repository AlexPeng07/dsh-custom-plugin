import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire('/tmp/lg-verify/feat/package.json')
const puppeteer = require('puppeteer-core')

const dirA = '/tmp/lg-verify/out/frost-main'
const dirB = '/tmp/lg-verify/out/frost-feat'
const files = readdirSync(dirA).filter((f) => f.endsWith('.png')).sort()
const browser = await puppeteer.launch({ executablePath: '/opt/google/chrome/chrome', headless: true, args: ['--no-first-run'] })
const page = await browser.newPage()
const out = {}
for (const file of files) {
  const a = readFileSync(`${dirA}/${file}`).toString('base64')
  const b = readFileSync(`${dirB}/${file}`).toString('base64')
  const r = await page.evaluate(async (da, db) => {
    const load = async (data) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode()
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0)
      return { w: img.width, h: img.height, d: ctx.getImageData(0, 0, img.width, img.height).data }
    }
    const x = await load(da); const y = await load(db)
    if (x.w !== y.w || x.h !== y.h) return { sizeMismatch: [x.w, x.h, y.w, y.h] }
    let sum = 0, over8 = 0, over20 = 0, max = 0, n = x.w * x.h
    // region stats: left 280 (sidebar), rest
    let sideSum = 0, sideN = 0, restSum = 0, restN = 0
    for (let i = 0, p = 0; i < x.d.length; i += 4, p++) {
      const dr = Math.abs(x.d[i] - y.d[i]), dg = Math.abs(x.d[i + 1] - y.d[i + 1]), dbl = Math.abs(x.d[i + 2] - y.d[i + 2])
      const d = (dr + dg + dbl) / 3
      sum += d; if (d > max) max = d; if (d > 8) over8++; if (d > 20) over20++
      const px = p % x.w
      if (px < 280) { sideSum += d; sideN++ } else { restSum += d; restN++ }
    }
    return { w: x.w, h: x.h, meanAbs: +(sum / n).toFixed(2), pctOver8: +(100 * over8 / n).toFixed(2), pctOver20: +(100 * over20 / n).toFixed(2), max: +max.toFixed(1), sidebarMean: +(sideSum / sideN).toFixed(2), centerMean: +(restSum / restN).toFixed(2) }
  }, a, b)
  out[file] = r
  console.log(file, JSON.stringify(r))
}
writeFileSync('/tmp/lg-verify/out/frost-pixel-diff.json', JSON.stringify(out, null, 2))
await browser.close()
