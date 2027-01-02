# dsh-custom-plugin

> 会话进度、当前参数、验证/安装流程与已知坑见 `PROJECT_HANDOFF.md`（接手必读，规则以本文件为准）。

Standalone convenience suite for the DeepSeek Harness (DSH) Web GUI:
personalization (appearance, weather FX, glass), project folders, prompts,
conversation export, Mermaid rendering, and DeepSeek balance /
daily token usage.

## Package rules

- The host half lives in `src/` and the browser half in `src/client/`;
  `src/protocol.ts` carries the JSON wire types shared by both sides.
- Layering after the decoupling split (pinned by `tests/architecture.spec.ts`
  with `tests/source-graph.ts`, six layers: neutral / host-subsystem /
  client-subsystem / coordination / ui / entry):
  - Host: state is `state-model.ts` (document model) + `state-merge.ts` (pure
    three-way merge) + `state-file.ts` (load/save/retry) behind the `state.ts`
    compatibility facade; routes are `route-kit.ts` (fence, body, errors) +
    `route-handlers.ts` (handlers) registered by `routes.ts`; `host-service.ts`
    and `status-tool.ts` are the coordination layer, with subsystems `backup` /
    `credentials` / `usage` / `extract` / `account` / `mermaid-service`.
  - Client: `src/client/custom.tsx` owns the store instance, the subscription
    primitives (`shallowEqual`, `useSSelector`, `useBridgedSessions` /
    `useBridgedWorkspaces`), slot registration, controller/wiring instantiation
    and the disposer; feature controllers and wiring live in
    `src/client/features/*` (including `runtime.ts`, `state-controller.ts`,
    `overlay-root.tsx`), page-global appearance effects in
    `src/client/appearance/` (`controller.ts` wires `painter.ts`, `bindings.ts`
    and `dynamic-css.ts`), and `src/client/glass/glass-coordination.ts` syncs a
    settings surface that renders in its own host document.
  - Subsystems never import the coordination layer, entries or UI; background /
    glass / weather are three-way isolated and mermaid is isolated from them.
    Keep the guard green when moving modules or adding cross-module edges.
- The browser half talks to the host through the `/api/custom-plugin` fetch
  routes; styles are injected through one owned style element
  (`src/client/styles.ts`) with plain CSS (no CSS Modules, no `:global`
  wrappers).
- UI copy is plain Chinese; there is no i18n registration.
- UI surfaces follow the host design system (`src/client/styles.ts`): colours,
  radii, shadows, type and motion come from `--dsw-*` / `--ds-*` tokens;
  popovers use the host menu material + `--dsw-menu-backdrop-filter`, dialogs
  use the opaque `--dsw-alias-bg-layer-3` with `--dsw-elevation-prominent`,
  and settings content is card-based. Do not reintroduce self-drawn fills,
  fixed 430px windows or draggable popovers.
- Balance is **DSH account only** (2026-11-14): the host reuses the
  `deepseekAccount` service (`getState()` then `getBalance(AccountClientMetadata)`),
  which is the same recharge + bonus wallet query Settings → 账号与余额
  renders. Resolve it lazily with `ctx.get('deepseekAccount')`; do **not** add
  it to `inject` (the web profile may not ship the account bundle). Signed out →
  the card keeps the local estimate and points to Settings → 账号与余额; a null
  wallet result while `getState()` says `credential-stored` is `pending` (retry,
  never an error); a failed wallet query retries. Do not reintroduce an API-key
  balance path, a key form, or a Node/curl balance transport. The card shows
  granted/topped-up amounts, a zero-balance hint and the account service's
  usage/topUp links. The legacy `apiKey` state/credential helpers remain only
  for old state documents and status diagnostics, not as a balance source.
- Tariff rules (2026-11-14): the official page lists **peak** CNY prices per 1M
  tokens — Flash 2 / 0.04 / 8 and Pro 9 / 0.30 / 27 for input / cache-hit /
  output — and off-peak is exactly half. Peak = Beijing weekdays 09–12 / 14–18
  **excluding Chinese statutory holidays**; weekends and holidays are off-peak
  all day. `src/shared/usage.ts` carries the holiday ranges (2026/2027, checked from
  the State Council notices) and must be extended when the next notice ships.
  `src/shared/pricing.ts` is the single source (checked date + one-line note); `peak*`
  counters drive the split and `exact` stays false until a rescan fills them.
  The docs page's markdown conversion can collapse the table and drop the peak
  rows and footnote — verify against the raw HTML/curl, never WebFetch alone.
- Usage attribution: an event that arrives before its own `request/context`
  (title generation) falls back to the session model, then the last model seen
  anywhere — never a fake `unknown` row. The first open of the balance card
  backfills today's ledger with one rescan when it is empty or still contains
  `unknown`; keep that one-shot guard so a card open cannot become a scan loop.
- Floating surfaces are built from `src/client/ui/overlays.tsx`: `Popover`
  (anchored, flip/clamp, Escape/outside close, focus return), `Dialog`,
  `usePresence` (exit animation) and `ToastStack`. Open/close motion is
  150–220 ms (the popover leaves from its anchor side via `--vx-pop-shift`;
  dismissed toasts stay mounted in place for their exit) and is disabled under
  `prefers-reduced-motion`.
- Dark floating surfaces must carry the theme on their **owner document**, not
  only on the main `<html>`: Desktop can host popovers and the settings sheet in
  their own windows. `ui/overlays.tsx` exports `PluginThemeContext`,
  `applyDocumentTheme` and `useDocumentTheme`; `Popover`, `Dialog` and
  `ToastStack` mirror the current theme onto their owner document in a layout
  effect, and `SettingsPage` does the same for its page root. `vx-bg-live` also
  needs an explicit `:root.vx-dark.vx-bg-live` pair: the light live-material
  recipe is more specific than the base dark rule and otherwise wins, producing
  a light panel with light text (the reported unreadable popover). Palette
  swatches preview both halves (left light, right dark) because a dark-only
  swatch collapses all 20 families to near black.
- Motion tokens (`--vx-ease-out`, `--vx-dur-pop`, …) live on `:root`, not
  `.vx-root`: the settings page and the dialogs/toasts it owns render outside
  our overlay layer, and an undefined custom property invalidates the whole
  `animation`/`transition` shorthand there. Extend the reduced-motion block
  when adding a surface outside `.vx-root`.
