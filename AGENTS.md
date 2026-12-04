# dsh-custom-plugin

> 会话进度、当前参数、验证/安装流程与已知坑见 `PROJECT_HANDOFF.md`（接手必读，规则以本文件为准）。

Standalone convenience suite for the DeepSeek Harness (DSH) Web GUI:
personalization (appearance, weather FX, glass), project folders, prompts,
conversation export, Mermaid rendering, and DeepSeek balance /
daily token usage.

## Package rules

- The host half lives in `src/` and the browser half in `src/client/`;
  `src/protocol.ts` carries the JSON wire types shared by both sides.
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
  all day. `src/usage.ts` carries the holiday ranges (2026/2027, checked from
  the State Council notices) and must be extended when the next notice ships.
  `src/pricing.ts` is the single source (checked date + one-line note); `peak*`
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
- Motion tokens (`--vx-ease-out`, `--vx-dur-pop`, …) live on `:root`, not
  `.vx-root`: the settings page and the dialogs/toasts it owns render outside
  our overlay layer, and an undefined custom property invalidates the whole
  `animation`/`transition` shorthand there. Extend the reduced-motion block
  when adding a surface outside `.vx-root`.
- Liquid glass is one SVG filter owned by `custom.tsx` and referenced from
  `backdrop-filter`. The displacement map is generated from a rounded-rect SDF
  at alpha 255 (Chromium premultiplies transparent PNGs to zeros), encodes the
  normal in R/G, and uses `primitiveUnits="objectBoundingBox"` with `feImage`
  at 0..1 (percentage values only refract the bottom/right edges). Extend the
  filter region past the box and end with `feMerge` of the displacement result
  only. Keep the fill around 70% of the host menu token; lower values make the
  text panels unreadable. Liquid popovers animate with translate/fade only —
  `transform: scale()` distorts the filter coordinate space.
- While a **page-level** background renderer is live, `<html>` carries
  `vx-bg-live`: glass uses a radial centre-solid / edge-clear fill and a
  contrast-boosted backdrop chain so the animated texture stays visible at the
  rim without hurting the copy. Do not reuse the uniform idle fill there — with
  the faint ASCII layer behind it, the material looks like the glass switch did
  nothing. `ocean` renders in the conversation column, so it must not set this
  class or the live filter: there is no page texture behind the header/settings.
- The non-backdrop palette token set keeps `--dsw-alias-bg-layer-2` opaque: the
  shell settings dialog paints itself with that token, and an alpha there lets
  the conversation text bleed through the settings page whenever no page
  renderer installed the backdrop set. The page renderer also gets a bounded
  self-heal (three retries) if its first DOM append is lost while the shell
  settles.
- Every anchored card shares one shell in `styles.ts`: `.vx-popover` is a flex
  column with `overflow:hidden`, the head is `12px 14px 6px`, the single
  scrolling `.vx-pop-body` is `4px 14px 10px`, and an optional `.vx-pop-foot`
  is `6px 14px 12px` with a top border. Do not give a card its own padding or
  scroll container — that is how the balance card drifted into a different
  surface. The header balance card is a one-screen summary (today + monthly
  budget + 刷新/扫描/完整用量); 7/30/90-day ranges, CSV and balance detail stay
  in Settings → 用量与额度.
