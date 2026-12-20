/**
 * Single-source drift gate for plugin-owned surfaces.
 *
 * Expectations are derived directly from `PLUGIN_SURFACE_MANIFEST` and
 * `pluginSurfacePolicy`: the manifest selects the surfaces, the policy states
 * their material contract, and this spec verifies the production stylesheet,
 * engine selector derivation and reverse coverage (no unregistered `.vx-*`
 * material surface can be added to styles.ts).
 */
import { describe, expect, it } from 'vitest'
import { PLUGIN_SURFACE_MANIFEST, pluginSurfaceKindOf, pluginSurfaceSelector } from '../src/client/glass/host-surfaces.ts'
import { pluginSurfacePolicy, pluginSurfaceRole } from '../src/client/glass/glass-policy.ts'
import { PLUGIN_SURFACE_SELECTOR } from '../src/client/glass/glass-engine.ts'
import { STATIC_CSS } from '../src/client/styles.ts'

interface CssRule {
  selector: string
  body: string
}

function parseRules(css: string): CssRule[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: CssRule[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = re.exec(clean)) !== null) rules.push({ selector: match[1].trim(), body: match[2] })
  return rules
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stripNot(selector: string): string {
  return selector.replace(/:not\([^)]*\)/g, '')
}

function selectorHasToken(selector: string, token: string): boolean {
  return new RegExp(`${escapeRegExp(token)}(?![\\w-])`).test(stripNot(selector))
}

function classesOf(selector: string): string[] {
  return Array.from(stripNot(selector).matchAll(/\.(vx-[a-z0-9-]+)/g), (m) => m[1])
}

const RULES = parseRules(STATIC_CSS)
const NON_SURFACE_MODIFIERS = new Set(['vx-liquid', 'vx-dark', 'vx-glass-on', 'vx-glass-off', 'vx-root', 'vx-balance-open', 'vx-bg-veil', 'vx-toast-action', 'vx-toast-close'])

/**
 * A material declaration is either a `--vx-*` material token or a literal
 * background/background-image/box-shadow/backdrop-filter value. Host `--dsw-*`
 * design tokens (buttons, masks, drop indicators) are not plugin material;
 * `none` / `transparent` declarations are state resets, not a surface.
 */
function hasMaterialDeclaration(body: string): boolean {
  for (const declaration of body.split(';')) {
    const colon = declaration.indexOf(':')
    if (colon < 0) continue
    const name = declaration.slice(0, colon).trim().toLowerCase()
    const value = declaration.slice(colon + 1).trim().toLowerCase()
    if (value === '') continue
    if (/^--vx-(?:mat-fill|rim-bg|host-filter|composer-fill|composer-shadow|btn-fill|input-fill|raised-fill|raised-shadow|base-fill|liquid-fill)/.test(name)) return true
    const isBox = name === 'background' || name === 'background-image' || name === 'box-shadow' || name === 'backdrop-filter' || name === '-webkit-backdrop-filter'
    if (!isBox) continue
    const normalized = value.replace(/\s*!important\s*$/, '')
    if (normalized === 'none' || normalized === 'transparent' || normalized === 'initial' || normalized === 'inherit' || normalized === 'unset') continue
    // Host design tokens are not plugin material declarations; skip any value
    // driven by a --dsw-* token (including its rgba fallback).
    if (value.includes('var(--dsw-')) continue
    if (name === 'backdrop-filter' || name === '-webkit-backdrop-filter') return true
    if (name === 'box-shadow') return true
    return true
  }
  return false
}

