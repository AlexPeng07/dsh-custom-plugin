# `feat/liquid-glass` 独立复核报告

- 复核对象：`feat/liquid-glass` @ `6025439039423d4f98451dce716f38420131d3c1`（基于 `main` @ `f06a154bb0451ef07928cfd2bc89006f2d3d5dbe`）
- 复核方式：只读。未修改仓库受版本控制的文件、未合并、未切换工作区分支；所有构建/实测均在 `/tmp/lg-verify` 下的干净 clone 与独立 `DSH_HOME` 中进行。
- 宿主环境：`@deepseek-ai/dsh@0.3.0-rc.4`（web profile，`--no-open`），headless Chrome `/opt/google/chrome/chrome`，视口 1280×822，DPR 1，Linux 沙箱。
- 限制说明：本沙箱无法运行 Windows Desktop 版 dsh，因此第 1 项中的 Windows 专属固定定位几何未能直接在 Windows 上执行；已用真实 dsh 0.3.0-rc.4 Web 宿主验证 DOM/计算样式不变量与坐标一致性（详见第 1 节）。

## 结论：**不可合并**（存在 1 个性能阻塞项 + 1 个规格/覆盖一致性阻塞项；另有 1 个需产品确认的 frost 偏差）

| 编号 | 阻塞项 | 证据 |
| --- | --- | --- |
| B1 | **命令面板液态透镜在持续指针移动时掉到 58 fps 以下**：liquid 52.93–56.04 fps（p95 33.3 ms），frost 59.55–59.90 fps；首次复测 52.93 vs 59.55（-11.1%，同时超过“掉帧 ≤10%”与“≥58fps”两条验收线），重复复测 56.04 / 55.53 fps（-6.4% / -6.9%，仍低于 58fps）。静态指针时 60.10 / 59.98 fps 合格，说明问题集中在“大尺寸透镜面 + 指针高亮每帧更新”。 | `evidence/json/perf.json`、`evidence/json/perf-repeat.json`、`evidence/live/floating-command.png` |
| B2 | **`modal-inline-none` 角色并非“未被覆盖”**：18 项断言本身全过（inline `backdrop-filter:none` 保留、计算值 `none`、未加 url 透镜），但引擎仍给两个注入的 inline-none modal 打了 `data-vx-glass="dialog"`、`data-vx-glass-float="1"`、**`data-vx-glass-rim="after"`**，`::after` 实际渲染 conic-gradient 白色高光边；与 `docs/liquid-glass/coverage.json` 中该角色期望 `"rim": "not forced"` 冲突。 | `evidence/json/coverage-checks.json`、`evidence/json/live-verify.json` |
| N1（非阻塞，需确认） | **frost 并非与 main 完全一致**：关键计算样式在 host menu / composer / settings panel 上发生变化；截图像素多数 ≤0.44 平均差，但 `/` 菜单区域 0.50% 像素差 >8，快速个性化弹层 2.01% 像素差 >8（后者含已删除“全局界面玻璃”开关导致的布局位移）。 | `evidence/json/frost-style-diff.json`、`evidence/json/frost-pixel-diff.json`、`evidence/frost/*.png` |

---

## 1. 结构壳层安全（通过；Windows Desktop 限制见末尾）

在真实 dsh 0.3.0-rc.4 Web 宿主、液态模式、会话页实测（`evidence/json/live-verify.json`）：

### 1.1 壳层计算样式 `backdrop-filter`

以下结构壳层全部 `backdrop-filter: none`（`-webkit-backdrop-filter` 计算值同样为空/`none`）：