- The material parameter/acceptance spec lives in `docs/liquid-glass-material-spec.md`; `[data-composer-card]` is the explicit exception that keeps the host `--dsw-menu-backdrop-filter` (no inline filter, no added lens) while structural shells must compute `backdrop-filter: none`. Plugin surface selectors/roles are single-sourced from `PLUGIN_SURFACE_MANIFEST` (`host-surfaces.ts`) + `pluginSurfaceRole`/`pluginSurfacePolicy` (`glass-policy.ts`), driven by the engine and locked by `tests/surface-manifest.spec.ts`.
- **Glass materials (2026-12-06 redo — source of truth).** The material is
  selected through inherited custom properties, never per-surface rules:
  `:root` defines `--vx-frost-*` / `--vx-liquid-*`, `.vx-dark` swaps their dark
  values, `.vx-liquid` selects the liquid trio, `.vx-glass-off` disables the
  filter/rim/noise. `.vx-glass`, `.vx-popover`, `.vx-dialog` and
  `.vx-settings-page` all read `--vx-mat-fill` / `--vx-mat-filter` /
  `--vx-mat-shadow`, so a surface never needs to know which ancestor carries
  which class, and the settings sheet (which can live in its own document) sets
  `vx-glass-on` / `vx-liquid` on its own root.
  - Both materials must stay **translucent** (frost body 0.62→0.56, liquid
    0.46→0.38, plus the token fills at 0.25–0.72 alpha). An opaque fill disables
    the backdrop filter entirely — that was the root cause of "turning glass on
    changes nothing", not a weak filter. Liquid cannot go much clearer without
    breaking text contrast on a dark backdrop (0.22 body measured 2.6:1 against
    #111 for the primary label); the clear read comes from the lens, the rim and
    the transmitted page tint, not from lowering the body further.
  - Frost = matte acrylic: 30px blur, saturation lift, a monochrome noise grain
    (`::before`, `--vx-noise-display` / `--vx-noise-image` from
    `noiseDataUrl()`), a soft top light, **no** directional specular and **no**
    rim. Liquid = Apple-style clear glass: the per-surface displacement filter,
    a **white-only** specular rim (`::after`, `--vx-rim` = `''` in liquid,
    `none` otherwise)
    whose bright arc follows the pointer (`--vx-light-x/-y/-angle`), and a
    darker bottom inner shade.
  - A custom property that references a `--dsw-*` token must be declared **on
    the surface**, never at `:root`: the host applies its tokens as inline
    properties on `<body>`, so a root-level `var(--dsw-…)` resolves before the
    body is reached and silently falls back (that bug painted white panels in
    dark mode). `.vx-glass-off` therefore omits `--vx-mat-fill` and sets the
    fill in a descendant rule instead.
- **Liquid refraction is per surface, not one shared filter.** `src/client/glass/liquid-filter.ts`
  builds a rounded-rect SDF map at alpha 255 (Chromium premultiplies
  transparent PNGs to zeros) sized to the surface in CSS px
  (`filterUnits="userSpaceOnUse"`, `primitiveUnits="userSpaceOnUse"`), bends the
  backdrop with **one achromatic `feDisplacementMap` pass**, then blurs and
  outputs only the result. The three-pass R/G/B channel split was removed on
  request: at a 17px bevel its 7% offset read as a coloured fringe on card and
  window edges ("边缘异常泛色"), never as glass. The specular rim is
  white-only for the same reason — no cyan/pink stops in `--vx-rim-bg`.
  A shared `objectBoundingBox` filter cannot carry a constant bevel: a 6% bevel
  is 23px on a 380px card and 59px on a 980px sheet, and it stretches
  anisotropically on a sidebar. Filters are cached by geometry id and rebuilt
  on resize; no `url(#vx-lg)` remains.
- **Host surfaces are discovered by colour, not by selector.** Every host class
  name is a build hash (`mP3x-q_frame`, `_surface_1w4el_1`, …), so
  `src/client/glass/host-surfaces.ts` samples a 14×9 viewport grid with
  `elementsFromPoint` and accepts a container whose computed background equals
  one of the translucent fills the token set installed (RGB ±4, alpha ±0.02).
  Floating layers are found by role (`dialog`/`menu`/`tooltip`/`listbox`/
  `alertdialog`/`data-menu-material`). The engine tags them
  `data-vx-glass="<kind>"` (+ `data-vx-glass-rim` when their `::after` is free)
  and the stylesheet gives each kind its blur budget. Host surface kinds:
  surface / sidebar / panel / dialog / menu / tooltip / toast / card / input.
  The frost rule "leave a surface that already has its own backdrop filter
  alone" must only run for surfaces that are **not tagged yet**: after the first
  pass our own `[data-vx-glass]` rule supplies the blur, and a re-scan that
  re-reads the computed filter classifies the surface as host-provided and
  silently untags it (live Desktop 0.2.2-rc.5: sidebar + centre panel appeared
  for one frame and were dropped 250 ms later). `keepsHostSurface` in
  `host-surfaces.ts` owns that decision and is unit-tested. Cold starts can
  still find an empty page while the window is hidden, so the engine also
  re-scans on `visibilitychange` and self-heals an empty result three times
  200 ms apart (without that, a fresh Desktop boot kept `tagged: []` and
  `<html>` without `vx-liquid` until a forced repaint).
- **The full-window frame must not suppress its children.** `dropNestedSurfaces`
  removes a card nested inside a glass panel (no glass on glass), but the frame
  is classified `surface` and deliberately carries no filter, so it must never
  delete the sidebar and centre panel inside it — that bug left the live
  session page with only the frame tagged. `suppressesDescendants(kind)` is the
  pure decision (`surface` → false) and is unit-tested with a frame/sidebar/
  panel/card tree.
- **Message-content buttons stay flat in liquid (2026-12-23).** The manifest
  entry `inline-button` owns `.vx-chip`, `.vx-mmd-btn`, `.vx-mmd-live` and the
  host code-block copy action `.md-code-block button`; its policy is `flat`
  (`fill: none`, no rim, no backdrop). The liquid raised family excludes these
  selectors, and a liquid guard sets `background-image: none; box-shadow: none`
  plus a subtle hover (host interactive background or `opacity: .72` for the
  code copy button). `turn-tail` chips, Mermaid diagram/code toggles and code
  block copy therefore have no gradient fill, shadow or rim; footer/icon/
  settings/composer container-level buttons keep the raised material
  unchanged, and frost is untouched. Header action buttons (`.vx-header-btn`
  and `.vx-balance-text`) joined this flat policy on 2026-12-31 — see the
  header-button bullet below. In light liquid only
  (`.vx-liquid:not(.vx-dark)`) contrast is raised with a narrow glyph edge,
  never backing blocks, white pills or heavy halos: no sidebar scrim and no
  chip/mmd background fill. Sidebar keeps primary `#0f1115` > secondary
  `#61666b` (foot button/icon/label share it and darken together on hover) >
  tertiary `#666b73`, with the single translucent sidebar layer raised to
  `BACKDROP_ALPHA_SIDEBAR_LIQUID = 0.30` in light liquid only (frost and dark
  keep `BACKDROP_ALPHA_SIDEBAR = 0.27`; no shadow/backdrop, palette tint
  follows).
  Only secondary/tertiary small copy gets a `1.5px rgba(255,255,255,.85)`
  `-webkit-text-stroke` with `paint-order: stroke fill` (no text-shadow):
  `[data-sidebar-workspace-header] > span` (`工作区`), `[class*='_time']`
  (`刚刚` / timestamps), `.vx-foot-label` (`项目`), `.vx-chip` and inactive
  `.vx-mmd-btn`; primary text, `新会话`, panel entries (`插件`/`自动化任务`/
  `更多`) and workspace/session titles get no stroke and no text-shadow.
  `.vx-chip` / inactive `.vx-mmd-btn` stay transparent flat
  (`background-color: transparent`, no surface shadow/rim/gradient), copy
  `#53585f` (hover returns primary) and at most one faint icon drop-shadow
  (`0 0 1px rgba(255,255,255,.35)`). Contrast acceptance treats the glyph
  stroke as part of text rendering (equivalent background); bare-background
  values are reference only. Rules are scoped under the tagged sidebar /
  inline button selectors so sidebar popovers, menus, settings and
  conversation overlays never inherit them; dark and frost are untouched.
  Never bring back `#33383f` global darkening, 3.5px strokes or white scrim
  blocks.
- Geometry follows the host semantic radius scale in both materials
  (2026-12-30): `.vx-settings-page` uses `--dsw-radius-panel` (28px) with 24px
  padding, `.vx-card` uses `--dsw-radius-xl` (20px) with 16px padding, and
  `.vx-settings-nav-item` / `.vx-list-item` / `.vx-prompt-row` /
  `.vx-folder-head` / `.vx-item-row` use `--dsw-radius-md` (12px).
  `.vx-popover` uses `--dsw-radius-lg` (16px) and `.vx-dialog` uses
  `--dsw-radius-panel` (28px) in both materials; the old liquid-only +2px
  overrides are gone. The popover radius is also the liquid filter's geometry
  input, so losing it produces a square card and an `r0` lens (found live).
  The host's own settings structure is panel 28 / options padding 24 / card 20,
  which is not strictly `R_outer = R_inner + gap`; forcing 44px or 4px corners
  was rejected as visually worse.
- **At most two surfaces may carry a displacement filter at once, and they may
  not overlap.** Measured in headless Edge: two simultaneous SVG-filtered
  backdrops composite fine; a third stops frame production outright
  (`Page.captureScreenshot` times out and rAF never returns), and the cost is
  per filter surface, not per pixel. Apple's guidance is the same (no glass on
  glass). Persistent surfaces (sidebar, panels, cards, inputs) keep the liquid
  body, blur, rim and pointer highlight and only lose the lens.
