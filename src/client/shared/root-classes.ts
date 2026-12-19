/**
 * Root-level class names shared by the appearance, glass and settings surfaces.
 * Keeping one definition makes the entry disposer and every writer agree on the
 * exact names without changing their write order.
 * @module @alexpeng/dsh-custom-plugin/client/shared/root-classes
 */

export const ROOT_CLASS = {
  dark: 'vx-dark',
  light: 'vx-light',
  glassOn: 'vx-glass-on',
  glassOff: 'vx-glass-off',
  liquid: 'vx-liquid',
  bgLive: 'vx-bg-live',
} as const

/** Uninstall cleanup order (kept stable with the pre-refactor disposer). */
export const ROOT_CLASS_CLEANUP_ORDER: readonly string[] = [
  ROOT_CLASS.glassOn,
  ROOT_CLASS.liquid,
  ROOT_CLASS.bgLive,
  ROOT_CLASS.glassOff,
  ROOT_CLASS.dark,
  ROOT_CLASS.light,
]
