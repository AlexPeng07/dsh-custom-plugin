/**
 * Unit tests for the palette dark-ramp derivation: dark mode reuses the 20
 * light families by keeping hue and saturation and dropping lightness, so a
 * wrong hue or a too-bright canvas would be visible immediately.
 * @module dsh-custom-plugin/tests/palette
 */

import { describe, expect, it } from 'vitest'
import { appearanceTokenKey, DARK_CANVAS_LIGHTNESS, DARK_SATURATION_SCALE, PALETTE, paletteFamily, paletteTint, toDarkRamp } from '../src/client/palette.ts'
import { BG_PALETTE_NAMES } from '../src/protocol.ts'

function hslOf(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (m === null) throw new Error('not a 6-digit hex: ' + hex)
  const v = parseInt(m[1], 16)
  const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => c / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
  else if (max === g) h = ((b - r) / d + 2) / 6
  else h = ((r - g) / d + 4) / 6
  return [h, s, l]
}

describe('palette dark ramp', () => {
  it('keeps every family on the dark canvas ramp with its hue intact', () => {
    for (const [name, light] of PALETTE) {
      const dark = toDarkRamp(light, DARK_CANVAS_LIGHTNESS)
      const [hIn, sIn] = hslOf(light)
      const [hOut, sOut, lOut] = hslOf(dark)
      // Hue must survive where the compressed tint is still visible. The
      // tolerance absorbs 8-bit quantization: at S≈0.06 / L≈0.12 a channel
      // step of ±1 shifts the measured hue by ~0.03, while a real hue error
      // (swapped channels, lost family) drifts by 0.2 or more.
      if (sOut > 0.05) expect(Math.abs(hOut - hIn)).toBeLessThan(0.04)
      expect(Math.abs(lOut - DARK_CANVAS_LIGHTNESS)).toBeLessThan(0.01)
      // Saturation is compressed (warm hues must not glare on dark) but a
      // tint survives so families stay distinguishable.
      expect(sOut).toBeGreaterThan(0)
      expect(sOut).toBeLessThanOrEqual(sIn * DARK_SATURATION_SCALE + 0.02)
      expect(sOut).toBeLessThan(0.25)
      expect(name.length).toBeGreaterThan(0)
    }
  })

  it('produces dark, readable canvas values', () => {
    for (const [, light] of PALETTE) {
      const dark = toDarkRamp(light, DARK_CANVAS_LIGHTNESS)
      // All channels far below the light pastel's: it must actually read dark.
      const [, , lOut] = hslOf(dark)
      expect(lOut).toBeLessThan(0.2)
    }
  })

  it('clamps out-of-range lightness and degrades invalid input to the default family', () => {
    // Invalid input falls back to the install default's family (天青灰), still
    // landing exactly on the requested dark-ramp lightness.
    const neutral = toDarkRamp('not-a-color', DARK_CANVAS_LIGHTNESS)
    const [, , l] = hslOf(neutral)
    expect(Math.abs(l - DARK_CANVAS_LIGHTNESS)).toBeLessThan(0.02)
    expect(toDarkRamp('#ffffff', 5).slice(1)).toMatch(/^[0-9a-f]{6}$/)
  })
})

describe('palette family selection', () => {
  it('keeps the shared palette-name list aligned with the client swatches', () => {
    expect(BG_PALETTE_NAMES).toEqual(PALETTE.map((entry) => entry[0]))
  })

  it('stays neutral for default and unknown names instead of falling back to a colour', () => {
    expect(paletteFamily('default')).toBeNull()
    expect(paletteFamily(undefined)).toBeNull()
    expect(paletteFamily('no-such-family')).toBeNull()
    expect(paletteFamily('天青灰')).not.toBeNull()
    expect(paletteTint('天青灰', false)).toBe('#E9EBEE')
  })
})

describe('appearance token key', () => {
  it('separates the override shapes and folds material and backdrop into the key', () => {
    // No palette: the key still names the family slot, because the painter now
    // installs the glass token set for the neutral family too.
    expect(appearanceTokenKey('default', 'off')).toBe('neutral|glass:off|backdrop:0')
    expect(appearanceTokenKey(undefined, 'off')).toBe('neutral|glass:off|backdrop:0')
    // The two materials are different token sets, so they must never collide.
    expect(appearanceTokenKey('default', 'frost')).toBe('neutral|glass:frost|backdrop:0')
    expect(appearanceTokenKey('default', 'liquid')).toBe('neutral|glass:liquid|backdrop:0')
    // A mounted renderer needs the low-alpha backdrop set whether glass is on
    // or off: the shell's stacked surfaces multiply the ink away otherwise.
    expect(appearanceTokenKey('default', 'off', true)).toBe('neutral|glass:off|backdrop:1')
    expect(appearanceTokenKey('default', 'frost', true)).toBe('neutral|glass:frost|backdrop:1')
    // A family carries every dimension, because the material and the backdrop
    // each change the alpha form of the very same values.
    expect(appearanceTokenKey('雾蓝', 'off')).toBe('palette:雾蓝|glass:off|backdrop:0')
    expect(appearanceTokenKey('雾蓝', 'frost')).toBe('palette:雾蓝|glass:frost|backdrop:0')
    expect(appearanceTokenKey('雾蓝', 'liquid', true)).toBe('palette:雾蓝|glass:liquid|backdrop:1')
  })

  it('is stable for an unchanged configuration and moves with every input it reads', () => {
    // Stability is the whole point: a repaint with the same cfg must not
    // re-register tokens (that reparses the shell's variables).
    for (const [name] of PALETTE) {
      expect(appearanceTokenKey(name, 'frost')).toBe(appearanceTokenKey(name, 'frost'))
      expect(appearanceTokenKey(name, 'off', true)).toBe(appearanceTokenKey(name, 'off', true))
      const withoutGlass = appearanceTokenKey(name, 'off')
      expect(withoutGlass).not.toBe(appearanceTokenKey(name, 'frost'))
      expect(withoutGlass).not.toBe(appearanceTokenKey(name, 'liquid'))
      expect(withoutGlass).not.toBe(appearanceTokenKey(name, 'off', true))
      if (name !== PALETTE[0][0]) expect(withoutGlass).not.toBe(appearanceTokenKey(PALETTE[0][0], 'off'))
    }
    expect(appearanceTokenKey('default', 'off')).not.toBe(appearanceTokenKey('default', 'frost'))
    expect(appearanceTokenKey('default', 'off')).not.toBe(appearanceTokenKey('default', 'off', true))
    expect(appearanceTokenKey('默认以外的未知族', 'off')).not.toBe(appearanceTokenKey('default', 'off'))
  })
})
