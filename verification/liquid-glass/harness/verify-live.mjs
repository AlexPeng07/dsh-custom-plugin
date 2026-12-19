import { mkdirSync, writeFileSync } from 'node:fs'
import { startHost, sleep, postState } from './host.mjs'

const OUT = '/tmp/lg-verify/out/live'
mkdirSync(OUT, { recursive: true })
const result = { checks: {}, details: {}, screenshots: [], errors: [] }

const h = await startHost({ tarball: '/tmp/lg-verify/pack/feat/alexpeng-dsh-custom-plugin-0.13.5.tgz', glassMode: 'liquid', glass: true })
const page = h.page

const normFilter = (s) => String(s ?? '').replace(/url\(["']?#[^)]*["']?\)\s*/g, '').replace(/\s+/g, ' ').trim()
const normColor = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase()

async function shot(name) {
  const path = `${OUT}/${name}.png`
  await page.screenshot({ path })
  result.screenshots.push(path)
}

const evalInfo = async (fn, ...args) => page.evaluate(fn, ...args)

try {
  await h.openSessionPage()
  await sleep(800)

  // ---------- 1. structural shells ----------
  const shells = await evalInfo(() => {
    const sels = [
      '[class*="_frame"]', '[class*="sidebarCol"]', '[class*="centerCol"]', '[class*="rightbarCol"]',
      '[class*="bottomRow"]', '[class*="overlayLayer"]', '[class*="mainPanel"]',
      '.wSkVaW_root', '[data-conversation-scroll]', '[data-composer-seat]', '[data-composer-card]',
      '[data-dockkit-pane]', '[data-dockkit-float]', '[data-dockkit-surface]', '[data-dockkit-pane-body]',
      '[data-sidebar-right-session]', '[data-shell-overlay]', '[data-shell-bottom]',
      '[data-vx-glass="surface"]', '[data-vx-glass="sidebar"]', '[data-vx-glass="panel"]',
    ]
    const out = []
    const seen = new Set()
    for (const sel of sels) {
      for (const el of document.querySelectorAll(sel)) {
        if (seen.has(el)) continue
        seen.add(el)
        const cs = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        out.push({
          sel, tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 80),
          attrs: Object.fromEntries(Array.from(el.attributes).filter((a) => a.name.startsWith('data-')).map((a) => [a.name, a.value])),
          filter: cs.backdropFilter, webkit: cs.getPropertyValue('-webkit-backdrop-filter'), bg: cs.backgroundColor, position: cs.position,
          overflow: cs.overflow, transform: cs.transform, contain: cs.contain, willChange: cs.willChange,
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        })
      }
    }
    return out
  })
  result.details.shells = shells

  // ancestors of fixed descendants / collapse button
  const collapse = await evalInfo(() => {
    const btn = document.querySelector('button[aria-label="收起侧边栏"]')
    if (!btn) return null
    const chain = []
    let node = btn
    while (node && node !== document.documentElement) {
      const cs = getComputedStyle(node)
      chain.push({
        tag: node.tagName.toLowerCase(), cls: String(node.className || '').slice(0, 60),
        position: cs.position, filter: cs.backdropFilter, transform: cs.transform, contain: cs.contain,
        willChange: cs.willChange, perspective: cs.perspective,
      })
      node = node.parentElement
    }
    const cs = getComputedStyle(btn)
    const r = btn.getBoundingClientRect()
    return {
      label: btn.getAttribute('aria-label'), position: cs.position, filter: cs.backdropFilter,
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      chain,
    }
  })
  result.details.collapse = collapse
  await shot('session-liquid')

  // tooltip on message copy button (headless reports any-hover:none, so dispatch the host's own pointerenter path)
  const showTooltip = async (label) => {
    await page.evaluate((lab) => {
      const btn = document.querySelector(`button[aria-label="${lab}"]`)
      if (!btn) return
      btn.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }))
      btn.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))
      btn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      btn.focus()
    }, label)
    await sleep(900)
  }
  await showTooltip('复制')
  const tooltip = await evalInfo(() => {
    const tips = Array.from(document.querySelectorAll('[role="tooltip"]'))
    return tips.map((el) => {
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect()
      const chain = []
      let node = el
      while (node && node !== document.documentElement) {
        const s = getComputedStyle(node)
        if (s.backdropFilter !== 'none' || s.transform !== 'none' || s.filter !== 'none') chain.push({ tag: node.tagName.toLowerCase(), cls: String(node.className || '').slice(0, 60), filter: s.backdropFilter, transform: s.transform })
        node = node.parentElement
      }
      return { tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 60), text: (el.textContent || '').trim(), position: cs.position, filter: cs.backdropFilter, bg: cs.backgroundColor, visibility: cs.visibility, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, filteredAncestors: chain, attrs: Object.fromEntries(Array.from(el.attributes).filter((a) => a.name.startsWith('data-')).map((a) => [a.name, a.value])) }
    })
  })
  result.details.tooltip = tooltip
  if (tooltip.length > 0) await shot('tooltip-liquid')
  await page.mouse.move(10, 500); await sleep(300)

  // slash popover
  await page.click('[contenteditable="true"][role="textbox"]')
  await page.keyboard.type('/')
  await sleep(1100)
  const slash = await evalInfo(() => {
    const root = document.querySelector('[data-trigger-menu]') || document.querySelector('[data-menu-material]')
    if (!root) return null
    const child = root.querySelector('[class*="_material"]') || root.querySelector('[class*="material"]')
    const cs = getComputedStyle(root); const r = root.getBoundingClientRect()
    const chain = []
    let node = root
    while (node && node !== document.documentElement) {
      const s = getComputedStyle(node)
      if (s.backdropFilter !== 'none' || s.transform !== 'none' || s.filter !== 'none') chain.push({ tag: node.tagName.toLowerCase(), cls: String(node.className || '').slice(0, 60), filter: s.backdropFilter, transform: s.transform, overflow: s.overflow })
      node = node.parentElement
    }
    const ccs = child ? getComputedStyle(child) : null
    return {
      root: { tag: root.tagName.toLowerCase(), cls: String(root.className).slice(0, 90), attrs: Object.fromEntries(Array.from(root.attributes).filter((a) => a.name.startsWith('data-') || a.name === 'role').map((a) => [a.name, a.value])), filter: cs.backdropFilter, bg: cs.backgroundColor, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, overflow: cs.overflow, hasGlass: root.hasAttribute('data-vx-glass'), insideTagged: root.closest('[data-vx-glass]') !== null, filteredAncestors: chain },
      child: child ? { cls: String(child.className), bg: ccs.backgroundColor, filter: ccs.backdropFilter, shadow: ccs.boxShadow.slice(0, 160), attrs: Array.from(child.attributes).map((a) => `${a.name}=${a.value}`) } : null,
    }
  })
  result.details.slash = slash
  await shot('slash-liquid')
  await page.keyboard.press('Escape'); await sleep(300)
  // clear composer
  await evalInfo(() => {
    const ed = document.querySelector('[contenteditable="true"][role="textbox"]')
    if (ed) { ed.focus(); document.execCommand('selectAll'); document.execCommand('delete') }
  })
  await page.keyboard.press('Backspace'); await sleep(300)

  // account menu
  await page.evaluate(() => { document.querySelector('button[aria-label="账号菜单"], button[aria-label="Account menu"]')?.click() })
  await sleep(700)
  const menu = await evalInfo(() => {
    const roots = Array.from(document.querySelectorAll('[data-menu-material="translucent"]'))
    return roots.map((root) => {
      const cs = getComputedStyle(root); const r = root.getBoundingClientRect()
      const child = root.querySelector('[class*="_material"]')
      const ccs = child ? getComputedStyle(child) : null
      const allWithFilter = Array.from(root.querySelectorAll('*')).concat([root]).filter((el) => { const s = getComputedStyle(el); return s.backdropFilter !== 'none' && s.backdropFilter !== '' }).map((el) => ({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 60), filter: getComputedStyle(el).backdropFilter }))
      return {
        root: { tag: root.tagName.toLowerCase(), cls: String(root.className).slice(0, 100), attrs: Object.fromEntries(Array.from(root.attributes).filter((a) => a.name.startsWith('data-') || a.name === 'role').map((a) => [a.name, a.value])), filter: cs.backdropFilter, bg: cs.backgroundColor, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, hasGlass: root.hasAttribute('data-vx-glass'), insideTagged: root.closest('[data-vx-glass]') !== null },
        child: child ? { tag: child.tagName.toLowerCase(), cls: String(child.className), bg: ccs.backgroundColor, bgImg: ccs.backgroundImage.slice(0, 100), filter: ccs.backdropFilter, shadow: ccs.boxShadow.slice(0, 120), attrs: Array.from(child.attributes).map((a) => `${a.name}=${a.value}`), hasGlass: child.hasAttribute('data-vx-glass') } : null,
        filteredDescendants: allWithFilter,
      }
    })
  })
  result.details.menu = menu
  await shot('menu-liquid')
  await page.keyboard.press('Escape'); await sleep(400)

  // ---------- plugin floating surfaces ----------
  const floating = {}
  const recordFloating = async (name, selector, open, close) => {
    await open()
    await sleep(1100)
    const data = await evalInfo((sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect()
      const after = getComputedStyle(el, '::after')
      const before = getComputedStyle(el, '::before')
      return {
        cls: el.className, attrs: Object.fromEntries(Array.from(el.attributes).map((a) => [a.name, a.value])),
        filter: cs.backdropFilter, inlineFilter: el.style.getPropertyValue('backdrop-filter'),
        bgImg: cs.backgroundImage, bgColor: cs.backgroundColor, shadow: cs.boxShadow,
        afterContent: after.content, afterBg: after.backgroundImage.slice(0, 80),
        beforeContent: before.content,
        overflow: cs.overflow, position: cs.position,
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      }
    }, selector)
    floating[name] = data
    await shot(name)
    await close()
    await sleep(350)
  }

  await recordFloating('floating-quick-appearance', '.vx-popover',
    async () => { await page.click('.vx-header-btn[title="个性化"]'); await page.waitForSelector('.vx-popover') },
    async () => { await page.keyboard.press('Escape') })
  await recordFloating('floating-prompt', '.vx-prompt-pop',
    async () => { await page.click('.vx-header-btn[title="快速调用提示词"]'); await page.waitForSelector('.vx-prompt-pop') },
    async () => { await page.keyboard.press('Escape') })
  await recordFloating('floating-balance', '.vx-balance-pop',
    async () => { await page.click('.vx-balance-text'); await page.waitForSelector('.vx-balance-pop') },
    async () => { await page.keyboard.press('Escape') })
  await recordFloating('floating-folders', '.vx-folders-pop',
    async () => { await page.click('.vx-foot-btn'); await page.waitForSelector('.vx-folders-pop') },
    async () => { await page.keyboard.press('Escape') })
  // ask dialog (from folders popover)
  await page.click('.vx-foot-btn'); await page.waitForSelector('.vx-folders-pop'); await sleep(700)
  await page.click('.vx-folders-pop button[aria-label="新建文件夹"]'); await page.waitForSelector('.vx-dialog'); await sleep(1100)
  floating['floating-ask-dialog'] = await evalInfo(() => {
    const el = document.querySelector('.vx-dialog')
    if (!el) return null
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); const after = getComputedStyle(el, '::after')
    return { cls: el.className, attrs: Object.fromEntries(Array.from(el.attributes).map((a) => [a.name, a.value])), filter: cs.backdropFilter, inlineFilter: el.style.getPropertyValue('backdrop-filter'), bgImg: cs.backgroundImage, bgColor: cs.backgroundColor, shadow: cs.boxShadow, afterContent: after.content, afterBg: after.backgroundImage.slice(0, 80), beforeContent: getComputedStyle(el, '::before').content, overflow: cs.overflow, position: cs.position, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } }
  })
  await shot('floating-ask-dialog')
  await page.keyboard.press('Escape'); await sleep(350); await page.keyboard.press('Escape'); await sleep(350)
  await recordFloating('floating-command', '.vx-command-dialog',
    async () => { await page.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true, composed: true })) }); await page.waitForSelector('.vx-command-dialog') },
    async () => { await page.keyboard.press('Escape') })
  result.details.floating = floating

  // ---------- settings ----------
  await h.openSettingsPage(); await h.selectSettingsTab('外观'); await sleep(1100)
  const settings = await evalInfo(() => {
    const info = (el) => {
      if (!el) return null
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); const after = getComputedStyle(el, '::after')
      return { tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 100), attrs: Object.fromEntries(Array.from(el.attributes).filter((a) => a.name.startsWith('data-') || a.name === 'role').map((a) => [a.name, a.value])), filter: cs.backdropFilter, bg: cs.backgroundColor, bgImg: cs.backgroundImage.slice(0, 120), shadow: cs.boxShadow, afterContent: after.content, afterBg: after.backgroundImage.slice(0, 80), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, parent: el.parentElement ? `${el.parentElement.tagName.toLowerCase()}.${String(el.parentElement.className).slice(0, 60)}` : null }
    }
    const panel = document.querySelector('[role="dialog"][data-shortcut-modal="settings"]')
    const portal = document.querySelector('[data-document-portal]')
    const pageEl = document.querySelector('.vx-settings-page')
    const cards = Array.from(document.querySelectorAll('.vx-settings-page .vx-card'))
    const tokens = {}
    const bodyCs = getComputedStyle(document.body)
    for (const n of ['--dsw-menu-surface-fill', '--dsw-specific-menu', '--dsw-menu-backdrop-filter', '--dsw-mask-blur', '--vx-liquid-filter', '--vx-liquid-fill', '--vx-mat-fill', '--vx-mat-filter', '--vx-rim', '--vx-base-shadow', '--vx-host-shadow', '--vx-host-shell-shadow']) tokens[n] = bodyCs.getPropertyValue(n).trim()
    return {
      panel: info(panel), page: info(pageEl), cards: cards.map(info),
      portal: portal ? { tag: portal.tagName.toLowerCase(), display: getComputedStyle(portal).display, containsPanel: panel ? portal.contains(panel) : false, panelClosestPortal: panel ? panel.closest('[data-document-portal]') !== null : false, panelInsidePortal: panel ? portal.contains(panel) && panel.parentElement && portal.contains(panel.parentElement) : false } : null,
      tokens,
      bodyChildren: Array.from(document.body.children).map((c) => `${c.tagName.toLowerCase()}.${String(c.className).slice(0, 60)}`),
    }
  })
  result.details.settings = settings
  await shot('settings-liquid')

  // inline modal guard: two roots
  await evalInfo(() => {
    const mk = (label) => {
      const el = document.createElement('div')
      el.setAttribute('role', 'dialog')
      el.setAttribute('aria-modal', 'true')
      el.setAttribute('data-inline-modal', label)
      el.style.cssText = 'position:fixed;left:300px;top:200px;width:200px;height:120px;backdrop-filter:none;-webkit-backdrop-filter:none;background:rgba(255,255,255,0.25);z-index:1200'
      el.textContent = label
      return el
    }
    document.body.appendChild(mk('a'))
    const portal = document.querySelector('[data-document-portal]') || document.body
    portal.appendChild(mk('b'))
    // force a DOM mutation scan
    document.body.appendChild(document.createElement('span'))
  })
  await sleep(1400)
  const modalGuard = await evalInfo(() => {
    const read = (label) => {
      const el = document.querySelector(`[data-inline-modal="${label}"]`)
      if (!el) return null
      const cs = getComputedStyle(el)
      return {
        inline: el.style.getPropertyValue('backdrop-filter'),
        inlineWebkit: el.style.getPropertyValue('-webkit-backdrop-filter'),
        computed: cs.backdropFilter,
        mode: el.getAttribute('data-vx-glass-mode'),
        glass: el.getAttribute('data-vx-glass'),
        float: el.getAttribute('data-vx-glass-float'),
        rim: el.getAttribute('data-vx-glass-rim'),
        inlineUrl: /url\(["']?#vx-lg/.test(el.style.getPropertyValue('backdrop-filter')),
        computedUrl: /url\(["']?#vx-lg/.test(cs.backdropFilter),
        afterContent: getComputedStyle(el, '::after').content,
        afterBg: getComputedStyle(el, '::after').backgroundImage.slice(0, 80),
        rect: (() => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } })(),
      }
    }
    const out = { a: read('a'), b: read('b') }
    for (const el of Array.from(document.querySelectorAll('[data-inline-modal]'))) el.remove()
    return out
  })
  result.details.modalGuard = modalGuard

  // ---------- evaluate 18 checks ----------
  const token = settings.tokens
  const menuRoot = menu[0]?.root
  const menuChild = menu[0]?.child
  const slashRoot = slash?.root
  const slashChild = slash?.child
  const floats = Object.values(floating).filter(Boolean)
  const composerCard = shells.find((s) => s.sel === '[data-composer-card]')
  const composerSeat = shells.find((s) => s.sel === '[data-composer-seat]')
  const baseShells = shells.filter((s) => ['[class*="_frame"]', '[class*="sidebarCol"]', '[class*="centerCol"]', '[class*="rightbarCol"]', '[class*="bottomRow"]', '[class*="overlayLayer"]', '[class*="mainPanel"]', '.wSkVaW_root', '[data-conversation-scroll]', '[data-composer-seat]', '[data-dockkit-pane]', '[data-dockkit-float]', '[data-dockkit-surface]', '[data-dockkit-pane-body]', '[data-sidebar-right-session]', '[data-shell-overlay]', '[data-shell-bottom]', '[data-vx-glass="surface"]', '[data-vx-glass="sidebar"]', '[data-vx-glass="panel"]'].includes(s.sel))
  const floatingFilters = floats.map((f) => normFilter(f.filter))
  const floatingShadows = floats.map((f) => f.shadow)
  const checks = []
  const add = (name, pass, detail) => checks.push({ name, pass: !!pass, detail })

  add('structural shells backdrop-filter none', baseShells.every((s) => (s.filter === 'none' || s.filter === '') && (s.webkit === 'none' || s.webkit === '')), baseShells.map((s) => ({ sel: s.sel, cls: s.cls, filter: s.filter, webkit: s.webkit })))
  add('liquid menu blur token = plugin liquid filter', normFilter(token['--dsw-menu-backdrop-filter']) === normFilter(token['--vx-liquid-filter']), { menuBlur: token['--dsw-menu-backdrop-filter'], liquidFilter: token['--vx-liquid-filter'] })
  add('composer card uses --dsw-specific-menu fill', composerCard !== undefined && normColor(composerCard.bg) === normColor(token['--dsw-specific-menu']), { bg: composerCard?.bg, specificMenu: token['--dsw-specific-menu'] })
  add('composer card uses --dsw-menu-backdrop-filter', composerCard !== undefined && normFilter(composerCard.filter) === normFilter(token['--dsw-menu-backdrop-filter']), { filter: composerCard?.filter, expected: token['--dsw-menu-backdrop-filter'] })
  add('composer card has no overflow hidden', composerCard?.overflow === 'visible', composerCard?.overflow)
  add('composer seat has no material/filter', composerSeat !== undefined && !composerSeat.attrs['data-vx-glass'] && composerSeat.filter === 'none', composerSeat)
  add('official menu root has no filter and is not tagged', menuRoot !== undefined && menuRoot.filter === 'none' && menuRoot.hasGlass === false && menuRoot.insideTagged === false, menuRoot)
  add('official menu .material consumes menu fill token', menuChild !== null && normColor(menuChild?.bg) === normColor(token['--dsw-menu-surface-fill']), { childBg: menuChild?.bg, menuFill: token['--dsw-menu-surface-fill'] })
  add('official menu .material consumes menu blur token', menuChild !== null && normFilter(menuChild?.filter) === normFilter(token['--dsw-menu-backdrop-filter']), { childFilter: menuChild?.filter, expected: token['--dsw-menu-backdrop-filter'] })
  add('plugin floating surfaces share the liquid blur signature', floatingFilters.length >= 5 && floatingFilters.every((f) => f === normFilter(token['--dsw-menu-backdrop-filter'])), { normalizedFilters: floatingFilters, expectedMenuBlur: token['--dsw-menu-backdrop-filter'] })
  add('plugin floating surfaces all carry the specular rim', floats.length >= 5 && floats.every((f) => f.afterContent !== 'none' && f.afterContent !== 'normal'), floats.map((f) => f.afterContent))
  add('plugin floating surfaces share one shadow signature', floatingShadows.length >= 5 && floatingShadows.every((s) => s === floatingShadows[0]), floatingShadows)
  add('settings panel lives under body > [data-document-portal]', settings.portal?.display === 'contents' && settings.portal?.containsPanel === true && settings.portal?.panelInsidePortal === true, settings.portal)
  add('settings base panel has no backdrop-filter/rim', settings.panel?.filter === 'none' && !settings.panel?.attrs?.['data-vx-glass-rim'], { filter: settings.panel?.filter, attrs: settings.panel?.attrs })
  add('settings page background is base (no filter/shadow)', settings.page?.filter === 'none' && normColor(settings.page?.bg) === 'rgba(0,0,0,0)' && settings.page?.shadow === 'none', { filter: settings.page?.filter, bg: settings.page?.bg, shadow: settings.page?.shadow })
  add('settings card is raised static glass (no backdrop-filter, has rim/shadow/highlight)', settings.cards.every((c) => c.filter === 'none' && c.bgImg.includes('radial-gradient') && c.afterContent !== 'none' && c.shadow !== 'none'), { count: settings.cards.length, first: { filter: settings.cards[0]?.filter, bgImg: settings.cards[0]?.bgImg, after: settings.cards[0]?.afterContent, shadow: settings.cards[0]?.shadow?.slice(0, 120) } })
  add('inline Modal backdrop-filter none is preserved (two roots)', modalGuard.a?.inline === 'none' && modalGuard.a?.computed === 'none' && modalGuard.b?.inline === 'none' && modalGuard.b?.computed === 'none', modalGuard)
  add('inline Modal roots are not lensed', modalGuard.a?.inlineUrl === false && modalGuard.a?.computedUrl === false && modalGuard.b?.inlineUrl === false && modalGuard.b?.computedUrl === false && modalGuard.a?.mode === 'liquid-body' && modalGuard.b?.mode === 'liquid-body', modalGuard)

  result.details.checks = checks
  result.checks = Object.fromEntries(checks.map((c) => [c.name, c.pass]))
  result.details.roleConsistency = {
    floating: floats.map((f) => ({ cls: f.cls, filter: normFilter(f.filter), shadow: f.shadow, bgImg: f.bgImg, after: f.afterContent })),
    baseShells: baseShells.map((s) => ({ sel: s.sel, cls: s.cls, filter: s.filter, attrs: s.attrs })),
    officialMenus: { account: menuChild, slash: slashChild, slashRoot },
    composer: composerCard,
    settingsCards: settings.cards.map((c) => ({ filter: c.filter, bgImg: c.bgImg, shadow: c.shadow, after: c.afterContent })),
  }

  // ---------- glass off coordinate comparison ----------
  await postState(h.origin, { cfg: { glass: false } })
  await h.reloadAndDismiss()
  await h.waitFor(() => document.querySelector('[contenteditable="true"][role="textbox"]') !== null, 10000, 'composer off')
  await sleep(1000)
  const offCollapse = await evalInfo(() => {
    const btn = document.querySelector('button[aria-label="收起侧边栏"]')
    if (!btn) return null
    const r = btn.getBoundingClientRect(); const cs = getComputedStyle(btn)
    return { position: cs.position, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } }
  })
  await page.evaluate(() => {
    const btn = document.querySelector('button[aria-label="复制"]')
    if (!btn) return
    btn.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }))
    btn.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))
    btn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    btn.focus()
  })
  await sleep(900)
  const offTooltip = await evalInfo(() => {
    const el = document.querySelector('[role="tooltip"]')
    if (!el) return []
    const r = el.getBoundingClientRect()
    return [{ text: (el.textContent || '').trim(), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, filter: getComputedStyle(el).backdropFilter, position: getComputedStyle(el).position }]
  })
  await page.mouse.move(10, 500); await sleep(300)
  await page.click('[contenteditable="true"][role="textbox"]')
  await page.keyboard.type('/')
  await sleep(1000)
  const offSlash = await evalInfo(() => {
    const root = document.querySelector('[data-trigger-menu]')
    if (!root) return null
    const r = root.getBoundingClientRect()
    return { rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, filter: getComputedStyle(root).backdropFilter }
  })
  await shot('session-glass-off')
  result.details.glassOff = { collapse: offCollapse, tooltip: offTooltip, slash: offSlash }
  result.details.coordinateParity = {
    collapse: JSON.stringify(collapse?.rect) === JSON.stringify(offCollapse?.rect) && collapse?.position === offCollapse?.position,
    tooltip: tooltip.length === offTooltip.length && (tooltip.length === 0 || (JSON.stringify(tooltip[0].rect) === JSON.stringify(offTooltip[0].rect) && tooltip[0].position === offTooltip[0].position)),
    slash: JSON.stringify(slash?.root?.rect) === JSON.stringify(offSlash?.rect),
  }
  result.pageErrors = h.pageErrors
} catch (error) {
  result.errors.push(String(error?.stack ?? error))
} finally {
  await h.stop()
}
writeFileSync(`${OUT}/verify-live.json`, JSON.stringify(result, null, 2))
console.log('CHECKS:')
for (const c of result.details.checks ?? []) console.log(`${c.pass ? 'PASS' : 'FAIL'} ${c.name}`)
console.log('COORDINATE PARITY', JSON.stringify(result.details.coordinateParity))
console.log('ERRORS', result.errors, 'PAGE ERRORS', result.pageErrors)