describe('plugin surface manifest drift gate', () => {
  it('derives CSS and engine checks directly from manifest + policy (no duplicate table)', () => {
    const ids = PLUGIN_SURFACE_MANIFEST.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)

    for (const entry of PLUGIN_SURFACE_MANIFEST) {
      const policy = pluginSurfacePolicy(entry.id)
      expect(pluginSurfaceRole(entry.id), `${entry.id} role/policy mismatch`).toBe(policy.role)

      const fake = { matches: (selector: string): boolean => selector === entry.selector } as unknown as Element
      expect(pluginSurfaceKindOf(fake), `${entry.id} manifest lookup`).toBe(entry.id)

      for (const token of entry.selector.split(',').map((part) => part.trim()).filter(Boolean)) {
        expect(STATIC_CSS, `${entry.id} selector missing from CSS: ${token}`).toContain(token)
        const matchToken = stripNot(token)
        const tokenRules = RULES.filter((rule) => selectorHasToken(rule.selector, matchToken) && hasMaterialDeclaration(rule.body))
        const liquidTokenRules = tokenRules.filter((rule) => rule.selector.includes('.vx-liquid'))

        if (policy.fill === 'none') {
          // Flat surfaces stay unfiltered/unfilled in liquid; a material rule
          // here means the policy says flat while CSS paints a material.
          expect(liquidTokenRules, `${entry.id} flat selector has liquid material: ${token}`).toEqual([])
          continue
        }

        expect(tokenRules.length, `${entry.id} selector has no material rule: ${token}`).toBeGreaterThan(0)
        const bodies = tokenRules.map((rule) => rule.body).join('\n')

        switch (policy.fill) {
          case 'host-menu':
            expect(bodies, `${entry.id} composer fill`).toContain('--vx-composer-fill')
            expect(bodies, `${entry.id} composer shadow`).toContain('--vx-composer-shadow')
            break
          case 'floating':
            expect(bodies, `${entry.id} floating fill`).toContain('--vx-liquid-fill')
            break
          case 'base':
            expect(bodies, `${entry.id} base fill`).toContain('--vx-base-fill')
            break
          case 'button':
            expect(bodies, `${entry.id} button fill`).toContain('--vx-btn-fill')
            break
          case 'raised':
            if (policy.rim === 'inset') {
              expect(bodies, `${entry.id} input fill`).toContain('--vx-input-fill')
              expect(bodies, `${entry.id} input shadow`).toContain('--vx-input-shadow')
            } else {
              expect(bodies, `${entry.id} raised fill/shadow`).toMatch(/--vx-(?:raised-(?:fill|shadow)|liquid-card-(?:fill|shadow))/)
            }
            break
        }

        if (policy.rim === 'directional') expect(bodies, `${entry.id} directional rim`).toContain('--vx-rim-bg')
        if (policy.rim === 'static') expect(bodies, `${entry.id} static rim`).toContain('--vx-rim-bg-static')
        if (policy.backdrop === 'floating') expect(bodies, `${entry.id} floating backdrop`).toContain('backdrop-filter')
        if (policy.backdrop === 'host-token') {
          expect(bodies, `${entry.id} host fill token`).toContain('--dsw-specific-menu')
          expect(bodies, `${entry.id} host blur token`).toContain('--dsw-menu-backdrop-filter')
        }
        if (policy.pointerHighlight) expect(bodies, `${entry.id} pointer highlight`).toContain('--vx-light-x')
        if (policy.lens) {
          // Lens-eligible plugin surfaces must be in the engine's derived selector set.
          expect(PLUGIN_SURFACE_SELECTOR, `${entry.id} lens surface missing from engine selector`).toContain(token)
        }
      }
    }
  })

  it('rejects any material-rule .vx-* selector missing from the manifest', () => {
    const registered = new Set<string>()
    for (const entry of PLUGIN_SURFACE_MANIFEST) {
      for (const token of entry.selector.split(',')) {
        for (const cls of classesOf(token)) registered.add(cls)
      }
    }
    const unregistered = new Set<string>()
    for (const rule of RULES) {
      if (!hasMaterialDeclaration(rule.body)) continue
      for (const cls of classesOf(rule.selector)) {
        if (NON_SURFACE_MODIFIERS.has(cls)) continue
        if (!registered.has(cls)) unregistered.add(`.${cls} (in ${rule.selector})`)
      }
    }
    expect(Array.from(unregistered), 'material selectors in styles.ts missing from PLUGIN_SURFACE_MANIFEST').toEqual([])
  })

  it('derives engine selectors from the manifest instead of hardcoding them', () => {
    expect(PLUGIN_SURFACE_SELECTOR).toContain(pluginSurfaceSelector(['popover', 'dialog', 'toast']))
    expect(PLUGIN_SURFACE_SELECTOR).toContain(`${pluginSurfaceSelector(['settings-sheet'])}.vx-glass-on`)
    expect(PLUGIN_SURFACE_SELECTOR).toContain(pluginSurfaceSelector(['settings-card']))
  })
})
