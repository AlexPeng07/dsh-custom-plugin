# 全插件解耦收口报告

- 分支：`refactor/architecture-closure`（基于 `main` = `ddcad45677f1e202849f55e7c6425edd179b88cc`）
- 对比起点：`7f7c4ac`（`docs: document local-only HTTP boundary`）
- 约束：未合并 `main`、未改版本号（仍为 `0.13.3`）、未打 tag、未发布。

## 1. 全仓 `src/**` 分层测绘

统计口径：`src/**/*.{ts,tsx}`，共 **161 个文件 / 20,277 行**（相对 import 图包含 `import type`、`export ... from` 与动态 `import('...')`，共 435 条相对边；`src` 内无未解析相对引用）。分层由 `tests/architecture.spec.ts` 的 `classify()` 固化。

| 分层 | 文件数 | 行数 | 包含范围 |
| --- | ---: | ---: | --- |
| 协议/中性层 | 21 | 1,799 | Host：`protocol.ts`、`loopback.ts`、`dsh-home.ts`、`mount-once.ts`、`temp-path.ts`、`host-errors.ts`、`package-version.ts`、`pending-usage.ts`；共享：`shared/usage.ts`、`shared/pricing.ts`、`shared/productivity.ts`（根目录 `usage.ts` / `pricing.ts` / `productivity.ts` 为 7 行深类型兼容门面，转发到 `shared/*`）；客户端：`client/shared/color.ts`、`client/shared/root-classes.ts`、`client/palette.ts`、`client/api.ts`、`client/state-sync.ts`、`client/timeline-diff.ts`、`client/anti-scroll.ts` |
| Host 子系统 | 12 | 2,130 | `state`（4 文件，752 行）、`backup`（1，235）、`credentials`（3，274）、`extract`（2，574，含 `session-service`）、`account`（1，133）、`mermaid-service`（1，162） |
| 客户端子系统 | 39 | 5,418 | 背景 `background`（26 文件，3,023 行，含 `bg-*`、`scene-loader.ts`、`scenes/*`、`noise-texture.ts`）、玻璃 `glass`（7，1,597）、天气 `weather`（2，312）、Mermaid `mermaid`（4，486） |
| 协调层 | 8 | 1,349 | Host：`host-service.ts`、`route-handlers.ts`、`status-tool.ts`；客户端：`appearance/*`（4）、`glass/glass-coordination.ts` |
| UI 层 | 76 | 8,841 | `client/features/*`、`client/ui/*`、`client/styles.ts` |
| 入口 | 5 | 740 | `index.ts`、`routes.ts`、`route-kit.ts`、`client/index.ts`、`client/custom.tsx` |

## 2. 全仓架构守护测试

新增 `tests/architecture.spec.ts`（18 个用例，全部通过；违规数组均为 `0`）。测试失败时通过 `expectNoViolations()` 逐行输出 `importer -> target`，不是只报总数。编码规则：

1. 全仓 161 个源文件全部归入声明分层，并覆盖各层非空断言。
2. 所有相对 import 均可解析到 `src` 内源文件。
3. 解析器包含 `import type`（`scene-loader.ts -> protocol.ts`）、动态 `import()`（`scene-loader.ts -> scenes/sharks.ts`）与 re-export（`state.ts -> state-model.ts`）。
4. 全图无环（DFS 遍历全部文件）。
5. 所有 Host/客户端子系统不得依赖协调层与入口文件。
6. `background` / `glass` / `weather` 三向隔离（scenes 归 `background` 子系统）。
7. `mermaid` 与其余客户端子系统互相隔离。
8. Host 子系统只能使用既有约定允许的方向（允许的跨子系统边：`backup->state`、`backup->usage`、`extract->usage`、`state->usage`；其余跨子系统边及跨端依赖均违规）。
9. 客户端子系统与 Host 子系统不得互相依赖。
10. UI 可依赖子系统/协调层；子系统不得反向依赖 UI（`features/*`、`ui/*`、`styles.ts`）；UI 不得依赖入口；同时断言 UI→子系统依赖数 > 0。
11. 协议/中性层不得依赖其他层。
12. 仅协调层可直接同时依赖 background 与 glass（当前唯一命中：`client/appearance/painter.ts`）。

附带修复：测绘发现 `client/bg-scene.ts` 与 `client/scene-loader.ts` 之间存在既有类型环（`ScenePreset` 类型从 `bg-scene` 反向导入到 `scene-loader`，而后者又被 `bg-scene` 运行时导入）。将 `ScenePreset` 值域类型移至协议/中性层 `src/protocol.ts`（由 `BG_FX_ASCII_PRESETS` 推导），`scene-loader.ts` 改为从 `../protocol.ts` 导入，`bg-scene.ts` 原样 `export type { ScenePreset }` 保持外部类型面不变；仅类型层调整，无运行时行为变化。