- **Liquid must not be a thinner frost.** Measured on the live Desktop, the
  first liquid calibration (host blur 18–30px + 0.34–0.50 fills) still read as
  "fog", which was reported as 「高级材质液态没有生效」. Liquid host surfaces now
  use a short blur with a strong saturation lift — cards/inputs 2px,
  tooltips/toasts 6px, menus / floating layers 6px — and lower fills (card 0.32,
  input 0.32, layer-2 0.34, menu 0.49). **Persistent shells (sidebar, centre
  panel) take no backdrop-filter at all, in either material**: a
  backdrop-filter makes the element a containing block for `position: fixed`
  descendants, and the host places its sidebar collapse toggle fixed against
  the viewport — with the filter on the sidebar the button dropped by the
  sidebar's 40px top offset (live report). Their translucent token fill and
  specular rim carry the material, and the page-level animation stays crisp.
  The identity comes from transmission
  and the rim, not from blur. **Liquid base shells (frame, sidebar, centre
  panel) are clean window background, not a material layer**: no base fill
  film, no outer shadow spilling across the sidebar/panel seam, no rim
  (`background: none !important; box-shadow: none !important`). The liquid
  token set keeps `--dsw-specific-sidebar-fill` **single-layer translucent**
  at `BACKDROP_ALPHA_SIDEBAR` (0.27; light liquid uses
  `BACKDROP_ALPHA_SIDEBAR_LIQUID = 0.30`) so the page background animation shows
  through the sidebar and the Desktop titlebar. The clean rule clears the
  frame, sidebar column and centre panel; the only chrome layers are the
  sidebar root and the Windows titlebar pseudo
  (`[data-windows-titlebar] .pI_x6G_frame::before`, 60px tall, above the
  sidebar column which starts below it), each painting that token once — no
  stacked translucent fill, no outer shadow, no `backdrop-filter`. With no
  palette the token keeps the host's neutral chrome RGB; with a selected
  palette it follows the palette base / dark canvas tone (matching the centre
  column) so there is no white-vs-tinted seam. Its translucent fill is still
  passed to the surface scanner so frame/sidebar hosts stay discovered. The
  clean rule is
  scoped with `:not([data-vx-glass-float])`: a floating host panel (the
  settings dialog) keeps its pane fill and shadow. Frost keeps its previous
  translucent base/sidebar tokens and has no liquid base override. Every tagged
  surface takes the rim where a pseudo-element is free
  (`data-vx-glass-rim="after"|"before"`; only liquid renders it). A settings
  sheet nested inside a tagged host panel drops its own background and shadow
  entirely, so panel + sheet + card cannot stack three milky fills (that stack
  was the settings page's fog). The plugin's own liquid cards are translucent
  white panes (`rgba(255,255,255,.58)` in the settings sheet) — opaque enough
  that the blurred backdrop cannot shimmer through the card surface (the
  reported "设置界面卡片异常模糊"), while the sheen and 1px rim keep the pane
  read.
- **Settings dialog material on the first frame (2026-12-22).** The host
  settings dialog is inserted into the DOM and its engine tag (`panel` /
  `float`) normally arrives with the throttled mutation scan (250–600 ms), so
  it used to paint its bare host background for several frames before the
  material appeared. The first painted frame is materialized by `styles.ts`,
  which keys the pane fill/shadow (`--vx-base-fill` / `--vx-host-shell-shadow`)
  on `.vx-liquid [role='dialog'][data-shortcut-modal='settings']` and the exact
  frost blur (`blur(24px) saturate(1.35)`) on
  `.vx-glass-on:not(.vx-liquid) [role='dialog'][data-shortcut-modal='settings']`,
  without waiting for a `data-vx-glass` attribute. The engine treats a
  settings dialog's computed backdrop-filter as ours (not a host-provided
  blur), otherwise the frost pre-rule would make the scanner skip tagging it.
  The engine's MutationObserver must **not** run the scan in the mutation
  microtask: doing so forced synchronous style/layout for a freshly inserted
  overlay and produced 60ms+ long tasks (and tagged dialogs during their fade-in
  as blocked `liquid-body`). Newly inserted plugin overlays get only their
  lightweight `data-vx-glass-mode` marker in the callback; the scan stays in
  the throttled/rAF pipeline and is scoped: plugin-owned mutations (`.vx-root`,
  `.vx-dialog-mask`, or any manifest surface, including portalled toasts and
  dialogs) run a plugin-only pass that skips host discovery; role-based host
  floating insertions and body-level portals outside `#root` run only the
  floating selector scan; only host changes under `#root` need the 14×9 colour
  grid. Mutation-driven full passes walk the grid in 2-row slices with 40ms
  follow-ups (`GRID_ROWS_PER_SLICE` / `GRID_SLICE_FOLLOWUP_MS`) so no single
  task blocks >20ms; initial, theme, visibility and resize syncs run the full
  grid. Resize notifications from plugin/already-tagged surfaces stay
  plugin-scoped, and a pending wider scan is never dropped by a narrower one.
  A liquid dialog scanned while its `.vx-dialog-mask` fade-in still has opacity
  < 1 is `liquid-body`; `watchAncestorAnimation` attaches a one-shot
  `animationend` / `transitionend` / `animation.finished` recheck that runs a
  plugin-only pass once the fade settles (preserving any pending wider scope)
  so the lens is evaluated. Frost's final material is unchanged (same filter,
  fill and shadow); this is verified frame-by-frame with CDP screencast.
- **The liquid lens never adds a double-digit blur on a large sheet.**
  `glass-engine.ts` hands a surface `url(#lens) blur(<n>)`; a sheet over
  400 000 px² gets `blur(2px)` because its dim mask already blurs the page
  (mask + lens at 14px was the settings fog), while a small floating popover
  directly over content keeps `blur(10px)` so its copy stays legible. The
  `--dsw-mask-blur` override is per material too: frost `blur(16px)`,
  liquid `blur(8px)` — a lighter page veil in front of a clear panel, never
  two heavy passes.
- `vx-bg-live` is now only a state marker (a page renderer is mounted); the
  material no longer changes with it. The ambient
  layer (`#vx-ambient`, `src/client/glass/ambient.ts`) is what guarantees glass
  has something to blur while no renderer is live: six soft colour fields over
  the page tint, mounted only while glass is on and no renderer is mounted, and
  reverted by the disposer. Its first calibration was too timid and measured
  out as no change at all (sidebar 0.7 luma, menu 0.3 luma); do not soften it
  back without re-running the harness.
