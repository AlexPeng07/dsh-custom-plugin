/**
 * Single-source drift gate for plugin-owned surfaces.
 *
 * `PLUGIN_SURFACE_MANIFEST` (selectors) and `pluginSurfaceRole` /
 * `pluginSurfacePolicy` (roles and optics) drive the glass engine; this spec
 * locks them against the production stylesheet so changing a manifest selector
 * or role cannot silently diverge from the rendered material.
 */
import { describe, expect, it } from 'vitest'
import { PLUGIN_SURFACE_MANIFEST, pluginSurfaceKindOf, pluginSurfaceSelector, type PluginSurfaceKind } from '../src/client/glass/host-surfaces.ts'
import { pluginSurfacePolicy, pluginSurfaceRole, type PluginMaterialRole, type PluginSurfaceBackdrop, type PluginSurfaceFill, type PluginSurfaceRim } from '../src/client/glass/glass-policy.ts'
import { PLUGIN_SURFACE_SELECTOR } from '../src/client/glass/glass-engine.ts'
import { STATIC_CSS } from '../src/client/styles.ts'

interface ExpectedEntry {
  selector: string
  role: PluginMaterialRole
  fill: PluginSurfaceFill
  backdrop: PluginSurfaceBackdrop
  lens: boolean
  rim: PluginSurfaceRim
  pointerHighlight: boolean
  css: string[]
}

const EXPECTED: Record<PluginSurfaceKind, ExpectedEntry> = {
  'settings-sheet': {
    selector: '.vx-settings-page', role: 'base', fill: 'base', backdrop: 'none', lens: false, rim: 'static', pointerHighlight: true,
    css: ['.vx-liquid .vx-settings-page', '--vx-base-fill'],
  },
  'settings-card': {
    selector: '.vx-card', role: 'raised', fill: 'raised', backdrop: 'none', lens: false, rim: 'static', pointerHighlight: false,
    css: ['.vx-liquid .vx-settings-page.vx-glass-on .vx-card::after', '--vx-rim-bg-static'],
  },
  composer: {
    selector: "[data-vx-glass='composer']", role: 'raised', fill: 'host-menu', backdrop: 'host-token', lens: false, rim: 'directional', pointerHighlight: true,
    css: [".vx-liquid [data-vx-glass='composer']", 'background-image: var(--vx-composer-fill)', 'box-shadow: var(--vx-composer-shadow)'],
  },
  popover: {
    selector: '.vx-popover', role: 'floating', fill: 'floating', backdrop: 'floating', lens: true, rim: 'directional', pointerHighlight: true,
    css: ['.vx-liquid .vx-popover', 'radial-gradient(180px circle at var(--vx-light-x'],
  },
  dialog: {
    selector: '.vx-dialog', role: 'floating', fill: 'floating', backdrop: 'floating', lens: true, rim: 'directional', pointerHighlight: true,
    css: ['.vx-liquid .vx-dialog', 'radial-gradient(180px circle at var(--vx-light-x'],
  },
  toast: {
    selector: '.vx-toast', role: 'floating', fill: 'floating', backdrop: 'floating', lens: true, rim: 'directional', pointerHighlight: true,
    css: ['.vx-liquid .vx-toast', 'radial-gradient(180px circle at var(--vx-light-x'],
  },
  'small-button': {
    selector: '.vx-header-btn, .vx-foot-btn, .vx-balance-text, .vx-chip, .vx-mmd-btn, .vx-button-secondary, .vx-button-ghost, .vx-btn:not(.vx-btn-danger), .vx-icon-button, .vx-segmented-item.on',
    role: 'raised', fill: 'button', backdrop: 'none', lens: false, rim: 'static', pointerHighlight: false,
    css: ['.vx-liquid .vx-header-btn', '.vx-liquid .vx-chip', '.vx-liquid .vx-mmd-btn', '--vx-btn-fill'],
  },
  input: {
    selector: '.vx-input, .vx-textarea', role: 'raised', fill: 'raised', backdrop: 'none', lens: false, rim: 'inset', pointerHighlight: false,
    css: ['.vx-liquid .vx-input', '--vx-input-fill'],
  },
  'raised-card': {
    selector: '.vx-prompt-card, .vx-format-card, .vx-count-cell', role: 'raised', fill: 'raised', backdrop: 'none', lens: false, rim: 'static', pointerHighlight: false,
    css: ['.vx-liquid .vx-prompt-card', '--vx-raised-fill'],
  },
  row: {
    selector: '.vx-list-item, .vx-prompt-row, .vx-folder-head, .vx-item-row, .vx-settings-nav-item',
    role: 'flat', fill: 'none', backdrop: 'none', lens: false, rim: 'none', pointerHighlight: false,
    css: ['.vx-liquid .vx-list-item::before', 'transition: opacity .1s'],
  },
  'row-action': {
    selector: '.vx-mini', role: 'flat', fill: 'none', backdrop: 'none', lens: false, rim: 'none', pointerHighlight: false,
    css: ['.vx-mini'],
  },
  table: {
    selector: '.vx-table, .vx-balance-totals', role: 'flat', fill: 'none', backdrop: 'none', lens: false, rim: 'none', pointerHighlight: false,
    css: ['.vx-table', '.vx-balance-totals'],
  },
  empty: {
    selector: '.vx-empty', role: 'flat', fill: 'none', backdrop: 'none', lens: false, rim: 'none', pointerHighlight: false,
    css: ['.vx-empty'],
  },
}

describe('plugin surface manifest drift gate', () => {
  it('locks every manifest selector, policy role and production CSS marker', () => {
    expect(PLUGIN_SURFACE_MANIFEST.map((entry) => entry.id)).toEqual(Object.keys(EXPECTED))
    for (const entry of PLUGIN_SURFACE_MANIFEST) {
      const expected = EXPECTED[entry.id]
      expect(entry.selector, `${entry.id} selector`).toBe(expected.selector)
      expect(pluginSurfaceRole(entry.id), `${entry.id} role`).toBe(expected.role)
      const policy = pluginSurfacePolicy(entry.id)
      expect(policy, `${entry.id} policy`).toEqual({
        role: expected.role,
        fill: expected.fill,
        backdrop: expected.backdrop,
        lens: expected.lens,
        rim: expected.rim,
        pointerHighlight: expected.pointerHighlight,
      })
      for (const marker of expected.css) {
        expect(STATIC_CSS, `${entry.id} missing CSS marker: ${marker}`).toContain(marker)
      }
      const fake = { matches: (selector: string): boolean => selector === entry.selector } as unknown as Element
      expect(pluginSurfaceKindOf(fake), `${entry.id} lookup`).toBe(entry.id)
    }
  })

  it('derives the engine selector set from the manifest instead of hardcoding it', () => {
    expect(PLUGIN_SURFACE_SELECTOR).toContain(pluginSurfaceSelector(['popover', 'dialog', 'toast']))
    expect(PLUGIN_SURFACE_SELECTOR).toContain(`${pluginSurfaceSelector(['settings-sheet'])}.vx-glass-on`)
    expect(PLUGIN_SURFACE_SELECTOR).toContain(pluginSurfaceSelector(['settings-card']))
  })
})