测试辅助去重：新增 `tests/source-graph.ts`，统一提供 `listSourceFiles` / `relativeImportsOf`（含 `import type`、re-export、动态 import 解析）；`client-boundaries.spec.ts`、`render-boundaries.spec.ts`、`host-boundaries.spec.ts` 删除各自的重复实现并改用该辅助，`architecture.spec.ts` 复用同一解析器。

## 3. 变异验证（临时副本）

在 `/tmp/arch-mutation`（复制 `src`、`tests` 与配置，软链 `node_modules`）中分别制造变异并只运行 `tests/architecture.spec.ts`：

| 变异 | 退出码 | 失败输出中的违规路径 |
| --- | ---: | --- |
| 基线（未变异） | 0 | 18/18 通过 |
| 制造环：`client/weather/fx.ts` 增加 `import './weather-canvas.tsx'` | 1 | `import cycles (1 violation(s)): client/weather/weather-canvas.tsx -> client/weather/fx.ts -> client/weather/weather-canvas.tsx` |
| 子系统→入口：`client/bg-layer.ts` 增加 `import type { OverlayProps } from './custom.tsx'` | 1 | `subsystem -> coordination/entry dependencies (1 violation(s)): client/bg-layer.ts [client-subsystem:background] -> client/custom.tsx [entry]`（同时因真实反向边触发若干环报告） |
| 子系统→UI：`client/bg-layer.ts` 增加 `import './ui/flow-model.ts'` | 1 | `UI reverse dependency / UI -> entry violations (1 violation(s)): client/bg-layer.ts [client-subsystem:background] -> client/ui/flow-model.ts [ui]` |
| 恢复后复测 | 0 | 18/18 通过 |

## 4. 重复实现 / 死代码清理与保留清单

### 已删除（均确认无引用或已消除重复定义，重跑门禁与 DOM 快照后结果不变）

| 项 | 说明 |
| --- | --- |
| `src/client/bg-params.ts` `clampInto` | 只是转发 `shared/color.ts` 的 `clamp`，改为直接调用 `clamp`（3 处），删除多余导出包装。 |
| `src/client/bg-scene.ts` 本地 `errorText` | 与 `scene-loader.ts` 完全相同的纯函数；改为由 `scene-loader.ts` 导出、`bg-scene.ts` 复用，单一定义。 |
| `src/client/glass/glass-tokens.ts` `export { rgba, shade }` | 全仓零引用（含测试）的转发导出，删除。 |
| `src/client/glass/glass-engine.ts` `export { GLASS_MAX_LIQUID_PIXELS, GLASS_MAX_LIQUID_SURFACES }` | 全仓零引用；测试直接从 `glass-policy.ts` 导入，删除多余转发。 |
| `src/client/palette.ts` `export { hexToRgb }` | `glass-tokens.ts` 改为直接从 `shared/color.ts` 导入；该转发导出去除后无引用，删除。 |
| `src/host-service.ts` `export { StateReadOnlyError, isStateReadOnlyError }` | 入口与测试均从 `host-errors.ts` 导入，转发导出零引用，删除（`host-service.ts` 内部仍直接导入 `StateReadOnlyError` 使用）。 |
| `tests/client-boundaries.spec.ts` / `tests/render-boundaries.spec.ts` / `tests/host-boundaries.spec.ts` 中的 `listFiles` / `importsOf` 重复副本 | 收敛到 `tests/source-graph.ts`。 |

### 保留（仍被入口/测试使用或属于协议/兼容门面，未删除）