- `--dsw-alias-bg-layer-2` is no longer kept opaque: the `glass` master switch
  (启用高级材质) lowers it to 0.58 (frost) / 0.34 (liquid) so the official
  settings panel and the shell's modals can take the material. Legacy
  `globalGlass` state migrates into `glass` and is dropped on load. Every fallback that must be readable without a
  backdrop filter (reduced transparency, no `backdrop-filter` support) paints
  `--vx-opaque-fill` (an absolute `#fff` / `#232324`), never a `--dsw-*` token:
  the glass token set makes those translucent, so a token fallback would leave
  copy on an unfiltered translucent pane. `hostSurfaces: false` (the settings
  page's separate document, or glass off) disables the scan entirely, so host
  menus/dialogs are not tagged and get no specular rim either. The page renderer also gets a bounded self-heal
  (three retries) if its first DOM append is lost while the shell settles.
- **Pointer motion and row hover (2026-12-20).** While the pointer moves in
  liquid mode, floating surfaces carry `data-vx-glass-frozen` only as a
  motion marker: list rows use a composited `::before` hover highlight with
  both the row and pseudo transitions set to `none` (instant hover switch), and
  `--vx-light-*` is not written until the pointer settles. The marker must
  **not** swap `backdrop-filter`, drop the inline SVG lens or change
  `data-vx-glass-mode`: doing that on every move rebuilt the filter chain and
  re-rasterized the backdrop (the 0.14.0 Desktop jitter). After 150ms idle the
  marker is removed and the final highlight is written once. Host surfaces
  already carrying `data-vx-glass` are preserved across scans **and across
  fill-set changes** (light ↔ dark theme) because the tagged stylesheet makes
  their background transparent, so the colour probe cannot rediscover them.
  Base-shell ownership is deterministic: candidates are grouped by kind and
  overlapping region, and the outermost wrapper (smallest DOM depth) wins
  (frame surface, sidebar column, centre panel; the nested sidebar root never
  alternates with the outer column). `body`/`documentElement` are never host
  surfaces, and a floating host layer suppresses nested non-floating surfaces
  (no glass on glass inside the settings dialog). `scripts/dom-snapshot.mjs`
  pins the snapshot clock (seed rows, dsh server and browser `Date`) to the
  fixed base day `2026-12-20`, normalizes `YYYY-MM-DD` / `YYYY/MM/DD` / `MM-DD`
  dates as a fallback, and rewrites only the export-done
  `N 字节 · 已开始下载` line to `<BYTES>` (Mermaid engine byte sizes stay
  real), so the 30-state baseline is date- and machine-independent. Frost never gets the marker;
  both materials share the host-aligned radii (popover 16px / dialog 28px,
  settings page 28px / card 20px / nav and list rows 12px).
  Settings cards carry no diagonal sweep in either material (static rim, top
  thin light and bevel stay). Settings page under SwiftShader is ~54–56fps in
  both materials (baseline limitation, not a blocker).
- Every anchored card shares one shell in `styles.ts`: `.vx-popover` is a flex
  column with `overflow:hidden`, the head is `12px 14px 6px`, the single
  scrolling `.vx-pop-body` is `4px 14px 10px`, and an optional `.vx-pop-foot`
  is `6px 14px 12px` with a top border. Do not give a card its own padding or
  scroll container — that is how the balance card drifted into a different
  surface. The header balance card is a one-screen summary (today + monthly
  budget + 刷新/扫描/完整用量); 7/30/90-day ranges, CSV and balance detail stay
  in Settings → 用量与额度.
- **Popup host, corrected 2026-12-06 on Desktop 0.2.2-rc.5.** The rc.3 note that
  said plugin popovers render in a separate transparent window is obsolete: in
  rc.5 `shell.overlay` mounts into `AppFrame`'s `[data-shell-overlay]` inside
  the main document (`AppFrame.tsx:328`, `position:absolute; z-index:20`), and
  the only separate `WebContentsView` surfaces in `lib/main.js` are auth flows.
  Real backdrop blur and refraction therefore work for our popovers. Keep the
  run-time guards anyway: the filter may only be referenced when
  `CSS.supports('backdrop-filter', 'url(#…)')` holds (Chromium yes, Safari /
  Firefox no → frost fallback), and every surface keeps a legible fill of its
  own so it still reads if a future host moves the overlay into its own window.
  `SettingsPage` still mirrors `vx-glass-on` / `vx-liquid` on its own page root
  and `applyDocumentTheme` on its owner document, so a settings surface that
  runs in another document is material-complete. `:root.vx-dark` swaps the
  recipes to their dark values. Appearance saves are broadcast on
  `vx-custom-plugin-state`; a settings surface that runs as a separate plugin
  instance updates the main store, and the receiver only applies cfg, never
  re-saves.
- Entry map: the header 「个性化」 button opens only the appearance popover
  (`QuickAppearancePanel`); everything else lives in the settings-page hub
  (`SettingsPage`, sections appearance/folders/prompts/search/export/
  extensions/usage/data). Keep one primary entry per feature. Management links
  that need the settings page (balance card 完整用量, appearance 完整设置,
  prompt 管理提示词, palette actions) call `openHostSettings`, which drives the
  host's real entry controls (account menu → 设置, or a direct trigger) and then
  selects our 个性化 nav cell; keep the `Ctrl+Alt+,` toast only as the
  unreachable fallback.
- Pure UI models live in `src/client/ui/`: `anchor.ts` (placement),
  `prompt-model.ts` (validation/tags/filter/sort/import), `folders-model.ts`
  (tree mutations), `command-model.ts` (filter/group/recent). Keep them
  DOM-free and covered by their spec files when changing behaviour.
- Settings-page components may not receive the session/workspace hooks; the
  folder tree degrades to ids instead of failing. Do not assume `useSessions`
  props exist on `settings.section`.
- The host settings overlay is a body-level `position:fixed` layer at
  `z-index:1000`, above the shell overlay layer that contains `.vx-root`.
  While our hub is mounted it sets `settingsSurfaceOpen`; global modals, the
  command palette and toasts then render from `SettingsOverlays` inside that
  page. Rendering them from `.vx-root` while settings are open makes them
  invisible behind the host panel.
- All decision surfaces use `ui/overlays.tsx`'s `Dialog`; do not reintroduce
  the retired `.vx-modal` / `.vx-modal-mask` classes. The prompt editor must
  confirm before discarding a dirty draft on Escape/mask/Cancel.
- `settings.section` may receive no session/workspace hooks. `SettingsPage`
  falls back to `useBridgedSessions` / `useBridgedWorkspaces`, which read the
  shallow snapshots mirrored into `sessionIndex` / `workspaceIndex` by the
  always-mounted `OverlayRoot`. Keep those snapshots reference-stable to avoid
  a store render loop.
- `src/dsh-home.ts`, `src/mount-once.ts`, `src/loopback.ts` are standalone
  utility modules kept in-tree so the package builds standalone.
- Background palettes and their dark-mode derivation live in
  `src/client/palette.ts` (`toDarkRamp`: keep hue, compress saturation ×0.55,
  drop lightness onto the dark ramp). Palettes are selectable in both themes —
  there is no dark-mode forcing back to default, and theme flips re-run the
  appearance painter (`s.dark` is in its effect deps).
- The Host state file is `$DSH_HOME/custom-plugin-state.json`. It is shared by
  every dsh host under that home — including dsh Desktop's separate profile —
  so an atomic replace there must name its temp file after the writing process
  (`tempPathFor`); a fixed temp name is a cross-process race, not just an
  in-process one. On Windows a rename can still hit EPERM/EACCES/EBUSY while a
  scanner or the other host holds the destination: `replaceStateFile` retries
  with backoff, fails fast when the target is a directory, and only then falls
  back to an in-place write verified by reading the document back.
- State-document invariants (all covered by `tests/state.spec.ts` /
  `tests/state-merge.spec.ts` / `tests/loader-entry.spec.ts`, with the
  `credentialStatus` TTL cache covered by `tests/host-apikey.spec.ts` /
  `tests/routes.spec.ts` — keep them holding when touching
  `src/state-model.ts`, `src/state-merge.ts`, `src/state-file.ts`,
  `src/index.ts`, `src/host-service.ts`):
  - `loadStateFile` distinguishes ENOENT (fresh install) from transient read
    errors (1.5s/3s/6s retry ladder) and corruption (rename aside as
    `.corrupt-<pid>` before adopting defaults). A syntactically valid document
    whose folders/stars fail the same shape gates the browser uses is treated
    as corruption too — it is quarantined before defaults, never adopted.
    Usage rows are normalized on load (`normalizeUsageMap`), so a hand-edited
    counter can never make a later fold concatenate a string. Only a document
    that can be neither read nor quarantined makes it reject, and the loader
    then flips the read-only gate (`stateWritable` funnels through
    `saveNow`/`saveSoon`) instead of ever persisting never-loaded defaults.
  - Every save stat-compares (mtime+size) against the last-seen baseline and
    three-way-merges an externally written document back in; the usage ledger
    unions per counter (`theirs + ours − base`). A whole-file overwrite on top
    of a foreign write is the bug this exists to prevent.
  - Browser edits are gated by `normalizeFolders` / `normalizeStars`
    (`src/state-model.ts`, re-exported by `src/state.ts`): reject the whole
    edit, never truncate — the client owns the full document.
    `credentialStatus` is a 5s-TTL cache invalidated by
    `applyEdit` and `migrateLegacyApiKey`; keep save responses truthful about
    the edit just applied. `applyEdit`/backup-import rollback keeps section
    references, never a deep clone of the 90-day usage ledger.
- The client's uninstall disposer must revert every page-global side effect
  (theme token overrides, `<html>` root classes, the liquid-glass SVG filter,
  the `vx-bg` background layer, anti-scroll's
  `scroll-behavior`/`data-vx-anti` attributes, in-place Mermaid
  wrappers, pending balance/load-retry/greeting timers, the calm-zone measure
  poll); a new global effect added to the appearance painter needs a matching
  line in `appearance/painter.ts`'s `dispose()`; the chat-DOM scanner's
  `MutationObserver` and debounce timer are cleaned up in
  `features/mermaid-wiring.tsx`'s effect cleanup (`mermaid-controller.ts`'s
  `dispose()` only stops scanning and restores wrappers) — the entry disposer
  at the bottom of `src/client/custom.tsx` calls every controller's `dispose()`.
  `saveCfg`
  refuses to POST until a state read has succeeded (`cfgLoaded`) — unloaded
  factory defaults must never reach the host.
- **Cold-start continuity (2026-12-30).** The client entry starts `loadCfg()`
  at install and arms a boot gate (`appearance/boot-gate.ts`): `<html>` carries
  `vx-boot-pending`, which hides plugin-owned UI (`.vx-root` plus the slot
  surfaces `.vx-foot-btn`, `.vx-header-btn`, `.vx-balance-wrap`, `.vx-anchor`,
  `.vx-mmd-wrap`, `.vx-settings-page`) until the first `applyAppearance()`
  pass runs; the `applyAppearance` wrapper then releases the gate
  (`vx-boot-reveal`, 140ms opacity-only fade, no layout shift) and removes the
  reveal class after 220ms. `BOOT_GATE_TIMEOUT_MS = 500` releases it if the
  state read stalls; reduced motion gets the release without the fade; dispose
  clears timers and both classes. `OverlayRoot` only calls `loadCfg()` when
  `booted` is still false (the install call is in flight/done), and
  `state-controller.loadCfg` dedupes in-flight reads. The background layer and
  ambient layer get an 180ms opacity fade (`vx-layer-in`, disabled under
  reduced motion). Background warmup stays on-demand-safe: nothing is
  requested at runtime construction or while `bgFx === 'none'`; `onCfgLoaded`
  calls `bgRuntime.prefetch(cfg)`, which schedules an idle task (1600 ms boot
  settle, then `requestIdleCallback` with a 1500 ms timeout / late task
  fallback): `bgFx === 'ascii'` fetches the active preset's chunk, while
  `bgFx === 'shader'` chains one idle slot per remaining shader style to
  precompile on the live WebGL2 context (via `ShaderBackdrop.prewarmStyle`,
  using the pinned `PAPER_VERTEX_SHADER` copy and the live mount's `gl`; no
  extra context/DOM) and predecodes the shared noise image. Each step re-checks
  the live config, and a newer prefetch, tier turn-off or dispose cancels the
  pending task/slot. A reef/koi/bg-off boot never requests `sharks`, a
  background-off boot loads no scene chunk and creates no WebGL context, and
  the shader prewarm does not add long-task entries (verified: prewarm compiles
  are 0–5 ms on the live context; the old throwaway-context variant added
  50–57 ms idle tasks and was replaced). Both prefetchers swallow failures,
  mount nothing and never report diag. The `importSceneModule` promise is
  cached at module scope so the prefetch is reused by the backdrop build. Verified 5x per mode/theme: 0 visible unstyled
  frames, appearance→canvas 63–70ms (was 121–187ms, sd 64–76ms → 2.6–5.1ms),
  CLS unchanged, longtasks unchanged in max; evidence in
  `docs/liquid-glass/polish-round3/`.