| 结构 | 实际类名 / 选择器 | computed `backdrop-filter` | 位置 / 尺寸 |
| --- | --- | --- | --- |
| frame | `pI_x6G_frame` | `none` | 0,0 1280×822 |
| frame（会话内部） | `EvIC1a_frame` | `none` | 280,76 993×270 |
| sidebar | `pI_x6G_sidebarCol` | `none` | 0,0 280×822 |
| center | `pI_x6G_centerCol` | `none` | 280,0 1000×822 |
| rightbar | `pI_x6G_rightbarCol` | `none` | 1280,0 0×822 |
| bottomRow / `[data-shell-bottom]` | `pI_x6G_bottomRow` | `none` | 0,822 1280×0 |
| overlayLayer / `[data-shell-overlay]` | `pI_x6G_overlayLayer` | `none` | 0,0 1280×822 |
| mainPanel | `pI_x6G_mainPanel` | `none` | 280,0 1000×822 |
| 会话根 `[data-vx-glass="panel"]` | `.wSkVaW_root` | `none` | 280,0 1000×822 |
| `[data-conversation-scroll]` | `wSkVaW_scrollBody` | `none` | 280,76 998×746 |
| `[data-composer-seat]` | `wSkVaW_composerSeat` | `none`（且无 data-vx-glass / 无阴影 / overflow visible） | 280,692 993×130 |
| `[data-dockkit-pane]` | `RifKSG_pane` | `none` | 1280,0 576×822（右侧栏收起，屏外） |
| `[data-dockkit-surface]` | `RifKSG_surface` | `none` | 704,0 576×822 |
| `[data-dockkit-pane-body]` | `RifKSG_paneBody` | `none` | 1280,38 576×784 |
| `[data-sidebar-right-session]` | `P3OORG_session` / `P3OORG_panel` | `none` | 0,0 0×0 / 704,0 576×822 |
| sidebar 标记面 | `hHd-Xa_root`（`data-vx-glass="sidebar"`） | `none` | 0,0 280×822 |

补充：`[data-composer-card]`（`uV2eYG_card`，`data-vx-glass="composer"`）是唯一带 filter 的 composer 相关节点，计算值 `blur(2px) saturate(1.8) brightness(1.06)`（来自 `--dsw-menu-backdrop-filter`），`overflow: visible`，不属于结构壳层。

### 1.2 固定定位后代 / 弹层坐标与裁切

| 对象 | 液态模式实测 | 关闭玻璃实测 | 一致性 |
| --- | --- | --- | --- |
| 侧边栏折叠按钮 `收起侧边栏` | 计算 `position: relative`（Web 宿主不是 fixed），rect `{x:244,y:22,w:28,h:28}`；从按钮到 `body` 全部祖先 `backdrop-filter/filter/transform = none`、`contain=none`、`will-change=auto`、`perspective=none` | `position: relative`，rect `{x:244,y:22,w:28,h:28}` | 坐标/定位完全一致 |
| 消息 tooltip（复制按钮，`role="tooltip"`，`GmDIwq_bubble`） | 计算 `position: fixed`，rect `{x:1082,y:176,w:40,h:26}`；液态下自身带 `url("#vx-lg-40x26-r8-b8") blur(2px) saturate(1.8) brightness(1.06)`；唯一带 filter 的祖先就是它自身 | `position: fixed`，rect `{x:1082,y:176,w:40,h:26}`，filter `none` | 坐标/定位完全一致（未错位） |
| `/` 触发弹层（`_62tZbq_surface _3e4SsG_menu`，`data-trigger-menu`） | `position: absolute`，rect `{x:421,y:288,w:712,h:400}`，root filter `none`，`overflow: hidden`（宿主自身）；祖先 `[data-composer-card]` 有 `blur(2px)...` 但 `overflow: visible` | rect `{x:421,y:288,w:712,h:400}`，root filter `none` | 坐标完全一致，未被裁切/错位 |

证据截图：`evidence/live/session-liquid.png`、`evidence/live/session-glass-off.png`、`evidence/live/tooltip-liquid.png`、`evidence/live/slash-liquid.png`、`evidence/live/menu-liquid.png`、`evidence/live/settings-liquid.png`、`evidence/live/floating-ask-dialog.png`、`evidence/live/floating-command.png`。

> 说明：headless Chrome 报告 `matchMedia('(any-hover: hover)') === false`，宿主 Tooltip 组件因此不会响应真实鼠标 hover；本次通过派发宿主同一 `pointerenter` 路径触发 tooltip（与真实 hover 走同一 React 处理函数）后测量。
> Windows Desktop 限制：Linux 沙箱无法执行 Windows Desktop 二进制。上述“祖先链上没有任何 backdrop-filter/filter/transform/contain”的不变量在 Web 宿主已实测成立；Windows 专属固定按钮的实际像素几何未能直接执行，需在 Windows Desktop 上补一次坐标截图确认。

---

## 2. 宿主官方材质（通过）

### 2.1 官方菜单根与 `.material`

账号菜单（`[data-menu-material="translucent"]`，`role="menu"`）实测：

