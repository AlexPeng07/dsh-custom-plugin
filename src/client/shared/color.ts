/**
 * Neutral colour and number helpers shared by the palette, background and glass
 * subsystems. Pure functions with no DOM, store or subsystem imports.
 * @module @alexpeng/dsh-custom-plugin/client/shared/color
 */

/** Clamp a number into an inclusive band. Non-finite values take `min`. */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return value < min ? min : value > max ? max : value
}

/** Parse a #rrggbb (or bare rrggbb) hex colour; malformed input yields the
 * palette's neutral gray rather than throwing. */
export function hexToRgb(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim())
  if (match === null) return [235, 238, 242]
  const value = parseInt(match[1], 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

/** Blend two `#rrggbb` colours; `t = 0` is `a`, `t = 1` is `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  const k = clamp(t, 0, 1)
  const mix = (i: number): number => Math.round(ca[i] * (1 - k) + cb[i] * k)
  return '#' + [mix(0), mix(1), mix(2)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

/** Scale a hex colour's channels by `factor`. */
export function scaleHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex)
  const scale = (v: number): number => Math.max(0, Math.min(255, Math.round(v * factor)))
  return '#' + [scale(r), scale(g), scale(b)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

/** Weighted sRGB luma of a hex colour. */
export function lumaOf(hex: string): number {
  const [r, g, b] = hexToRgb(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Same colour scaled by a lightness factor, as a hex string. */
export function shade(hex: string, factor: number): string {
  return scaleHex(hex, factor)
}

/** Hex colour with an alpha channel, as an `rgba()` string. */
export function rgba(hex: string, alpha: number): string {
  const c = hexToRgb(hex)
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`
}