- **Control/card geometry and host settings entry (2026-12-30, round 4).**
  Host measurements on 0.3.0-rc.4: primary/secondary button 36px, selector
  36px (radius 12, padding 0 14), text input 32px (radius 12, padding 0 10),
  small button/icon button/compact trigger 28px, row action 24px, switch
  20px. Plugin mapping: `.vx-button` 36px (padding 0 14, border-box so labels
  match buttons), `.vx-button-sm` 28px (padding 0 10), `.vx-input` 32px with
  `box-sizing: border-box` (the UA content-box made it render 42px),
  `.vx-select` 36px, `.vx-btn` 28px, `.vx-btn-sm` 24px, `.vx-segmented-item`
  28px; `.vx-icon-button` 28 / `.vx-icon-button-sm` 24 / `.vx-switch` 20
  already matched. `.vx-textarea` stays content-box (rendered height
  preserved); settings nav items stay 31px (horizontal tab strip, not the
  host's 40px vertical nav cell — aligning would bulk the strip). Card stroke
  now matches the host settings card: `1px solid
  var(--dsw-alias-settings-card-stroke, rgba(0,0,0,.16))` (dark resolves
  rgba(255,255,255,.2)) with `box-shadow: none` for base/frost/glass-off
  cards, `box-sizing: border-box`. Liquid cards keep
  `box-shadow: var(--vx-liquid-card-shadow)`: per spec §3.0/§3.3 the raised
  outer shadow/bevel is part of the material hierarchy (A/B removing it
  changes 79,145 px up to 12 luma; outer shadow darkens the area outside the
  card edge by ~7 luma and the top bevel adds ~3 luma), and the host border is
  layered without deleting it. The host settings panel now fades in with the
  host Modal rhythm: `animation: vx-host-settings-in
  var(--ds-transition-duration, .2s) var(--ds-ease-in-out, ease-in-out) both`
  inside `prefers-reduced-motion: no-preference` (opacity only, no
  displacement; reduced motion is un-animated). First frame is opacity 0 with
  the liquid/frost pre-rule fill/shadow already applied; the engine's fast
  pass tags `panel/float/rim=after` +5–11 ms later while opacity is still 0;
  frost's `backdrop-filter: blur(24px) saturate(1.35)` stays active during the
  fade (A/B toggling it at opacity 0.776 changes 84,522 px, max 7 luma), and
  liquid's panel keeps `backdrop-filter: none` (no lens by policy) — no
  white-then-glass frame. Evidence in `docs/liquid-glass/polish-round4/`
  (kept out of git).
- **Control radii close-out (2026-12-30, round 5).** Host 0.3.0-rc.4 control
  semantics: 36px buttons/selectors/row actions use radius 12px (padding 0 14),
  32px inputs use radius 12px (padding 0 10), 28px buttons/icons/close/compact
  triggers use 8px, 24px row actions use 4px (expander) or 8px (foldToggle),
  20px switch 999px. Plugin now matches: `.vx-button` 12px, `.vx-input` 12px
  with `padding: 0 10px`, `.vx-select` / `.vx-textarea` / `.vx-command-input`
  inherit 12px (textarea keeps `padding: 8px 10px` and content-box height),
  `.vx-button-sm` explicitly re-pins 8px for 28px buttons (it inherits
  `.vx-button`), and `.vx-rename-input` explicitly pins 8px so the 24px inline
  rename input does not inherit 12px. Full control scan decisions: keep 8px for
  `.vx-btn` (28), `.vx-icon-button` (28), `.vx-header-btn` / `.vx-foot-btn` /
  `.vx-balance-text` (28), `.vx-btn-sm` / `.vx-icon-button-sm` (24, inside the
  host 4–8px range and equal to the host 24px foldToggle), `.vx-chip` /
  `.vx-mmd-btn` (inline small buttons), `.vx-segmented-track` (8, item 6 =
  8−2 concentric; host has no segmented control), `.vx-swatch` (8: the host's
  20px themeCube is a 171×84 full-width card, while this is a 5-column 90×50
  swatch with a 26px inner box — 20px would read pill-like and break
  concentricity), and `.vx-format-card` (12: a ~54px compact option card, not
  the 84px theme card). Keep 4px for `.vx-mini` (17–18px inline icon action)
  and `.vx-toast-action` / `.vx-toast-close` (inline text actions). Keep 999px
  for `.vx-switch`; keep 12px for `.vx-list-item` / `.vx-prompt-row` /
  `.vx-item-row` / `.vx-folder-head` / `.vx-settings-nav-item` (host nav cell
  is 12px). Containers (`.vx-card` 20, `.vx-settings-page` / `.vx-dialog` 28,
  `.vx-popover` 16) are unchanged from round 2. Evidence in
  `docs/liquid-glass/polish-round5/` (kept out of git).
- **Header action buttons stay flat (2026-12-31, 0.14.5).** On host 0.3.0-rc.4
  the session header row is `.wSkVaW_headerActions` (with the title cluster
  `.wSkVaW_titleCluster`): host-owned title `.wSkVaW_crumbCurrent` and the
  host agent-preset label `span.SVAs4q_label` (transparent, no shadow, no
  backdrop-filter, radius 4px) are untouched; plugin-owned
  `button.vx-header-btn` (个性化 / 提示词) and
  `button.vx-header-btn.vx-balance-text` (额度) moved from `small-button`
  (raised) to `inline-button` (flat) in `PLUGIN_SURFACE_MANIFEST`. Liquid
  previously painted `linear-gradient(...)` fill, inset/outer `box-shadow` and
  a conic `::after` rim; now both materials compute transparent background,
  `background-image: none`, `box-shadow: none`, `backdrop-filter: none`,
  `1px solid transparent` border, radius 8px, `position: static` and no
  pseudo-element. Click area (63×28, `padding: 3px 2px`), icons and copy are
  unchanged; hover keeps the host interactive background tint and returns copy
  to the primary colour, `:focus-visible` keeps the 2px outline. Measured
  normal-state contrast on the live header: frost light 5.54, frost dark 12.23,
  liquid light 5.32, liquid dark 9.63 — all ≥ 5.3 chip threshold (hover primary
  colour ≥ 13.89). Evidence screenshots and computed values are in
  `docs/liquid-glass/polish-round6/` (kept out of git).
- Background motion defaults to the neutral **无颜色 + 鲨群** pair:
  `bgFx: 'none' | 'ascii' | 'shader'` (default `'ascii'`), `bg` default
  `'default'` (`无颜色`, follows the host theme — never auto-select a palette
  colour the user did not pick; unknown palette names also resolve to neutral),
  and `bgFxPreset` / `bgAsciiPreset` default `'sharks'`. Older documents carry
  the old factory default `bg: '天青灰'` with no pick marker; `normalizeCfg`
  (and its client mirror in `state-controller.ts`) migrates `bg === '天青灰'`
  without `bgPicked: true` to `'default'` once — idempotent because `'default'`
  never matches again. Picking any swatch in the appearance bindings sets
  `bgPicked: true`, so a later explicit 天青灰 pick survives future loads;
  other palettes and marked documents are never rewritten. An
  explicit `'none'` (or a legacy `false`) stays off; a missing `bgFx` key uses
  the default, while any *present* value outside the enum normalizes to
  `'none'` so a malformed document can never turn the layer on. Each tier also
  remembers its own last preset in `bgAsciiPreset` (default `sharks`) /
  `bgShaderPreset` (default `mesh`), which `pickTier` restores; `normalizeCfg`
  re-homes a cross-tier or unknown active id to that tier's remembered value,
  and seeds the memories from a legacy `bgFxPreset`. The Phase 1 boolean archive
  migrates `true → 'ascii'`, `false/other → 'none'`.
- Page-scoped presets use the page-background layer (`div#vx-bg`), appended to
  `<body>`, never inside `.vx-root`: the overlay slot's ancestor is the shell's
  `.pI_x6G_overlayLayer` (`position:absolute; z-index:20`), so `.vx-root`'s
  2147483000 only orders plugin surfaces locally and native dialogs at body-level
  `z-index:1000` paint above the weather FX (measured live on 0.2.1-rc.5). The
  layer is `position:fixed; inset:0; z-index:-1; pointer-events:none;
  aria-hidden="true"`. `<html>` is transparent while `body` carries the opaque
  canvas fill, so a negative z-index child paints above the body fill and below
  every content surface.
  - The **backdrop token set** is part of the layer contract: while *any*
    renderer is mounted — glass on or off — `applyAppearance` overrides the
    three shell fill tokens at `BACKDROP_ALPHA_BASE = 0.25` /
    `BACKDROP_ALPHA_LAYER1 = 0.27` / `BACKDROP_ALPHA_SIDEBAR = 0.27`
    (light liquid sidebar uses `BACKDROP_ALPHA_SIDEBAR_LIQUID = 0.30`)
    (palette.ts), keeping each token's own RGB. While glass is on in liquid,
    `glassTokenSet` tints `--dsw-specific-sidebar-fill` to the palette
    base / dark canvas tone at the same translucent alpha (see the clean
    base-shell bullet above); frost keeps the family tab / host colour with
    its translucent sidebar token. The complements multiply out to
    ≈0.41 in the column and ≈0.40 in the sidebar — 4× the ink — and because the
    canvas tint equals the same family colour, the page hue does not move. Cards,
    dialogs, menus and the composer keep their own untargeted opaque fills, so
    text-heavy surfaces never get texture behind them; `-bg-layer-2` and
    `-bg-overlay` are deliberately left alone. When no renderer is mounted the
    tokens are removed, so the page returns to the normal opaque fills.
  - The **calm zone** is a DOM veil, not a canvas alpha mask: `#vx-bg-veil`
    inside the page layer is one rectangle over the shell's centre column. Light
    mode fills it with **28% page tint** and **no backdrop blur**; dark mode
    fills it with the page tint too (`--vx-veil-base`, published by
    `SceneBackdrop.veilBase()` via `setBgVeilBase`; every scene now composites
    ink over a white/black canvas, so the tint is the visible base) using a
    **per-family recipe** (`sceneVeilLook` / `setBgVeilLook`, inline
    `--vx-veil-alpha`, `--vx-veil-blur`, `--vx-veil-feather`): ink
    34% / 0px / 24px, dark-only ambient 18% / 0px / 28px. The shader tier keeps
    its own veil in `bg-runtime.ts`: light 38% / 12px / 16px, dark
    54% / 16px / 28px. The veil lowers local contrast with its tint; it must
    never blur glyph scenes — ink glyphs draw at 8–14px and even a 3px backdrop
    pass merges neighbouring characters into grey blobs (live Desktop bisect
    2026-12-06: 28% + 3px read as "背景动效全部糊没了", 28% + 0px kept every
    character while the copy stayed calm). The dark end is much more sensitive
    to a hard edge, so the feather is always wider than the light 16px; the
    ambient recipe uses the lightest tint so small lights survive. There is no
    per-scene exposure or brightness boost any more: the old lagoon exposure and
    ambient lift were removed with the full-colour paintings, and the fixed-ΔL
    dark ink (+0.48) keeps dark glyphs readable at the lower concentration. The
    fill base and recipe are pure functions in `bg-scene.ts` (`sceneVeilBase`,
    `sceneVeilLook`) and are covered by `tests/bg-scene.spec.ts`. The sidebars
    stay sharp. Outside the rectangle the background stays at full strength, so
    the left sidebar (including the logo band), the Windows titlebar, the bottom
    row and the right panel keep their texture. The veil covers the whole column
    — header, hero and blank top included — so there is no partial patch above
    the transcript. Its edges carry a linear feather from the family recipe, but
    the geometry is a plain rectangle: no diagonal distance field and no
    rounded/irregular fade shape. `bg-runtime.ts` measures the centre column
    through `measureContentZone` (`bg-veil.ts`), whose geometry walk-up lives in
    `bg-columns.ts`: walk up from the composer to the nearest ancestor that
    spans ≥75% of the viewport, is ≥60% of its height, and has at least one tall
    narrow sibling (sidebar/rail or right panel); the direct child containing
    the composer is the centre column. No hashed shell class names are involved.
    In `bg-runtime.ts`, a `ResizeObserver` observes that centre element; every
    layout frame during a sidebar/right-panel transition (or a drag) calls
    `pushBgFocus`, which sets the veil's `left/top/width/height` directly — the
    veil moves in lockstep with the column instead of chasing a tween. There, a
    300 ms poll only re-anchors the observer when the column element is
    replaced; the only CSS transition left on the veil is the 180 ms opacity
    fade for the 避让正文 switch. The renderer wrappers no longer own a mask
    (`setFocus`/`buildFocusMask` are gone); `bg-focus.ts` no longer exists.
- **2027-01-02 background depth/motion detail polish (0.14.7) + 0.14.6 preset
  trim (current source of truth).** 0.14.7 ships the light 夜色 variants,
  three-layer light depth, 200 ms cross-fades with idle prewarm, shader
  adaptive quality, the glass-scan skip and the rapid-click/edge-case fixes
  described below; package version is 0.14.7. 0.14.6 removes nine presets
  (`jellyfish`, `robots`, `dog`,
  `tang`, `rays`, `swirl`, `metaballs`, `voronoi`, `spiral`) and renames the
  kept character presets by display name only (ids unchanged):
  `reef` 潮纹, `night` 浮星, `turtle` 涟漪, `manta` 暗流, `dolphin` 涌浪,
  `seahorse` 水草, `hammerhead` 点阵, `koi` 游痕, `starlings` 群飞,
  `fireflies` 流萤, `city` 夜城, `servers` 机柜; `sharks` stays 鲨群.
  Deleted character ids fall back to `sharks`; deleted shader styles fall back
  to `mesh`; both are pinned in `tests/state.spec.ts`. The result of the
  preceding visual polish:
  - **Unified monochrome ink.** Both tiers now share one ink rule: ink is
    derived from the surface lightness at a fixed per-theme ΔL
    (`LIGHT_INK_DELTA = -0.70`, `DARK_INK_DELTA = +0.48` in `palette.ts`;
    strength scales alpha only, never ΔL). There are no neon or high-saturation
    accents, no decorative colour bars, and no per-preset hues. The old
    full-colour lagoon paintings and their sampled `veilBase` / exposure /
    `DARK_AMBIENT_BOOST` machinery are gone; `scenePalette` uses dark alpha
    scale 1 and the shader palette uses only tint→ink mixes.
  - **Character tier (13 presets, 8 ink + 5 ambient).** `sharks`
    keeps its `ascii-things` (MIT) ink simulation, columns/speed/density style
    and only drops with the unified concentration. The seven former lagoon ids
    (`reef`, `night`, `turtle`, `manta`, `dolphin`, `seahorse`, `hammerhead`)
    and five night ids (`koi`, `starlings`, `fireflies`, `city`, `servers`)
    are twelve distinct monochrome glyph simulations in
    `src/client/scenes/glyph-worlds.ts`, each with its own algorithm (caustic
    wave interference, starfield, concentric ripples, divergence-free current
    streamlines, swell contours, kelp ribbons, breathing dot lattice, orbiting
    Lissajous trails, boids murmuration, wandering pulse field, skyline lights,
    rack indicators) — not one renderer with different parameters. They share
    `glyph-runtime.ts` (opaque 2D canvas, `alpha:false`, columns→cell grid,
    capped DPR 1.5, `ResizeObserver`, visibility pause, dt-normalized speed,
    `setOptions`/`resize`/`pause`/`resume`/`destroy`) and reuse
    `ascii-things/rendering` `hash3` / `current` (MIT). The 夜色 group renders
    in both themes: `scenePresetForTheme` always returns the stored preset (no
    light-mode fallback to `sharks`); on light surfaces `sceneCreateOptions`
    passes `lightAlphaScale = LIGHT_AMBIENT_ALPHA_SCALE (0.86)` so the same
    fixed-ΔL ink stays slightly lighter than the ink presets, and
    `glyph-runtime.ts` draws light surfaces with three depth anchors
    (`GLYPH_DEPTH_LAYERS`: far/mid/near alpha 0.48/0.74/1.00, glyph size
    0.74×/0.90×/1.08×) interpolated smoothly by row (`glyphDepthAt`, smoothstep
    through the anchors) so there is no hard band seam; the row tables are
    rebuilt on resize, dark mode keeps the single-layer look. The light variant
    never raises default concentration; a contrast gate
    (`tests/bg-depth-motion.spec.ts`) pins fixed-ΔL ink, default worst-case
    body contrast ≥7:1 and no drop against the 1.0× baseline for every palette
    and strength/opacity combination. All glyph presets expose
    density/speed/opacity; `sharks` keeps density 0.65 (range 0.3–1.0), the
    glyph presets use density 0.5 (0.2–0.8) and columns 100; the five ambient
    presets expose speed/opacity only in the panel. The column floor is 40 in
    both `resolveSceneSpec` and `glyph-runtime.ts` (was 60, which collapsed the
    0.20–0.30 density steps into one grid — a dead zone); a test pins every
    0.05 density step to a distinct column count on every ink preset. Preset groups are 墨色 (8)
    and 夜色 (5) in both themes; the 插画 group and the 单色印刷 switch are
    retired (`bgLagoonInk` stays in the flat state document for compatibility
    but is ignored; `showsLagoonInk` returns false).
  - **Concentration and sliders.** Every preset's opacity default is the
    unified **0.36** (range 0.06–0.66, step 0.05), down from the old
    0.55–0.95; old stored overrides clamp into the new range. Every exposed
    slider default is exactly the midpoint of its declared range, pinned by
    tests: sharks density 0.65 (0.3–1.0) / speed 0.9 (0.2–1.6); all glyph
    presets speed 0.5 (0–1.0) and density 0.5 (0.2–0.8); all shader styles
    speed 0.5 (0–1.0), intensity 0.5 (0.1–0.9), opacity 0.36 (0.06–0.66).
    The config stays flat (`bgDensity`, `bgSpeed`, `bgFps`, `bgFontPx`,
    `bgOpacity`, `bgIntensity`, `-1` = preset default); `resolveSceneSpec`
    scales columns from each spec's own `density` default, and
    `effectiveParam`/`setParamInCfg` clamp old values.
  - **Shader tier (6 distinct Paper Shaders fragment shaders).**
    `src/client/bg-shader.ts` keeps `mesh`, `smoke`, `dither`, `grain`, `warp`,
    `neuro` — one distinct shader each — retuned to the same restrained
    monochrome language: `shaderPalette` mixes tint→ink at 0.22 / 0.40 / 0.62 ×
    strength on light and ×0.25 of that on dark; intensity 0.5 maps to moderate
    distortion/thickness/dot/grain values; opacity 0.36. Noise textures are
    cached per document (`sharedNoiseImages` WeakMap) so idle prewarm decodes
    the data URL once and noise styles mount with their sampler on the first
    try (no second mount/context; the old per-backdrop remount is gone);
    WebGL2 loss still falls back to the character tier. The tier also adapts
    render density with hysteresis (`SHADER_QUALITY_LEVELS`: 4M/2M/1M/0.5M
    physical pixels and min pixel ratio 1/0.75/0.5/0.35; `SHADER_ADAPT`: 1 s
    windows, degrade below 28 fps for 2 windows, recover above 52 fps for 4
    windows) by calling Paper's `setMaxPixelCount`/`setMinPixelRatio` (no
    remount); the wrapper carries `data-vx-bg-quality` for verification.
    Budgets are physical pixels independent of DPR; Paper's `devicePixelsSupported`
    branch uses `devicePixelContentBoxSize` (headless emulation reports CSS
    pixels there, so DPR2 live canvas stays at the level budget; 4K DPR1
    measures 2667×1500 → 1886×1061 → 1333×750 → 943×530).
  - **Motion and switching.** Same-tier preset/style switches and cross-tier
    swaps cross-fade over `BG_CROSSFADE_MS = 200` (old renderer stays alive
    underneath until the incoming one has painted, then fades out and is
    destroyed). A reduced-motion flip mid-fade settles immediately (outgoing
    canvas/mount released, current opacity restored), and a scene paused
    before its first rAF paints a still frame (`drawn` guard in
    `glyph-runtime.ts`). A theme flip mid-fade updates both the live and
    fading engine palette/blend. Both tiers pause on `window` blur/focus in
    addition to hidden tab / reduced-motion handling; glyph speed is
    dt-normalized so 60 Hz and 120 Hz screens advance the same scene time.
  - **Glass scan skip on background repaints.** `appearance/painter.ts` keys
    the glass document work with `glassDocumentKey(plan)` (mode, tokens,
    ambient, engine fills/flags) and only calls `applyGlassDocument` when the
    key changes or on dispose. Background-only repaints (preset/slider/strength)
    therefore skip `syncGlassDocument`'s 14×9 host colour grid — the old
    50–57 ms switch long task (161 `elementsFromPoint` calls, 53.9 ms) is gone
    in profile (`longtasks: []`); DOM/geometry changes remain covered by the
    glass engine's own observers, and theme/material/background toggles still
    change the key.
  - **Chunks and attribution.** `SCENE_SHARED_CHUNKS` is `scene-core` +
    `scene-glyph` (13 scene chunks + 2 shared = 15); glyph presets load
    `[scene-core, scene-glyph]`, `sharks` loads `[scene-core]`. NOTICE credits
    `ascii-things` (MIT) for the ink scene and `hash3`/`current`, Paper Shaders
    (Apache-2.0) for the shader tier, and documents the original glyph
    algorithms and standard references (boids, wave caustics, etc.).
  - **Performance note (this verification environment).** Headless Chrome in
    the sandbox has no GPU and runs WebGL through SwiftShader: the 2D character
    tier holds ~26–27 fps (p95 50 ms in the 1280×822 harness) with 0 long
    tasks on preset switches (was 1–2 × 50–57 ms before the glass-scan skip),
    while the full-screen WebGL shader tier is software-rasterised at ~4 fps
    with 230–270 ms long tasks at level 0; the adaptive quality ladder degrades
    to level 3 (882×567, 0.5M pixels) and holds ~9 fps with ~110 ms long tasks
    (baseline 0.14.5/0.14.6 measured the same way is equally limited, and
    `smoke` dark+frost crashes the headless renderer in both builds). These
    figures are environment-bound; real-GPU behaviour is not verified here.
    The adaptive ladder is the runtime downscaling mechanism for slow GPUs; if
    a preset still drops below 30 fps at 1280×822 or 24 fps at 1920×1080 on a
    GPU host, lower `maxDpr` (1.5 → 1.25 → 1) or the top `SHADER_MAX_PIXELS`
    level. Rapid-click stress (10/20 same-tier, 10 cross-tier, 10/20 shader
    styles) leaves 1 canvas/wrapper, all old WebGL contexts lost (43 created /
    42 lost while live, 43/43 after returning to character), 0 DOM drift, 0
    blank frames, no errors, and stable GC'd heap.