- dsh Desktop 0.2.2-rc.3 renders plugin popovers in a **separate transparent
  window** (UI Automation exposes the 个性化 popover as a `window`; the main
  document has no `.vx-popover`, no iframe, and `body` contains only the icon
  sprite, `#root`, `#vx-lg-filter` and `#vx-bg`). `backdrop-filter` therefore
  has no page pixels to sample there: a translucent glass fill shows the body
  text / weather / live background crisply through the panel, which is the
  "背景动效与玻璃无法并存" report. Plugin floating surfaces must carry a
  legible fill of their own and treat blur/refraction as a Web enhancement,
  never as the readability mechanism. The two modes are a real material pair,
  not two fills: frost is an opaque milk pane (~90% neutral white + 30px blur)
  with no edge optics; liquid is Apple-style clear glass — a colourless body at
  86%→78% (popovers/dialogs) and 90%→82% (settings sheet), with the lens carried
  by edge optics: a 1px specular rim with a faint cyan/magenta dispersion, a
  bright top bevel and a darker bottom inner shade. The settings page is one
  glass sheet painted from neutral colours, never the host's per-mode tokens,
  so 背景动效 关闭/字符/光影 only nudges transmission by two points and can never
  turn it flat white; cards inside are transparent groups. The settings page and
  the popovers live in separate floating documents, so cross-window backdrop
  refraction is unavailable — the edge optics are the material, and any
  `backdrop-filter` is a Web-only enhancement. `:root.vx-dark` swaps the same
  recipes to their dark values. Appearance saves are broadcast on
  `vx-custom-plugin-state`; a settings surface that runs as a separate plugin
  instance updates the main store, and the receiver only applies cfg, never
  re-saves. Calibrated 2026-11-16 on the live Desktop host.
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
  `tests/loader-entry.spec.ts` — keep them holding when touching
  `src/state.ts`, `src/index.ts`, `src/host-service.ts`):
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
    (`src/state.ts`): reject the whole edit, never truncate — the client owns
    the full document. `credentialStatus` is a 5s-TTL cache invalidated by
    `applyEdit` and `migrateLegacyApiKey`; keep save responses truthful about
    the edit just applied. `applyEdit`/backup-import rollback keeps section
    references, never a deep clone of the 90-day usage ledger.
- The client's uninstall disposer must revert every page-global side effect
  (theme token overrides, `<html>` root classes, the liquid-glass SVG filter,
  the `vx-bg` background layer, anti-scroll's
  `scroll-behavior`/`data-vx-anti` attributes, in-place Mermaid
  wrappers, pending balance/load-retry/greeting timers, the calm-zone measure
  poll); a new global effect
  added to the appearance painter or the chat-DOM scanner needs a matching
  line in the disposer at the bottom of `src/client/custom.tsx`. `saveCfg`
  refuses to POST until a state read has succeeded (`cfgLoaded`) — unloaded
  factory defaults must never reach the host.
- Background motion is opt-in: `bgFx: 'none' | 'ascii' | 'shader'` (default
  `'none'`) plus the active `bgFxPreset`. Each tier also remembers its own last
  preset in `bgAsciiPreset` (default `sharks`) / `bgShaderPreset` (default
  `mesh`), which `pickTier` restores; `normalizeCfg` re-homes a cross-tier or
  unknown active id to that tier's remembered value, and seeds the memories
  from a legacy `bgFxPreset`. The Phase 1 boolean archive migrates
  `true → 'ascii'`, `false/other → 'none'`.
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
    (palette.ts), keeping each token's own RGB. The complements multiply out to
    ≈0.41 in the column and ≈0.40 in the sidebar — 4× the ink — and because the
    canvas tint equals the same family colour, the page hue does not move. Cards,
    dialogs, menus and the composer keep their own untargeted opaque fills, so
    text-heavy surfaces never get texture behind them; `-bg-layer-2` and
    `-bg-overlay` are deliberately left alone. When no renderer is mounted the
    tokens are removed, so the page returns to the normal opaque fills.
  - The **calm zone** is a CSS `mask-image` (not per-cell caps): the reading
    column fades to `FOCUS_FLOOR = 0.15`, the gutters stay at 1, and the edge is
    a 150 px `FOCUS_FEATHER_PX` smoothstep of the diagonal distance to the
    column rect (`focusWeight` / `focusRectFor` in `bg-focus.ts`). It is
    rebuilt at 1/4 resolution by `buildFocusMask` only when the measured rect
    moves, and applied to the renderer's own canvas/wrapper. `buildFocusCaps`
    and the old per-cell emphasis pipeline no longer exist.