- 根：`data-vx-glass` **不存在**、`filter: none`、背景透明；没有第二层滤镜；唯一带 filter 的后代是其子 `_62tZbq_material`。
- 子 `.material`（`_62tZbq_material`）：
  - `background-color: rgba(252, 253, 254, 0.24)` = `--dsw-menu-surface-fill`
  - `backdrop-filter: blur(2px) saturate(1.8) brightness(1.06)` = `--dsw-menu-backdrop-filter`
- `/` 触发菜单同样：根无 `data-vx-glass`、filter `none`；子 `_62tZbq_material` 的填充与滤镜均等于上述 token。
- composer 卡片 `[data-composer-card]`：`data-vx-glass="composer"`，`background-color: rgba(252, 253, 254, 0.24)` = `--dsw-specific-menu`，`backdrop-filter` = `--dsw-menu-backdrop-filter`，`overflow: visible`。

> 备注：`/` 菜单在 DOM 上嵌套于 `[data-composer-card]` 内（`uV2eYG_overlayAnchor` → 菜单根），composer 卡片自身在液态/磨砂下带 token filter；菜单根自身仍无 `data-vx-glass`、无 filter，子 `.material` 的计算值来自 token。此项不构成“菜单根重复打标/第二层滤镜”，但存在祖先滤镜嵌套，见第 4 节 frost 差异说明。

### 2.2 令牌修改途径与类名依赖

- 代码检索：`src/` 中宿主令牌仅通过 `theme.overrideTokens('custom-plugin-appearance', ...)` 写入（`src/client/appearance/painter.ts:150,155,161`），没有直接改写宿主 `<body>`/`<html>` 令牌。
- 代码检索：`src/` 中没有宿主哈希类名选择器（`pI_x6G` / `VOzbGW` / `wSkVaW` / `uV2eYG` / `_62tZbq` / `hHd-Xa` / `EvIC1a` / `RifKSG` / `P3OORG` 等只在 `bg-layer.ts:12` 的注释里出现一次）。
- 宿主表面发现依赖颜色采样、`role` 与 `data-*` 属性（`host-surfaces.ts`），并显式跳过 `[data-menu-material]` 根（`HOST_OFFICIAL_MATERIAL_SELECTOR`）。

---

## 3. 性能独立复测（静态通过；持续指针移动时命令面板不通过）

环境：同一真实 dsh 0.3.0-rc.4 宿主、headless Chrome、1280×822、`page.bringToFront()`；每组 8 秒；`requestAnimationFrame` 间隔统计 fps/p95，`PerformanceObserver('longtask')` 统计 >50ms 长任务，`performance.memory` 每 500ms 采样，透镜数量按 `[data-vx-glass-mode="liquid"]` 与 inline `url(#vx-lg-…)` 统计。所有轮次 `document.hidden === false`。

### 3.1 主测（指针在目标面内持续移动；与首轮独立脚本）

| 组 | 模式 | fps | p95 (ms) | max (ms) | >50ms 长任务 | rAF 间隔 >50ms | 透镜数 | 内存 start→end (peak) MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 会话页 | frost | 60.10 | 16.7 | 16.8 | 0 | 0 | 0 | 72.20→72.23 (72.23) |
| 会话页 | liquid | 60.05 | 16.7 | 16.8 | 0 | 0 | 0 | 47.96→48.00 (48.00) |
| 设置页卡片 hover | frost | 59.87 | 16.7 | 33.2 | 0 | 0 | 0 | 74.77→75.37 (75.37) |
| 设置页卡片 hover | liquid | 58.17 | 16.8 | 33.4 | 0 | 0 | 0 | 50.35→50.92 (50.92) |
| 对话框（文件夹弹层+确认框） | frost | 60.03 | 16.7 | 16.8 | 0 | 0 | 0 | 40.62→40.36 (40.75) |
| 对话框 | liquid | 60.01 | 16.7 | 16.8 | 0 | 0 | 2 | 43.80→40.60 (43.91) |
| 命令面板 | frost | 59.55 | 16.8 | 33.3 | 0 | 0 | 0 | 40.58→40.70 (41.29) |
| 命令面板 | liquid | **52.93** | **33.3** | 50.0 | 0 | 0 | 1 | 41.54→41.07 (42.30) |