- The background-motion panel lives inside `AppearanceControls`
  (`src/client/ui/appearance-controls.tsx`, rendered by
  `features/quick-appearance-panel.tsx` and `features/appearance-section.tsx`).
  It reads/writes six **flat** config fields —
  `bgDensity`, `bgSpeed`, `bgFps`, `bgFontPx`, `bgOpacity`,
  `bgIntensity` — where `-1` means "follow the active preset"; `normalizeCfg`
  rewrites any negative/non-finite value to `-1`, and the panel clamps every
  write to the active preset's declared `ranges` through `bg-params.ts`
  (`paramRange` / `effectiveParam` / `setParamInCfg` / `resetBgParams`).
  Knobs are per tier **and preset**: character ink scenes (including the
  seven redesigned glyph presets) expose density/speed/opacity, ambient night
  scenes expose speed/opacity, shader styles expose speed/intensity/
  opacity; `fps`/`fontPx` are no longer shown. Presets render through
  `presetGroups(tier, dark)` — 墨色 / 夜色 (both shown in both themes) for the
  character tier, one 光影 group for shaders — with a `.vx-preset-group-label`
  caption per group. The old 单色印刷 switch is retired (`bgLagoonInk` is
  ignored). Slider input updates the store
  immediately but the host POST goes through one `createDebouncedSaver` (320 ms,
  `BG_PARAM_SAVE_MS`); tier/preset/strength/focus are discrete and call
  `saveCfg` directly after cancelling the pending debounce. "恢复默认参数"
  clears only the flat overrides — tier and preset stay put. The **avoid-the-copy**
  switch (`bgFocus`, 避让正文, default on) is rendered even while the tier is
  关闭 because it is a stored preference. The **ink-strength** choice
  (`bgStrength: soft | standard | strong`, default standard, multipliers
  0.45 / 0.62 / 0.9 via `BG_STRENGTH_SCALE`) scales the ink step only, not
  density or speed. User-facing copy names the tiers 关闭 / 字符 / 光影;
  implementation words ("WebGL", DPR, shader) never appear in the panel.
  `features/appearance-wiring.tsx` subscribes via
  `useSSelector(selectAppearanceSlice, shallowEqual)` so no per-turn write
  re-renders either surface.