| 项 | 保留理由 |
| --- | --- |
| `src/state.ts` 兼容门面 | 13 个测试文件通过 `../src/state.ts` 导入状态 API（入口 `src/index.ts` 已直接导入 `state-model.ts`/`state-file.ts`）。 |
| `src/routes.ts` 的 `defineRoute` / `STATE_BODY_LIMIT` / `RouteContext` / `DefineRouteOptions` 转发导出 | `tests/routes.spec.ts` 使用 `STATE_BODY_LIMIT`；`defineRoute` 转发由提交 `b0e8a76` 明确保留为 `routes` 门面兼容面。 |
| `src/host-service.ts` 的 `balanceFromAccountWallets`（含类型）与 `defaultLocalMermaidPath` 转发 | `tests/host-balance.spec.ts`、`tests/host-mermaid.spec.ts` 仍从 `host-service.ts` 导入。 |
| `src/client/glass/glass-tokens.ts` `parseRgba` | 仍被 `tests/glass-tokens.spec.ts` 使用（内部实现已委托 `shared/color.ts` 的 `parseLegacyRgba`），保留为兼容包装。 |
| `src/client/bg-shader.ts` `export { mixHex }` | 仍被 `tests/bg-shader.spec.ts` 从该门面导入；保留。 |
| `src/client/custom.tsx` 类型 re-export（`InputBridgeProps` / `OverlayProps` / `TurnTailProps`） | 分割前这些接口直接定义在客户端入口，保留入口类型兼容面；仅类型、无运行时影响。 |
| `src/index.ts` `packageVersion` / `accountClientVersion` / `enqueuePendingUsage` / `PENDING_USAGE_LIMIT` | 包入口公开导出，`tests/third-batch.spec.ts` 使用。 |
| `src/protocol.ts` `ConversationSearchRequest` | 全仓暂无引用的协议 wire 类型，非三次拆分遗留；按协议契约保留、未删除。 |
| 其余导出类型/常量 | 多数被同模块内部或其他模块使用；未做无依据删除。 |

## 5. 验证结果

- 五项门禁（最终树实测）：
  - `pnpm check:readme`：通过（README.md / README.zh.md 哈希一致）
  - `pnpm typecheck`：通过
  - `pnpm test`：**77 个测试文件 / 691 个用例全部通过**
  - `pnpm build`：通过（42 个客户端产物文件，总 2.60 MB）
  - `SMOKE_BROWSER=/opt/google/chrome/chrome SMOKE_ARGS=--no-sandbox pnpm smoke`：`smoke: all checks passed`
- DOM 快照对比：`SMOKE_BROWSER=/opt/google/chrome/chrome node scripts/dom-snapshot.mjs` → `DOM baseline OK: 30 snapshots compared, 0 differences`
- 路由契约快照：`tests/route-contract.spec.ts` 通过（21 个请求场景，与 `tests/fixtures/route-contract.snapshot.json` 0 差异；`pnpm test` 内亦通过）
- 三条兼容性 canary（本地构建 tarball `alexpeng-dsh-custom-plugin-0.13.3.tgz`）：
  - `0.3.0-rc.4`：`verdict=PASS`（1 个 probe SKIP：scratch home 无 session，客户端侧会话探针跳过）
  - `0.3.0-rc.3`：`verdict=PASS`（同上 1 个 SKIP）
  - `0.2.1-rc.5`：`verdict=PASS`（同上 1 个 SKIP）

## 6. 从 `7f7c4ac` 到本分支的总体指标对比

均为实测：`7f7c4ac` 在临时 worktree 中安装同版本依赖并执行 `pnpm build` / `vitest run`；本分支为最终树 `pnpm build` / `pnpm test` 结果。

| 指标 | `7f7c4ac` | 本分支 | 变化 |
| --- | ---: | ---: | ---: |
| Host 入口 `src/index.ts` 行数 | 286 | 176 | −110（−38.5%） |
| 客户端入口 `src/client/custom.tsx` 行数 | 2,204 | 284 | −1,920（−87.1%） |
| 客户端入口包装 `src/client/index.ts` 行数 | 52 | 52 | 0 |
| 测试文件数 | 68 | 77 | +9 |
| 测试用例数 | 643 | 691 | +48 |
| `lib/index.js` 大小 | 120,099 B | 125,421 B | +5,322 B（+4.4%） |
| `lib/client.js` 大小 | 581,427 B | 603,201 B | +21,774 B（+3.7%） |

（当前 `main` `adda381`：77 个测试文件 / 691 个用例，含 `architecture.spec.ts` 18 个用例与 `source-graph.ts` 辅助。）

## 7. 未解决项 / 说明

- 三条 canary 各有 1 个 `SKIP`（`no session under $DSH_HOME/sessions`），原因是 canary 使用空 scratch profile，不涉及失败项；如需覆盖会话探针需预置真实 session。
- `route-contract`、`routes`、`loader-entry` 三个测试文件中仍有形态相近但返回契约不同的 HTTP 假响应辅助（是否带 headers / getter），未强行合并，避免改变既有断言路径；已保留并在此列明。
- `src/protocol.ts` 的 `ConversationSearchRequest` 仍无引用，按协议类型契约保留。
- 未修改 `package.json` 版本、发布配置、README 哈希与 `CHANGELOG.md`；未合并 `main`、未打 tag、未发布。