- liquid 命令面板相对 frost：**-11.1%**（>10%），且 52.93 < 58fps → **不通过**。
- 设置页卡片 hover 相对 frost：-2.8%（58.17 ≥ 58fps，勉强通过）。
- 长任务：所有轮次 `PerformanceObserver` longtask 计数均为 0；但 liquid 命令面板出现大量 33.3ms 帧间隔（p95=33.3ms），即每两帧掉一帧。

### 3.2 重复复测（区分静态指针 vs 持续移动；每项 8 秒）

| 条件 | frost fps / p95 | liquid fps / p95 | liquid 相对 frost | 透镜数 |
| --- | --- | --- | --- | --- |
| 命令面板·静态指针（第 1 次） | 60.02 / 16.7 | 60.10 / 16.7 | +0.1% | 1 |
| 命令面板·静态指针（第 2 次） | 60.04 / 16.7 | 59.98 / 16.7 | -0.1% | 1 |
| 命令面板·持续移动（第 1 次） | 59.90 / 16.7 | **56.04 / 33.3** | -6.4% | 1 |
| 命令面板·持续移动（第 2 次） | 59.65 / 16.8 | **55.53 / 33.3** | -6.9% | 1 |
| 对话框·静态指针 | 60.02 / 16.7 | 60.08 / 16.7 | +0.1% | 2 |
| 设置页卡片·静态指针 | 60.04 / 16.7 | 60.05 / 16.8 | +0.0% | 0 |

结论：静态条件下四组均满足 ≥58fps 且掉帧 ≤10%；**持续指针移动穿过命令面板透镜时，liquid 三次测量分别为 52.93 / 56.04 / 55.53 fps，均低于 58fps，且首轮相对 frost 掉帧 11.1% 超过 10% 门槛**。设置页卡片 hover 持续移动为 58.17fps，处于门槛边缘。

复现步骤：`node harness/perf.mjs`（或 `harness/perf-repeat.mjs`），在 1280×822 的 dsh 0.3.0-rc.4 Web 宿主中打开命令面板，把指针在面板内沿 3 个点每 ~90ms 移动一次并持续 8 秒；液态下 `[data-vx-glass-mode="liquid"]` 数量为 1（520×489 透镜）。

---

## 4. frost 回归（存在差异，非完全一致）

用同一份种子状态（`glass: true, glassMode: 'frost'`）分别运行 main `f06a154` 与分支 `6025439` 的打包产物，在相同 11 个状态截屏并采集关键计算样式。

### 4.1 截图逐像素差异（main vs feat，1280×822）

| 状态 | 平均绝对差 | 差 >8 像素占比 | 差 >20 占比 | 最大差 | 说明 |
| --- | --- | --- | --- | --- | --- |
| session | 0.11 | 0% | 0% | 96.7 | 基本一致 |
| menu（账号菜单） | 0.15 | 0% | 0% | 96.7 | 基本一致 |
| tooltip | 0.11 | 0% | 0% | 96.7 | 基本一致 |
| ask-dialog | 0.07 | 0% | 0% | 73.7 | 一致 |
| command-palette | 0.07 | 0% | 0% | 73.7 | 一致 |
| balance-popover | 0.11 | 0% | 0% | 13.0 | 一致 |
| folders-popover | 0.11 | 0% | 0% | 96.7 | 一致 |
| prompt-popover | 0.11 | 0% | 0% | 96.7 | 一致 |
| settings-appearance | 0.44 | 0% | 0% | 12.0 | 基本一致（高度变化来自删除开关） |
| quick-popover | 1.30 | **2.01%** | 1.48% | 225.0 | 删除“全局界面玻璃”开关导致内容上移/重排（预期 UI 变化） |
| slash（`/` 菜单） | 1.54 | **0.50%** | 0.29% | 96.7 | 菜单材质路径变化导致可见差异 |

### 4.2 关键计算样式差异（frost）

