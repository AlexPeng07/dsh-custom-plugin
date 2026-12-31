/**
 * Invariant tests over the generated static CSS. The stylesheet is a plain
 * string, so these are string assertions — each one encodes a shipped
 * regression: the 0.7.0 liquid scope bug (`.vx-liquid` selectors that could
 * never match because the class lives on <html>, an ANCESTOR of .vx-root),
 * the pre-overhaul self-drawn palette, and the missing open/close motion.
 * @module @alexpeng/dsh-custom-plugin/tests/styles
 */

import { describe, expect, it } from 'vitest'
import { STATIC_CSS } from '../src/client/styles.ts'

/** Split the stylesheet into `selector { body }` pairs (comments stripped). */
function rules(css: string): Array<{ selector: string; body: string }> {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: Array<{ selector: string; body: string }> = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(stripped)) !== null) out.push({ selector: m[1].trim(), body: m[2] })
  return out
}

describe('STATIC_CSS invariants', () => {
  const all = rules(STATIC_CSS)

  it('is non-empty and structurally balanced', () => {
    expect(STATIC_CSS.length).toBeGreaterThan(1000)
    const stripped = STATIC_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(stripped.split('{').length).toBe(stripped.split('}').length)
  })

  it('never places .vx-liquid after .vx-root in a selector (the 0.7.0 dead-rule bug)', () => {
    for (const rule of all) {
      const liquidAt = rule.selector.indexOf('.vx-liquid')
      const rootAt = rule.selector.indexOf('.vx-root')
      if (liquidAt >= 0 && rootAt >= 0) expect(liquidAt, rule.selector).toBeLessThan(rootAt)
    }
  })

  it('drives every floating surface from one inherited material trio', () => {
    // The material is selected by custom properties, so a surface never needs
    // to know which ancestor carries dark / liquid / off.
    const surface = all.find((r) => r.selector.includes('.vx-glass') && r.selector.includes('.vx-popover') && r.selector.includes('.vx-dialog'))
    expect(surface).toBeDefined()
    expect(surface?.body).toContain('background: var(--vx-mat-fill)')
    expect(surface?.body).toContain('backdrop-filter: var(--vx-mat-filter)')
    expect(surface?.body).toContain('box-shadow: var(--vx-mat-shadow)')
    expect(STATIC_CSS).not.toContain('#7fa4e0')
  })

  it('keeps frost matte and liquid clear, and both translucent', () => {
    // An opaque fill is what made the old materials invisible: a backdrop
    // filter on an opaque element cannot change a pixel.
    expect(STATIC_CSS).toContain('--vx-frost-filter: blur(30px)')
    expect(STATIC_CSS).toContain('rgba(255, 255, 255, .62)')
    expect(STATIC_CSS).toContain('--vx-liquid-filter: blur(6px) saturate(1.20) brightness(1.01)')
    expect(STATIC_CSS).toContain('rgba(248, 250, 253, .52)')
    expect(STATIC_CSS).toContain('rgba(242, 246, 250, .34)')
    expect(STATIC_CSS).not.toContain('--vx-liquid-filter: blur(10px)')
    // Frost carries the noise grain, liquid carries the specular rim.
    const noise = all.find((r) => r.selector.includes('.vx-popover::before'))
    expect(noise?.body).toContain('display: var(--vx-noise-display, none)')
    const rim = all.find((r) => r.selector.includes('.vx-popover::after'))
    expect(rim?.body).toContain('content: var(--vx-rim, none)')
    expect(rim?.body).toContain('var(--vx-rim-bg)')
    // Pointer highlight and directional rim gradients are built on each
    // surface so the surface's own --vx-light-* drives them.
    expect(STATIC_CSS).toContain('radial-gradient(180px circle at var(--vx-light-x, 50%) var(--vx-light-y, 0%), var(--vx-liquid-highlight)')
    expect(STATIC_CSS).toContain('radial-gradient(circle closest-side, var(--vx-base-highlight), transparent 100%)')
    expect(STATIC_CSS).toContain('transform: translate3d(calc(var(--vx-light-x, 50%) - 240px), calc(var(--vx-light-y, 0%) - 240px), 0)')
    expect(STATIC_CSS).toContain('conic-gradient(from var(--vx-light-angle, 140deg) at var(--vx-light-x, 50%) var(--vx-light-y, 0%)')
    // Directional rim has 13 stops and no 1px hard rings on raised cards.
    expect(STATIC_CSS).toContain('calc(var(--vx-rim-alpha) * .78)')
    expect(STATIC_CSS).not.toContain('inset 0 0 0 1px rgba(255, 255, 255, .46)')
    expect(STATIC_CSS).not.toContain('0 0 0 .5px rgba(18, 28, 45, .22)')
    // The shared displacement filter is gone: the engine installs a
    // per-surface one now.
    expect(STATIC_CSS).not.toContain('url(#vx-lg)')
  })

  it('turns the material off completely when glass is off', () => {
    const off = all.find((r) => r.selector === '.vx-glass-off')
    expect(off?.body).toContain('--vx-mat-filter: none')
    expect(off?.body).toContain('--vx-rim: none')
    expect(off?.body).toContain('--vx-noise-display: none')
    // The fill token must resolve on the surface, never on :root: the host
    // applies its tokens as inline properties on <body>, so a var() declared at
    // the root falls back to white and dark mode paints white panels.
    expect(off?.body).not.toContain('--vx-mat-fill')
    const fill = all.find((r) => r.selector.includes('.vx-glass-off .vx-popover'))
    expect(fill?.body).toContain('var(--dsw-alias-bg-layer-3')
    // The settings page carries the class on itself in a separate document.
    expect(fill?.selector).toContain('.vx-glass-off.vx-settings-page')
  })

  it('falls back to an absolute opaque fill, never a token the glass set lowers', () => {
    // Both fallbacks run while the tokens themselves are translucent.
    expect(STATIC_CSS).toContain('--vx-opaque-fill: #ffffff')
    expect(STATIC_CSS).toContain('--vx-opaque-fill: #232324')
    const reduced = all.filter((r) => r.selector.includes('[data-vx-glass]') && r.body.includes('backdrop-filter: none'))
    expect(reduced.some((r) => r.body.includes('var(--vx-opaque-fill') || r.body.includes('var(--vx-opaque-fill, #fff)'))).toBe(true)
    expect(reduced.every((r) => !r.body.includes('var(--dsw-alias-bg-layer-3'))).toBe(true)
  })

  it('gives the host surfaces a per-kind blur budget and an ambient layer', () => {
    const host = all.find((r) => r.selector === '[data-vx-glass]')
    expect(host?.body).toContain('backdrop-filter: var(--vx-host-filter)')
    const surface = all.find((r) => r.selector === "[data-vx-glass='surface']")
    expect(surface?.body).toContain('--vx-host-filter: none')
    // Persistent shells take no backdrop-filter at all: it would become the
    // containing block of the host's fixed-position sidebar toggle and shift
    // the button (live report). Fill + rim still carry the material.
    const shellRules = all.filter((r) => (r.selector.includes("[data-vx-glass='sidebar']") || r.selector.includes("[data-vx-glass='panel']")) && r.body.includes('--vx-host-filter'))
    expect(shellRules.length).toBeGreaterThan(0)
    for (const rule of shellRules) expect(rule.body, rule.selector).toContain('--vx-host-filter: none')
    // The sidebar/panel exclusion is repeated after the floating rule (a large
    // host dialog is classified as a floating panel); every matching rule must
    // still resolve to `none`, never a blur.
    const shellFilterRules = all.filter((r) => r.body.includes('--vx-host-filter') && (r.selector.includes("[data-vx-glass='sidebar']") || r.selector.includes("[data-vx-glass='panel']")))
    expect(shellFilterRules.length).toBeGreaterThanOrEqual(2)
    for (const rule of shellFilterRules) expect(rule.body, rule.selector).toContain('--vx-host-filter: none')
    const liquidCard = all.find((r) => r.selector.startsWith('.vx-liquid') && r.selector.includes("[data-vx-glass='card']"))
    // Raised cards are static glass in liquid (ring + shadow + pointer
    // highlight) with no backdrop-filter; a 75k card lens/filter dropped fps.
    expect(liquidCard?.body).toContain('--vx-host-filter: none')
    // Structural shells are explicitly filter-free even under liquid.
    expect(STATIC_CSS).toContain("[data-conversation-scroll],\n[data-composer-seat],\n[data-dockkit-pane],\n[data-dockkit-float],")
    expect(STATIC_CSS).toContain('backdrop-filter: none !important')
    // Composer follows the host's official menu tokens and adds the liquid
    // raised family on top: cool fill, bevel/top light, directional rim and a
    // composited pointer highlight, without a second backdrop-filter.
    const composer = all.find((r) => r.selector.includes("[data-vx-glass='composer']"))
    expect(composer?.body).toContain('--vx-host-filter: var(--dsw-menu-backdrop-filter)')
    expect(composer?.body).toContain('background-color: var(--dsw-specific-menu)')
    const composerLiquid = all.find((r) => r.selector === ".vx-liquid [data-vx-glass='composer']")
    expect(composerLiquid?.body).toContain('background-image: var(--vx-composer-fill)')
    expect(composerLiquid?.body).toContain('box-shadow: var(--vx-composer-shadow)')
    expect(composerLiquid?.body).not.toMatch(/(^|\n)\s*-?webkit-?backdrop-filter\s*:|(^|\n)\s*backdrop-filter\s*:/)
    const composerLight = all.find((r) => r.selector === ".vx-liquid [data-vx-glass='composer']::before")
    expect(composerLight?.body).toContain('radial-gradient(240px circle at var(--vx-light-x, 50%) var(--vx-light-y, 0%), var(--vx-base-highlight)')
    expect(composerLight?.body).toContain('inset: 0')
    expect(composerLight?.body).toContain('pointer-events: none')
    const composerRim = all.find((r) => r.selector === ".vx-liquid [data-vx-glass='composer']::after")
    expect(composerRim?.body).toContain('background: var(--vx-rim-bg)')
    expect(composerRim?.body).toContain('pointer-events: none')
    // The unified plugin raised family: small buttons get fill + rim, inputs
    // get the raised fill/shadow, cards get the raised fill/top light/rim,
    // and rows stay flat with composited hover.
    expect(all.find((r) => r.selector === '.vx-liquid .vx-input,\n.vx-liquid .vx-textarea')?.body).toContain('background-image: var(--vx-input-fill)')
    expect(all.find((r) => r.selector === '.vx-liquid .vx-prompt-card,\n.vx-liquid .vx-format-card,\n.vx-liquid .vx-count-cell')?.body).toContain('box-shadow: var(--vx-raised-shadow)')
    expect(all.find((r) => r.selector === '.vx-liquid .vx-prompt-card::after,\n.vx-liquid .vx-format-card::after,\n.vx-liquid .vx-count-cell::after')?.body).toContain('background: var(--vx-rim-bg-static)')
    expect(all.find((r) => r.selector === '.vx-liquid .vx-list-item::before,\n.vx-liquid .vx-prompt-row::before,\n.vx-liquid .vx-folder-head::before,\n.vx-liquid .vx-item-row::before,\n.vx-liquid .vx-settings-nav-item::before')?.body).toContain('transition: opacity .1s')
    // Header action buttons and message-content buttons stay flat in liquid
    // (no raised fill/shadow/rim); container-level small buttons above keep the
    // raised family.
    for (const rule of all) {
      if (!rule.selector.includes('.vx-liquid')) continue
      for (const inline of ['.vx-header-btn', '.vx-balance-text', '.vx-chip', '.vx-mmd-btn', '.md-code-block button']) {
        if (rule.selector.includes(inline) && !rule.selector.includes('::after')) {
          expect(rule.body, rule.selector).not.toMatch(/--vx-btn-fill|--vx-rim-bg|linear-gradient|box-shadow:\s*var\(/)
        }
      }
    }
    const flatInline = all.find((r) => r.selector === '.vx-liquid .vx-header-btn,\n.vx-liquid .vx-balance-text,\n.vx-liquid .vx-chip,\n.vx-liquid .vx-mmd-btn,\n.vx-liquid .md-code-block button')
    expect(flatInline?.body).toContain('background-image: none')
    expect(flatInline?.body).toContain('box-shadow: none')
    expect(STATIC_CSS).not.toContain('.vx-liquid .vx-header-btn::after')
    expect(STATIC_CSS).not.toContain('.vx-liquid .vx-balance-text::after')
    expect(STATIC_CSS).not.toContain('.vx-liquid .vx-chip::after')
    expect(STATIC_CSS).not.toContain('.vx-liquid .vx-mmd-btn::after')
    const lum = (hex: string): number => {
      const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!
    }
    expect(lum('#666b73')).toBeGreaterThan(lum('#61666b')) // tertiary lighter than secondary
    expect(lum('#61666b')).toBeGreaterThan(lum('#0f1115')) // secondary lighter than primary
    // Light liquid raises contrast with a narrow glyph stroke on secondary/
    // tertiary small copy only; primary copy has no stroke/shadow, buttons
    // stay transparent flat (no surface shadow/rim/gradient/fill), hover
    // returns to primary, and tertiary stays lighter than secondary.
    expect(lum('#53585f')).toBeGreaterThan(lum('#0f1115')) // still clearly softer than primary
    expect(lum('#53585f')).toBeLessThan(lum('#61666b'))
    expect(STATIC_CSS).toContain('.vx-liquid:not(.vx-dark) .vx-chip,\n.vx-liquid:not(.vx-dark) .vx-mmd-btn:not(.active) {\n  background-color: transparent;\n  color: #53585f;\n  -webkit-text-stroke: 1.5px rgba(255, 255, 255, .85);\n  paint-order: stroke fill;\n}')
    expect(STATIC_CSS).toContain('.vx-liquid:not(.vx-dark) .vx-chip svg {\n  filter: drop-shadow(0 0 1px rgba(255, 255, 255, .35));\n}')
    expect(STATIC_CSS).toContain('.vx-liquid:not(.vx-dark) .vx-chip:hover {\n  background-color: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));\n  color: var(--dsw-alias-label-primary, #1b1b1c);\n}')
    expect(STATIC_CSS).toContain('.vx-liquid:not(.vx-dark) .vx-mmd-btn:not(.active):hover {\n  background-color: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));\n}')
    expect(STATIC_CSS).toContain(".vx-liquid:not(.vx-dark) [data-vx-glass='sidebar'] {\n  --dsw-alias-label-tertiary: #666b73;\n}")
    expect(STATIC_CSS).toContain(".vx-liquid:not(.vx-dark) [data-vx-glass='sidebar'] [data-sidebar-workspace-header] > span,\n.vx-liquid:not(.vx-dark) [data-vx-glass='sidebar'] [class*='_time'],\n.vx-liquid:not(.vx-dark) [data-vx-glass='sidebar'] .vx-foot-label {\n  -webkit-text-stroke: 1.5px rgba(255, 255, 255, .85);\n  paint-order: stroke fill;\n}")
    expect(STATIC_CSS).not.toContain('text-shadow')
    expect(STATIC_CSS).not.toContain('3.5px')
    expect(STATIC_CSS).not.toContain('#484d54')
    expect(STATIC_CSS).not.toContain('#33383f')
    // No backing blocks/scrims, no white button fills, no stroke on the whole
    // sidebar or footer button (which would catch primary copy/icons).
    expect(STATIC_CSS).not.toContain("[data-slot='sidebar.footer.action']")
    expect(STATIC_CSS).not.toContain(".vx-liquid:not(.vx-dark) [data-vx-glass='sidebar'] .vx-foot-btn")
    expect(STATIC_CSS).not.toContain('background-color: rgba(255, 255, 255')
    expect(STATIC_CSS).not.toContain('rgba(255, 255, 255, .82)')
    // Floating layers are above content, not above the animated background.
    expect(all.find((r) => r.selector === '.vx-glass-on [data-vx-glass-float]')?.body).toContain('blur(24px)')
    expect(all.find((r) => r.selector === '.vx-liquid [data-vx-glass-float]')?.body).toContain('var(--vx-liquid-filter)')
    // Every tagged surface can take the rim through either pseudo-element.
    expect(STATIC_CSS).toContain("[data-vx-glass-rim='after']::after")
    expect(STATIC_CSS).toContain("[data-vx-glass-rim='before']::before")
    // A sheet inside a glassed host panel (or the host settings dialog that
    // owns it) must not stack another fill or a second backdrop pass.
    const nested = all.find((r) => r.selector.includes('[data-vx-glass] .vx-settings-page'))
    expect(nested?.body).toContain('background: none')
    expect(nested?.body).toContain('box-shadow: none')
    expect(nested?.body).toContain('backdrop-filter: none !important')
    expect(nested?.selector).toContain("[role='dialog'][data-shortcut-modal='settings'] .vx-settings-page")
    const ambient = all.find((r) => r.selector === '.vx-ambient')
    expect(ambient?.body).toContain('z-index: -1')
    expect(ambient?.body).toContain('pointer-events: none')
  })

  it('keeps liquid base shells clean while floating host panels keep their material', () => {
    const clean = all.find((r) => r.selector.includes("[data-vx-glass='surface']:not([data-vx-glass-float])")
      && r.selector.includes("[data-vx-glass='panel']:not([data-vx-glass-float])"))
    expect(clean?.selector).toContain('.vx-liquid')
    expect(clean?.body).toContain('background: none !important')
    expect(clean?.body).toContain('box-shadow: none !important')
    expect(clean?.body).not.toContain('--vx-base-fill')
    expect(clean?.body).not.toContain('--vx-host-shell-shadow')
    // A floating host panel (settings dialog) is a modal surface and must not
    // be flattened by the clean base rule.
    const floating = all.find((r) => r.selector.includes("[data-vx-glass='panel'][data-vx-glass-float]"))
    expect(floating?.selector).toContain('.vx-liquid')
    expect(floating?.body).toContain('background-image: var(--vx-base-fill)')
    expect(floating?.body).toContain('box-shadow: var(--vx-host-shell-shadow)')
  })

  it('materializes the settings dialog on the first frame without waiting for an engine tag', () => {
    // The opening settings dialog is painted before the throttled engine scan
    // can tag it; the stable host selector + existing root material class must
    // already give it the exact tagged pane (liquid fill/shadow, frost blur).
    const liquid = all.find((r) => r.selector.startsWith(".vx-liquid [role='dialog'][data-shortcut-modal='settings']") && r.selector.endsWith("'settings']") && r.body.includes('--vx-base-fill'))
    expect(liquid?.selector).not.toContain('data-vx-glass')
    expect(liquid?.body).toContain('background-image: var(--vx-base-fill)')
    expect(liquid?.body).toContain('box-shadow: var(--vx-host-shell-shadow)')
    const frost = all.find((r) => r.selector.includes(".vx-glass-on:not(.vx-liquid) [role='dialog'][data-shortcut-modal='settings']"))
    expect(frost?.body).toContain('blur(24px) saturate(1.35)')
    expect(frost?.body).toContain('backdrop-filter: var(--vx-host-filter)')
  })

  it('gives dialogs the same material as the floating surfaces', () => {
    const dialog = all.find((r) => r.selector === '.vx-dialog')
    expect(dialog).toBeDefined()
    // The base rule keeps the layout only; the material comes from the shared
    // rule above, which is why no fill is declared here.
    expect(dialog?.body).not.toContain('background:')
    // Dialogs follow the host Modal radius (panel 28px) in both materials.
    expect(dialog?.body).toContain('border-radius: var(--dsw-radius-panel, 28px)')
    expect(STATIC_CSS).not.toContain('calc(var(--dsw-radius-xl')
    const mask = all.find((r) => r.selector === '.vx-dialog-mask')
    expect(mask?.body).toContain('var(--dsw-alias-bg-mask-1')
    expect(mask?.body).not.toContain('backdrop-filter')
  })

  it('keeps the floating backdrop chain stable while the pointer is moving', () => {
    // Motion must never swap the filter chain: a frozen backdrop-filter override
    // rebuilt the filter chain and re-rasterized the backdrop on every move.
    expect(all.some((r) => r.selector === '.vx-liquid [data-vx-glass-frozen]')).toBe(false)
    expect(STATIC_CSS).not.toContain('backdrop-filter: blur(4px) !important')
    // Row hover inside the moving surface uses an instant composited opacity
    // switch (no transition) so sweeping the list cannot repaint the dialog.
    const row = all.find((r) => r.selector === '.vx-liquid [data-vx-glass-frozen] .vx-list-item')
    expect(row?.body).toContain('transition: none !important')
    expect(row?.body).toContain('isolation: isolate')
    const hover = all.find((r) => r.selector.includes("[data-vx-glass-frozen] .vx-list-item:not(.on)"))
    expect(hover?.body).toContain('background: transparent !important')
    const pseudo = all.find((r) => r.selector === '.vx-liquid [data-vx-glass-frozen] .vx-list-item::before')
    expect(pseudo?.body).toContain('opacity: 0')
    expect(pseudo?.body).toContain('transition: none !important')
    expect(pseudo?.body).not.toContain('transition: opacity')
    expect(pseudo?.body).toContain('will-change: opacity')
    expect(pseudo?.body).toContain('z-index: -1')
    expect(all.find((r) => r.selector === '.vx-liquid [data-vx-glass-frozen] .vx-list-item:hover::before')?.body).toContain('opacity: 1')
  })

  it('does not paint a diagonal sweep on settings cards', () => {
    expect(STATIC_CSS).not.toContain('115deg')
    expect(STATIC_CSS).not.toContain('background-position: 120% 0')
    const cardBefore = all.find((r) => r.selector === '.vx-liquid .vx-settings-page.vx-glass-on .vx-card::before')
    expect(cardBefore?.body).toContain('--vx-liquid-card-top-light')
    expect(cardBefore?.body).toContain('--vx-liquid-card-fill')
    expect(cardBefore?.body).not.toContain('linear-gradient(115deg')
  })

  it('ships entrance/exit motion for every floating surface', () => {
    expect(STATIC_CSS).toContain('@keyframes vx-pop-in')
    expect(STATIC_CSS).toContain('@keyframes vx-pop-out')
    expect(STATIC_CSS).toContain('@keyframes vx-dialog-in')
    expect(STATIC_CSS).toContain('@keyframes vx-toast-in')
    expect(all.some((r) => r.selector === ".vx-popover[data-state='open']")).toBe(true)
    expect(all.some((r) => r.selector === ".vx-popover[data-state='closed']")).toBe(true)
    expect(all.some((r) => r.selector === ".vx-dialog[data-state='closed']")).toBe(true)
    expect(all.some((r) => r.selector === ".vx-dialog-mask[data-state='closed']")).toBe(true)
  })

  it('lets the pointer light properties inherit so pseudo-element highlights follow the pointer', () => {
    expect(STATIC_CSS).toContain("@property --vx-light-x { syntax: '<length-percentage>'; inherits: true; initial-value: 50%; }")
    expect(STATIC_CSS).toContain("@property --vx-light-y { syntax: '<length-percentage>'; inherits: true; initial-value: 0%; }")
    expect(STATIC_CSS).toContain("@property --vx-light-angle { syntax: '<angle>'; inherits: true; initial-value: 140deg; }")
  })

  it('aligns settings/card/nav/list geometry with the host semantic tokens', () => {
    const page = all.find((r) => r.selector === '.vx-settings-page')
    expect(page?.body).toContain('border-radius: var(--dsw-radius-panel, 28px)')
    expect(page?.body).toContain('padding: 24px')
    const card = all.find((r) => r.selector === '.vx-card')
    expect(card?.body).toContain('border-radius: var(--dsw-radius-xl, 20px)')
    expect(card?.body).toContain('padding: 16px')
    expect(all.find((r) => r.selector === '.vx-settings-nav-item')?.body).toContain('border-radius: var(--dsw-radius-md, 12px)')
    for (const selector of ['.vx-list-item', '.vx-prompt-row', '.vx-folder-head', '.vx-item-row']) {
      expect(all.find((r) => r.selector === selector)?.body, selector).toContain('border-radius: var(--dsw-radius-md, 12px)')
    }
  })

  it('maps plugin control heights to the host selector/input/small-button semantics', () => {
    // Host: primary/secondary button 36px, small button 28px, text input 32px,
    // dropdown selector 36px, row action 24px, compact toggle 28px. Inputs are
    // content-box in UA CSS, so the explicit border-box is what makes the
    // rendered height match the host (42px -> 32px).
    const button = all.find((r) => r.selector === '.vx-button')
    expect(button?.body).toContain('box-sizing: border-box')
    expect(button?.body).toContain('min-height: 36px')
    expect(button?.body).toContain('padding: 0 14px')
    expect(all.find((r) => r.selector === '.vx-button-sm')?.body).toContain('min-height: 28px')
    expect(all.find((r) => r.selector === '.vx-button-sm')?.body).toContain('padding: 0 10px')
    const input = all.find((r) => r.selector === '.vx-input')
    expect(input?.body).toContain('box-sizing: border-box')
    expect(input?.body).toContain('min-height: 32px')
    expect(all.find((r) => r.selector === '.vx-select')?.body).toContain('min-height: 36px')
    expect(all.find((r) => r.selector === '.vx-btn')?.body).toContain('min-height: 28px')
    expect(all.find((r) => r.selector === '.vx-btn-sm')?.body).toContain('min-height: 24px')
    expect(all.find((r) => r.selector === '.vx-segmented-item')?.body).toContain('min-height: 28px')
    // Multi-line textarea keeps its previous rendered height (content-box).
    expect(all.find((r) => r.selector === '.vx-textarea')?.body).toContain('box-sizing: content-box')
  })

  it('aligns control radii with the host semantic scale and the input padding to 0 10', () => {
    // Host 0.3.0-rc.4: 36px button/select and 32px input/textarea use radius
    // 12px; 28px buttons stay 8px; 24px inline actions stay in 4-8px.
    const button = all.find((r) => r.selector === '.vx-button')
    expect(button?.body).toContain('border-radius: var(--dsw-radius-md, 12px)')
    const input = all.find((r) => r.selector === '.vx-input')
    expect(input?.body).toContain('border-radius: var(--dsw-radius-md, 12px)')
    expect(input?.body).toContain('padding: 0 10px')
    // .vx-select and .vx-textarea inherit the 12px radius from .vx-input.
    expect(all.find((r) => r.selector === '.vx-select')?.body).not.toContain('border-radius')
    expect(all.find((r) => r.selector === '.vx-textarea')?.body).not.toContain('border-radius')
    expect(all.find((r) => r.selector === '.vx-button-sm')?.body).toContain('border-radius: var(--dsw-radius-sm, 8px)')
    expect(all.find((r) => r.selector === '.vx-icon-button')?.body).toContain('border-radius: var(--dsw-radius-sm, 8px)')
    expect(all.find((r) => r.selector === '.vx-btn')?.body).toContain('border-radius: var(--dsw-radius-sm, 8px)')
    // The 24px inline rename input inherits .vx-input, so it re-pins 8px.
    const rename = all.find((r) => r.selector === '.vx-rename-input')
    expect(rename?.body).toContain('border-radius: var(--dsw-radius-sm, 8px)')
    expect(rename?.body).toContain('padding: 2px 6px')
  })

  it('aligns card stroke/shadow with the host settings card and keeps liquid material shadow', () => {
    const card = all.find((r) => r.selector === '.vx-card')
    expect(card?.body).toContain('box-sizing: border-box')
    expect(card?.body).toContain('border: 1px solid var(--dsw-alias-settings-card-stroke, rgba(0, 0, 0, .16))')
    expect(card?.body).toContain('box-shadow: none')
    expect(all.find((r) => r.selector === '.vx-settings-page.vx-glass-on .vx-card')?.body).toContain('box-shadow: none')
    expect(all.find((r) => r.selector === '.vx-settings-page.vx-glass-off .vx-card')?.body).toContain('box-shadow: none')
    // Liquid raised shadow is part of the material hierarchy (spec 3.0/3.3),
    // so the host border is added without deleting the shadow/bevel.
    const liquidCard = all.find((r) => r.selector === '.vx-liquid .vx-settings-page.vx-glass-on .vx-card')
    expect(liquidCard?.body).toContain('box-shadow: var(--vx-liquid-card-shadow)')
  })

  it('fades the host settings panel in with the host Modal timing and no displacement', () => {
    expect(STATIC_CSS).toContain('@keyframes vx-host-settings-in { from { opacity: 0; } to { opacity: 1; } }')
    expect(STATIC_CSS).toContain('animation: vx-host-settings-in var(--ds-transition-duration, .2s) var(--ds-ease-in-out, ease-in-out) both')
    expect(STATIC_CSS).toContain("[role='dialog'][data-shortcut-modal='settings'],")
    // The fade lives inside the no-preference media block, so reduced motion
    // keeps the host panel un-animated (verified on the live host).
    const noPref = STATIC_CSS.indexOf('@media (prefers-reduced-motion: no-preference)')
    const anim = STATIC_CSS.indexOf('animation: vx-host-settings-in')
    expect(noPref).toBeGreaterThan(-1)
    expect(anim).toBeGreaterThan(noPref)
  })

  it('gates cold-start plugin UI and reveals it only under no-preference motion', () => {
    expect(STATIC_CSS).toContain('html.vx-boot-pending .vx-root,')
    expect(STATIC_CSS).toContain('html.vx-boot-pending .vx-foot-btn,')
    expect(STATIC_CSS).toContain('html.vx-boot-pending .vx-header-btn,')
    expect(STATIC_CSS).toContain('html.vx-boot-pending .vx-settings-page { opacity: 0 !important; pointer-events: none !important; }')
    expect(STATIC_CSS).toContain('@keyframes vx-boot-reveal')
    expect(STATIC_CSS).toContain('@media (prefers-reduced-motion: no-preference)')
    expect(STATIC_CSS).toContain('html.vx-boot-reveal .vx-root,')
    expect(STATIC_CSS).toContain('animation: vx-boot-reveal .14s var(--vx-ease-out) both')
    expect(all.find((r) => r.selector === '.vx-bg')?.body).toContain('animation: vx-layer-in .18s var(--vx-ease-out)')
    expect(all.find((r) => r.selector === '.vx-ambient')?.body).toContain('animation: vx-layer-in .18s var(--vx-ease-out)')
  })

  it('honours prefers-reduced-motion and freezes the liquid highlight', () => {
    expect(STATIC_CSS).toContain('@media (prefers-reduced-motion: reduce)')
    expect(STATIC_CSS).toContain('animation: none !important')
    expect(STATIC_CSS).toContain('transition: none !important')
    expect(STATIC_CSS).toContain('--vx-light-x: 14% !important')
    expect(STATIC_CSS).toContain('--vx-light-y: -12% !important')
  })

  it('shares one head/body/foot shell across every anchored card', () => {
    const popover = all.find((r) => r.selector === '.vx-popover')
    expect(popover?.body).toContain('display: flex')
    expect(popover?.body).toContain('overflow: hidden')
    // Popovers follow the host menu radius (lg 16px) in both materials. The
    // radius also feeds the liquid filter's geometry, so losing it produced a
    // square card and an r0 lens on the live Desktop host.
    expect(popover?.body).toContain('border-radius: var(--dsw-radius-lg, 16px)')
    expect(STATIC_CSS).not.toContain('calc(var(--dsw-radius-lg')
    expect(all.find((r) => r.selector === '.vx-pop-head')?.body).toContain('padding: 12px 14px 6px')
    expect(all.find((r) => r.selector === '.vx-pop-body')?.body).toContain('overflow: auto')
    expect(all.find((r) => r.selector === '.vx-pop-body')?.body).toContain('padding: 4px 14px 10px')
    expect(all.find((r) => r.selector === '.vx-pop-foot')?.body).toContain('border-top')
    // Cards that still carry their own shell drift away from the shared one.
    expect(STATIC_CSS).not.toContain('vx-balance-body')
    expect(STATIC_CSS).not.toContain('vx-folders-body')
    expect(STATIC_CSS).not.toContain('vx-quick-panel')
    expect(STATIC_CSS).not.toContain('vx-panel-head')
  })

  it('keeps plugin header buttons on the native chip inset so the row gaps match', () => {
    // The session header actions row is one 10px-gap flex row and the native
    // agent-preset chip right-insets its label by 2px. The shared button rule's
    // 10px side padding made the gap between our two buttons 9px wider than
    // the gap before the first; the override must keep matching the chip.
    const button = all.find((r) => r.selector === '.vx-header-btn')
    expect(button?.body).toContain('padding: 3px 2px')
  })

  it('does not re-implement the light/dark palettes with media queries', () => {
    expect(STATIC_CSS).not.toContain('@media (prefers-color-scheme: dark)')
  })

  it('keeps duplicate top-level selectors merged and the rim comment current', () => {
    expect(STATIC_CSS).not.toContain('cyan / magenta')
    const selectors = all.map((rule) => rule.selector)
    expect(selectors.filter((s) => s === '.vx-settings-page')).toHaveLength(1)
    expect(selectors.filter((s) => s === '.vx-header-btn')).toHaveLength(1)
    expect(selectors.some((s) => s === '.vx-table th')).toBe(true)
    expect(selectors.some((s) => s === '.vx-table td')).toBe(true)
    expect(all.some((r) => /^\.vx-toast-action\s*,\s*\.vx-toast-close$/.test(r.selector))).toBe(false)
    expect(all.some((r) => /^\.vx-table th\s*,\s*\.vx-table td$/.test(r.selector))).toBe(false)
  })

  it('never ships a font shorthand without a family', () => {
    // A `font:` shorthand that stops at the size (or omits the family) is
    // invalid and breaks wherever it is fed to the CSSOM / document.fonts.
    // Weight + size + optional line-height must be followed by a family.
    for (const rule of all) {
      for (const match of rule.body.matchAll(/(?:^|;)\s*font\s*:\s*([^;]+)/g)) {
        const value = match[1].trim()
        expect(value, `${rule.selector} { font: ${value} }`).not.toBe('')
        const family = value
          .replace(/^(?:italic|oblique|normal|small-caps|bold|bolder|lighter|[1-9]00)\s+/i, '')
          .replace(/^(?:[1-9]00|normal)\s+/i, '')
          .replace(/^[\d.]+(?:px|em|rem|pt|%)(?:\s*\/\s*[\d.]+(?:px|em|rem|pt|%)?)?\s*/i, '')
          .trim()
        expect(family, `${rule.selector} { font: ${value} }`).not.toBe('')
      }
    }
  })

  it('carries no retired class names', () => {
    expect(STATIC_CSS).not.toContain('vx-dots')
    expect(STATIC_CSS).not.toContain('vx-timeline')
    expect(STATIC_CSS).not.toContain('vx-modal')
    expect(STATIC_CSS).not.toContain('vx-toasts')
  })
})
