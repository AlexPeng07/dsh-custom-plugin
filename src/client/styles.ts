/**
 * Static styles for the Custom suite, aligned with the host's design tokens.
 *
 * Injected as one owned <style> tag at install time (removed by the disposer).
 * Every colour, radius, shadow, font and motion value resolves from the host's
 * `--dsw-*` / `--ds-*` tokens, with the shipped fallbacks kept only so the
 * first paint before the theme sheet loads still reads. Class names are global
 * and prefixed `vx-`; they mount into product slots and overlays and must not
 * be CSS-Module scoped.
 * @module @alexpeng/dsh-custom-plugin/client/styles
 */

import { noiseDataUrl } from './glass/glass-tokens.ts'

export const STATIC_CSS = `/* dsh-custom-plugin static styles: host-token design system. */
/* Pointer light coordinates are registered so their 140/120ms interpolation
   works as a pure CSS transition (no per-frame JS loop). They must inherit:
   the highlight and rim pseudo-elements read them from their originating
   surface, and inherits: false froze every ::before/::after at 50% / 0%
   (the engine's inline values never reached the pseudo). */
@property --vx-light-x { syntax: '<length-percentage>'; inherits: true; initial-value: 50%; }
@property --vx-light-y { syntax: '<length-percentage>'; inherits: true; initial-value: 0%; }
@property --vx-light-angle { syntax: '<angle>'; inherits: true; initial-value: 140deg; }
/* Motion tokens live on the document root, not on .vx-root: the settings page
   and the dialogs/toasts it owns render outside our overlay layer, and an
   undefined custom property invalidates the whole animation shorthand there. */
:root {
  --vx-ease: var(--ds-ease-in-out, cubic-bezier(.4, 0, .2, 1));
  --vx-ease-out: cubic-bezier(.16, 1, .3, 1);
  --vx-ease-in: cubic-bezier(.4, 0, 1, 1);
  --vx-dur-open: var(--ds-transition-duration, .2s);
  --vx-dur-pop: .18s;
  --vx-dur-close: .15s;
  --vx-dur-dialog: .22s;
}
.vx-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483000;
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif);
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  line-height: var(--dsw-font-xs-13-line-height, 20px);
  color: var(--dsw-alias-label-primary, #1b1b1c);
  -webkit-font-smoothing: antialiased;
}
/* Cold-start gate: keep plugin-owned UI (overlay root plus the surfaces
   injected into host slots) transparent until applyAppearance() has installed
   the user's material/palette, then reveal with an opacity-only fade (no
   layout shift). A 500ms timeout releases the gate if the state read stalls;
   reduced motion gets the release without the fade. */
html.vx-boot-pending .vx-root,
html.vx-boot-pending .vx-foot-btn,
html.vx-boot-pending .vx-header-btn,
html.vx-boot-pending .vx-balance-wrap,
html.vx-boot-pending .vx-anchor,
html.vx-boot-pending .vx-mmd-wrap,
html.vx-boot-pending .vx-settings-page { opacity: 0 !important; pointer-events: none !important; }
@keyframes vx-boot-reveal { from { opacity: 0; } to { opacity: 1; } }
@keyframes vx-layer-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: no-preference) {
  html.vx-boot-reveal .vx-root,
  html.vx-boot-reveal .vx-foot-btn,
  html.vx-boot-reveal .vx-header-btn,
  html.vx-boot-reveal .vx-balance-wrap,
  html.vx-boot-reveal .vx-anchor,
  html.vx-boot-reveal .vx-mmd-wrap,
  html.vx-boot-reveal .vx-settings-page { animation: vx-boot-reveal .14s var(--vx-ease-out) both; }
}

@keyframes vx-pop-in {
  from { opacity: 0; transform: translateY(var(--vx-pop-shift, 6px)) scale(.97); }
  to { opacity: 1; transform: none; }
}
@keyframes vx-pop-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: translateY(calc(var(--vx-pop-shift, 6px) * .45)) scale(.985); }
}
@keyframes vx-pop-in-liquid {
  from { opacity: 0; transform: translateY(var(--vx-pop-shift, 6px)); }
  to { opacity: 1; transform: none; }
}
@keyframes vx-pop-out-liquid {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: translateY(calc(var(--vx-pop-shift, 6px) * .45)); }
}
@keyframes vx-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes vx-host-settings-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes vx-fade-out { from { opacity: 1; } to { opacity: 0; } }
@keyframes vx-dialog-in {
  from { opacity: 0; transform: translateY(10px) scale(.975); }
  to { opacity: 1; transform: none; }
}
@keyframes vx-dialog-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: translateY(4px) scale(.985); }
}
@keyframes vx-toast-in {
  from { opacity: 0; transform: translateY(10px) scale(.97); }
  to { opacity: 1; transform: none; }
}
@keyframes vx-toast-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: translateY(6px) scale(.98); }
}
@keyframes vx-section-in {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
}
@keyframes vx-rotate { to { transform: rotate(360deg); } }

/* Page background layer. Appended to <body>, never inside .vx-root: the
   overlay slot is nested in the shell's z-index:20 layer, where a negative
   z-index would still sit above the content it must stay behind. */
.vx-bg {
  position: fixed;
  inset: 0;
  pointer-events: none;
  background: transparent;
  z-index: -1;
  animation: vx-layer-in .18s var(--vx-ease-out);
}
.vx-bg > canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
/* The calm veil is a tinted rectangle over the shell's centre column. A thin
   linear feather keeps the rectangle from looking like a hard pasted panel,
   while the geometry stays a plain box: no diagonal distance field, no
   rounded/irregular fade shape. The tint lowers local contrast only; the
   backdrop blur stays at 0 for glyph and light scenes: glyphs draw at 8–14px,
   and even a 3px pass merges them into flat blobs (bisected live on Desktop
   0.2.2-rc.5 — 28%/3px read as "糊没了", 28%/0px kept every character while
   the copy stayed calm). Geometry is applied
   directly by the ResizeObserver-driven veil (no geometry tween), so a
   sidebar toggle moves it in lockstep; only the on/off opacity fades.
   Light mode fills with the page tint: it already equals the scene base, so
   the rectangle changes texture only. Dark mode fills with the scene's own
   visible base (--vx-veil-base): several dark scenes paint their own dark or
   bright backdrop, and a page-tint fill would darken the bright lagoons into a
   slab while lifting the near-black ambient scenes into a grey panel. */
.vx-bg-veil {
  --vx-veil-feather: 16px;
  position: absolute;
  z-index: 2;
  pointer-events: none;
  background: color-mix(in srgb, var(--vx-bg-tint) var(--vx-veil-alpha, 28%), transparent);
  opacity: 0;
  -webkit-backdrop-filter: blur(var(--vx-veil-blur, 0px)) saturate(1);
  backdrop-filter: blur(var(--vx-veil-blur, 0px)) saturate(1);
  -webkit-mask-image:
    linear-gradient(to right, transparent 0, #000 var(--vx-veil-feather), #000 calc(100% - var(--vx-veil-feather)), transparent 100%),
    linear-gradient(to bottom, transparent 0, #000 var(--vx-veil-feather), #000 calc(100% - var(--vx-veil-feather)), transparent 100%);
  mask-image:
    linear-gradient(to right, transparent 0, #000 var(--vx-veil-feather), #000 calc(100% - var(--vx-veil-feather)), transparent 100%),
    linear-gradient(to bottom, transparent 0, #000 var(--vx-veil-feather), #000 calc(100% - var(--vx-veil-feather)), transparent 100%);
  -webkit-mask-composite: source-in;
  mask-composite: intersect;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
}
/* Dark mode: same-base fill, no brightness lift, a wider feather. At the dark
   end the same absolute luma step is roughly 2.8× more visible
   (DeVries-Rose), so the edge needs more room to disappear. The per-family
   recipe (sceneVeilLook) overrides alpha/blur inline; these are fallbacks. */
:root.vx-dark .vx-bg-veil {
  --vx-veil-feather: 28px;
  background: color-mix(in srgb, var(--vx-veil-base, var(--vx-bg-tint)) var(--vx-veil-alpha, 28%), transparent);
  -webkit-backdrop-filter: blur(var(--vx-veil-blur, 0px)) saturate(1);
  backdrop-filter: blur(var(--vx-veil-blur, 0px)) saturate(1);
}
.vx-bg-veil[data-ready='1'] {
  transition: opacity var(--vx-dur-pop) var(--vx-ease-out);
}
@media (prefers-reduced-motion: reduce) {
  .vx-bg-veil,
  .vx-bg-veil[data-ready='1'] { transition: none; }
}
.vx-fx {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.vx-anchor {
  display: inline-block;
  width: 0;
  height: 1px;
  vertical-align: bottom;
}
.vx-turn-actions {
  display: inline-flex;
  gap: 4px;
  margin-left: 10px;
  vertical-align: middle;
  align-items: center;
}

/* ---------- material system ---------- */
/* Two materials, selected through inherited custom properties so a surface
   never has to know which ancestor carries which class: the document root (or
   the settings-page element, when the host renders it in its own document) sets
   the --vx-mat-* trio, and dark / liquid / off only redefine the material
   variables, so any combination of ancestors resolves through the cascade.

   Frost is the matte acrylic pane — a milk tint, a 30px blur, a saturation
   lift and a monochrome noise grain, with no directional specular and no rim
   dispersion. Liquid is Apple's clear glass, split into three role tiers over
   the same optical tokens:
     base    — sidebar, panel, settings-page background, frame root: clear
               fill, 0–2px blur (persistent shells stay 0px so a backdrop
               filter cannot become the containing block of the host's fixed
               sidebar toggle), very light inner shadow, no lens.
     raised  — cards, inputs, list surfaces: base plus the white specular ring,
               soft outer shadow and pointer highlight (CSS variables only),
               no per-frame SVG displacement.
     floating— dialogs, popovers, menus, command palette, toasts: the engine
               adds the per-surface SDF displacement lens, at most two
               non-overlapping surfaces at once.
   Both materials stay translucent: an opaque fill is what made the previous
   materials indistinguishable from "glass off", because a backdrop filter on
   an opaque element cannot change a pixel. */
:root {
  --vx-frost-fill: linear-gradient(180deg, rgba(255, 255, 255, .62), rgba(247, 249, 252, .56));
  --vx-frost-filter: blur(30px) saturate(1.45) brightness(1.03);
  --vx-frost-shadow:
    inset 0 1px 0 rgba(255, 255, 255, .55),
    inset 0 0 0 .5px rgba(255, 255, 255, .4),
    0 0 0 .5px rgba(15, 23, 42, .1),
    0 18px 44px rgba(15, 23, 42, .12);
  /* Plain colour/gradient tokens only: a var(--vx-light-*) declared here would
     resolve on the root and freeze the pointer highlight. The radial highlight
     is built in the surface rule below so each surface's own --vx-light-x/y
     drives it. */
  --vx-base-fill: linear-gradient(180deg, rgba(242, 246, 250, .34), rgba(242, 246, 250, .28));
  --vx-base-highlight: rgba(255, 255, 255, .10);
  --vx-base-filter: blur(2px) saturate(1.12) brightness(1.00);
  --vx-base-shadow:
    inset 0 0 4px rgba(255, 255, 255, .10),
    inset 0 8px 12px -10px rgba(255, 255, 255, .35),
    inset 0 -12px 18px -16px rgba(22, 32, 52, .14),
    0 18px 52px rgba(15, 25, 45, .10),
    0 4px 16px rgba(15, 25, 45, .05);
  --vx-liquid-fill: linear-gradient(180deg, rgba(248, 250, 253, .52), rgba(248, 250, 253, .46));
  --vx-liquid-highlight: rgba(255, 255, 255, .12);
  --vx-liquid-filter: blur(6px) saturate(1.20) brightness(1.01);
  --vx-liquid-shadow:
    inset 0 0 6px rgba(255, 255, 255, .14),
    inset 0 10px 14px -10px rgba(255, 255, 255, .40),
    inset 0 -14px 22px -18px rgba(22, 32, 52, .18),
    0 20px 56px rgba(15, 25, 45, .14),
    0 6px 20px rgba(15, 25, 45, .08);
  /* Raised material: fill stacked on base (cumulative ~0.49), top 1.25px
     linear thin light + 4px inner bevel, no 1px white ring, no conic rim,
     outer shadows all spread 0. The fill is painted on a blurred ::before so
     the boundary feathers over 4–6px instead of stepping. */
  --vx-liquid-card-fill: linear-gradient(180deg, rgba(248, 250, 253, .30), rgba(248, 250, 253, .22));
  --vx-liquid-card-top-light: rgba(255, 255, 255, .20);
  --vx-liquid-card-shadow:
    inset 0 0 4px rgba(255, 255, 255, .08),
    inset 0 8px 12px -10px rgba(255, 255, 255, .22),
    inset 0 -12px 20px -16px rgba(22, 32, 52, .14),
    0 18px 48px rgba(15, 25, 45, .09),
    0 4px 16px rgba(15, 25, 45, .04);
  --vx-host-shadow: var(--vx-liquid-card-shadow);
  --vx-host-shell-shadow: var(--vx-base-shadow);
  --vx-host-highlight: rgba(255, 255, 255, .10);
  --vx-raised-fill: var(--vx-liquid-card-fill);
  --vx-raised-shadow: var(--vx-liquid-card-shadow);
  --vx-btn-fill: linear-gradient(180deg, rgba(248, 250, 253, .40), rgba(248, 250, 253, .24));
  --vx-btn-fill-hover: linear-gradient(180deg, rgba(248, 250, 253, .56), rgba(248, 250, 253, .38));
  --vx-btn-shadow:
    inset 0 1px 1px rgba(255, 255, 255, .28),
    inset 0 -1px 2px rgba(22, 32, 52, .10),
    0 2px 8px rgba(15, 25, 45, .06);
  --vx-input-fill: linear-gradient(180deg, rgba(248, 250, 253, .38), rgba(248, 250, 253, .26));
  --vx-input-shadow:
    inset 0 1px 2px rgba(255, 255, 255, .24),
    inset 1px 0 0 rgba(255, 255, 255, .14),
    inset -1px 0 0 rgba(255, 255, 255, .05),
    inset 0 -1px 2px rgba(22, 32, 52, .12),
    0 2px 8px rgba(15, 25, 45, .05);
  --vx-composer-fill: linear-gradient(180deg, rgba(242, 246, 250, .16), rgba(242, 246, 250, .08));
  --vx-composer-shadow:
    inset 0 1.25px 2px rgba(255, 255, 255, .24),
    inset 0 0 4px rgba(255, 255, 255, .10),
    inset 0 8px 12px -10px rgba(255, 255, 255, .24),
    inset 0 -12px 20px -16px rgba(22, 32, 52, .16),
    0 18px 48px rgba(15, 25, 45, .10),
    0 4px 16px rgba(15, 25, 45, .05);
  --vx-toast-filter: blur(6px) saturate(1.20) brightness(1.01);
  --vx-toast-highlight: rgba(255, 255, 255, .12);
  /* Directional specular rim: 13 circumferential stops, the lit arc decays to
     <=.02 within ~90° and the dark side is ~0 (no closed white ring). Peak
     alpha light .44 / dark .16; base faces use .40 / .14. */
  --vx-rim-alpha: .44;
  --vx-rim-alpha-base: .40;
  --vx-rim-bg-static: conic-gradient(from 140deg at 50% 0%,
    rgba(255, 255, 255, var(--vx-rim-alpha)) 0deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .78)) 15deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .55)) 30deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .34)) 45deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .18)) 60deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .07)) 75deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .02)) 90deg,
    rgba(255, 255, 255, 0) 120deg,
    rgba(255, 255, 255, 0) 180deg,
    rgba(255, 255, 255, 0) 240deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .02)) 300deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .12)) 330deg,
    rgba(255, 255, 255, var(--vx-rim-alpha)) 360deg);
  --vx-rim-bg: var(--vx-rim-bg-static);
  --vx-mat-fill: var(--vx-frost-fill);
  --vx-mat-filter: var(--vx-frost-filter);
  --vx-mat-shadow: var(--vx-frost-shadow);
  --vx-rim: none;
  --vx-noise-display: none;
  --vx-noise-image: none;
  /* Absolute opaque surface for the no-backdrop-filter and reduced-transparency
     fallbacks. It must not be a --dsw-* token: the glass token set lowers those
     to a translucent alpha, so a token fallback would still be see-through. */
  --vx-opaque-fill: #ffffff;
}
.vx-dark {
  --vx-opaque-fill: #232324;
  --vx-frost-fill: linear-gradient(180deg, rgba(40, 42, 48, .62), rgba(30, 32, 37, .56));
  --vx-frost-filter: blur(30px) saturate(1.35) brightness(1.02);
  --vx-frost-shadow:
    inset 0 1px 0 rgba(255, 255, 255, .12),
    inset 0 0 0 .5px rgba(255, 255, 255, .08),
    0 0 0 .5px rgba(0, 0, 0, .4),
    0 18px 44px rgba(0, 0, 0, .42);
  --vx-base-fill: linear-gradient(180deg, rgba(28, 33, 43, .46), rgba(28, 33, 43, .40));
  --vx-base-highlight: rgba(255, 255, 255, .10);
  --vx-base-filter: blur(2px) saturate(1.12) brightness(1.00);
  --vx-base-shadow:
    inset 0 0 4px rgba(255, 255, 255, .05),
    inset 0 8px 12px -10px rgba(255, 255, 255, .12),
    inset 0 -12px 18px -16px rgba(0, 0, 0, .35),
    0 20px 56px rgba(0, 0, 0, .42),
    0 4px 16px rgba(0, 0, 0, .28);
  --vx-liquid-fill: linear-gradient(180deg, rgba(34, 40, 51, .64), rgba(34, 40, 51, .58));
  --vx-liquid-highlight: rgba(255, 255, 255, .12);
  --vx-liquid-filter: blur(6px) saturate(1.20) brightness(1.02);
  --vx-liquid-shadow:
    inset 0 0 6px rgba(255, 255, 255, .06),
    inset 0 10px 14px -10px rgba(255, 255, 255, .16),
    inset 0 -14px 22px -18px rgba(0, 0, 0, .45),
    0 22px 60px rgba(0, 0, 0, .48),
    0 6px 22px rgba(0, 0, 0, .32);
  --vx-liquid-card-fill: linear-gradient(180deg, rgba(214, 228, 246, .065), rgba(214, 228, 246, .065));
  --vx-liquid-card-top-light: rgba(255, 255, 255, .10);
  --vx-liquid-card-shadow:
    inset 0 0 4px rgba(255, 255, 255, .04),
    inset 0 8px 12px -10px rgba(255, 255, 255, .10),
    inset 0 -12px 20px -16px rgba(0, 0, 0, .30),
    0 20px 52px rgba(0, 0, 0, .34),
    0 4px 16px rgba(0, 0, 0, .22);
  --vx-host-shadow: var(--vx-liquid-card-shadow);
  --vx-host-shell-shadow: var(--vx-base-shadow);
  --vx-host-highlight: rgba(255, 255, 255, .10);
  --vx-raised-fill: var(--vx-liquid-card-fill);
  --vx-raised-shadow: var(--vx-liquid-card-shadow);
  --vx-btn-fill: linear-gradient(180deg, rgba(214, 228, 246, .11), rgba(214, 228, 246, .06));
  --vx-btn-fill-hover: linear-gradient(180deg, rgba(214, 228, 246, .17), rgba(214, 228, 246, .10));
  --vx-btn-shadow:
    inset 0 1px 1px rgba(255, 255, 255, .10),
    inset 0 -1px 2px rgba(0, 0, 0, .25),
    0 2px 8px rgba(0, 0, 0, .25);
  --vx-input-fill: linear-gradient(180deg, rgba(214, 228, 246, .09), rgba(214, 228, 246, .05));
  --vx-input-shadow:
    inset 0 1px 2px rgba(255, 255, 255, .10),
    inset 1px 0 0 rgba(255, 255, 255, .06),
    inset -1px 0 0 rgba(255, 255, 255, .02),
    inset 0 -1px 2px rgba(0, 0, 0, .28),
    0 2px 8px rgba(0, 0, 0, .25);
  --vx-composer-fill: linear-gradient(180deg, rgba(214, 228, 246, .08), rgba(214, 228, 246, .04));
  --vx-composer-shadow:
    inset 0 1.25px 2px rgba(255, 255, 255, .12),
    inset 0 0 4px rgba(255, 255, 255, .05),
    inset 0 8px 12px -10px rgba(255, 255, 255, .10),
    inset 0 -12px 20px -16px rgba(0, 0, 0, .35),
    0 20px 52px rgba(0, 0, 0, .38),
    0 4px 16px rgba(0, 0, 0, .22);
  --vx-toast-filter: blur(6px) saturate(1.20) brightness(1.02);
  --vx-toast-highlight: rgba(255, 255, 255, .12);
  --vx-rim-alpha: .16;
  --vx-rim-alpha-base: .14;
}
.vx-glass-on {
  --vx-noise-display: block;
  --vx-noise-image: ${noiseDataUrl()};
}
.vx-liquid {
  --vx-mat-fill: var(--vx-liquid-fill);
  --vx-mat-filter: var(--vx-liquid-filter);
  --vx-mat-shadow: var(--vx-liquid-shadow);
  --vx-rim: '';
  --vx-noise-display: none;
}
.vx-glass-off {
  --vx-mat-filter: none;
  --vx-mat-shadow: 0 0 0 .5px rgba(0, 0, 0, .12), 0 12px 32px rgba(0, 0, 0, .12);
  --vx-rim: none;
  --vx-noise-display: none;
}
/* Every floating surface of ours takes the material from the variables above.
   The settings sheet sits inside the host's own glass panel, so it must not add
   a second backdrop pass (glass on glass). */
.vx-glass,
.vx-popover,
.vx-dialog,
.vx-settings-page {
  background: var(--vx-mat-fill);
  -webkit-backdrop-filter: var(--vx-mat-filter);
  backdrop-filter: var(--vx-mat-filter);
  box-shadow: var(--vx-mat-shadow);
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
/* Pointer highlight lives on the outermost material face: base +.10 at a
   240px radius (140ms interpolation), floating +.12 at 180px. Raised cards
   stay on the static pane below. */
.vx-liquid .vx-glass,
.vx-liquid .vx-popover,
.vx-liquid .vx-dialog,
.vx-liquid .vx-toast {
  background-image:
    radial-gradient(180px circle at var(--vx-light-x, 50%) var(--vx-light-y, 0%), var(--vx-liquid-highlight), transparent 70%),
    var(--vx-liquid-fill);
}
.vx-liquid .vx-settings-page {
  background-color: transparent;
  background-image: var(--vx-base-fill);
  -webkit-backdrop-filter: var(--vx-base-filter);
  backdrop-filter: var(--vx-base-filter);
  box-shadow: var(--vx-base-shadow);
  isolation: isolate;
  --vx-rim-alpha: var(--vx-rim-alpha-base);
}
/* Base pointer highlight: a 480px composited circle moved by transform only
   (240px radius), so pointer frames never repaint the panel's fill/shadow. */
.vx-liquid [data-vx-glass-light='before']::before,
.vx-liquid [data-vx-glass-light='after']::after,
.vx-liquid .vx-settings-page::before {
  content: '';
  display: block;
  position: absolute;
  left: 0;
  top: 0;
  width: 480px;
  height: 480px;
  border-radius: 50%;
  pointer-events: none;
  z-index: -1;
  background: radial-gradient(circle closest-side, var(--vx-base-highlight), transparent 100%);
  transform: translate3d(calc(var(--vx-light-x, 50%) - 240px), calc(var(--vx-light-y, 0%) - 240px), 0);
  transition: --vx-light-x 140ms linear, --vx-light-y 140ms linear;
  will-change: transform;
}
/* Liquid directional rim: 13 circumferential stops whose lit arc follows the
   surface's own pointer light; dark side is ~0. Frost keeps the static root
   gradient above. */
.vx-liquid .vx-glass,
.vx-liquid .vx-popover,
.vx-liquid .vx-dialog,
.vx-liquid .vx-toast,
.vx-liquid .vx-settings-page,
.vx-liquid .vx-card,
.vx-liquid [data-vx-glass] {
  --vx-rim-bg: conic-gradient(from var(--vx-light-angle, 140deg) at var(--vx-light-x, 50%) var(--vx-light-y, 0%),
    rgba(255, 255, 255, var(--vx-rim-alpha)) 0deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .78)) 15deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .55)) 30deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .34)) 45deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .18)) 60deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .07)) 75deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .02)) 90deg,
    rgba(255, 255, 255, 0) 120deg,
    rgba(255, 255, 255, 0) 180deg,
    rgba(255, 255, 255, 0) 240deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .02)) 300deg,
    rgba(255, 255, 255, calc(var(--vx-rim-alpha) * .12)) 330deg,
    rgba(255, 255, 255, var(--vx-rim-alpha)) 360deg);
}
/* Base faces keep a static directional rim so pointer highlight motion stays a
   composited transform (no conic-gradient repaint on a large panel). */
.vx-liquid .vx-settings-page,
.vx-liquid [data-vx-glass='surface'],
.vx-liquid [data-vx-glass='sidebar'],
.vx-liquid [data-vx-glass='panel'] {
  --vx-rim-bg: var(--vx-rim-bg-static);
}
/* The engine never lenses a nested sheet, but an important declaration keeps
   this rule in front of the inline filter chain in case a race installs one:
   two stacked displacement backdrops stall the compositor. The sheet also drops
   its own fill here: the tagged host panel behind it already carries the
   material, and stacking panel + sheet + card fills is what made the settings
   page read as fog instead of glass. */
[data-vx-glass] .vx-settings-page,
[role='dialog'][data-shortcut-modal='settings'] .vx-settings-page {
  background: none;
  box-shadow: none;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
  transition: none;
}
[data-vx-glass] .vx-settings-page::after,
[role='dialog'][data-shortcut-modal='settings'] .vx-settings-page::after {
  content: none;
}
/* Only liquid uses ::before for the nested base highlight; frost keeps its
   noise grain on the settings sheet exactly as before. */
.vx-liquid [data-vx-glass] .vx-settings-page::before,
.vx-liquid [role='dialog'][data-shortcut-modal='settings'] .vx-settings-page::before {
  content: none;
}
/* Glass off: the fill is the shell's own opaque layer-3. The token has to be
   resolved *on the surface*, not on the root: the host applies its tokens as
   inline custom properties on <body>, so a var() declared at :root would fall
   back to the literal white and dark mode would paint white panels. */
.vx-glass-off .vx-glass,
.vx-glass-off .vx-popover,
.vx-glass-off .vx-dialog,
.vx-glass-off .vx-settings-page,
/* The settings page carries the class on itself, not only on an ancestor: it
   can render in its own document where the root never receives the class. */
.vx-glass-off.vx-glass,
.vx-glass-off.vx-popover,
.vx-glass-off.vx-dialog,
.vx-glass-off.vx-settings-page {
  background: var(--dsw-alias-bg-layer-3, #fff);
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
/* Frost grain: the noise layer is what separates "frosted" from "blurred
   white". Plain alpha blending keeps it safe in any stacking context. */
.vx-glass::before,
.vx-popover::before,
.vx-dialog::before,
.vx-settings-page::before {
  content: '';
  display: var(--vx-noise-display, none);
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background-image: var(--vx-noise-image, none);
  background-size: 180px 180px;
  opacity: .07;
}
/* Liquid rim: a white-only 1px specular ring whose bright arc follows the
   pointer (no colour dispersion at the ends of the arc). */
.vx-glass::after,
.vx-popover::after,
.vx-dialog::after,
.vx-toast::after,
.vx-settings-page::after {
  content: var(--vx-rim, none);
  position: absolute;
  inset: 0;
  padding: 1.5px;
  border-radius: inherit;
  pointer-events: none;
  background: var(--vx-rim-bg);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}

/* ---------- host surfaces ---------- */
/* The glass engine tags the shell's own surfaces at runtime (data-vx-glass),
   because every host class name is a build hash. The blur budget follows the
   surface kind *and* whether it floats: persistent shells (sidebar, centre
   panel, frame) sit on the page-level animated background, and blurring them
   erases that animation — which is exactly the "背景动效全部糊没了" report.
   Frost keeps a 4px softening at most; liquid drops the blur entirely and
   keeps a saturation lift (clear glass transmits, it does not fog). Floating
   layers (dialog / menu / tooltip / toast) get the real blur, and the
   surfaces that sit on content (cards, inputs) get a medium one. */
[data-vx-glass] {
  --vx-host-filter: none;
  -webkit-backdrop-filter: var(--vx-host-filter);
  backdrop-filter: var(--vx-host-filter);
}
[data-vx-glass='surface'] { --vx-host-filter: none; }
/* Persistent shells never take a backdrop-filter. A backdrop-filter makes the
   element a containing block for position:fixed descendants, and the host
   places its sidebar collapse toggle fixed against the viewport: with the
   filter on the sidebar the button dropped by the sidebar's 40px top offset
   (reported live). The translucent token fill, inner shadow and specular rim
   carry the material; frost's blur lives on the floating surfaces. */
[data-vx-glass='sidebar'],
[data-vx-glass='panel'] { --vx-host-filter: none; }
.vx-glass-on [data-vx-glass='card'],
.vx-glass-on [data-vx-glass='input'] { --vx-host-filter: blur(14px) saturate(1.3); }
/* Raised cards/inputs are static glass (ring + shadow + pointer highlight);
   they carry no backdrop-filter in liquid, matching the measured 59fps
   settings-card budget. The composer card follows the host's official
   --dsw-specific-menu / --dsw-menu-backdrop-filter tokens below. */
.vx-liquid [data-vx-glass='card'],
.vx-liquid [data-vx-glass='input'] { --vx-host-filter: none; }
.vx-glass-on [data-vx-glass='tooltip'],
.vx-glass-on [data-vx-glass='toast'] { --vx-host-filter: blur(20px) saturate(1.3); }
.vx-liquid [data-vx-glass='tooltip'],
.vx-liquid [data-vx-glass='toast'] { --vx-host-filter: var(--vx-liquid-filter); }
/* Floating layers sit above page content, not above the animated background,
   so they take the full budget. The persistent shells stay filter-free even
   when a large host dialog is classified as a floating panel (the settings
   sheet): a filter there would block every card inside it and become the
   containing block of the host's fixed sidebar toggle. */
.vx-glass-on [data-vx-glass-float] { --vx-host-filter: blur(24px) saturate(1.35); }
.vx-liquid [data-vx-glass-float] { --vx-host-filter: var(--vx-liquid-filter); }
.vx-glass-on [data-vx-glass='surface'],
.vx-glass-on [data-vx-glass='sidebar'],
.vx-liquid [data-vx-glass='surface'],
.vx-liquid [data-vx-glass='sidebar'],
.vx-liquid [data-vx-glass='panel'] { --vx-host-filter: none; }
/* Structural shells must never get a backdrop-filter: even blur(0px) creates
   a containing block / backdrop root for fixed descendants (sidebar collapse
   toggle, message tooltips, slash popovers, Dockkit floats). Only fill,
   border and shadows stay on these shells; material lives on leaf surfaces. */
[data-conversation-scroll],
[data-composer-seat],
[data-dockkit-pane],
[data-dockkit-float],
[data-sidebar-right-session],
[data-shell-overlay],
[data-shell-bottom],
[data-vx-glass='surface'],
[data-vx-glass='sidebar'],
[data-vx-glass='panel']:not([data-vx-glass-float]) {
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
}
/* One owner per face: raised host surfaces keep only fill + soft bevel/shadow
   (no pointer highlight, no conic rim); floating host surfaces get the
   floating fill/shadow and a 180px pointer highlight; base shells own the
   base fill + 240px highlight + soft shadow and never get a filter. */
.vx-liquid [data-vx-glass='card'],
.vx-liquid [data-vx-glass='input'] {
  background-image: none;
  box-shadow: var(--vx-host-shadow);
}
.vx-liquid [data-vx-glass='dialog'],
.vx-liquid [data-vx-glass='menu'],
.vx-liquid [data-vx-glass='tooltip'],
.vx-liquid [data-vx-glass='toast'] {
  background-color: transparent;
  background-image:
    radial-gradient(180px circle at var(--vx-light-x, 50%) var(--vx-light-y, 0%), var(--vx-liquid-highlight), transparent 70%),
    var(--vx-liquid-fill);
  box-shadow: var(--vx-liquid-shadow);
}
/* Liquid base shells are clean window background, not another material layer:
   no fill film, no outer shadow spilling across the sidebar/panel seam and no
   rim. The page tint/wallpaper and the host's own chrome fill (sidebar and the
   Desktop titlebar) show through; cards, floating layers and inputs keep their
   glass material and shadows. The important flags are required because the
   host's Windows-titlebar frame rule is injected after the plugin sheet and
   would otherwise paint a translucent sidebar fill over the unified window base. */
.vx-liquid [data-vx-glass='surface']:not([data-vx-glass-float]),
.vx-liquid [data-vx-glass='sidebar']:not([data-vx-glass-float]),
.vx-liquid [data-vx-glass='panel']:not([data-vx-glass-float]) {
  background: none !important;
  box-shadow: none !important;
  isolation: isolate;
  --vx-rim-alpha: var(--vx-rim-alpha-base);
}
/* A floating host panel (for example the settings dialog) is a modal surface,
   not a base shell: it keeps its pane fill and shadow so the sheet inside it
   still reads as a panel instead of floating naked over the page. */
.vx-liquid [data-vx-glass='surface'][data-vx-glass-float],
.vx-liquid [data-vx-glass='sidebar'][data-vx-glass-float],
.vx-liquid [data-vx-glass='panel'][data-vx-glass-float] {
  background-color: transparent;
  background-image: var(--vx-base-fill);
  box-shadow: var(--vx-host-shell-shadow);
  isolation: isolate;
  --vx-rim-alpha: var(--vx-rim-alpha-base);
}
/* First-frame material before the engine tags the opening settings dialog:
   keyed on the host's stable dialog selector + the existing root material
   class, so the first painted frame already carries the same pane as the
   tagged state (no bare host panel, no delay, no forced reflow). Frost keeps
   its exact final blur budget (24px / 1.35) from the same rule. */
.vx-liquid [role='dialog'][data-shortcut-modal='settings'] {
  background-color: transparent;
  background-image: var(--vx-base-fill);
  box-shadow: var(--vx-host-shell-shadow);
  isolation: isolate;
  --vx-rim-bg: var(--vx-rim-bg-static);
  --vx-rim-alpha: var(--vx-rim-alpha-base);
}
.vx-glass-on:not(.vx-liquid) [role='dialog'][data-shortcut-modal='settings'] {
  --vx-host-filter: blur(24px) saturate(1.35);
  -webkit-backdrop-filter: var(--vx-host-filter);
  backdrop-filter: var(--vx-host-filter);
}
/* Host settings panel entry matches the host Modal primitive exactly:
   modalEnter var(--ds-transition-duration) var(--ds-ease-in-out), opacity
   only, no displacement. The fill/shadow/rim pre-rules above (and the
   engine's fast pass for the rim tag) are already in place before the first
   visible frame, so the fade never shows a bare/white panel. */
@media (prefers-reduced-motion: no-preference) {
  [role='dialog'][data-shortcut-modal='settings'] {
    animation: vx-host-settings-in var(--ds-transition-duration, .2s) var(--ds-ease-in-out, ease-in-out) both;
  }
}
/* ---------- plugin raised family (liquid only) ---------- */
/* Composer: the host's official menu fill/blur tokens stay the single
   backdrop-filter source; the raised family layers a cool fill, a blurred
   top light, a 4px bevel, a directional rim (::after) and a composited pointer
   highlight (::before) without adding a second backdrop pass. */
.vx-liquid [data-vx-glass='composer'] {
  --vx-host-filter: var(--dsw-menu-backdrop-filter);
  position: relative;
  isolation: isolate;
  overflow: visible;
  background-color: var(--dsw-specific-menu);
  background-image: var(--vx-composer-fill);
  box-shadow: var(--vx-composer-shadow);
}
.vx-liquid [data-vx-glass='composer']::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  z-index: -1;
  background: radial-gradient(240px circle at var(--vx-light-x, 50%) var(--vx-light-y, 0%), var(--vx-base-highlight), transparent 70%);
}
.vx-liquid [data-vx-glass='composer']::after {
  content: '';
  position: absolute;
  inset: 0;
  padding: 1.5px;
  border-radius: inherit;
  pointer-events: none;
  background: var(--vx-rim-bg);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}
/* Small controls: fill + directional rim only, no backdrop-filter. */
.vx-liquid .vx-header-btn,
.vx-liquid .vx-foot-btn,
.vx-liquid .vx-balance-text,
.vx-liquid .vx-button-secondary,
.vx-liquid .vx-button-ghost,
.vx-liquid .vx-btn:not(.vx-btn-danger),
.vx-liquid .vx-icon-button,
.vx-liquid .vx-segmented-item.on {
  position: relative;
  isolation: isolate;
  background-color: transparent;
  background-image: var(--vx-btn-fill);
  box-shadow: var(--vx-btn-shadow);
  border-color: transparent;
}
.vx-liquid .vx-header-btn:hover,
.vx-liquid .vx-foot-btn:hover,
.vx-liquid .vx-balance-text:hover,
.vx-liquid .vx-button-secondary:hover:not(:disabled),
.vx-liquid .vx-button-ghost:hover:not(:disabled),
.vx-liquid .vx-btn:not(.vx-btn-danger):hover,
.vx-liquid .vx-icon-button:hover,
.vx-liquid .vx-header-btn[aria-expanded='true'],
.vx-liquid .vx-balance-text.vx-balance-open,
.vx-liquid .vx-btn.on,
.vx-liquid .vx-btn[aria-pressed='true'],
.vx-liquid .vx-button-secondary[aria-pressed='true'] {
  background-color: transparent;
  background-image: var(--vx-btn-fill-hover);
}
.vx-liquid .vx-header-btn::after,
.vx-liquid .vx-foot-btn::after,
.vx-liquid .vx-balance-text::after,
.vx-liquid .vx-button-secondary::after,
.vx-liquid .vx-button-ghost::after,
.vx-liquid .vx-btn:not(.vx-btn-danger)::after,
.vx-liquid .vx-icon-button::after,
.vx-liquid .vx-segmented-item.on::after {
  content: '';
  position: absolute;
  inset: 0;
  padding: 1.25px;
  border-radius: inherit;
  pointer-events: none;
  background: var(--vx-rim-bg-static);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}
/* Message-content buttons (turn-tail chips, Mermaid view toggles and the host
   code-block copy action) stay flat in liquid: no gradient fill, no shadow and
   no rim; their hover keeps only the subtle host/interactive background change.
   Container-level buttons above keep the raised family. */
.vx-liquid .vx-chip,
.vx-liquid .vx-mmd-btn,
.vx-liquid .md-code-block button {
  background-image: none;
  box-shadow: none;
}
.vx-liquid .md-code-block button:hover {
  opacity: .72;
}
/* Light liquid contrast (2026-12-25, narrow glyph edge): no backing blocks,
   white strips, pills or heavy halos. Only secondary/tertiary small copy
   (workspace section label, recent-time caption, footer project label, chip
   and inactive Mermaid toggle) gets a narrow 1.5px white glyph stroke at .85;
   primary text, new-session and panel entries stay completely unstroked.
   Sidebar alpha is 0.30 single layer. Chip/mmd keep transparent flat
   surfaces, copy #53585f (hover returns primary), no box-shadow/rim/gradient
   and at most one faint icon halo. */
.vx-liquid:not(.vx-dark) .vx-chip,
.vx-liquid:not(.vx-dark) .vx-mmd-btn:not(.active) {
  background-color: transparent;
  color: #53585f;
  -webkit-text-stroke: 1.5px rgba(255, 255, 255, .85);
  paint-order: stroke fill;
}
.vx-liquid:not(.vx-dark) .vx-chip svg {
  filter: drop-shadow(0 0 1px rgba(255, 255, 255, .35));
}
.vx-liquid:not(.vx-dark) .vx-chip:hover {
  background-color: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-liquid:not(.vx-dark) .vx-mmd-btn:not(.active):hover {
  background-color: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
}
.vx-liquid:not(.vx-dark) [data-vx-glass='sidebar'] {
  --dsw-alias-label-tertiary: #666b73;
}
.vx-liquid:not(.vx-dark) [data-vx-glass='sidebar'] [data-sidebar-workspace-header] > span,
.vx-liquid:not(.vx-dark) [data-vx-glass='sidebar'] [class*='_time'],
.vx-liquid:not(.vx-dark) [data-vx-glass='sidebar'] .vx-foot-label {
  -webkit-text-stroke: 1.5px rgba(255, 255, 255, .85);
  paint-order: stroke fill;
}
/* Inputs are replaced elements (no pseudo-elements): raised fill + bevel + a
   directional inset highlight instead of a conic ring. */
.vx-liquid .vx-input,
.vx-liquid .vx-textarea {
  background-color: transparent;
  background-image: var(--vx-input-fill);
  border-color: transparent;
  box-shadow: var(--vx-input-shadow);
}
/* Raised plugin cards: cool fill, blurred top light, 4px bevel, static
   directional rim, and a hover light lift. */
.vx-liquid .vx-prompt-card,
.vx-liquid .vx-format-card,
.vx-liquid .vx-count-cell {
  position: relative;
  isolation: isolate;
  background-color: transparent;
  background-image: none;
  border-color: transparent;
  box-shadow: var(--vx-raised-shadow);
}
.vx-liquid .vx-prompt-card::before,
.vx-liquid .vx-format-card::before,
.vx-liquid .vx-count-cell::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  pointer-events: none;
  background-image:
    linear-gradient(180deg, var(--vx-liquid-card-top-light) 0 1.25px, transparent 1.25px),
    var(--vx-raised-fill);
  filter: blur(2.5px);
}
.vx-liquid .vx-prompt-card::after,
.vx-liquid .vx-format-card::after,
.vx-liquid .vx-count-cell::after {
  content: '';
  position: absolute;
  inset: 0;
  padding: 1.5px;
  border-radius: inherit;
  pointer-events: none;
  background: var(--vx-rim-bg-static);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}
.vx-liquid .vx-prompt-card:hover::before,
.vx-liquid .vx-format-card:hover::before,
.vx-liquid .vx-count-cell:hover::before {
  filter: blur(2.5px) brightness(1.05);
}
.vx-liquid .vx-format-card:hover,
.vx-liquid .vx-format-card.on {
  border-color: transparent;
  background-color: transparent;
}
.vx-liquid .vx-format-card.on {
  border-color: var(--dsw-alias-state-business-primary, #4176e6);
  background-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 8%, transparent);
}
/* List rows stay flat; hover feedback is a composited opacity layer. */
.vx-liquid .vx-list-item,
.vx-liquid .vx-prompt-row,
.vx-liquid .vx-folder-head,
.vx-liquid .vx-item-row,
.vx-liquid .vx-settings-nav-item {
  position: relative;
  isolation: isolate;
}
.vx-liquid .vx-list-item::before,
.vx-liquid .vx-prompt-row::before,
.vx-liquid .vx-folder-head::before,
.vx-liquid .vx-item-row::before,
.vx-liquid .vx-settings-nav-item::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  opacity: 0;
  transition: opacity .1s var(--vx-ease);
  will-change: opacity;
  pointer-events: none;
  z-index: -1;
}
.vx-liquid .vx-list-item:not(.on):not([aria-selected='true']):hover,
.vx-liquid .vx-prompt-row:hover,
.vx-liquid .vx-folder-head:hover,
.vx-liquid .vx-item-row:hover,
.vx-liquid .vx-settings-nav-item:not(.on):hover {
  background: transparent;
}
.vx-liquid .vx-list-item:hover::before,
.vx-liquid .vx-prompt-row:hover::before,
.vx-liquid .vx-folder-head:hover::before,
.vx-liquid .vx-item-row:hover::before,
.vx-liquid .vx-settings-nav-item:hover::before {
  opacity: 1;
}
/* Pointer motion only marks floating surfaces as moving: the backdrop-filter
   chain, inline SVG lens and material mode stay untouched (swapping them per
   interaction rebuilt the filter chain and re-rasterized the backdrop on
   Desktop). The marker only makes row hover inside the surface switch in one
   composited frame instead of animating. */
/* Row hover inside a moving floating surface must not repaint the dialog:
   a background-color transition on the row invalidated the dialog's paint
   every frame, and each paint re-rasterized its backdrop pass (traced: 42
   dialog paints / 247 ms raster in 2.5 s vs 1 paint / 7 ms after this rule).
   During motion the highlight moves to a composited ::before that switches
   instantly (no opacity transition either — the 0.1s transition itself kept
   invalidating frames during a full sweep), so hover feedback stays without
   repainting the panel. */
.vx-liquid [data-vx-glass-frozen] .vx-list-item {
  position: relative;
  isolation: isolate;
  transition: none !important;
}
.vx-liquid [data-vx-glass-frozen] .vx-list-item:not(.on):not([aria-selected='true']):hover {
  background: transparent !important;
}
.vx-liquid [data-vx-glass-frozen] .vx-list-item::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  opacity: 0;
  transition: none !important;
  will-change: opacity;
  pointer-events: none;
  z-index: -1;
}
.vx-liquid [data-vx-glass-frozen] .vx-list-item:hover::before { opacity: 1; }
/* The rim is only installed where a pseudo-element is free; the engine records
   which one (after preferred, before as the fallback). Only liquid renders
   it (--vx-rim is none in frost and when glass is off). */
[data-vx-glass-rim='after']::after,
[data-vx-glass-rim='before']::before {
  content: var(--vx-rim, none);
  position: absolute;
  inset: 0;
  padding: 1.5px;
  border-radius: inherit;
  pointer-events: none;
  background: var(--vx-rim-bg);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}

/* ---------- ambient layer ---------- */
/* The colour field that gives glass something to blur and refract while no page
   renderer is mounted. Its background is painted inline by the appearance
   painter; the node only exists while glass is on. */
.vx-ambient {
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  animation: vx-layer-in .18s var(--vx-ease-out);
}

@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .vx-glass,
  .vx-popover,
  .vx-dialog,
  .vx-settings-page { background: var(--vx-opaque-fill, #fff); }
}
/* The host tokens behind these surfaces are translucent while glass is on, so
   the fallback must paint an absolute opaque colour: a token here would leave
   the copy on an unfiltered translucent pane. */
@media (prefers-reduced-transparency: reduce) {
  .vx-glass,
  .vx-popover,
  .vx-dialog,
  .vx-settings-page,
  [data-vx-glass] {
    background: var(--vx-opaque-fill, #fff);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

/* ---------- chips, header and rail buttons ---------- */
.vx-chip {
  pointer-events: auto;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  color: var(--dsw-alias-label-secondary, #61666b);
  border-radius: var(--dsw-radius-sm, 8px);
  padding: 2px 8px;
  font-size: var(--dsw-font-xxxs-11-font-size, 11px);
  line-height: var(--dsw-font-xxxs-11-line-height, 14px);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-chip:hover {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1));
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-link { text-decoration: none; }
.vx-foot-btn,
.vx-balance-text {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  min-height: 28px;
  border-radius: var(--dsw-radius-sm, 8px);
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  color: var(--dsw-alias-label-secondary, #61666b);
  background: transparent;
  border: 1px solid transparent;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease), color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
/* The session header row places the native agent-preset chip and our injected
 * buttons in one 10px-gap flex row. The chip right-insets its label by 2px
 * (padding: 0 2px 0 0), so our header buttons use the same 2px inset so both
 * gaps read as one rhythm. */
.vx-header-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 2px;
  min-height: 28px;
  border-radius: var(--dsw-radius-sm, 8px);
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  color: var(--dsw-alias-label-secondary, #61666b);
  background: transparent;
  border: 1px solid transparent;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease), color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-header-btn:hover,
.vx-foot-btn:hover,
.vx-balance-text:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-header-btn[aria-expanded='true'],
.vx-balance-text.vx-balance-open {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1));
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-balance-wrap { display: inline-flex; align-items: center; position: relative; }
.vx-balance-today {
  color: var(--dsw-alias-label-tertiary, #979da6);
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
}
.vx-balance-lines { font-size: var(--dsw-font-xs-13-font-size, 13px); margin: 6px 0; }

/* ---------- buttons ---------- */
.vx-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  box-sizing: border-box;
  min-height: 36px;
  padding: 0 14px;
  border-radius: var(--dsw-radius-md, 12px);
  border: 1px solid transparent;
  font-family: inherit;
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  line-height: 18px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease), color var(--ds-transition-duration-fast, .1s) var(--vx-ease), border-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-button:disabled { opacity: .5; cursor: default; }
.vx-button-sm { min-height: 28px; padding: 0 10px; border-radius: var(--dsw-radius-sm, 8px); font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.vx-button-block { width: 100%; }
.vx-button-primary {
  background: var(--dsw-alias-button-primary-fill, #1b1b1c);
  color: var(--dsw-alias-label-primary-foreground, #fff);
}
.vx-button-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, #2c2c2e); }
.vx-button-secondary {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-button-secondary:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1));
}
.vx-button-ghost {
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
}
.vx-button-ghost:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-button-danger {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 12%, transparent);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 45%, transparent);
  color: var(--dsw-alias-state-error-primary, #ec1313);
}
.vx-button-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 20%, transparent);
}
.vx-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-icon-button:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); color: var(--dsw-alias-label-primary, #1b1b1c); }
.vx-icon-button-sm { width: 24px; height: 24px; font-size: 14px; }

/* Legacy text buttons kept for surfaces not yet migrated. */
.vx-btn {
  pointer-events: auto;
  box-sizing: border-box;
  min-height: 28px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  color: var(--dsw-alias-label-primary, #1b1b1c);
  border-radius: var(--dsw-radius-sm, 8px);
  padding: 5px 11px;
  font-family: inherit;
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-btn:hover { background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1)); }
.vx-btn.on,
.vx-btn[aria-pressed='true'] {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1));
  border-color: var(--dsw-alias-border-l3, rgba(0, 0, 0, .12));
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-btn:disabled { opacity: .5; cursor: default; }
.vx-btn-sm { min-height: 24px; padding: 2px 8px; font-size: var(--dsw-font-xxxs-11-font-size, 11px); }
.vx-btn-danger {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 12%, transparent);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 45%, transparent);
  color: var(--dsw-alias-state-error-primary, #ec1313);
}
.vx-btn.big { padding: 9px 15px; font-size: var(--dsw-font-xs-13-font-size, 13px); }

/* ---------- inputs, fields, switches, segmented controls ---------- */
.vx-input {
  flex: 1;
  min-width: 0;
  box-sizing: border-box;
  min-height: 32px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  background: var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-3, #fff));
  color: var(--dsw-alias-label-primary, #1b1b1c);
  border-radius: var(--dsw-radius-md, 12px);
  padding: 0 10px;
  font-family: inherit;
  font-size: var(--dsw-font-xs-13-font-size, 13px);
}
.vx-input::placeholder { color: var(--dsw-alias-label-caption, #adb2b8); }
.vx-input:focus-visible { outline-color: var(--dsw-alias-state-business-primary, #4176e6); outline-width: var(--dsw-focus-ring-width, 2px); }
.vx-field { display: flex; flex-direction: column; gap: 6px; }
.vx-field-label { font-size: var(--dsw-font-xxs-strong-12-font-size, 12px); font-weight: 500; color: var(--dsw-alias-label-secondary, #61666b); }
.vx-field-hint { font-size: var(--dsw-font-xxs-12-font-size, 12px); color: var(--dsw-alias-label-tertiary, #979da6); line-height: 18px; }
.vx-field-error { font-size: var(--dsw-font-xxs-12-font-size, 12px); color: var(--dsw-alias-state-error-primary, #ec1313); }
.vx-switch-row { display: flex; align-items: center; gap: 12px; padding: 6px 0; }
.vx-switch-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.vx-switch-label { font-size: var(--dsw-font-xs-13-font-size, 13px); color: var(--dsw-alias-label-primary, #1b1b1c); cursor: pointer; }
.vx-switch-hint { font-size: var(--dsw-font-xxs-12-font-size, 12px); color: var(--dsw-alias-label-tertiary, #979da6); line-height: 18px; }
.vx-switch {
  position: relative;
  width: 36px;
  height: 20px;
  flex: 0 0 auto;
  border: none;
  border-radius: 999px;
  background: var(--dsw-alias-state-idle-primary, #d4d4d4);
  cursor: pointer;
  padding: 0;
  transition: background-color var(--ds-transition-duration, .2s) var(--vx-ease);
}
.vx-switch.on { background: var(--dsw-alias-state-business-primary, #4176e6); }
.vx-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: var(--dsw-alias-switch-thumb, #fff);
  transition: transform var(--ds-transition-duration, .2s) var(--vx-ease);
}
.vx-switch.on .vx-switch-thumb { transform: translateX(16px); }
.vx-switch-row.is-disabled { opacity: .5; }
.vx-segmented { display: flex; flex-direction: column; gap: 6px; }
.vx-segmented-track {
  display: inline-flex;
  align-self: flex-start;
  gap: 2px;
  padding: 2px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
}
.vx-segmented-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 0 10px;
  border: none;
  border-radius: calc(var(--dsw-radius-sm, 8px) - 2px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font-family: inherit;
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  cursor: pointer;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-segmented-item.on {
  background: var(--dsw-alias-bg-layer-3, #fff);
  color: var(--dsw-alias-label-primary, #1b1b1c);
  box-shadow: var(--dsw-shadow-lv1, 0 2px 4px rgba(0, 0, 0, .05));
}
.vx-toggle-row {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: var(--dsw-font-xs-13-font-size, 13px);
}

/* ---------- layout ---------- */
.vx-col { display: flex; flex-direction: column; gap: 10px; }
.vx-row { display: flex; gap: 8px; align-items: center; }
.vx-row.wrap { flex-wrap: wrap; }
.vx-flex1 { flex: 1; }
.vx-ellipsis {
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.vx-section-title {
  font-size: var(--dsw-font-s-strong-14-font-size, 14px);
  font-weight: 500;
  line-height: var(--dsw-font-s-strong-14-line-height, 22px);
  margin-top: 4px;
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-muted {
  color: var(--dsw-alias-label-tertiary, #979da6);
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  line-height: 18px;
}
.vx-preset-group-label {
  margin: 6px 0 2px;
  font-size: var(--dsw-font-xxxs-11-font-size, 11px);
  letter-spacing: .04em;
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-note {
  border-left: 2px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, .12));
  padding: 4px 0 4px 9px;
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-error { color: var(--dsw-alias-state-error-primary, #ec1313); font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.vx-pad { padding: 12px; }
.vx-pad-sm { padding: 6px 2px; }
.vx-badge {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 0 7px;
  min-height: 18px;
  font-size: var(--dsw-font-xxxs-11-font-size, 11px);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-badge-danger { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 12%, transparent); color: var(--dsw-alias-state-error-primary, #ec1313); }
.vx-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 4px;
  border-radius: var(--dsw-radius-xs, 4px);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  color: var(--dsw-alias-label-tertiary, #979da6);
  font-family: var(--ds-font-family-code, monospace);
  font-size: 10px;
}

/* ---------- cards ---------- */
.vx-card {
  box-sizing: border-box;
  background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-settings-card-fill, #fff));
  border: 1px solid var(--dsw-alias-settings-card-stroke, rgba(0, 0, 0, .16));
  border-radius: var(--dsw-radius-xl, 20px);
  box-shadow: none;
  padding: 16px;
}
/* Settings sheet: one material plane. The material variables decide frost /
   liquid / off, so the sheet follows exactly the same rules as the popovers and
   a background-mode switch cannot turn it into flat white. Cards inside are
   transparent groups, not a second material layer. */
.vx-settings-page {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  max-width: 980px;
  box-sizing: border-box;
  padding: 24px;
  border-radius: var(--dsw-radius-panel, 28px);
}
/* Grouped content inside the sheet: transparent groups, separated by a
   hairline. Liquid gives them a glass-pane read — a confidently translucent
   white pane with a bright top sheen and a 1px rim, opaque enough that the
   blurred backdrop cannot shimmer through the card (the reported "卡片异常
   模糊"), since they sit on the host panel's material and must not add another
   layer of haze. */
.vx-settings-page.vx-glass-on .vx-card {
  background: rgba(255, 255, 255, .16);
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  box-shadow: none;
}
.vx-dark .vx-settings-page.vx-glass-on .vx-card {
  background: rgba(255, 255, 255, .05);
  box-shadow: none;
}
/* Liquid settings cards are raised glass panes: fill + 1.25px linear top light
   live on a blurred ::before so the boundary feathers over 4–6px; the shadow
   carries a 4px inner bevel, soft top highlight, bottom inner shade and
   spread-0 outer shadows. No diagonal sweep, no 1px white ring, no conic rim,
   no backdrop-filter. */
.vx-liquid .vx-settings-page.vx-glass-on .vx-card {
  position: relative;
  background: transparent;
  background-image: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  box-shadow: var(--vx-liquid-card-shadow);
  isolation: isolate;
}
.vx-liquid .vx-settings-page.vx-glass-on .vx-card::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  pointer-events: none;
  background-image:
    linear-gradient(180deg, var(--vx-liquid-card-top-light) 0 1.25px, transparent 1.25px),
    var(--vx-liquid-card-fill);
  filter: blur(2.5px);
}
.vx-liquid .vx-settings-page.vx-glass-on .vx-card::after {
  content: '';
  position: absolute;
  inset: 0;
  padding: 1.5px;
  border-radius: inherit;
  pointer-events: none;
  background: var(--vx-rim-bg-static);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}
.vx-dark.vx-liquid .vx-settings-page.vx-glass-on .vx-card {
  box-shadow: var(--vx-liquid-card-shadow);
}
.vx-settings-page.vx-glass-off .vx-card {
  background: transparent;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  box-shadow: none;
}
.vx-card-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 12px;
}
.vx-card-titles { flex: 1; min-width: 0; }
.vx-card-title {
  margin: 0;
  font-size: var(--dsw-font-s-strong-14-font-size, 14px);
  font-weight: 500;
  line-height: var(--dsw-font-s-strong-14-line-height, 22px);
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-card-desc {
  margin: 2px 0 0;
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-card-actions { display: flex; align-items: center; gap: 6px; }
.vx-card-body { display: flex; flex-direction: column; gap: 10px; }

/* ---------- empty / loading ---------- */
.vx-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 28px 16px;
  text-align: center;
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-empty-icon { opacity: .6; }
.vx-empty-title { font-size: var(--dsw-font-xs-13-font-size, 13px); color: var(--dsw-alias-label-secondary, #61666b); }
.vx-empty-hint { font-size: var(--dsw-font-xxs-12-font-size, 12px); line-height: 18px; }
.vx-empty-action { margin-top: 4px; }
.vx-spinner { display: inline-flex; align-items: center; gap: 3px; }
.vx-spinner-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--dsw-alias-label-tertiary, #979da6);
  animation: vx-spin 1s infinite ease-in-out;
}
.vx-spinner-dot:nth-child(2) { animation-delay: .15s; }
.vx-spinner-dot:nth-child(3) { animation-delay: .3s; }
@keyframes vx-spin {
  0%, 80%, 100% { opacity: .3; transform: scale(.8); }
  40% { opacity: 1; transform: scale(1); }
}

/* ---------- anchors / swatches / parameters ---------- */
.vx-swatches { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
.vx-swatch {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 2px;
  border-radius: var(--dsw-radius-sm, 8px);
}
.vx-swatch:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-swatch-box {
  width: 100%;
  height: 26px;
  border-radius: var(--dsw-radius-sm, 8px);
  box-shadow: 0 0 0 1px var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  box-sizing: border-box;
  transition: box-shadow var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-swatch.on .vx-swatch-box {
  box-shadow: 0 0 0 2px var(--dsw-alias-state-business-primary, #4176e6);
}
.vx-swatch-label {
  font-size: var(--dsw-font-xxxs-11-font-size, 11px);
  color: var(--dsw-alias-label-tertiary, #979da6);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.vx-param-list { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
.vx-param-row { display: grid; grid-template-columns: 52px 1fr 54px; gap: 8px; align-items: center; }
.vx-param-label { font-size: var(--dsw-font-xxs-12-font-size, 12px); color: var(--dsw-alias-label-secondary, #61666b); }
.vx-param-val {
  font-size: var(--dsw-font-xxxs-11-font-size, 11px);
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-range { width: 100%; height: 18px; margin: 0; accent-color: var(--dsw-alias-state-business-primary, #4176e6); }

/* ---------- export ---------- */
.vx-format-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.vx-format-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  padding: 10px 12px;
  border-radius: var(--dsw-radius-md, 12px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  background: transparent;
  color: inherit;
  font-family: inherit;
  cursor: pointer;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease), border-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-format-card:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-format-card.on { border-color: var(--dsw-alias-state-business-primary, #4176e6); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 8%, transparent); }
.vx-format-title { font-size: var(--dsw-font-xs-13-font-size, 13px); font-weight: 500; }
.vx-format-hint { font-size: var(--dsw-font-xxxs-11-font-size, 11px); color: var(--dsw-alias-label-tertiary, #979da6); }
.vx-export-progress { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: var(--dsw-radius-sm, 8px); background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-export-result {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--dsw-radius-md, 12px);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 10%, transparent);
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-export-result-copy { min-width: 0; }
.vx-budget-track {
  height: 6px;
  border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  overflow: hidden;
}
.vx-budget-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-state-business-primary, #4176e6);
  transition: width var(--ds-transition-duration, .2s) var(--vx-ease);
}
.vx-budget-fill.over { background: var(--dsw-alias-state-warn-primary, #f59e0b); }
/* Daily usage bars: one track per row, so the percentage is measured inside
   the space left by the date column instead of overflowing the card. */
.vx-bar-track {
  flex: 1 1 auto;
  min-width: 0;
  height: 6px;
  border-radius: 999px;
  overflow: hidden;
  background: transparent;
}
.vx-bar-fill {
  display: block;
  height: 100%;
  min-width: 2px;
  border-radius: 999px;
  background: var(--dsw-alias-state-business-primary, #4176e6);
  transition: width var(--ds-transition-duration, .2s) var(--vx-ease);
}
.vx-count-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.vx-count-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px 6px;
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
}
.vx-count-value { font-size: var(--dsw-font-l-20-font-size, 20px); font-weight: 500; line-height: 1.2; }
.vx-count-label { font-size: var(--dsw-font-xxxs-11-font-size, 11px); color: var(--dsw-alias-label-tertiary, #979da6); }
.vx-command-dialog { max-width: 620px; }
.vx-command-input { margin-bottom: 4px; }
.vx-command-list { max-height: min(420px, 56vh); }
.vx-command-item { display: flex; align-items: center; gap: 10px; }
.vx-command-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vx-command-foot {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  font-size: var(--dsw-font-xxxs-11-font-size, 11px);
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-command-foot .vx-kbd { margin: 0 2px; }

/* ---------- lists ---------- */
.vx-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 300px;
  overflow: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--dsh-scrollbar-thumb, rgba(0, 0, 0, .2)) transparent;
}
.vx-list-item {
  text-align: left;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary, #1b1b1c);
  border-radius: var(--dsw-radius-md, 12px);
  padding: 6px 8px;
  font-family: inherit;
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  cursor: pointer;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-list-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-list-item.on,
.vx-list-item[aria-selected='true'] {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1));
}
.vx-list-item:disabled { opacity: .5; cursor: default; }
.vx-check-row { display: flex; gap: 8px; align-items: center; font-size: var(--dsw-font-xs-13-font-size, 13px); padding: 5px 4px; }
.vx-check-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---------- tables ---------- */
.vx-table { width: 100%; border-collapse: collapse; font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.vx-table th {
  border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  padding: 5px 6px;
  text-align: right;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-table td {
  border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  padding: 5px 6px;
  text-align: right;
  color: var(--dsw-alias-label-secondary, #61666b);
}
.vx-table th:first-child,
.vx-table td:first-child { text-align: left; }

/* ---------- folders ---------- */
.vx-folder-list { display: flex; flex-direction: column; gap: 2px; }
.vx-rename-input { flex: 1; min-width: 0; min-height: 24px; padding: 2px 6px; border-radius: var(--dsw-radius-sm, 8px); font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.vx-folder { display: flex; flex-direction: column; }
.vx-folder-head {
  display: flex;
  gap: 5px;
  align-items: center;
  padding: 4px 4px;
  border-radius: var(--dsw-radius-md, 12px);
  cursor: grab;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-folder-head:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-folder-head.drop-inside {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1));
  outline: 1px dashed var(--dsw-alias-state-business-primary, #4176e6);
}
.vx-folder-head.drop-before { box-shadow: 0 -2px 0 0 var(--dsw-alias-state-business-primary, #4176e6); }
.vx-folder-head.drop-after { box-shadow: 0 2px 0 0 var(--dsw-alias-state-business-primary, #4176e6); }
.vx-folder-name {
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  font-weight: 500;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-folder-body {
  border-left: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  margin-left: 14px;
  padding-left: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.vx-item-row {
  display: flex;
  gap: 5px;
  align-items: center;
  padding: 3px 4px;
  border-radius: var(--dsw-radius-md, 12px);
}
.vx-item-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-item-name {
  flex: 1;
  text-align: left;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font-family: inherit;
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0;
}
.vx-item-name:hover { color: var(--dsw-alias-label-primary, #1b1b1c); }
.vx-mini {
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #979da6);
  cursor: pointer;
  padding: 3px;
  border-radius: var(--dsw-radius-xs, 4px);
  display: inline-flex;
  align-items: center;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease), color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-mini:hover { color: var(--dsw-alias-label-primary, #1b1b1c); background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  border-radius: var(--dsw-radius-md, 12px);
  padding: 8px;
}

/* ---------- prompts ---------- */
.vx-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.vx-toolbar .vx-input { flex: 1 1 160px; }
.vx-select { flex: 0 0 auto !important; width: auto; min-width: 96px; min-height: 36px; }
.vx-textarea { resize: vertical; box-sizing: content-box; min-height: 140px; line-height: 20px; padding: 8px 10px; }
.vx-prompt-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.vx-prompt-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.vx-prompt-card {
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  background: var(--dsw-alias-bg-layer-3, transparent);
  border-radius: var(--dsw-radius-md, 12px);
  padding: 8px 10px;
}
.vx-prompt-title {
  font-weight: 500;
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-prompt-body {
  margin-top: 4px;
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, #61666b);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 54px;
  overflow: hidden;
}

/* ---------- dialogs ---------- */
.vx-dialog-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  pointer-events: auto;
  background: var(--dsw-alias-bg-mask-1, rgba(8, 10, 16, .25));
  animation: vx-fade-in .18s var(--vx-ease-out);
}
.vx-dialog-mask[data-state='closed'] { animation: vx-fade-out .16s var(--vx-ease-in) forwards; }
.vx-dialog {
  position: relative;
  display: flex;
  flex-direction: column;
  max-height: 82vh;
  width: min(520px, 100%);
  pointer-events: auto;
  border: none;
  border-radius: var(--dsw-radius-panel, 28px);
  animation: vx-dialog-in var(--vx-dur-dialog) var(--vx-ease-out);
}
.vx-dialog[data-state='closed'] { animation: vx-dialog-out .16s var(--vx-ease-in) forwards; }
.vx-dialog-sm { max-width: 360px; }
.vx-dialog-md { max-width: 520px; }
.vx-dialog-lg { max-width: 720px; }
.vx-dialog-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 18px 8px;
}
.vx-dialog-titles { flex: 1; min-width: 0; }
.vx-dialog-title {
  margin: 0;
  font-size: var(--dsw-font-m-18-font-size, 16px);
  font-weight: 500;
  line-height: var(--dsw-font-m-18-line-height, 28px);
  color: var(--dsw-alias-label-primary, #1b1b1c);
}
.vx-dialog-desc {
  margin: 2px 0 0;
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-dialog-body {
  padding: 4px 18px 8px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  scrollbar-width: thin;
  scrollbar-color: var(--dsh-scrollbar-thumb, rgba(0, 0, 0, .2)) transparent;
}
.vx-dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 18px 16px;
}
.vx-discard-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 14%, transparent);
  color: var(--dsw-alias-label-primary, #1b1b1c);
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
}
.vx-dialog-text { font-size: var(--dsw-font-xs-13-font-size, 13px); line-height: 20px; }
/* One shell for every anchored card: a fixed head, exactly one scrolling body
   and a fixed foot. The cards used to set their own paddings, which is how the
   balance card ended up looking like a different surface from the prompt card. */
.vx-pop-head {
  display: flex;
  flex: 0 0 auto;
  gap: 8px;
  align-items: center;
  padding: 12px 14px 6px;
  font-weight: 500;
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  line-height: var(--dsw-font-xs-13-line-height, 20px);
}
.vx-pop-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 4px 14px 10px;
  scrollbar-width: thin;
  scrollbar-color: var(--dsh-scrollbar-thumb, rgba(0, 0, 0, .2)) transparent;
}
.vx-svgbox {
  overflow: auto;
  background: var(--dsw-alias-markdown-code-block, var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, .04)));
  border-radius: var(--dsw-radius-md, 12px);
  padding: 14px;
}
.vx-svgbox svg { max-width: 100%; height: auto; }

/* ---------- popovers / panels ---------- */
.vx-popover {
  position: fixed;
  box-sizing: border-box;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  border-radius: var(--dsw-radius-lg, 16px);
  scrollbar-width: thin;
  scrollbar-color: var(--dsh-scrollbar-thumb, rgba(0, 0, 0, .2)) transparent;
}
.vx-popover[data-state='open'] { animation: vx-pop-in var(--vx-dur-pop) var(--vx-ease-out); }
.vx-popover[data-state='closed'] { animation: vx-pop-out var(--vx-dur-close) var(--vx-ease-in) forwards; }
/* Floating surfaces follow the host geometry in both materials: popovers use
   the host menu radius (lg 16px) and dialogs the host modal radius (panel 28px).
   A scale animation distorts an SVG backdrop filter's coordinate space. Liquid
   cards slide/fade instead of scaling so the refraction stays aligned while
   the card enters. */
.vx-liquid .vx-popover[data-state='open'] { animation-name: vx-pop-in-liquid; }
.vx-liquid .vx-popover[data-state='closed'] { animation-name: vx-pop-out-liquid; }
/* Card widths stay content-driven; head/body/foot come from the shared shell. */
.vx-prompt-list { max-height: none; overflow: visible; }
.vx-pop-search {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  padding: 0 14px 6px;
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-pop-group {
  padding: 6px 2px 2px;
  font-size: var(--dsw-font-xxxs-11-font-size, 11px);
  color: var(--dsw-alias-label-tertiary, #979da6);
}
.vx-prompt-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  text-align: left;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary, #1b1b1c);
  font-family: inherit;
  padding: 6px 8px;
  border-radius: var(--dsw-radius-md, 12px);
  cursor: pointer;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-prompt-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-prompt-row-name { font-size: var(--dsw-font-xs-13-font-size, 13px); font-weight: 500; }
.vx-prompt-row-text {
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  color: var(--dsw-alias-label-secondary, #61666b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.vx-prompt-row-tags { font-size: var(--dsw-font-xxxs-11-font-size, 11px); color: var(--dsw-alias-label-tertiary, #979da6); }
.vx-pop-foot {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 6px 14px 12px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, .04));
}
/* The usage tables sit in a 380px card; fixed layout keeps six columns from
   pushing the panel into horizontal scroll. */
.vx-balance-pop .vx-table { table-layout: fixed; }
.vx-balance-pop .vx-table th,
.vx-balance-pop .vx-table td {
  padding: 4px 3px;
  font-size: var(--dsw-font-xxxs-11-font-size, 11px);
  white-space: nowrap;
}
.vx-balance-pop .vx-table th:first-child,
.vx-balance-pop .vx-table td:first-child {
  width: 34%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vx-balance-pop .vx-table th:not(:first-child),
.vx-balance-pop .vx-table td:not(:first-child) { text-align: right; }
.vx-balance-totals {
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  font-weight: 500;
  line-height: var(--dsw-font-xs-13-line-height, 20px);
}
.vx-balance-hint { margin-top: 6px; }
/* The host settings surface is a side panel, not a full page: a stacked nav
   strip keeps the card at full panel width instead of squeezing it beside a
   rail. */
.vx-settings-shell { display: flex; flex-direction: column; gap: 12px; align-items: stretch; }
.vx-settings-nav {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 4px;
  padding-bottom: 2px;
}
.vx-settings-nav-item {
  text-align: left;
  white-space: nowrap;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font-family: inherit;
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  border-radius: var(--dsw-radius-md, 12px);
  padding: 6px 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  transition: background-color var(--ds-transition-duration-fast, .1s) var(--vx-ease);
}
.vx-settings-nav-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-settings-nav-item.on {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1));
  color: var(--dsw-alias-label-primary, #1b1b1c);
  font-weight: 500;
}
.vx-settings-content { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
@media (max-width: 760px) {
  .vx-settings-nav { gap: 2px; }
}

/* ---------- toasts ---------- */
.vx-toast-stack {
  position: fixed;
  left: 50%;
  bottom: 26px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: center;
  pointer-events: auto;
  z-index: 80;
}
.vx-toast {
  position: relative;
  display: flex;
  gap: 10px;
  align-items: center;
  max-width: min(560px, calc(100vw - 32px));
  padding: 8px 10px 8px 14px;
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-toast-bg, #353638);
  color: var(--dsw-alias-toast-label, #fff);
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0, 0, 0, .12));
}
/* The toast fill comes from the host token, which the glass token set makes
   translucent; the blur is what turns that into a material. Gated on the root
   class so glass off keeps the plain chip. */
:root:not(.vx-glass-off) .vx-toast {
  -webkit-backdrop-filter: var(--vx-toast-filter, blur(20px) saturate(1.3));
  backdrop-filter: var(--vx-toast-filter, blur(20px) saturate(1.3));
}
.vx-liquid .vx-toast {
  background-image: radial-gradient(180px circle at var(--vx-light-x, 50%) var(--vx-light-y, 0%), var(--vx-toast-highlight), transparent 70%);
  box-shadow: var(--vx-mat-shadow);
}
.vx-toast[data-state='open'] { animation: vx-toast-in .22s var(--vx-ease-out); }
.vx-toast[data-state='closed'] { animation: vx-toast-out .16s var(--vx-ease-in) forwards; }
.vx-toast-error { background: var(--dsw-alias-state-error-primary, #ec1313); color: var(--dsw-static-neutral-00, #fff); }
.vx-toast-text { flex: 1; min-width: 0; }
.vx-toast-action {
  border: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  cursor: pointer;
  border-radius: var(--dsw-radius-xs, 4px);
  padding: 2px 6px;
  opacity: .8;
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.vx-toast-close {
  border: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  border-radius: var(--dsw-radius-xs, 4px);
  padding: 2px 5px;
  opacity: .8;
}
.vx-toast-action:hover,
.vx-toast-close:hover { opacity: 1; background: rgba(255, 255, 255, .14); }

/* ---------- mermaid ---------- */
.vx-mmd-wrap {
  position: relative;
  margin: 6px 0;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  border-radius: var(--dsw-radius-md, 12px);
  overflow: hidden;
  background: var(--dsw-alias-markdown-code-block, transparent);
}
.vx-mmd-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, .04));
  background: var(--dsw-alias-markdown-code-block-banner, transparent);
}
.vx-mmd-btn {
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font-family: inherit;
  font-size: var(--dsw-font-xxs-12-font-size, 12px);
  padding: 3px 10px;
  border-radius: var(--dsw-radius-sm, 8px);
  cursor: pointer;
}
.vx-mmd-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.vx-mmd-btn.active {
  background: var(--dsw-alias-markdown-code-segment-selected, var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1)));
  color: var(--dsw-alias-label-primary, #1b1b1c);
  font-weight: 500;
}
.vx-mmd-live {
  margin-left: auto;
  font-size: var(--dsw-font-xxxs-11-font-size, 11px);
  color: var(--dsw-alias-label-tertiary, #979da6);
  text-decoration: none;
  padding: 3px 8px;
}
.vx-mmd-live:hover { color: var(--dsw-alias-label-secondary, #61666b); }
.vx-mmd-stage { padding: 16px 12px; overflow-x: auto; text-align: center; }
.vx-mmd-stage svg { max-width: 100%; height: auto; }

/* ---------- motion / focus polish ---------- */
.vx-section-in {
  display: flex;
  flex-direction: column;
  gap: 14px;
  animation: vx-section-in .22s var(--vx-ease-out);
}
.vx-icon-spin { animation: vx-rotate .9s linear infinite; transform-origin: center; }
.vx-button,
.vx-icon-button,
.vx-header-btn,
.vx-settings-nav-item,
.vx-prompt-row,
.vx-list-item {
  outline: none;
  transition-property: background-color, color, border-color, transform, opacity;
  transition-duration: var(--ds-transition-duration-fast, .1s);
  transition-timing-function: var(--vx-ease);
}
.vx-button:focus-visible,
.vx-icon-button:focus-visible,
.vx-header-btn:focus-visible,
.vx-settings-nav-item:focus-visible,
.vx-prompt-row:focus-visible,
.vx-list-item:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color, #4d6bfe);
  outline-offset: 2px;
}
.vx-button:active:not(:disabled),
.vx-icon-button:active:not(:disabled),
.vx-header-btn:active,
.vx-settings-nav-item:active,
.vx-prompt-row:active,
.vx-list-item:active { transform: scale(.97); }

/* Superellipse corners where the host supports corner-shape; the SDF map uses
   the same exponent so fill, rim and lens share one four-corner geometry. */
@supports (corner-shape: superellipse(1.7)) {
  .vx-liquid .vx-settings-page,
  .vx-liquid .vx-settings-page .vx-card,
  .vx-liquid .vx-popover,
  .vx-liquid .vx-dialog,
  .vx-liquid [data-vx-glass='panel'] {
    corner-shape: superellipse(1.7);
  }
  .vx-liquid .vx-settings-page .vx-card::before,
  .vx-liquid .vx-settings-page .vx-card::after,
  .vx-liquid .vx-popover::after,
  .vx-liquid .vx-dialog::after,
  .vx-liquid .vx-settings-page::after,
  [data-vx-glass-rim='after']::after,
  [data-vx-glass-rim='before']::before {
    corner-shape: inherit;
  }
}

/* ---------- reduced motion ---------- */
@media (prefers-reduced-motion: reduce) {
  [role='dialog'][data-shortcut-modal='settings'],
  .vx-bg,
  .vx-ambient,
  .vx-root *,
  .vx-settings-page,
  .vx-settings-page *,
  .vx-popover,
  .vx-dialog,
  .vx-dialog-mask,
  .vx-toast,
  .vx-toast-stack {
    animation: none !important;
    transition: none !important;
    transform: none !important;
  }
  /* Static material only: freeze the pointer highlight at its resting
     position. The engine also skips the displacement lens under reduced
     motion (no SVG filter is referenced from backdrop-filter). */
  [data-vx-glass],
  .vx-glass,
  .vx-popover,
  .vx-dialog,
  .vx-toast,
  .vx-settings-page,
  .vx-card {
    --vx-light-x: 14% !important;
    --vx-light-y: -12% !important;
    --vx-light-angle: 140deg !important;
  }
}
`