| 项目 | main | feat |
| --- | --- | --- |
| `--dsw-menu-backdrop-filter` | `blur(40px) saturate(150%)`（宿主默认） | `blur(30px) saturate(1.45) brightness(1.03)`（被插件覆写） |
| 官方菜单根 | `data-vx-glass="menu"`、`float=1`、`rim=after`、filter `blur(24px) saturate(1.35)` | 未打标、filter `none` |
| 官方菜单 `.material` | filter `blur(40px) saturate(1.5)`（根+子两层） | filter `blur(30px) saturate(1.45) brightness(1.03)`（单层 token） |
| composer 卡片 | 未打标；filter `none`，bg `rgba(255,255,255,0.6)` | `data-vx-glass="composer"`；filter `blur(30px) saturate(1.45) brightness(1.03)`，bg `rgba(252,253,254,0.5)`，`rim=after`、mode `frost` |
| settings 面板 | `data-vx-glass="panel"` 且 `float=1`、`rim=after`、filter `blur(24px) saturate(1.35)` | `data-vx-glass="panel"`，无 float/rim，filter `none` |
| settings 卡片 | 无 mode 标记 | `data-vx-glass-mode="frost"`；高度 956→877（删除开关） |
| 基础壳层 rim 属性 | panel/sidebar 带 `data-vx-glass-rim="after"` | 已移除（frost 下 `--vx-rim` 为 none，像素无变化） |

判断：frost 截图在多数状态接近 main，但**计算样式并不一致**；`/` 菜单的 30px/40px 模糊差与 composer 新材质属于分支对 frost 的有意改动还是液态改造外溢，需要产品/开发确认。若验收要求“frost 与 main 视觉与关键计算样式一致”，本项不能判为通过。

---

## 5. 覆盖与一致性（18/18 断言通过，但角色期望有 1 处不符）

在真实宿主液态模式下独立重放 `docs/liquid-glass/coverage.json` 的 18 项断言，全部 PASS（详见 `evidence/json/coverage-checks.json`）：

1. structural shells backdrop-filter none — PASS
2. liquid menu blur token = plugin liquid filter — PASS（两者均 `blur(2px) saturate(1.8) brightness(1.06)`）
3. composer card uses `--dsw-specific-menu` fill — PASS（`rgba(252,253,254,0.24)`）
4. composer card uses `--dsw-menu-backdrop-filter` — PASS
5. composer card has no overflow hidden — PASS（`visible`）
6. composer seat has no material/filter — PASS
7. official menu root has no filter and is not tagged — PASS
8. official menu `.material` consumes menu fill token — PASS
9. official menu `.material` consumes menu blur token — PASS
10. plugin floating surfaces share the liquid blur signature — PASS（6 个浮层归一化后全部 `blur(2px) saturate(1.8) brightness(1.06)`）
11. plugin floating surfaces all carry the specular rim — PASS（`::after` 均为 `""`）
12. plugin floating surfaces share one shadow signature — PASS（6 个浮层 box-shadow 完全一致）
13. settings panel lives under body > `[data-document-portal]` — PASS（portal `display: contents`，包含 panel）
14. settings base panel has no backdrop-filter/rim — PASS
15. settings page background is base (no filter/shadow) — PASS（filter none，bg 透明，shadow none）
16. settings card is raised static glass — PASS（filter none，radial-gradient + rim + shadow）
17. inline Modal backdrop-filter none is preserved (two roots) — PASS（body 与 portal 两个根：inline `none`、computed `none`）
18. inline Modal roots are not lensed — PASS（无 `url(#vx-lg…)`，mode `liquid-body`）

同角色签名一致性：

- 6 个插件浮层（快速个性化 / 提示词 / 余额 / 文件夹 / 新建文件夹对话框 / 命令面板）：归一化 filter、box-shadow、background-image、`::after` 均唯一一致。
- 官方菜单：账号菜单与 `/` 菜单的根均无 `data-vx-glass`、filter none；子 `_62tZbq_material` 的 bg/filter 均等于 token。
- 设置卡片：filter none，radial-gradient 高光 + `::after` 白边 + 统一 shadow。
- 基础壳层：filter 全部 none。

**但发现 1 处角色表期望不符**：`coverage.json` 对 `modal-inline-none` 写的是 `"rim": "not forced"`，实测两个注入 modal 均被设置 `data-vx-glass-rim="after"`，`::after` 的 `content` 为 `""` 且 `background-image` 为 conic-gradient 白色高光，即**实际强制加上了高光边**。虽然 18 项断言只检查“filter none 保留 / 不被透镜”，均通过，但“modal-inline-none 未被覆盖”在视觉覆盖层面不成立。

---

## 6. DOM 30 状态（278 处分支差异全部属于预期类别）