- Attribution for both bundled renderers lives in NOTICE (ascii-things MIT +
  its upstream ascii-sharks notice; Paper Shaders Apache-2.0 + its NOTICE).
  The old hand-drawn renderer's measurements and per-piece calibration tables
  were retired with the modules; the shipped 0.11.0 behavior is in git history
  and CHANGELOG.md.

- The client store fan-out stays a single listener set; per-turn hot paths
  (`TurnTailEntry`) and the FX canvas subscribe through `useSSelector` so an
  unrelated balance/toast write does not re-render every turn-tail row.
  `fetchTurns` must reuse unchanged items (`reuseTimelineItems`), skip the
  store write when nothing changed, pause while `document.hidden`, and never
  stack a second poll on an in-flight request. `HeaderBalance` also selects
  only its three fields (`balance`, today's usage row, `balanceOpen`) so a
  streaming turn cannot re-render the header or recompute the ledger; the
  always-mounted `MermaidInPlace` and `Toasts`
  components select only their own fields too. `OverlayRoot` selects the
  overlay/config/theme/session fields it renders, and each `FolderNode` selects
  only its add/pick/drop state. Components that render null most of the time
  must not subscribe to the whole store.
- Accessibility contracts: weather FX honors `prefers-reduced-motion` (no
  animation frame when reduced) and its decorative canvas carries
  `aria-hidden`; the 60 s balance poll pauses while `document.hidden` and
  refreshes on return; every overlay uses `useDialogFocus` for
  `role="dialog"` / `aria-modal`, focus entry, a Tab trap, Escape and focus
  restore; icon-only buttons need `aria-label`.
- The personalization popover is deliberately **non-modal**: placement is pure
  geometry in `src/client/ui/anchor.ts` (`anchorFrame` opens the surface on the
  trigger's side when it fits, flips to the other side otherwise, caps
  `maxHeight` to the available space and clamps horizontally into the viewport),
  rendered by `Popover` in `src/client/ui/overlays.tsx` (380px wide, maxHeight
  620, `align: 'end'`). It closes on `Escape` and on an outside `mousedown` (a
  press inside `.vx-dialog-mask` is ignored), and returns focus to the trigger
  it opened from. It is `role="dialog"` + `aria-modal="false"` with
  `tabIndex=-1`: no Tab trap, so the tab order stays in the panel only as long
  as the user keeps tabbing.
- The plugin's modal mask must stay at the shell's own dialog dim,
  `rgba(8, 10, 16, .25)` in `src/client/styles.ts`. Measured on Desktop
  1280×822: a native confirm dims the page to 0.764 of its background luma and
  the plugin at `.25` dims to 0.762; the previous `.4` gave 0.616, which read as
  an extra layer stacked on the app. Background texture survives both dims
  (sidebar `range` 66 native vs 65.1 plugin), so parity here is a visual
  consistency constraint, not a preference.
- The only agent-facing surface is the `custom_plugin_status` tool; the
  plugin never injects system-prompt announcements.

## Compatibility

- The runtime compatibility gate changed in dsh 0.2.1-alpha.4: it reads
  **`engines.dsh` first** and falls back to `peerDependencies` named
  `@deepseek-ai/dsh` or `@deepseek-ai/dsh-*` only when `engines.dsh` is absent,
  testing the range with
  `semver.satisfies(v, range, {includePrerelease: true})`. This package declares
  **one open lower bound, `>=0.1.7-rc.2`, in both places**: hosts before
  0.2.1-alpha.4 read the peers, later hosts read `engines.dsh`, and every release
  above the floor is admitted on purpose. The gate is binary — refusing an
  unmeasured version makes its users wait for a plugin release — so the product
  decision is to admit first and detect breakage automatically. Measured versions
  are evidence in README/CHANGELOG, never a gate. The build-and-test cohort moved
  to 0.2.1-rc.5 on 2026-10-30; the 11-entry client seed table is unchanged, and
  the published 0.9.3 artifact was re-verified on rc.4/rc.5 (canary) and on a
  live Desktop rc.5 host (desktop-shape probe 11 / 0). `pnpm smoke` asserts the
  floor (`0.1.7-rc.1` refused), the open upper bound (`99.0.0` admitted), that the
  installed build target satisfies the range, that `engines.dsh` and the peer
  range agree across the release history, and that every `@deepseek-ai/dsh-*`
  devDependency is one exact cohort; `tests/manifest.spec.ts` pins the
  admitted/refused list.
- Do not reintroduce an upper bound to express "not measured yet". The scheduled
  `.github/workflows/compat-canary.yml` (daily, newest of npm `latest`/`next`)
  installs the published plugin into a scratch profile, boots it, and runs
  `scripts/live-dsh-check.sh`; it opens an issue on failure. Fixes ship in the
  next release; users are not blocked in the meantime.
- dsh Desktop is an Electron shell around the same Web half. It pins the shell
  and `@deepseek-ai/dsh` to one version (0.2.1-rc.5 as of 2026-10-29), owns
  `$DSH_HOME/profiles/desktop`, and only the `dsh` command shipped with Desktop
  may manage that profile. Since 0.2.1-alpha.1 Desktop asks the OS for its port
  instead of defaulting to a fixed one, so nothing here may hardcode a port or a
  profile name. The authority on which dsh version a given install runs is that
  install's `resources/app.asar/dsh/desktop-runtime.json` — not the repository;
  `scripts/desktop-runtime.mjs` reads it, mirrors the `engines.dsh`-first gate,
  and reports whether the declared range admits it.
- The desktop renderer runs at `dsh-app://app` and the shell forwards its
  requests to its own Host after deleting `host`, `origin`, `sec-fetch-site` and
  `cookie`, so the route guard accepts the unmarked loopback shape — its
  semantics mirror the platform fence (`loopback.ts`: loopback socket + loopback
  Host, non-`cross-site`, Origin absent or matching; absent markers are
  trusted). A foreign Origin or a cross-site marker stays 403. The WebSocket
  upgrade path rewrites `Origin` to the Host authority instead.
  `scripts/desktop-shape-probe.mjs` verifies every route against a running
  Desktop Host in exactly that header shape. `dsh.client.platform` has exactly
  one accepted value, `'web'` — any other value makes `dsh-client-modules` drop
  the row, and desktop reuses the web shell, so the declaration stays `'web'`.
- The served client bundle is larger than `lib/client.js`: dsh's composite
  `/plugins/??…` route concatenates modules and rewrites the
  `sourceMappingURL`. Byte-identity checks compare the installed file, never the
  HTTP response.
- The Mermaid engine is loaded locally first; the CDN fallback version comes
  from the installed `mermaid/package.json` (never hardcode a version), the
  local file is read asynchronously, and byte counts are UTF-8 lengths. The
  script route revalidates with an `ETag` + `Cache-Control: no-cache` (304 on a
  matching `If-None-Match`) so a page reload does not re-transfer ~3.5 MB.
  A failed in-place render stores only `mermaidCodeKey(code)` in the DOM, and
  engine recovery clears those markers and triggers a rescan.
- Mermaid rendering lives in `src/client/mermaid-render.ts` (dependency-free;
  `scripts/smoke.mjs` transpiles it into the headless page). Keep
  `suppressErrorRendering: true` and the `finally` scratch cleanup: Mermaid
  appends `div#d<id>` to `<body>` before a rejected render throws, so a
  catch-only caller leaves its error card behind. `pnpm smoke` drives the real
  engine against valid and invalid blocks (no `body > div#dvx-mmd-*`, no
  "Syntax error" text), sweeps a legacy card, and checks the missing-engine
  path; `tests/mermaid-render.spec.ts` covers the cleanup at unit level.
- In-place scanning lives in `src/client/mermaid-scan.ts`; keep the wrapper /
  toggle / restore behaviour and the 400 ms body observer. `pnpm bench:mermaid`
  builds a synthetic long turn in headless Edge: at 1000 blocks the warm scan
  p95 is ~2.8 ms, while real Mermaid rendering is ~10 ms/diagram. Scan narrowing
  is not worth the complexity; viewport laziness only pays off for turns with
  many diagrams, so measure before changing either.
- The client bundle resolves its modules against the web shell's frozen seed
  table; `tsdown.config.ts` `PLATFORM_MODULES` mirrors it (0.2.1 added `zod` and
  `@tanstack/react-virtual` to the table), and any extra runtime `require()`
  needs a `dsh.client.external` declaration. `pnpm smoke` now cross-checks this
  statically (bundle `require()` literals ⊆ PLATFORM_MODULES) and fails on a
  stale `lib/client.js`, so drift cannot ship silently; CI runs the full smoke
  including the headless-Chromium registration handshake.
- Slot-prop data shapes are declared locally (`src/client/features/slot-props.ts`,
  re-exported by `src/client/custom.tsx`) rather than imported from harness
  controller packages, which rename between releases. Only
  `SnapshotSelectorHook` comes from the slot SDK.
- Anything the client can only learn from a session-scoped slot (the viewed
  session id) must not assume the list snapshot carries selection: dsh moved view
  selection to `ctx.uiWorkspace`.

- Run before committing:
  `pnpm check:readme`
  `pnpm typecheck`
  `pnpm test`
  `pnpm build`
  `pnpm smoke`
  CI runs all of these (`check:readme` first), so a stale README hash or a
  failed build breaks the branch even if the local list was skipped.
  Use pnpm 11.28.5 (`packageManager` pins it) — pnpm 11.7's lockfile policy
  check ignores `minimumReleaseAgeExclude`, so a same-day `@deepseek-ai/dsh-*`
  cohort turns every script red even though the install and the committed
  exemptions are correct.
- Git identity: the GitHub account blocks pushes that expose the real email,
  so commits must use the noreply address — repo-local `git config
  user.email` is already `309235349+AlexPeng07@users.noreply.github.com`;
  don't override it with the global outlook.com one.
