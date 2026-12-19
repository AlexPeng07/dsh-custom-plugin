import { mkdirSync, writeFileSync } from 'node:fs'
import { startHost, sleep } from './host.mjs'

const label = process.argv[2] // main | feat
const tarball = `/tmp/lg-verify/pack/${label}/alexpeng-dsh-custom-plugin-0.13.5.tgz`
const OUT = `/tmp/lg-verify/out/frost-${label}`
mkdirSync(OUT, { recursive: true })

const h = await startHost({ tarball, glassMode: 'frost', glass: true })
const page = h.page
const shots = []
const styles = {}

const shot = async (name) => { const p = `${OUT}/${name}.png`; await page.screenshot({ path: p }); shots.push(p) }
const collect = async (name) => {
  styles[name] = await page.evaluate(() => {
    const info = (el) => {
      if (!el) return null
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect()
      return {
        cls: String(el.className || '').slice(0, 80),
        attrs: Object.fromEntries(Array.from(el.attributes).filter((a) => a.name.startsWith('data-') || a.name === 'role').map((a) => [a.name, a.value])),
        filter: cs.backdropFilter, bg: cs.backgroundColor, bgImg: cs.backgroundImage.slice(0, 140),
        shadow: cs.boxShadow.slice(0, 200), afterContent: getComputedStyle(el, '::after').content,
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      }
    }
    const tokens = {}
    const bcs = getComputedStyle(document.body)
    for (const n of ['--dsw-menu-surface-fill', '--dsw-specific-menu', '--dsw-menu-backdrop-filter', '--dsw-mask-blur', '--vx-frost-fill', '--vx-frost-filter', '--vx-frost-shadow', '--vx-mat-fill', '--vx-mat-filter', '--vx-mat-shadow', '--vx-rim', '--vx-toast-filter', '--vx-base-shadow', '--vx-host-shadow', '--vx-host-shell-shadow', '--vx-liquid-fill', '--vx-liquid-filter']) tokens[n] = bcs.getPropertyValue(n).trim()
    const q = (sel) => document.querySelector(sel)
    const qa = (sel) => Array.from(document.querySelectorAll(sel))
    return {
      htmlClass: document.documentElement.className,
      tokens,
      shells: [
        ...qa('[class*="_frame"], [class*="sidebarCol"], [class*="centerCol"], [class*="rightbarCol"], [class*="bottomRow"], [class*="overlayLayer"], [class*="mainPanel"], .wSkVaW_root, [data-conversation-scroll], [data-composer-seat], [data-dockkit-pane], [data-dockkit-float], [data-dockkit-surface], [data-dockkit-pane-body], [data-sidebar-right-session], [data-shell-overlay], [data-shell-bottom]').map((el) => ({ sel: 'shell', ...info(el) })),
        ...qa('[data-vx-glass]').map((el) => ({ sel: 'tagged', ...info(el) })),
      ],
      composer: info(q('[data-composer-card]')),
      menuRoot: info(q('[data-menu-material="translucent"]')),
      menuChild: info(q('[data-menu-material="translucent"] [class*="_material"]')),
      floating: {
        popover: info(q('.vx-popover')),
        dialog: info(q('.vx-dialog')),
        command: info(q('.vx-command-dialog')),
        toast: info(q('.vx-toast')),
      },
      settingsPanel: info(q('[role="dialog"][data-shortcut-modal="settings"]')),
      settingsPage: info(q('.vx-settings-page')),
      settingsCard: info(q('.vx-settings-page .vx-card')),
      tooltip: info(q('[role="tooltip"]')),
    }
  })
}

try {
  await h.openSessionPage()
  await page.evaluate(() => { for (const b of Array.from(document.querySelectorAll('.vx-toast-close'))) b.click() })
  await sleep(1200)
  await shot('session'); await collect('session')

  // account menu
  await page.evaluate(() => { document.querySelector('button[aria-label="账号菜单"], button[aria-label="Account menu"]')?.click() })
  await sleep(800); await shot('menu'); await collect('menu')
  await page.keyboard.press('Escape'); await sleep(400)

  // slash
  await page.click('[contenteditable="true"][role="textbox"]')
  await page.keyboard.type('/'); await sleep(1100)
  await shot('slash'); await collect('slash')
  await page.keyboard.press('Escape'); await sleep(300)
  await page.evaluate(() => { const ed = document.querySelector('[contenteditable="true"][role="textbox"]'); if (ed) { ed.focus(); document.execCommand('selectAll'); document.execCommand('delete') } })
  await page.keyboard.press('Backspace'); await sleep(300)

  // tooltip
  await page.evaluate(() => {
    const btn = document.querySelector('button[aria-label="复制"]')
    if (!btn) return
    btn.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }))
    btn.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))
    btn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    btn.focus()
  })
  await sleep(900); await shot('tooltip'); await collect('tooltip')
  await page.mouse.move(5, 500); await sleep(300)

  // quick appearance popover
  await page.click('.vx-header-btn[title="个性化"]'); await page.waitForSelector('.vx-popover'); await sleep(1100)
  await shot('quick-popover'); await collect('quick-popover')
  await page.keyboard.press('Escape'); await sleep(400)

  // prompt popover
  await page.click('.vx-header-btn[title="快速调用提示词"]'); await page.waitForSelector('.vx-prompt-pop'); await sleep(1100)
  await shot('prompt-popover'); await collect('prompt-popover')
  await page.keyboard.press('Escape'); await sleep(400)

  // balance popover
  await page.click('.vx-balance-text'); await page.waitForSelector('.vx-balance-pop'); await sleep(1300)
  await shot('balance-popover'); await collect('balance-popover')
  await page.keyboard.press('Escape'); await sleep(400)

  // folders + ask dialog
  await page.click('.vx-foot-btn'); await page.waitForSelector('.vx-folders-pop'); await sleep(900)
  await shot('folders-popover'); await collect('folders-popover')
  await page.click('.vx-folders-pop button[aria-label="新建文件夹"]'); await page.waitForSelector('.vx-dialog'); await sleep(1100)
  await shot('ask-dialog'); await collect('ask-dialog')
  await page.keyboard.press('Escape'); await sleep(350); await page.keyboard.press('Escape'); await sleep(350)

  // command palette
  await page.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true, composed: true })) })
  await page.waitForSelector('.vx-command-dialog'); await sleep(1100)
  await shot('command-palette'); await collect('command-palette')
  await page.keyboard.press('Escape'); await sleep(400)

  // settings appearance
  await h.openSettingsPage(); await h.selectSettingsTab('外观'); await sleep(1300)
  await shot('settings-appearance'); await collect('settings-appearance')

  writeFileSync(`${OUT}/capture.json`, JSON.stringify({ label, styles, shots, pageErrors: h.pageErrors }, null, 2))
  console.log('captured', label, Object.keys(styles).length, 'states, errors', h.pageErrors)
} catch (e) {
  console.error('ERROR', e?.stack ?? e)
  writeFileSync(`${OUT}/capture.json`, JSON.stringify({ label, styles, shots, error: String(e?.stack ?? e), pageErrors: h.pageErrors }, null, 2))
  process.exitCode = 1
} finally {
  await h.stop()
}