- 工具：`scripts/dom-snapshot.mjs` 的副本（只改输出全量 diff 与快照，不改断言逻辑），对干净 clone 打包后的 feat 插件运行；基线为 `tests/fixtures/dom-baseline.json`（dsh 0.3.0-rc.4 / main）。
- 结果：30 个状态全部采集成功；首轮共 **279** 处差异 = **278 处分支差异** + **1 处环境抖动**（`settings-export-done` 文本 `3,934 字节 → 3,912 字节`，因为导出 Markdown 内嵌当前时间/会话；对 main 自身跑同一脚本也复现完全相同的 1 处差异）。

278 处分支差异分类：

| 类别 | 数量 | 内容 |
| --- | --- | --- |
| rim | 56 | `data-vx-glass-rim` 移除/调整（基础壳层/设置面板不再带 rim 等） |
| float | 16 | 设置面板等 `data-vx-glass-float` 移除 |
| mode | 40 | `data-vx-glass-mode` 值变化（`liquid-blur`→`liquid-body`、新增 frost 标记等） |
| style | 61 | body style 28 + 元素 style 33：token 长度变化、指针高亮 `--vx-light-*` 从 `.wSkVaW_root` 移到 composer 卡片、液态 filter 链参数、设置面板 inline filter 移除、toast inline 链 |
| composer tag | 12 | 新增 `data-vx-glass="composer"` |
| 删除开关 | 93 | 删除“全局界面玻璃”一行导致的 `vx-switch-row` 消失及后续兄弟节点 class / aria-label / role / children.length / children[0] 索引位移 |
| **合计** | **278** | |

结构/文本核验：从基线快照中移除唯一的“全局界面玻璃”`vx-switch-row` 节点，并忽略上述 glass 属性/style 与宿主非确定性（异步插件导航顺序、晚到 toast、导出字节），30 状态结构/文本差异为 **0**。除“设置合一（删除全局界面玻璃开关）”外，没有结构或文本变化。
（第二轮复跑出现 344 处差异，经比对全部来自宿主侧非确定性：设置导航插件注册顺序 `@alexpeng/dsh-custom-plugin` ↔ `@deepseek-ai/dsh-client-ui-schedule` 互换、晚到 greeting toast；非分支结构改动。）

---

## 7. 门禁（干净 clone 五项全部通过）

在 `/tmp/lg-verify/feat`（`git clone` 后 checkout `6025439`，`pnpm install --frozen-lockfile`）执行：

| 门禁 | 结果 | 详情 |
| --- | --- | --- |
| `pnpm check:readme` | PASS | README.md / README.zh.md 哈希与 `README.i18n.yaml` 一致 |
| `pnpm typecheck` | PASS | `tsc --noEmit` exit 0 |
| `pnpm test` | PASS | **77 个测试文件，697 个用例全部通过**（24.22s） |
| `pnpm build` | PASS | `lib/client.js` **615,893 字节**；`lib/index.js` **125,497 字节**；`lib/` 共 **3,011,979 字节 / 204 文件**；client 构建 42 文件 2.63 MB；打包 tarball **482,085 字节** |
| `pnpm smoke` | PASS | 全部检查通过（含 headless 浏览器注册握手、Mermaid 渲染/扫描清理） |

构建后 clone 的 `git status` 无受版本控制文件改动（仅 HEAD 非分支提示，未切换/未提交）。

---

## 证据索引

- 实时结构/材质/覆盖：`evidence/json/live-verify.json`、`evidence/json/coverage-checks.json`
- 性能：`evidence/json/perf.json`、`evidence/json/perf-repeat.json`
- frost 对比：`evidence/json/frost-style-diff.json`、`evidence/json/frost-pixel-diff.json`、`evidence/frost/`
- DOM：`evidence/json/dom-diff-full-run1.json`、`evidence/json/dom-diff-summary.json`
- 门禁：`evidence/json/gates.txt`
- 复现脚本：`harness/`（`host.mjs`、`verify-live.mjs`、`perf.mjs`、`perf-repeat.mjs`、`capture-frost.mjs`、`compare-png.mjs`、`verify-dom-structure.mjs`、`dom-diff.mjs`）
- 截图：`evidence/live/`（液态/关闭玻璃实测）、`evidence/frost/`（main vs feat 成对截图）