- **2026-12-04 open-source background redo (current source of truth).** Both
  tiers are now wrappers over audited open-source renderers; no hand-drawn
  glyph art remains.
  - Character tier — `src/client/bg-scene.ts` wraps `ascii-things` (MIT,
    https://github.com/chuma-beep/ascii-things). 15 presets in three groups
    (default `sharks`): `sharks` and `jellyfish` are palette-driven **ink**
    scenes; `reef`, `night`, `turtle`, `manta`, `dolphin`, `seahorse`,
    `hammerhead` and `tang` are full-colour **lagoon** paintings
    (`createLagoon` variants); `koi`, `starlings`, `fireflies`, `city` and
    `servers` are dark **ambient** scenes (`createKoi` etc.).
    Ink scenes build a monochrome palette from the page tint (`scenePalette` →
    `inkFor`, five fish alphas scaled by `bgStrength`; dark alpha ×0.8) and
    composite `multiply` on light / `screen` on dark over a white/black canvas,
    so the page hue never moves. Lagoons keep their authored colours, normal
    blending and their own preset opacity; the optional 单色印刷
    (`bgLagoonInk`) is **light-only** (`grayscale(1) contrast(1.3)` +
    `multiply`) — inverting a light painting behind a dark page turns its flat
    areas into a grey wash, so dark keeps the original colour. Ambient scenes
    are dark-only (`theme: 'dark'`): `scenePresetForTheme` falls back to
    `sharks` in light mode without touching the stored preset, and the panel
    disables the lagoon switch in dark mode with a hint.
  - Resolution/tuning: `SceneSpec.maxDpr` is 2 for ink and 1.5 for
    lagoon/ambient; the shader tier uses `resolveShaderDpr` (device DPR clamped
    to 1..2) and `SHADER_MAX_PIXELS = 4_000_000`. `setParams` diffs the resolved
    spec (`sameSceneResolved`) and sends one `sceneSetOptionsPatch`; the palette
    only rides along when an ink scene's strength actually changed. `sync()` and
    `setTint()` still resend the palette because the tint really moved.
  - Lifecycle: `SceneEngine` exposes `pause`/`resume`; every build/sync consumes
    the layer's `data-vx-bg-motion` (`sceneMotion`), so the plugin's hidden /
    reduced-motion state pauses the engine even though ascii-things has its own
    visibility handling. The wrapper owns the canvas, host tint, opacity, mask
    and `setPreset`/`setParams`/`setLagoonInk`; the scene runtime owns DPR,
    resize, visibility pausing, reduced motion and teardown.
  - Performance sampling (2026-12-04, headless Edge, DPR 1, RTX 5070 Laptop):
    at 1280×822 and 1920×1080 all 15 scenes and 7 shaders held the 240 Hz
    vsync with p95 4.3–4.4 ms and zero frames over 33 ms. Uncapped rAF measured
    lagoon paintings at 60–72 fps in both sizes and ambient night scenes above
    1.6k fps; shader fills are GPU-async, so uncapped rAF only reports the CPU
    submit rate (7k+) — use the vsync numbers for those. Keep the decision
    rule: lower `maxDpr` (1.5 → 1.25 → 1) or `SHADER_MAX_PIXELS`
    (4M → 3M → 2M) only when a preset drops below 30 fps at 1280×822 or 24 fps
    at 1920×1080; do not add runtime downscaling beyond ascii-things' own
    quality handling and the shader pixel cap.
  - Shader tier — `src/client/bg-shader.ts` wraps Paper Shaders (Apache-2.0,
    https://github.com/paper-design/shaders) through `ShaderMount`. Presets
    (default `mesh`): `mesh`, `smoke`, `rays`, `dither`, `grain`, `warp`,
    `swirl` — each a distinct fragment shader. Colors come from
    `shaderPalette` (tint → ink mixes), the page tint is `u_colorBack`, and the
    panel's 强度 maps to the meaningful parameter per shader (distortion /
    thickness / ray intensity / dot size / grain / warp distortion / swirl
    twist). The wrapper applies opacity and the same mask to its wrapper div;
    `ShaderMount` owns WebGL2, DPR/size, visibility pausing and `dispose()`.
    A missing WebGL2 context returns `null`; a late `webglcontextlost` is
    caught by `attachContextLoss` on `mount.canvasElement` (preventDefault,
    one callback, sets `stats.contextLost/alive`), and both paths drive the
    caller's `onFallback`: `bgFxShaderBlocked`, one toast, character tier.
  - Tiers never coexist: `swapBgRenderer` builds the replacement first and only
    then destroys the old handle. Leaving the shader tier disposes the mount
    (which drops its program/buffers) and removes the wrapper; leaving the
    character tier destroys the engine and canvas. The page layer, tint and
    focus contract are shared.
- The background-motion panel lives inside `AppearanceTab` (both the popover
  and the settings page). It reads/writes six **flat** config fields —
  `bgDensity`, `bgSpeed`, `bgFps`, `bgFontPx`, `bgOpacity`,
  `bgIntensity` — where `-1` means "follow the active preset"; `normalizeCfg`
  rewrites any negative/non-finite value to `-1`, and the panel clamps every
  write to the active preset's declared `ranges` through `bg-params.ts`
  (`paramRange` / `effectiveParam` / `setParamInCfg` / `resetBgParams`).
  Knobs are per tier **and preset**: character ink scenes expose
  density/speed/opacity, character lagoons and ambient night scenes expose
  speed/opacity (fixed-stage art has no column count), shader styles expose
  speed/intensity/opacity; `fps`/`fontPx` are no longer shown. Presets render
  through `presetGroups(tier, dark)` — 墨色 / 插画 / 夜色 (the last only in dark)
  for the character tier, one 光影 group for shaders — with a
  `.vx-preset-group-label` caption per group. The lagoon 单色印刷 switch
  (`bgLagoonInk`) only appears for lagoons and is disabled in dark mode with a
  hint. Slider input updates the store
  immediately but the host POST goes through one `createDebouncedSaver` (320 ms,
  `BG_PARAM_SAVE_MS`); tier/preset/strength/focus/lagoonInk are discrete and call
  `saveCfg` directly after cancelling the pending debounce. "恢复默认参数"
  clears only the flat overrides — tier and preset stay put. The **avoid-the-copy**
  switch (`bgFocus`, 避让正文, default on) is rendered even while the tier is
  关闭 because it is a stored preference. The **ink-strength** choice
  (`bgStrength: soft | standard | strong`, default standard, multipliers
  0.45 / 0.62 / 0.9 via `BG_STRENGTH_SCALE`) scales the ink step only, not
  density or speed. User-facing copy names the tiers 关闭 / 字符 / 光影;
  implementation words ("WebGL", DPR, shader) never appear in the panel.
  `AppearanceTab` subscribes via `useSSelector(selectAppearanceSlice)` so no
  per-turn write re-renders it.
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
  geometry in `src/client/panel-bounds.ts` (`pickComposerTop` picks the lowest
  plausible `[role="textbox"]` on the page, `panelFrame` clamps into the viewport
  and caps height at `composerTop − COMPOSER_CLEARANCE`), so it never covers the
  composer; at 1280×822 that yields `x774..1204, y74..692` against a composer at
  y702. It closes on `Escape` (keydown on the panel node) and on an outside
  `mousedown`, and the cleanup returns focus to
  `.vx-header-btn[title="个性化中心"]` — both synchronously and once more on the
  next task, because the browser's default mousedown focus lands on `<body>`
  after the handler runs. It is `role="dialog"` + `aria-modal="false"` with
  `tabIndex=-1`: no Tab trap, so the tab order stays in the panel only as long
  as the user keeps tabbing. Drag measures the environment once per gesture
  (never per `mousemove`) and only writes `panelPos` on mouseup.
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
- Slot-prop data shapes are declared locally (`src/client/custom.tsx`) rather
  than imported from harness controller packages, which rename between releases.
  Only `SnapshotSelectorHook` comes from the slot SDK.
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
