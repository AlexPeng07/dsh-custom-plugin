# dsh 0.3.0-rc.4 宿主界面结构与「全局统一高级玻璃材质」覆盖调研

> 调研对象：`@deepseek-ai/dsh@0.3.0-rc.4`（真实安装于临时目录，Web profile 实际启动）
> 对照版本：`0.3.0-rc.3`、`0.2.1-rc.5`
> 约束：只读调研，未改动本插件任何源码；所有结论取自 dsh 包内源码/发布物或真实浏览器 DOM。

---

## 1. 结论先行

1. **设置对话框实际不是 8 个分区**：0.3.0-rc.4 未登录 Web profile 的设置导航只有 **4 个分区**（通用设置 / 模型 / Agent 预设 / 远程连接）；登录且账号服务可用时才多出「账号」（`order: -10`）。「通用设置」内有 **6 个分组**：常规 / 会话偏好 / 交互与快捷键 / 通知 / 数据管理 / 版本与更新。实测与源码一致：`SettingsRoot.tsx:60-108`、`ui-settings-general/src/client/index.ts:151-179`、`ui-settings-account/src/client/index.ts:336-343`、`ui-settings-models/src/client/index.ts:143-149`、`ui-agent-preset/src/client/index.ts:314-321`、`client/remote-connection/src/client/index.ts:153-160`。
2. **宿主没有全局命令面板**：宿主只有 `/` 与 `@` 的输入触发器弹层（`PopupSelectView`/`MenuView`，均为 `MenuSurface`）；工作区选择、Agent 预设、模型选择等是 `MenuSurface` 浮层；插件自己的 Ctrl/Cmd+K 命令面板属于插件 UI，不在宿主覆盖范围。实测见 §3.7、§7。
3. **rc.3 与 rc.4 的 UI 包源码一致**：对 13 个关键客户端 UI 包做 `src/` 目录逐一 diff，rc.3→rc.4 为零差异；因此本报告的覆盖表同样适用于 rc.3。0.2.1-rc.5 的关键差异是菜单材质更透明：`--dsw-menu-surface-fill` 由 `#f8f9fa94` / `#43454a73`（约 58% / 45%）提高到 rc.4 的 `rgba(252,253,254,0.7)` / `rgba(48,49,54,0.64)`（70% / 64%）。
4. **官方已经有一套可复用的玻璃/半透明实现，不要另造一套**：
   - 菜单与所有 `Menu`/`PopupSelect` 浮层走 `MenuSurface`：根 `data-menu-material="translucent"` + 子元素 `.material`（`position:absolute; inset:0; z-index:-1; background: var(--dsw-menu-surface-fill); backdrop-filter: var(--dsw-menu-backdrop-filter)`），根 `isolation: isolate`，自身透明、不承载 `backdrop-filter`（`MenuSurface.tsx:25-51`、`MenuSurface.module.css:14-28`）。
   - 弹层/popover（统计对话框、上下文占用、Todo/Queue/Goal 停靠卡）直接消费 `--dsw-specific-menu` + `--dsw-menu-backdrop-filter`（`stat-dialog.module.css:3-19`、`ContextMeter.module.css:53-64`、`QueueDock.module.css:28-47`、`TodoPanel.module.css:1-30`、`GoalBar.module.css:22-45`）。
   - macOS Desktop 的侧栏半透明来自原生窗口 vibrancy + `html[data-platform='darwin']` 专用令牌（`AppFrame.module.css:90-195`、`design-platform.css:485-520`），不是 DOM `backdrop-filter`。
   - **最稳的统一入口是令牌**：通过官方 `ctx.theme.overrideTokens(source, { light, dark })` 覆盖 `--dsw-menu-surface-fill`、`--dsw-specific-menu`、`--dsw-menu-backdrop-filter`、`--dsw-mask-blur` 与各 fill 令牌，菜单/弹层自动跟随；不要复制 class，也不要在 `.material` 上再叠第二层 `backdrop-filter`。
5. **材质约束的核心是「祖先不能随便加 filter/transform」**：
   - 侧栏、中栏、主框架、会话根、滚动容器、Dockkit 面板都不能加 `backdrop-filter`：会让内部 `position: fixed` 的子元素（Windows 侧栏折叠按钮、消息区 tooltip、Dockkit 浮窗）错位或被裁切；宿主源码多处明确写了这条约束（`AppFrame.module.css:320-330`、`ConversationRoot.module.css:675-681`、`SidebarRoot.module.css:44-53`、`SidebarRight.module.css:69-86`）。
   - 输入区 `composerSeat` 已有 `will-change: transform; position: sticky; z-index: 9` 与 `linear-gradient(transparent → bg-base 36px)`；宿主注释明确说这个 transform hint 是为了「让后代 backdrop blur 能采样到转录内容」，但代价是其中所有 fixed 浮层必须 portal 到 `document.body`（`ConversationRoot.module.css:659-696`）。因此玻璃应加在 `[data-composer-card]` 上，而不是加在 `[data-composer-seat]` 或滚动容器上。
   - 同一 fill 令牌会在多层祖先上重复绘制，**有效 alpha 按路径相乘**：例如侧栏路径同时有 `.sidebarCol` 和侧栏根节点两层 `--dsw-specific-sidebar-fill`；中栏有 `body`、`frame`、会话根三层 `--dsw-alias-bg-base`。调参必须按路径算，不能只看单个令牌。
6. **弹窗与 portal 都在主文档内，但挂载点分三类**：
   - 设置面板通过 `useDocumentPortal()` 挂到渲染器挂载文档的 `body > div[data-document-portal]`（`display: contents`，`SettingsRoot.tsx:128-130,267-276`、`document-portal.tsx:30-56`、`renderer.ts:75-81`）。
   - `Modal`（确认/重命名/目录选择/新建文件夹等）直接 `createPortal(..., document.body)`，结构是 `body > div[role="presentation"] > [aria-hidden mask] + div[role="dialog"]`（`Modal.tsx:59-87`）。
   - `Menu`/`Toast`/`Tooltip(portal)`/`HoverCard` 直接挂 `document.body`；`/` 命令弹层不是 portal，绝对定位在 `[data-composer-overlay]` 内（`PopupSelectView.module.css:3-31`）。
   - Web 下设置**不是独立 document/iframe**；沙箱 iframe 只出现在 HTML 预览（`iframe[data-html-preview]`）和浏览器预览（`iframe[data-sidebar-browser-frame]`）。Desktop 的 Electron 主进程窗口拓扑不在 npm 包内，见 §12 待确认项。
7. **分类建议**：底材（壳层/面板/气泡）只改 fill 令牌、**不加 backdrop-filter**；浮动层（菜单、对话框、popover、tooltip、toast）可加 blur，透镜仅限「非重叠、面积 ≤ 1.2M px²、同时最多 2 个」的浮动层；宿主已自带 `backdrop-filter` 的材质（MenuSurface `.material`、`--dsw-specific-menu` 弹层、Dock 卡）只统一令牌，不重复叠加；内容密集区（消息文本、代码块、Markdown、输入内容、终端、PDF/Office、iframe）无材质。
8. **一致性不能用单一选择器或感知判断**，必须做「覆盖清单 → 计算样式签名 → 祖先阻塞检查 → alpha 栈计算 → 像素/对比度抽样 → 多状态与多版本回归」六步校验；具体断言与伪代码见 §9。

---

## 2. 调研对象、环境与证据索引

### 2.1 真实环境

| 项 | 值 |
|---|---|
| dsh 安装 | `/tmp/dsh-research/rc4`：`npm install @deepseek-ai/dsh@0.3.0-rc.4`（667 包，851 MB） |
| 启动 | `DSH_HOME=/tmp/dsh-research/home-rc4 node node_modules/@deepseek-ai/dsh/lib/bin.js --profile web --no-open --port 13871` |
| 浏览器 | Google Chrome 157.0.8103.38（headless，`/opt/google/chrome/chrome`，1440×900，DPR 1） |
| 操作 | 源码目视 + Puppeteer 真实点击/输入/右键/悬停（hover 能力用 `--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4` 模拟） |
| 证据目录 | `docs/research/evidence/`（截图 + `rc4-live-dom-evidence.json`） |
| 版本对照 | `/tmp/dsh-research/x-rc3`、`x-rc5`：`npm pack` 对应版本 UI 包解包；rc.4 源码直接读 `node_modules/@deepseek-ai/*/src` |

> `@deepseek-ai/dsh` 的客户端 UI 包在 0.3.0-rc.4 同时发布 `src/` 与 `lib/`；本报告源码行号均指安装目录下的 `node_modules/@deepseek-ai/...`（rc.4 实装），可直接复核。

### 2.2 证据文件

| 文件 | 内容 |
|---|---|
| `evidence/rc4-settings-general-light.png`、`rc4-settings-models-light.png` | 设置对话框（浅色）实际渲染 |
| `evidence/rc4-conversation-light.png`、`rc4-conversation-dark.png` | 活动会话：header/tabs/气泡/错误行/输入区/右侧会话面板 |
| `evidence/rc4-account-menu-dark.png` | 账号菜单（`MenuSurface` 浮层） |
| `evidence/rc4-slash-popup-dark.png` | `/` 命令弹层（非 portal，位于 composer 卡片上方） |
| `evidence/rc4-tooltip-dark.png` | 消息复制按钮 tooltip |
| `evidence/rc4-workspace-menu-dark.png` | Hero 工作区选择菜单 |
| `evidence/rc4-rename-modal-dark.png` | `Modal` 确认/输入对话框 |
| `evidence/rc4-toast-dark.png` | 顶部 toast |
| `evidence/rc4-dir-picker-dark.png` | 目录选择对话框（Modal 族） |
| `evidence/rc4-right-sidebar-dark.png` | 右侧边栏（Dockkit 面板） |
| `evidence/rc4-plugin-page-dark.png` | 插件页卡片 |
| `evidence/rc4-live-dom-evidence.json` | 实际 DOM 属性、矩形、计算样式（light/dark 令牌、各表面、浮层、阻塞祖先标记） |

---

## 3. 宿主界面表面清单

> 选择器优先写稳定钩子（`role` / `data-*` / `data-slot` / `data-plugin` / `aria-*`）。表中的 `hashed class`（如 `pI_x6G_frame`）是 rc.4 构建产物，**不是稳定契约**，仅用于把实测 DOM 与源码 CSS 对上。

### 3.1 主布局与列

实测 DOM（1440×900，浅色/深色同结构）：

```text
body
└─ #root
   └─ div[data-plugin="@deepseek-ai/dsh-client-ui-layout"][data-slot="root"]   (display:contents 包装, 0×0)
      └─ div.pI_x6G_frame[data-rightbar-collapsed]                   0,0,1440,900  position:relative; overflow:hidden
         ├─ div.pI_x6G_sidebarCol                                     0,0,280,900   overflow:hidden; bg=sidebar-fill
         │  └─ div[data-plugin=…ui-sidebar][data-slot="sidebar"]      (0×0)
         │     └─ div.hHd-Xa_root.hHd-Xa_quietBars                   0,0,280,900
         ├─ div.pI_x6G_centerCol                                      280,0,1160,900 overflow:hidden
         │  └─ div.pI_x6G_mainPanel
         │     └─ div[data-plugin=…ui-conversation][data-slot="main"] (0×0)
         ├─ div.pI_x6G_rightbarCol[data-rightbar-col]                 1440,0,0,900  position:relative; overflow:visible
         ├─ div.pI_x6G_bottomRow[data-shell-bottom]                   0,900,1440,0
         ├─ div.pI_x6G_overlayLayer[data-shell-overlay]               0,0,1440,900  position:absolute; z-index:20; pointer-events:none
         ├─ div.pI_x6G_leadingSeat[data-shell-leading]                (macOS 折叠/抽屉时挂载) position:absolute; z-index:15
         └─ div.pI_x6G_handle[data-side=sidebar]                      276,0,8,900   position:absolute; z-index:11
```

证据：
- 三列网格、`grid-template-rows: minmax(0,1fr) auto`、`overflow:hidden`、`background: var(--dsw-alias-bg-base)`：`dsh-client-ui-layout/src/client/AppFrame.module.css:1-9`。
- `sidebarCol`、`centerCol`、`mainPanel`、`rightbarCol`：`AppFrame.module.css:59-84, 292-298`。
- `overlayLayer` 绝对定位、`z-index:20`、只让直接子节点可点：`AppFrame.module.css:397-406`。
- 拖拽把手 `z-index:11`、`leadingSeat z-index:15`：`AppFrame.module.css:232-245, 248-260`。
- 抽屉态 sidebarCol 用 `position:absolute; z-index:71; transform:translateX(-100%)`，注释明确“`transform:none` 是为了不成为 fixed 后代的包含块”：`AppFrame.module.css:320-339`。
- macOS frame 透明、中心列/右列补 `bg-base`：`AppFrame.module.css:90-94, 177-190`；`prefers-reduced-transparency: reduce` 侧栏回退 90% 填充：`AppFrame.module.css:169-175`。

### 3.2 侧栏、工作区/会话列表、底部账号入口

| 表面 | 稳定选择器（实测） | 实测 DOM / 样式 | 源码证据 |
|---|---|---|---|
| 侧栏根 | `[data-slot="sidebar"] > div` | `0,0,280,900`，`background: var(--dsw-specific-sidebar-fill)`，`overflow: visible`；`--dsh-scrollbar-thumb*` 绑定 l2 | `sidebar/src/client/SidebarRoot.module.css:9-24`、`SidebarRoot.tsx:391-392` |
| 品牌/新会话/固定面板行 | `[data-slot="sidebar"] [data-window-drag]`、`button[aria-label="新建会话"]`、`button.hHd-Xa_panelRow`（`aria-label=插件/自动化任务/更多`） | 透明底；hover 用 `--dsw-alias-interactive-bg-hover`；圆角 12 | `SidebarRoot.module.css:170-260`、`Sidebar.tsx`（实际 DOM） |
| 滚动区 | `[data-sidebar-scrollport]` | `4,114,274,740`，`overflow: hidden auto`；`scrollbar-gutter: stable` | `SidebarRoot.tsx:391-392`、`SidebarRoot.module.css`（`scrollArea`） |
| 底部渐变遮罩 | `[data-sidebar-scrollport] + span[aria-hidden]` | `8,830,264,24`，实测 `background-image: linear-gradient(rgba(0,0,0,0), rgb(249,250,251))`（深色为 sidebar-fill） | `SidebarRoot.tsx:433`、`SidebarRoot.module.css` `.scrollFade` |
| 工作区行（树） | `[data-sidebar-scrollport] [role="treeitem"][data-row-key^="workspace:"]` | `8,268,264,32`，透明底，圆角 12；`aria-expanded`、`draggable=true` | `ui-workspace/src/client/rows/Rows.tsx:214-216`、`Rows.module.css:1-22, 112-118` |
| 会话行（树） | `[data-sidebar-scrollport] [role="treeitem"][data-row-key^="session:"]` | `8,302,264,32`；选中 `aria-selected=true`，深色背景实测 `rgba(255,255,255,0.08)` | `Rows.tsx:592-598`、`Rows.module.css:1-26, 123` |
| 账号菜单入口 | `button[aria-label="账号菜单"]` | `8,858,264,32`，`aria-haspopup="menu"`，`data-signed-out="true"`（未登录） | 实测 DOM；`ui-settings-account` |
| 设置触发（fallback） | `[data-slot="sidebar"] button[aria-haspopup="dialog"]` | 账号菜单 slot 未占用时出现；Web 默认被账号菜单替代 | `SettingsRoot.tsx:243-262` |

### 3.3 中栏：会话头、转录区、消息、输入区、会话面板

实测活动会话 DOM（`data-phase="active"`）：

```text
[data-slot="main.conversation"] > div.wSkVaW_root[data-phase=active]      bg=bg-base; overflow:hidden
├─ header.wSkVaW_header[data-window-drag]                                h=76; border-bottom .5px l3
│  ├─ .wSkVaW_titleCluster (title)                                       mask-image 渐隐
│  ├─ [data-session-panel-toggle]                                        会话面板开关
│  ├─ [data-context-menu-trigger][aria-label="更多操作"]
│  └─ button[aria-label="打开右侧边栏"]
├─ [data-conversation-tabs][role=tablist]                                对话 / 轨迹
└─ [data-conversation-content][data-content-phase=active]
   └─ [data-conversation-scroll]  (div.wSkVaW_scrollBody, overflow-y:auto)  280,76,1158,824
      ├─ [data-slot="conversation.session"] → .wSkVaW_viewArea
      │  └─ [data-slot="conversation.view"] → ui-chat .EvIC1a_frame
      │     ├─ .EvIC1a_asideSlot (sticky top; z-index:9; height:0)
      │     │  └─ aside[data-session-panel="docked"]                    1125,88,300,74
      │     │     └─ [data-session-panel-section="environment"]
      │     │        └─ [data-session-panel-project]                    项目/工作区行
      │     └─ .EvIC1a_root[data-chat-following-tail] (overflow-y:clip)
      │        └─ .EvIC1a_scroll → .EvIC1a_column[data-chat-flow]
      │           ├─ [data-chat-flow-kind="user"] → .Sixlwa_userRow
      │           │  └─ [data-message-bubble] (ve6bba_bubble)             630,92,455,42; bg=bubble; radius20
      │           ├─ [data-chat-flow-kind="turn-process"]                 “处理失败”
      │           └─ [data-chat-flow-kind="turn-error"]                    错误文本行
      ├─ [data-composer-seat]  (div.wSkVaW_composerSeat)                 280,770,868,130
      │  ├─ .wSkVaW_composerStack
      │  │  ├─ [data-composer-dock]（QueueDock/TodoPanel/GoalBar 停靠区；见 InputBar.tsx:602）
      │  │  └─ .uV2eYG_root → [data-composer-card="true"]                327,770,774,100
      │  │     ├─ [data-composer-overlay]（绝对定位，top:0，高度0）
      │  │     │  └─ `/` 命令弹层 [data-menu-material="translucent"]     绝对定位 bottom: calc(100%+4px); z-index:100
      │  │     ├─ [data-input-scroll] → [data-composer-input] (Lexical contenteditable)
      │  │     └─ toolbar / send button
      │  └─ [data-composer-seat] 自身 background = linear-gradient(transparent → bg-base 36px)
      └─ .EvIC1a_toBottomSlot (sticky; z-index:8) → button.toBottom (floating fill; elevation-panel)
```

证据：
- `ConversationRoot.module.css:1-15`（根背景；hero 态 `isolation:isolate`）、`444-446`（active 态 `overflow:hidden`）、`540-597`（body 宽度变量）、`600-618`（`.scrollBody` `overflow-y:auto; scrollbar-gutter:stable`）、`659-696`（composerSeat sticky/z9/will-change/gradient）、`782-785`（hero 态 scrollBody 居中且 `overflow-y:auto`）。
- `ConversationContent.tsx:209-230`（`data-composer-seat`、`data-conversation-scroll`）。
- `ChatView.module.css:11-49`（root `overflow-y:clip`，scroll 无宿主时自滚）、`60-76`（在 `[data-conversation-scroll]` 内改为不自滚）、`422-443`（asideSlot sticky z9）、`446-483`（toBottomSlot sticky z8、toBottom 浮起按钮 `bg=button-floating-fill` + `elevation-panel`）。
- `UserContent.tsx:47` + `UserMessageBubble.module.css:1-9`（`[data-message-bubble]`，`background: var(--dsw-specific-bubble)`，`border-radius: var(--dsw-radius-xl)`=20px）。
- 会话面板：`ui-session-panel/src/client/SessionPanel.tsx:287-298`（`aside` `data-session-panel`）、`SessionPanel.module.css:62-94`（`position:absolute; right:8px; overflow-y:auto; bg=layer-1; radius=lg; elevation-panel`）、`122-125`（overlay 态 `elevation-prominent`）。
- 输入卡片：`InputBar.tsx:465-471`（`data-composer-card`、`data-composer-overlay`）、`InputBar.module.css:54-83`（`border-radius: radius-panel` 28px、`background: input-major`、`box-shadow: elevation-soft`、`overflow` 未设=visible）、`136-138`（overlayAnchor 绝对定位贴卡片顶部）。
- 助手消息没有气泡/卡片背景：`AssistantMarkdown.module.css` 唯一背景是行内代码（`69-70` `interactive-bg-hover`）；工具/错误行也都透明，仅操作卡（`ui-action-cards/Card.module.css:1`）用 `bg-layer-1` + border + radius 16。

### 3.4 右侧边栏（Dockkit 面板）

实测（点击「打开右侧边栏」后）：

```text
[data-rightbar-col]
└─ [data-plugin=…ui-sidebar-right][data-slot="rightbar"]
   └─ .P3OORG_panel[data-sidebar-right-panel="push"][data-sidebar-right-open="true"]
      style="--dsh-sidebar-right-panel-width: 648px"
      └─ .P3OORG_panelBody
         └─ .RifKSG_surface[data-dockkit-surface]
            └─ [data-dockkit-host="dock"] (关闭态 transform: translateX(width))
               └─ [data-dockkit-pane] .RifKSG_tabHost  (background: var(--dsw-alias-bg-base))
```

证据：`ui-sidebar-right/src/client/shell/SidebarRight.module.css:37-58`（`.panel` `position:absolute; top/right/bottom:0; overflow:clip`；`--dsh-dockkit-dock-layer:10`、`--dsh-dockkit-float-layer:60`）、`69-86`（docked 网格项滑入 `transform:translateX`，注释强调公共内容根不设 transform/stacking context，以便 fixed 浮窗逃逸）、`185-215`；`ui-dockkit/src/client/components/dockkit.module.css:127-177`（`.surface`、`.tabCell` z=10、`.floatingCell` z=60、`.tabHost` `background: var(--dsw-alias-bg-base)`）、`802-824`（`.float` fixed、`bg=layer-2`、`radius-panel`、`elevation-prominent`）。

### 3.5 设置对话框

实测（浅色，1440×900）：

```text
body > div[data-document-portal][data-plugin="@deepseek-ai/dsh-client-ui-settings-general"][style="display:contents"]
└─ div.VOzbGW_overlay[role="presentation"]                              position:fixed; inset:0; z-index:1000
   ├─ div.VOzbGW_mask[aria-hidden="true"]                               background: bg-mask-1; backdrop-filter: var(--dsw-mask-blur)
   └─ div.VOzbGW_panel[role="dialog"][data-shortcut-modal="settings"]   308,50,824,800; z-index:1
      ├─ div.VOzbGW_navTitle (设置) / nav (4 个 button.navCell)
      ├─ div.VOzbGW_header（打开配置文件 / 关闭）
      └─ div.VOzbGW_options (overflow-y:auto; 746 高，内容 1647 高)
```

实测样式：面板 `background: rgb(255,255,255)`（浅）/ `rgb(44,44,46)`（深），`border-radius: 28px`，`box-shadow: elevation-prominent`，`overflow: hidden`；遮罩底层 `background: rgba(0,0,0,.24)`（浅）/ `.5`（深），`backdrop-filter: none`（`--dsw-mask-blur` 默认 `none`）。源码：`SettingsRoot.tsx:60-108`、`SettingsRoot.module.css:81-133`；卡片材质 `base.css:32-33`（`--dsw-alias-settings-card-fill = --dsw-alias-bg-layer-2`；`--dsw-alias-settings-card-stroke = --dsw-alias-border-l4`）。

分区/分组（实测 + 源码）：

| 导航分区 | 来源 / 顺序 | 说明 |
|---|---|---|
| 通用设置 | `ui-settings-general/src/client/index.ts:318-324`（id `general`，order 0） | 内含 6 组（实测与源码一致）：常规(id `general`, 10) / 会话偏好(id `display`, 20) / 交互与快捷键(id `interaction`, 30) / 通知(id `notifications`, 40) / 数据管理(id `data`, 50) / 版本与更新(id `updates`, 60)；注册见 `index.ts:151-179`，文案见 `locales.ts:59-64`。语言与外观卡片在「常规」组内 |
| 模型 | `ui-settings-models/src/client/index.ts:143-149`（id `models`，order 10） | DeepSeek API + 自定义提供商 |
| Agent 预设 | `ui-agent-preset/src/client/index.ts:314-321`（id `agent-presets`，order 20） | 内置/自定义预设 |
| 远程连接 | `client/remote-connection/src/client/index.ts:153-160`（id `remote-connection`，order 25） | 配对/设备 |
| 账号（条件出现） | `ui-settings-account/src/client/index.ts:336-343`（id `account`，order -10） | 仅在 `remoteAccess` 提供 `account/watch` 权限时注册 |

> 「8 个分区」在 rc.4 默认 Web 包中无法复现；若用户环境装了额外插件，可由插件通过 `settings.section` 追加，但这不是宿主默认内容。

### 3.6 菜单、popover、tooltip、toast、hovercard、确认/输入对话框

| 表面 | 实际 DOM（rc.4 实测） | 挂载 / 层级 | 实测材质 |
|---|---|---|---|
| 菜单（账号、会话右键、工作区、预设、模型、上下文菜单） | `div[data-menu-material="translucent"][role="menu"]` > 首个子节点 `.material[aria-hidden]` + `.viewport` | portal 到 `body`；`position:fixed; z-index:1100`；子菜单 `z-index:1101`；非 portal 旧式 `.list z-index:100` | 根背景透明、`isolation:isolate`、`border-radius:16px`、`box-shadow: elevation-prominent`；`.material` `background: rgba(48,49,54,.64)`（深）/ `rgba(252,253,254,.7)`（浅），`backdrop-filter: blur(40px) saturate(1.5)`、`z-index:-1` |
| 菜单 macOS backing | `div[data-menu-backing][aria-hidden]` | portal 到 `body`；`display:none`（非 darwin）；darwin 下 fixed、`z-index:-1`、bg=bg-base | `MenuSurface.module.css:31-48` |
| 统计/上下文 popover | `body > div[role="dialog"]`（`stat-dialog.panel` / `ContextMeter.panel` / `TurnUsagePanel`） | portal 到 `body`；`position:fixed; z-index:1100`；`border-radius:16px` | `background: var(--dsw-specific-menu)`（= menu-surface-fill），`backdrop-filter: var(--dsw-menu-backdrop-filter)`，`box-shadow: elevation-prominent` |
| `/` 命令弹层 | `[data-composer-overlay] [data-menu-material="translucent"]`（`_3e4SsG_menu`） | **不 portal**；绝对定位在 composer 卡片顶部上方；`z-index:100`；`max-height:320px; overflow:hidden` | 同 MenuSurface 材质（实测 `blur(40px) saturate(1.5)`） |
| tooltip | `span.GmDIwq_bubble[role="tooltip"]` | 默认**不 portal**（如消息复制按钮），`position:fixed; z-index:100`；`portal` 时 `data-portal` → `z-index:1100` | `background: var(--dsw-alias-tooltip-bg)`（浅 `#2c2c2e` / 深 `#43454a`，双主题都偏暗），`border-radius:8px`，无阴影，`transform` 随 side 平移，150ms 淡入 |
| toast | `body > div.Qxl3iq_toast[role="alert"]` | `position:fixed; top:40px; left:50%; z-index:1100; transform:translateX(-50%)` | `background: var(--dsw-alias-toast-bg)`（浅 `#353638` / 深 `#43454a`），`border-radius:16px`，`box-shadow: var(--dsw-shadow-lv3)`，root 有透明度动画；`pointer-events:none` |
| hovercard | `body > span > div`（portal 包装 `span.portal` 为 `display:contents`；卡片无 role/data 属性） | `position:fixed; z-index:100`（compact 用 CSS anchor/position-area） | 默认 `background: var(--dsw-alias-hovercard-bg)`（双主题深色 `#2c2c2e`）；`surface="theme"` 时 `bg-layer-1` + `elevation-panel`，radius 16，`shadow-lv3` |
| 重命名/删除/归档确认 Modal | `body > div[role="presentation"] > div[role="dialog"]`（`_7dXmda_dialog _76YFJG_dialog` 或 `_7dXmda_dialog`） | `root` fixed z1000；dialog relative z1；**挂 `document.body`** | `background: var(--dsw-alias-bg-layer-2)`，`radius:28px`，`box-shadow: elevation-prominent`，`overflow:hidden`，`animation: modalEnter 200ms`；mask 透明底 + `::after` `bg-mask-1`、`backdrop-filter: var(--dsw-mask-blur)` |
| 目录选择对话框 | 同上，`div._7dXmda_dialog.ZuhsRW_dialog`（680×500） | Modal 族 | 同上；内部有另一层「编辑路径/搜索」输入 |
| 新建文件夹（输入对话框） | 第二个 `body > div[role="presentation"] > div._7dXmda_dialog.ZuhsRW_createDialog`（380×212） | 与目录选择**同时存在两个 Modal root**（实测两个 `_7dXmda_mask`） | 同上；输入框 `border-radius:16px` |

证据：`MenuSurface.tsx:25-51`、`MenuSurface.module.css:1-64`、`Menu.module.css:7-35,44-59,146-160`、`PopupSelectView.module.css:3-31`、`Tooltip.tsx:223-230,279`、`Tooltip.module.css:1-30`、`Toast.tsx:75-99`、`Toast.module.css:7-34`、`HoverCard.tsx:300-390`、`HoverCard.module.css:1-30,169-171`、`Modal.tsx:59-87`、`Modal.module.css:1-48`、`stat-dialog.module.css:3-20`、`ContextMeter.module.css:53-64`。

### 3.7 「命令面板」核对

- 宿主全局快捷键/命令面板：**不存在**。`ui-commands` 包只提供 `/` 命令目录与 `PopupSelectView`（`ui-commands/src/client/index.ts:55-72` 把 `command-popup` 注册进 `conversation.input.overlay`）。
- 宿主可用的“类命令面板”容器：
  - `/` 命令弹层：`[data-composer-overlay] [data-menu-material]`，见 §3.6。
  - `@` 文件/对话引用：`ui-input-trigger` 的 `MenuView`，走 `MenuSurface` portal。
  - 工作区/预设/模型选择：`MenuSurface` portal（实测 Hero 工作区菜单 `role=menu`、`data-menu-material=translucent`、`z-index:1100`、`width 144`；预设菜单 `width 324`）。
  - 会话右键/工作区操作：`contextMenu` 工厂，仍渲染 `MenuSurface`。
- 插件自己的命令面板（Ctrl/Cmd+K）属于插件 `.vx-*` 表面，不在此覆盖表内；但若它与宿主菜单同时打开，需遵守「同时最多 2 个透镜、不重叠」预算。

### 3.8 实测层级（z-index）速查

| 层 | 元素 | 实测/源码值 |
|---|---|---|
| 基础内容 | frame/sidebar/center/rightbar | 无 z-index（普通流/grid） |
| 浮在转录内 | CodeBlock banner | z-index 6（`ChatView.module.css` 注释） |
| | Turn rail `.slot` | z-index 7（`TurnNavigator.module.css:6-11`） |
| | back-to-bottom `.toBottomSlot` | z-index 8（`ChatView.module.css:455`） |
| | composerSeat / session asideSlot | z-index 9（`ConversationRoot.module.css:672`、`ChatView.module.css:427`） |
| | 右栏 dock 层 / float 层 | 10 / 60（`SidebarRight.module.css:39-40`，`dockkit.module.css:149,161`） |
| 框架覆盖 | shell.overlay | z-index 20（`AppFrame.module.css:397-400`） |
| | shell.leading seat | z-index 15（`AppFrame.module.css:248-255`） |
| | drag handle | z-index 11（`AppFrame.module.css:248-258`） |
| 抽屉 | drawerMask / sidebarCol | 70 / 71（`AppFrame.module.css:343-353`） |
| 非 portal 浮层 | 菜单 `.list`、`/` 弹层 card、tooltip(非 portal)、hovercard | z-index 100 |
| 对话框 | Settings overlay、Modal root | z-index 1000 |
| 顶层面板 | 菜单 portal、popover dialog、toast、tooltip(portal)、插件管理弹窗 | z-index 1100 |
| 子菜单 | `.submenu` | z-index 1101 |

---

## 4. 材质相关约束

### 4.1 现场扫描结果（真实 DOM）

在活动会话浅色/深色两种主题下扫描 `body *` 的 `transform / filter / backdrop-filter / opacity / contain / will-change / isolation / mask-image / blend / fixed|sticky`，可见元素仅 **17 个**命中（见 `evidence/rc4-live-dom-evidence.json → materialPropertyInventory`）。关键项：

| 元素（实测） | 属性 | 影响 |
|---|---|---|
| `div.wSkVaW_composerSeat[data-composer-seat]` | `will-change: transform; position: sticky; z-index: 9` | 自身已是合成层与 fixed 包含块；后代 blur 可采样转录（宿主有意为之）；fixed 子浮层必须 portal |
| `div.EvIC1a_asideSlot` | `position: sticky; z-index: 9` | 会话面板的 sticky 容器；面板 `position:absolute` |
| `div.wSkVaW_titleCluster` | `mask-image: linear-gradient(...)` | 标题渐隐；mask 会创建局部 backdrop root（只影响其后代） |
| `div.pI_x6G_overlayLayer` | `position:absolute; z-index:20` | shell.overlay 槽；插件 `.vx-root` 所在层 |
| 隐藏态 `svg`/`chevron`/`button` | `transform` 或 `opacity:0` | 折叠前的过渡态，不属于材质 |
| `div.RifKSG_emptyTabHost` | `transform`（离屏 1440,0 648×900） | 右栏空标签页滑入层 |
| 菜单（打开时） | 根 `isolation: isolate`；`.material` `backdrop-filter: blur(40px) saturate(1.5)` | 菜单材质本身 |
| 菜单 root 进场动画 | 仅对 `.surface[data-menu-phase] > *` 做 opacity 动画，**不对根做 opacity** | 避免根 opacity 把子 material 的 backdrop 采样变成隔离层（`MenuSurface.module.css:50-58`） |
| Modal / 设置面板 | `animation: modalEnter`（opacity 0→1）在 dialog 自身上 | 进场期间 opacity<1，会短暂成为 backdrop root；结束后 opacity:1 |

### 4.2 逐容器约束表

| 容器 / 表面 | transform | filter / backdrop | contain / will-change / isolation | overflow | mask | 对玻璃采样的后果 |
|---|---|---|---|---|---|---|
| `frame`（`[data-slot="root"] > div`） | 否 | 否 | 无 | `hidden` | 无 | 可加子表面 blur 并采样到 frame 内其他内容；**不可**给 frame 加 backdrop-filter（会成 fixed 包含块并困住 sidebar fixed 按钮/菜单定位） |
| `sidebarCol` | 抽屉态 `translateX(-100%)` | 否 | 无 | `hidden` | 无 | 静止态可作底材；drawer 态 transform 成包含块，**禁止**在其中依赖 fixed 逃逸的浮层 |
| sidebar 根 | `[data-sidebar-animating]` 过渡 width；collapsed 芯片有 transform | 否 | `contain` 无；`quietBars` 变量 | `visible`（scrollport 自己 `overflow-y:auto`） | 无 | 与 sidebarCol 叠两层 `sidebar-fill`；darwin 下根透明由列承担 |
| Windows collapsed toggle | `position:fixed; z-index:30` | 否 | 无 | — | 无 | 若给 sidebar/其祖先加 backdrop-filter，fixed 按钮会相对该祖先定位（`SidebarRoot.module.css:44-53`） |
| `centerCol` | 否 | 否 | 无 | `hidden` | 无 | 仅承载；不可加 filter |
| 会话根 `div[data-phase]` | 否 | 否 | hero 态 `isolation: isolate`；active `overflow:hidden` | `hidden`(active) | 无 | hero 的 isolation 形成局部 stacking context，但菜单已 portal；**别在根上加 backdrop-filter**，否则消息行内非 portal tooltip（fixed z100）会相对根定位 |
| `header.wSkVaW_header[data-window-drag]` | 否 | 否 | 标题行 `container-type: inline-size` | `visible`；titleCluster `overflow:clip` | titleCluster `mask-image` | 无材质；`-webkit-app-region: drag`，覆盖层必须 portal 到 body 才能正确扣除拖拽区 |
| `[data-conversation-scroll]` | 否 | 否 | 无 | `overflow-y:auto; scrollbar-gutter:stable` | 无 | 真正的滚动容器；其内 sticky composer/aside 正常；子表面 blur 采样的是滚动内容；**不要**把它设成玻璃容器（性能 + 裁剪） |
| `[data-chat-flow]` / `[data-chat-flow-kind]` | 否 | 否 | 无（部分状态行 `contain: strict` 在 running 鲸鱼图标） | 否 | 否 | 内容层，无材质 |
| `[data-composer-seat]` | 否（但 `will-change: transform`） | 否 | `will-change: transform` | `overflow-anchor:none` | 否 | 自带 `linear-gradient` 遮罩；后代 `[data-composer-card]` 的 backdrop-filter 能采样转录（宿主注释确认）；自身不能再加 filter（会多一层全宽模糊并改变包含块） |
| `[data-composer-card]` | 否 | 否 | 无（`position:relative`） | `visible` | 否 | 可安全加 blur；不能设 `overflow:hidden`，否则裁掉顶部 `/` 弹层；加 backdrop-filter 会成 stacking context，`/` 弹层 z100 被限制在卡片内（仍高于转录，低于 body portal） |
| `[data-composer-overlay]` | 否 | 否 | 无 | `visible` | 否 | 零高绝对锚点；其内 `/` 弹层绝对定位 + z100 |
| `[data-dockkit-host="dock"]`（右栏） | 滑入 `translateX` | 否 | 无 | 父 `.panel` `overflow:clip` | 无 | transform 期间为包含块；**别给 dock host 或 `.tabHost` 加 backdrop-filter**（会困住 `[data-dockkit-float]` fixed 浮窗）；仅底层 fill 令牌 |
| `[data-dockkit-float]` | 否（自身 fixed） | 否 | 无 | `overflow:hidden`（容器内 body 裁到圆角） | 否 | 可作浮动层 blur；在右栏 layer 60 |
| `[data-session-panel]` | 否 | 否 | 无 | `overflow-y:auto` | 否 | 可加 blur；在 sticky aside 内，自身滚动；圆角 16 |
| 设置面板 `[data-shortcut-modal="settings"]` | 否 | 否（mask 有 `backdrop-filter: var(--dsw-mask-blur)`） | 无 | `overflow:hidden`；options 子区 `overflow-y:auto` | 否 | 面板可加 blur + 大面板低模糊；不要给 options 再加 filter；nav 透明；卡片与面板同用 layer-2 会叠加两层面板 alpha |
| Modal dialog `_7dXmda_dialog` | 否（`modalEnter` opacity） | 否 | 无 | `overflow:hidden` | 否 | 可加 blur；目录选择场景同时存在两个 Modal root（两套 mask/dialog） |
| Menu 根 `[data-menu-material]` | 否 | 否（filter 在子 `.material`） | `isolation: isolate` | `visible`；viewport 内部滚动 | 否 | **filter 必须在 `.material` 或令牌层**，不要移到根；根是 `position:fixed`（portal）或 absolute（`/`） |
| Menu `.material` | 否 | `backdrop-filter: var(--dsw-menu-backdrop-filter)` | `z-index:-1` | — | — | 圆角 inherit；改令牌即可统一；若用 SVG 透镜滤镜替换，必须保持几何等于菜单外框、圆角 16（compact 12） |
| Tooltip | `transform`（按 side 平移） | 否 | 无 | `auto`（超长可滚） | 否 | 可加 blur；非 portal 时位于消息行内，依赖祖先无 transform/filter 才能 fixed 到视口 |
| Toast | `transform: translateX(-50%)` + 动画 | 否 | 无 | 否 | 否 | 已处于最顶 z1100；可加 blur/半透明但注意双主题深色底与文字对比 |
| HoverCard | 否（compact 用 CSS anchor 定位） | 否 | 无 | `max-height` 由 JS 内联 | 否 | 无稳定属性钩子；仅建议令牌级颜色统一 |

### 4.3 滚动容器与 fixed/backdrop 的具体规则

- 主滚动容器：`[data-conversation-scroll]`（`overflow-y:auto; scrollbar-gutter:stable; margin-right:2px`，`ConversationRoot.module.css:600-618`）。composer seat 与 session aside 都在滚动内容里用 `position: sticky` 固定（`659-696`、`ChatView.module.css:422-443`）。
- `sticky` 不会创建 containing block，但 `composerSeat` 的 `will-change: transform` 会。宿主因此要求 composer 内的 fixed 浮层全部 portal（`ConversationRoot.module.css:675-681`）。实测 `Menu`、`Toast`、`MenuSurface` 都 portal；`/` 命令弹层是 `absolute` 不是 `fixed`，不受影响。
- `ChatView` 默认自身滚动（`.scroll overflow-y:auto`），但一旦在 `[data-conversation-scroll]` 内就改为 `overflow-y: visible`，由宿主滚动（`ChatView.module.css:60-76`）。因此在会话页不要把玻璃引擎写在“滚动容器”上；要写在具体卡片/面板上。
- 侧栏滚动：`[data-sidebar-scrollport]` `overflow: hidden auto`（`SidebarRoot.tsx:391-392` + CSS）。`scrollFade` 是绝对定位渐变，使用 `sidebar-fill` 令牌。
- 设置滚动：`VOzbGW_options` `overflow-y:auto`（`SettingsRoot.module.css:259-265`），面板 `overflow:hidden`（`114-130`）。
- 右栏：`.panel { overflow: clip }`，dock 网格项滑动用 transform；浮窗 `[data-dockkit-float]` 是 `position:fixed`，靠“公共内容根无 transform”逃逸（`SidebarRight.module.css:37-58, 69-86`；`dockkit.module.css:802-824`）。
- 输入框：`[data-input-scroll]` 是卡片内唯一滚动体（`max-height: var(--dsh-composer-text-max-height)` = 336px，`InputBar.module.css:145-152`）。

### 4.4 圆角与裁剪

- 宿主全局启用 `corner-shape: superellipse(1.5)`（Chromium 支持时，`corner-shape.css:16-26`），圆角不是普通圆弧；玻璃的 SVG SDF/透镜几何如果按普通圆角做，会在 28px 面板/16px 菜单上出现边缘折射错位或高光露白。模板中已有「16px 圆角是透镜几何输入」的教训，rc.4 需同时支持 `radius-lg=16`、`radius-md=12`（compact 菜单）、`radius-panel=28`（对话框/输入卡/弹层）。
- 圆角裁剪组合：Dialog/Settings 面板 `overflow:hidden + radius 28`；Menu 根 `overflow:visible`、`.material` `radius:inherit`；Session 面板 `overflow-y:auto + radius 16`；Composer 卡片 `overflow:visible + radius 28`。给卡片加 `overflow:hidden` 会裁掉 composer `/` 弹层，给菜单根加 overflow hidden 会改变 scroll viewport 行为，均禁止。
- 边框/描边：宿主高层表面用 `0 0 0 0.5px var(--dsw-elevation-stroke-color)` 画在 `box-shadow` 里，组件 `border:0`（`gradient-shadow-text.css:17-40`）；玻璃若再加 1px 实线边框会与发丝描边叠加变粗。菜单/弹层/对话框暗色自动把 stroke 色切到 `border-l3`（`gradient-shadow-text.css:23-25`）。

### 4.5 样式注入、hash 与特异性

- 实测 `<head>` 共 **238** 个 `<style>`（含 1 个 boot 主题样式 + 各模块样式），**0 个**含 `@scope`。`DocumentStyles` 支持在模块声明 `isolation.style` 时用 `@scope ([data-plugin="<owner>"]) to ([data-plugin]:not(...))` 包裹（`ui-renderer/src/client/styles/style-scope.ts:29-65`），但 rc.4 宿主 UI 包未启用，因此实际宿主 CSS 是**全局 + 哈希类名**（如 `.pI_x6G_frame`、`.VOzbGW_panel`），并带 `data-plugin`/`data-path` 属性便于识别（`document-styles.ts:138-170`）。
- 字面证据：`<style data-plugin="@deepseek-ai/dsh-client-ui-primitives" data-path="src/client/UserMessageBubble.module.css">` 内容以 `.ve6bba_bubble{...}` 开头（无 scope）。
- 结论：插件覆盖样式**不要依赖哈希类名**；优先用 `[data-slot]`/`[data-plugin]`/`data-*`/`role` 结构选择器。若必须覆盖宿主某条规则，优先级要高于哈希类选择器（或 `!important`），但更推荐改令牌。
- 令牌优先级：默认令牌在 `body` / `body[data-ds-dark-theme]` 的样式表规则上（`design-platform.css:176,331`）；`ThemePresenter.apply()` 会把 `active.tokens`（含所有 `overrideTokens` 图层合成结果）写成 `body.style` 的**内联自定义属性**（`theme-presenter.ts:74-104`）。因此通过 `ctx.theme.overrideTokens` 写入的令牌自动覆盖 `html[data-platform='darwin'] body` 这类更高特异性的样式表规则（内联优先）。
- macOS 特例：`html[data-platform='darwin'] body { --dsw-specific-menu: rgba(248,249,250,.94) }`、暗色 `.94`（`design-platform.css:485-491`）是为了在原生 vibrancy 上保持可读；`overrideTokens` 内联会绕过它，插件必须自行保证暗/亮对比度。

---

## 5. 主题与令牌

### 5.1 来源与切换机制

- 8 张主题表由 `ui-theme/src/client/styles.ts:2-12` 依次导入：`base.css`、`corner-shape.css`、`design-platform.css`、`focus.css`、`onboarding.css`、`scrollbar.css`、`gradient-shadow-text.css`、`shiki.css`。
- `design-platform.css` 在 `body`（浅色）与 `body[data-ds-dark-theme]`（深色）上定义全部 alias/specific 令牌（`:4-90`、`:176-329`、`:331-483`）；静态色板定义在 `:4-160`。
- 切换链路：`ThemeRuntime`（`ui-theme/src/client/index.ts`）维护 preference（light/dark/system）、字体字号、覆盖图层；`ThemePresenter.apply()` 写入：
  - `html.style.colorScheme = 'light' | 'dark'`、
  - `html[data-ds-theme-source="light"|"dark"|"system"]`、
  - `body[data-ds-dark-theme]`（按 `active.colorScheme`，不按主题 id）、
  - `body.style` 上的字体变量与 `active.tokens`（`ui-layout/src/client/theme-presenter.ts:74-104`）。
- 首帧前：Host 在 index 响应里注入 boot 脚本，实测 `<style>` 内容为 `:root{color-scheme:dark}body{background-color:#151517;--dsh-boot-bg:#151517}`（由 `ui-theme/src/client/boot-theme.ts` 生成；README 说明）。
- 插件的正确接入点就是 `ctx.theme.overrideTokens(source, { light, dark })`（`ui-theme/src/client/index.ts:390-418`）：每个令牌必须给 `{light,dark}` 对，否则抛教学错误；图层按注册顺序叠加；disposer 恢复。插件现有 `appearance/painter.ts:144-169` 已在用此 API，应继续沿用而不是手写 `body` 样式。

### 5.2 令牌分类、语义与实测值（rc.4）

实测浅/深值（来自 `rc4-live-dom-evidence.json → theme.tokens` 与源码）：

**背景 / 表面（alias + specific）**

| 令牌 | 浅色 | 深色 | 语义 / 主要消费者 |
|---|---|---|---|
| `--dsw-alias-bg-base` | `#fff` | `#151517` | 应用底色；`body` 背景（`design-platform.css:328`）、frame、会话根、Dockkit tabHost、`darwin .centerCol` |
| `--dsw-alias-bg-layer-1` | `#fff` | `#232324` | 一级抬升面：会话面板、action card、turn navigator 浮条、文件侧栏卡 |
| `--dsw-alias-bg-layer-2` | `#fff` | `#2c2c2e` | 二级嵌套面：Dialog、设置面板、设置卡（经 `settings-card-fill`）、Dockkit 浮窗 |
| `--dsw-alias-bg-layer-3` | `#fff` | `#353638` | 三级嵌套块：插件管理页卡片/区块、Agent 预设区、表单分段控件等（`PluginManagerPage.module.css:846,1031,1143,1390,1463`、`AgentPresetSection.module.css`、`primitives/ConfigField.module.css`、`SegmentedTabs.module.css`） |
| `--dsw-alias-bg-overlay` | `#e9ecf2` | `#61666b` | 预留 overlay 色；rc.4 源码中未检索到 `var(--dsw-alias-bg-overlay)` 消费者（插件若覆写不会影响现有宿主） |
| `--dsw-specific-sidebar-fill` | `#f9fafb` | `#1b1b1c` | 侧栏列 + 侧栏根 + scrollFade + 拖拽预览（双层叠加） |
| `--dsw-specific-input-major` | `#fff` | `#2c2c2e` | 输入卡片、附件文件卡 |
| `--dsw-specific-bubble` | `#edf3fe` | `#2c2c2e` | 用户消息气泡 |
| `--dsw-specific-bubble-highlight` | `#d3e2ff` | `#43454a` | 气泡/文本高亮 |
| `--dsw-alias-card-fill` | `#fafafa` | `#212123` | 计划/日程/交付物/Forge 等卡片 |
| `--dsw-alias-settings-card-fill` | `= bg-layer-2` | `= bg-layer-2` | 设置卡片（`base.css:32`） |
| `--dsw-alias-settings-card-stroke` | `= border-l4` | `= border-l4` | 设置卡片描边（`base.css:33`） |
| `--dsw-alias-bg-mask-1` | `rgba(0,0,0,.24)` | `rgba(0,0,0,.5)` | Modal/Settings/抽屉遮罩 |
| `--dsw-specific-menu` / `--dsw-menu-surface-fill` | `rgba(252,253,254,.7)` | `rgba(48,49,54,.64)` | 菜单/弹层材质；`specific-menu` 别名默认指向 `menu-surface-fill`（`design-platform.css:319-321,473-475`） |
| `--dsw-specific-sidebar-tint` 等 darwin 专用 | 见 `:497-520` | 见 `:509-520` | macOS vibrancy 侧栏 |

**浮层深色底（双主题保持深色）**

| 令牌 | 浅色 | 深色 | 消费者 |
|---|---|---|---|
| `--dsw-alias-toast-bg` | `#353638` | `#43454a` | Toast |
| `--dsw-alias-tooltip-bg` | `#2c2c2e` | `#43454a` | Tooltip |
| `--dsw-alias-hovercard-bg` | `#2c2c2e` | `#2c2c2e` | HoverCard 默认（`surface="theme"` 例外用 layer-1） |
| `--dsw-alias-hovercard-label-*` | 亮色 | 亮色 | HoverCard 文字 |

**Elevation / 阴影 / 模糊 / 圆角 / 动效**

| 令牌 | 值 / 说明 |
|---|---|
| `--dsw-elevation-stroke-color` | 默认 `border-l4`；`body[data-ds-dark-theme] [data-menu-material]` 切到 `border-l3`（`gradient-shadow-text.css:17,23-25`）；组件可在表面重绑（菜单重绑 l1、输入卡 l2、字体卡等） |
| `--dsw-elevation-stroke` | `0 0 0 0.5px var(--dsw-elevation-stroke-color)`（逐元素重声明，`gradient-shadow-text.css:33`） |
| `--dsw-elevation-panel` | stroke + `0 3px 8px rgba(0,0,0,.03)` + `0 0 16px rgba(0,0,0,.02)`（`:34-35`） |
| `--dsw-elevation-prominent` | stroke + `0 3px 8px .04` + `0 0 20px .05`（`:36-37`）；菜单、Dialog、设置面板、popover、Dockkit 浮窗 |
| `--dsw-elevation-soft` | stroke + `0 4px 16px .03` + `0 0 24px .03`（`:38-39`）；输入卡 |
| `--dsw-shadow-lv1/2/3` | `lv3 = 0 0 1px .2, 0 0 4px .02, 0 12px 32px .08`；Toast/HoverCard 用 lv3（`gradient-shadow-text.css:5-10`） |
| `--dsw-mask-blur` | 默认 `none`（`:19`）；Modal/Settings/抽屉 mask 的 `backdrop-filter` 都读它 |
| `--dsw-menu-backdrop-filter` | `blur(40px) saturate(150%)`（`:20`） |
| 圆角 | `xs 4 / sm 8 / md 12 / lg 16 / xl 20 / panel 28`（`base.css:18-23`） |
| 动效 | `--ds-ease-in-out: cubic-bezier(.4,0,.2,1)`、`--ds-transition-duration: .2s`、`-fast: .1s`、`-slow: .3s`（`base.css:14-17`） |

**`--ds-*` 的边界**：rc.4 中 `--ds-*` 只有 `--ds-font-family-code`、`--ds-ease-in-out`、`--ds-transition-duration{,-fast,-slow}`（`base.css:13-17,31`）；**没有任何 `--ds-*` 颜色/材质令牌**。不要期待 `--ds-*` 体系；材质全部走 `--dsw-*`。`--dsh-*` 是运行期状态量（`--dsh-hairline-width`、`--dsh-scrollbar-*`、`--dsh-composer-height`、`--dsh-conversation-*`、`--dsh-menu-*`、`--dsh-sidebar-right-panel-width`、`--dsh-windows-*`），不应当作材质令牌覆盖。

### 5.3 版本差异（实测/包内对比）

| 项 | 0.2.1-rc.5 | 0.3.0-rc.3 / rc.4 |
|---|---|---|
| 菜单填充 `--dsw-menu-surface-fill` 浅 / 深 | `#f8f9fa94`（≈58%） / `#43454a73`（≈45%） | `rgba(252,253,254,0.7)` / `rgba(48,49,54,0.64)` |
| `--dsw-specific-menu` | 直接等于 `menu-surface-fill`；darwin 覆盖 `.94` | 同左（darwin 浅 `.94` / 深 `.94`） |
| `--dsw-menu-backdrop-filter` | `blur(40px) saturate(150%)` | 同左 |
| `--dsw-mask-blur` | `none` | 同左 |
| elevation 三档 / 圆角 / `--ds-*` | 已存在且一致 | 同左 |
| 关键 UI 源码 | — | rc.3 与 rc.4 的 13 个 UI 包 `src/` 逐文件 diff 为空（含 theme/layout/primitives/conversation/chat/sidebar/settings-general/workspace/settings-account/commands/input-trigger/settings-models/agent-preset） |
| 独立 `ui-session-panel` 包 | 无独立 npm 包（0.2.1-rc.5 未发布同名包） | rc.3/rc.4 均有独立 `@deepseek-ai/dsh-client-ui-session-panel` |

> 对插件的含义：同一份玻璃参数在 rc.5 与 rc.4 上视觉密度不同（rc.5 菜单本身更透，再降 alpha 更容易糊/失去可读性）；多版本回归要分别采样。rc.3 可复用 rc.4 结论。

### 5.4 插件应复用 / 不可覆盖清单

**应复用（推荐全部经 `theme.overrideTokens`）**
- 背景 fill：`--dsw-alias-bg-base`、`--dsw-alias-bg-layer-1/-2/-3`、`--dsw-specific-sidebar-fill`、`--dsw-specific-input-major`、`--dsw-alias-card-fill`、`--dsw-alias-settings-card-fill`、`--dsw-specific-bubble`。
- 菜单/浮层材质：`--dsw-menu-surface-fill`（与 `--dsw-specific-menu` 二选一或同步）、`--dsw-menu-backdrop-filter`、`--dsw-mask-blur`。
- 浮层深色底（谨慎）：`--dsw-alias-toast-bg`、`--dsw-alias-tooltip-bg`、`--dsw-alias-hovercard-bg`（改它们等于改宿主可读性契约，必须保证对比度）。
- 圆角/ elevation/动效：只读取，不重定义；组件级需要描边色时只在自己表面重绑 `--dsw-elevation-stroke-color`。

**不可覆盖 / 不应覆盖**
- `--dsw-alias-label-*`、`--dsw-alias-state-*`、`--dsw-alias-border-l1..l4`（语义文字/状态/边框，改色会破坏状态语义与对比度；边框用 elevation 的 stroke 间接表达）。
- `--dsw-alias-brand-*`、`--dsw-alias-button-*`、`--dsw-alias-link`、`--dsw-alias-code-*` / `markdown-*`。
- `--dsw-radius-*`、`--ds-ease-in-out`、`--ds-transition-duration*`（全局改会改变所有宿主组件几何与节奏）。
- `--dsh-hairline-width`、`--dsh-scrollbar-*`、`--dsh-content-font-size`、`--dsh-composer-height`、`--dsh-conversation-*`、`--dsh-sidebar-right-panel-width`（运行期状态）。
- `body` 的直接 `background` / `color`（宿主用令牌驱动；直接写会与主题切换/启动样式打架）；不要写 `body[data-ds-dark-theme]`（属于 ThemePresenter）；不要改 `html[data-platform]` / `data-windows-titlebar`。
- `--dsw-alias-bg-overlay`：可改但当前无消费者，别指望它生效。
- 不要修改 `.material` 的 `position/z-index/pointer-events` 或 Menu 根 `isolation`，否则菜单材质与嵌套菜单/动画行为会坏。

---

## 6. 弹窗与 portal

### 6.1 挂载矩阵（实测 + 源码）

| 表面 | 挂载点 | 包装/位置 | 层级 | 源码证据 |
|---|---|---|---|---|
| 设置对话框 | `renderer 挂载文档` 的 `body`，经 `useDocumentPortal()` | `div[data-document-portal][data-plugin="@deepseek-ai/dsh-client-ui-settings-general"][style="display:contents"]` → `.VOzbGW_overlay[role=presentation]` | fixed z1000 | `SettingsRoot.tsx:128-130,267-276`；`document-portal.tsx:30-56`；`renderer.ts:75-81` |
| Modal（确认/输入/目录选择/新建文件夹/RiskConfirmation） | 直接 `document.body` | `div[role="presentation"]` → mask + `div[role="dialog"]`；嵌套对话框再建第二个 root | fixed z1000 | `Modal.tsx:59-87`；实测目录选择+新建文件夹同时 2 个 root |
| 菜单 / 子菜单 | 直接 `document.body`（`Menu` portal）/ 无 portal 旧式 inline | `div[data-menu-material="translucent"]`（+ `[data-menu-backing]` portal） | fixed z1100 / 子菜单 z1101 / 非 portal z100 | `MenuSurface.tsx:25-51`；`Menu.tsx:683`；`Menu.module.css:44-59` |
| `/` 命令弹层 | **不 portal**，在 composer 卡片内 | `[data-composer-overlay] [data-menu-material]`，absolute bottom 100% | z100（在 composerSeat z9 的局部上下文） | `commands/src/client/index.ts:62-72`；`PopupSelectView.tsx:160-199`；`PopupSelectView.module.css:3-31` |
| `@` 输入触发器 | `MenuSurface`（Menu portal 行为） | `[data-menu-material]` | fixed z1100 | `ui-input-trigger/src/client/MenuView.tsx:86-220` |
| 统计/上下文 popover | 直接 `document.body` | `body > div[role="dialog"]` | fixed z1100 | `StatsPills.tsx:223-228`；`ContextMeter.tsx:128`；`stat-dialog.module.css:3-19` |
| Tooltip | 默认就地；`portal` 时 `document.body` | `span[role=tooltip][data-side][data-portal?]` | fixed z100 / `[data-portal]` z1100 | `Tooltip.tsx:223-230,279`；`Tooltip.module.css:6,28` |
| Toast | 直接 `document.body` | `div[role="alert"]` | fixed z1100 | `Toast.tsx:75-99`；`Toast.module.css:12` |
| HoverCard | 直接 `document.body` | `body > span.portal(display:contents) > div` | fixed z100 | `HoverCard.tsx:387-396`；`HoverCard.module.css:10,169-171` |
| 右侧边栏 | 主文档 `rightbarCol` 内，非 portal | `[data-rightbar-col] [data-sidebar-right-panel]` | 网格层 10 / 浮窗 60 | `SidebarRight.module.css:37-58`；`dockkit.module.css:149,161` |

### 6.2 设置是否独立 document / iframe（含 Desktop）

- **Web / rc.4 代码事实**：`UiRenderer.mount(container)` 取 `const page = container.ownerDocument`，用 `createDocumentPortal(page)` 生成 portal 组件，并把 `useDocumentPortal` 通过 `provideRoot` 提供给所有 slot 组件（`renderer.ts:75-81`）。`createDocumentPortal(doc)` 创建一个 `div[data-document-portal]`（`display:contents`）并 `doc.body.append(layer)`，再用 `createPortal(children, layer)` 挂到该文档的 body（`document-portal.tsx:30-56`）。`SettingsRoot` 用的是 `useDocumentPortal()`，所以它总是在**当前渲染器挂载文档**的 body 里，与 `#root` 同文档；Web 下没有 iframe。
- `Modal` 用的是 `react-dom` 的 `createPortal(..., document.body)`（`Modal.tsx:59`），在 Web 下同样是当前文档 body；若未来渲染器跑在另一个文档，`Modal` 仍取 `document` 全局（需注意跨文档时它不是按 mount doc 解析的，这是宿主现状，插件无法改）。
- **跨文档样式**：`DocumentStyles` 把每个模块的样式写进 `page.head`（`renderer.ts:76`、`document-styles.ts`）；`ui-theme` 的令牌表由 ui-theme 模块样式安装在同一文档。若同一应用在另一个 document 渲染设置（例如 Desktop 若为设置开独立窗口/文档），那边需要**重新安装整套 `--dsw-*` 令牌与插件材质样式/主题类**；CSS 自定义属性不会跨 document/iframe 继承。
- **iframe 现状**：rc.4 Web 客户端使用 iframe 的只有文档预览：`iframe[data-html-preview]`（`sandbox="allow-scripts"` 或空 sandbox，`ui-sidebar-documentpreview/src/client/html/HtmlBody.tsx:68,102`）和浏览器预览 `iframe[data-sidebar-browser-frame]`（`client/shortcuts/src/client/native.ts:41`）。它们是不透明/跨源的独立文档，宿主也不会把应用令牌注入进去。
- **Desktop 待确认**：npm 的 `@deepseek-ai/dsh` 只含 Web 客户端与 CLI，不含 Electron 主进程（安装目录里没有 `BrowserWindow`/`WebContentsView` 代码，npm 也没有 `@deepseek-ai/dsh-desktop` 包）。`html[data-platform="darwin"]` / `data-windows-titlebar` 是 Electron preload 写入的标记（`ui-primitives/src/client/darwin-desktop.ts:1-10`、`AppFrame.tsx:192-193`）。Desktop 是否把设置放到独立 `BrowserWindow`/`WebContentsView`，**无法从 npm 包证实，列为待确认**；但插件侧的正确做法已经确定：theme/材质要镜像到 `ownerDocument`（仓库现有 `ui/overlays.tsx` 的 `applyDocumentTheme`、`glass/glass-coordination.ts` 即为此设计），且滤镜/样式元素都要写到对应文档。设置若在独立文档，需动态发现该文档或让宿主设置页自行同步。

---

## 7. 官方玻璃 / 半透明实现与复用判定

| 官方实现 | DOM / CSS 做法 | 可复用点 | 不要做 |
|---|---|---|---|
| `MenuSurface`（菜单/弹层共享材质） | 根 `data-menu-material="translucent"`、背景透明、`isolation:isolate`；首子 `.material` `position:absolute; inset:0; z-index:-1; border-radius:inherit; background:var(--dsw-menu-surface-fill); backdrop-filter:var(--dsw-menu-backdrop-filter)`；`box-shadow: elevation-prominent`；进场只对子内容做 opacity 动画；darwin 额外 portal opaque backing | 直接覆盖 `--dsw-menu-surface-fill` 与 `--dsw-menu-backdrop-filter`，全部菜单（含 `/`、模型/预设/工作区/右键）自动统一；`data-menu-material` 是稳定属性 | 不要给根加 `background`/`backdrop-filter`；不要在 `.material` 上再叠第二层滤镜；不要给根加 `opacity` 动画 |
| `.panel` 弹层（stat-dialog / ContextMeter / TurnUsagePanel） | `position:fixed; z-index:1100; background:var(--dsw-specific-menu); backdrop-filter:var(--dsw-menu-backdrop-filter); radius:16; elevation-prominent` | 覆盖 `--dsw-specific-menu` 与 `--dsw-menu-backdrop-filter` 即可统一；与菜单同材质 | 不要把它们当普通卡片再 mirror 一遍 blur；色扫描引擎需识别“已带宿主 backdrop-filter” |
| Composer 停靠卡（QueueDock / TodoPanel / GoalBar） | `--dsw-specific-menu` + `backdrop-filter: var(--dsw-menu-backdrop-filter)`；QueueDock/GoalBar 用 `::before z-index:-1` 承接材质，根 `isolation:isolate` | 同上，令牌统一 | 不能给它们再套第二层 filter；它们与输入卡是相邻堆叠，避免透镜重叠 |
| macOS vibrancy 侧栏 | `html[data-platform='darwin'] .frame { background: transparent }`；`.sidebarCol` 用 `--dsw-specific-sidebar-tint` + 上下 wash 渐变；菜单在 darwin 强制 `.94` 不透明；`prefers-reduced-transparency` 回退 90% fill | 保留这些令牌/规则；插件在 darwin 上不要把菜单令牌降得太透 | DOM 无法复刻原生 vibrancy；不要给 macOS 侧栏再叠 backdrop-filter（会和原生 vibrancy 双重模糊） |
| 模态遮罩 | `Modal.module.css:21` `backdrop-filter: var(--dsw-mask-blur)`（默认 `none`）；`::after` 画 `bg-mask-1`；Settings mask 直接用 `background: bg-mask-1` + 同样 filter | 全局改 `--dsw-mask-blur` 可统一给 Modal/Settings 遮罩加模糊（插件现在就是这么做的） | 3 处调用方显式 `backdropBlur={false}` 会内联 `backdrop-filter:none`（`CurrentVersionRow.tsx:72`、`DeviceSection.tsx:180`、`OnboardingConfirmation.tsx:23`），要统一需 `!important` 或接受例外；不要对目录选择双击/双 root 场景重复加重模糊 |
| Menu darwin backing | `html[data-platform='darwin'] .backing { display:block; position:fixed; z-index:-1; background: var(--dsw-alias-bg-base) }` + CSS anchor 对齐 | 保留；不要覆盖 `--dsh-menu-anchor` | 非 darwin 它是 `display:none` |

**复用判定**：宿主已具备「容器透明 + 内部/伪元素材质层」的正确结构，**全局玻璃应优先做成令牌覆盖 + 少量补充规则**，而不是把每个宿主表面重新包一层背景和滤镜。只有当前没有材质的表面（设置面板、Modal 对话框、会话面板、输入卡、tooltip/toast/hovercard、right dock 浮窗等）才需要补充 `backdrop-filter` 规则。

---

## 8. 全局材质覆盖表

### 8.1 角色与预算定义

| 角色 | 含义 | 默认策略 |
|---|---|---|
| **底材** | 大壳层/页面/面板底色，承载内容 | 只覆盖 fill 令牌；**不加 `backdrop-filter`**、不加透镜；透明度按叠加路径校准 |
| **浮动层** | 菜单、弹层、对话框、toast、tooltip、浮窗 | 可加 blur；透镜仅在满足「floating + 非嵌套 + 不重叠 + 面积 ≤ 1.2M px² + 同时 ≤2」时启用；大面板（>400k px²）透镜额外 blur ≤2px，或只做 frost |
| **宿主已具材质** | 宿主自己用 `--dsw-menu-backdrop-filter`/`.material` 实现的表面 | **仅令牌统一**，不重复叠加滤镜、不把它当新玻璃面二次贴标签 |
| **无材质** | 文本/代码/行/输入内容/终端/预览/原生 chrome | 不覆盖、不加 blur；保持可读性与性能 |

### 8.2 A. 底材（令牌/底色，无滤镜、无透镜）

| ID | 表面 | 稳定选择器（rc.4 实测） | 挂载/层级 | 角色 | 模糊/透镜预算 | 需覆盖的宿主样式/令牌 | 风险点 | 证据 |
|---|---|---|---|---|---|---|---|---|
| A1 | 页面画布 | `body`（含 `#root` 下方 `#vx-bg` 层） | body | 底材 | 0 / 0 | `--dsw-alias-bg-base`（`design-platform.css:328` body 背景）；用 `overrideTokens` | body 背景为 alpha 后与插件 `z-index:-1` 背景层的叠放次序需保持（宿主 html 透明、body 承载底色） | `design-platform.css:176-177,331-332,328`；实测 `body` 背景 |
| A2 | 主框架 | `[data-slot="root"] > div` | `#root` 下 | 底材 | 0 / 0 | `--dsw-alias-bg-base`（`AppFrame.module.css:1-9`）；保留 `overflow:hidden`；darwin 透明规则 `:90-94` | 加 `backdrop-filter`/`transform` 会让内部 fixed 浮层错位；`overflow:hidden` 裁掉越界阴影 | 实测 `.pI_x6G_frame {position:relative;overflow:hidden;bg=base}` |
| A3 | 左侧栏列 | `[data-slot="root"] > div > div:has(> [data-slot="sidebar"])` | 网格列 1 | 底材 | 0 / 0 | `--dsw-specific-sidebar-fill`（`AppFrame.module.css:59-66`） | 与 A4 叠加两层同令牌；drawer 态 `translateX` 成包含块（`:320-339`）；Windows 折叠按钮 fixed（`SidebarRoot.module.css:44-53`） | 实测 bg `rgb(249,250,251)` / 深 `rgb(27,27,28)` |
| A4 | 侧栏根 | `[data-slot="sidebar"] > div` | sidebarCol 内 | 底材 | 0 / 0 | 同上（`SidebarRoot.module.css:9-24`）；darwin 透明 `:31`；scrollFade 渐变读同一令牌 | 双层 alpha 相乘；`quietBars` 滚动条变量；不要加 filter | 实测 `hHd-Xa_root` bg 同列 |
| A5 | 侧栏滚动区 | `[data-sidebar-scrollport]` | sidebar 根内 | 无材质/滚动 | 0 / 0 | 不覆盖（滚动条令牌已由宿主管理） | 不是玻璃面；`overflow:hidden auto`；`scrollFade` 跟随 A3/A4 | 实测 `4,114,274,740`；`SidebarRoot.tsx:391-392` |
| A6 | 中栏列 | `[data-slot="root"] > div > div:has(> div > [data-slot="main"])`（或 `:has([data-slot="main"])`） | 网格列 2 | 底材/透明 | 0 / 0 | 通常透明；Windows/darwin 下 `bg-base`（`AppFrame.module.css:34-38,177-181`） | 加 filter 会困住内部 fixed（消息 tooltip、菜单） | 实测 `centerCol` 透明 + `overflow:hidden` |
| A7 | 会话根 | `[data-slot="main.conversation"] > [data-phase]` | mainPanel → center | 底材 | 0 / 0 | `--dsw-alias-bg-base`（`ConversationRoot.module.css:1-11`）；hero 态 `isolation:isolate`（`:13-15`）；active `overflow:hidden`（`:444-446`） | 不要把 `isolation`/filter 加到 active 根；hero isolation 影响层叠但菜单已 portal | 实测 bg=base；`data-phase=active` |
| A8 | 会话头/标签 | `[data-slot="main.conversation"] header[data-window-drag]`、`[data-conversation-tabs]` | 会话根顶部 | 无材质 | 0 / 0 | 不覆盖；透明 + 底边框 `border-l3` | `-webkit-app-region:drag`；覆盖层必须 portal 到 body；titleCluster mask 会局部隔离 | `ConversationRoot.module.css:23-30,53-62`；实测 header 透明 h76 |
| A9 | 会话滚动体 | `[data-conversation-scroll]` | 会话 body 内 | 无材质/滚动 | 0 / 0 | 不覆盖；`overflow-y:auto; scrollbar-gutter:stable` | 不要给滚动容器加 filter/背景；sticky composer/aside 依赖它；内联 `--dsh-composer-height` 等不要动 | `ConversationRoot.module.css:600-618`；实测 1158×824 |
| A10 | 输入区停靠带 | `[data-composer-seat]` | scroll 内容底部 | 底材过渡带 | 0 / 0 | 不改宿主 `background: linear-gradient(transparent → bg-base 36px)`；`--dsw-alias-bg-base` 自动带入；`will-change:transform` 保留 | 自身不要加 backdrop-filter；fixed 浮层必须 portal（宿主注释）；gradient 的实心段会随 base alpha 变透 | `ConversationRoot.module.css:659-696`；实测 `pos=sticky;z=9;will-change=transform` |
| A11 | 输入卡片 | `[data-composer-card]` | composerSeat 内 | 底材/输入面（可轻 blur） | 8–12px / 无透镜 | `--dsw-specific-input-major`（`InputBar.module.css:54-83`）；可加 `backdrop-filter: blur(...) saturate(...)`；保留 `elevation-soft` 与 28px 圆角 | **不能设 `overflow:hidden`**（裁 `/` 弹层）；加 filter 会成 stacking context，限制 `/` 弹层 z100 在卡片内；内联无；不要给 A10 加 filter | 实测 bg `#fff`/`#2c2c2e`、radius 28、shadow soft、`overflow:visible` |
| A12 | 右栏 Dockkit 面板 | `[data-rightbar-col] [data-sidebar-right-panel]`、`[data-dockkit-surface]`、`[data-dockkit-pane]` | 网格列 3，内层 absolute | 底材 | 0 / 0 | `--dsw-alias-bg-base`（`dockkit.module.css:164-172` `.tabHost`）；`overflow:clip` 保留 | **禁止**在 `[data-dockkit-host="dock"]`/`.tabHost` 加 filter（transform + fixed 浮窗逃逸契约）；终端/文件预览占位不要模糊 | `SidebarRight.module.css:37-58,69-86`；`dockkit.module.css:127-177`；实测 648px |
| A13 | 设置卡片 | `[data-shortcut-modal="settings"]` 内 `section > div`（无稳定 data 钩子，class hash `_WvWnq_card`） | 设置面板 options 内 | 底材/卡片 | 0 / 0（或仅令牌） | `--dsw-alias-settings-card-fill`、`--dsw-alias-settings-card-stroke`（`base.css:32-33`） | 与面板同用 layer-2，叠加两层 alpha；无稳定选择器，别写哈希类；避免 glass-on-glass | `GeneralSection.module.css:29-31`；实测层叠 |
| A14 | 用户气泡 | `[data-message-bubble]` | 转录 flowItem | 无材质（内容锚点） | 0 / 0 | 可只改 `--dsw-specific-bubble`；不建议加 backdrop-filter | 文字对比；在滚动内容中逐条 blur 成本高；与 base 多层叠加 | `UserContent.tsx:47`；`UserMessageBubble.module.css:1-9`；实测 bg `#edf3fe`/`#2c2c2e` |
| A15 | 右侧会话面板 | `aside[data-session-panel]` | `.asideSlot`(sticky z9) 内 absolute | 浮动卡片/面板 | 8–16px / 透镜可选（小面积、不与其他透镜重叠） | `--dsw-alias-bg-layer-1`、保留 `elevation-panel`（overlay 态 prominent）与 radius 16、`overflow-y:auto` | 在滚动容器内 sticky+absolute；自身滚动；面板内 `[data-session-panel-project]` 行透明；若用透镜需按实际尺寸重建 SDF | `SessionPanel.tsx:287-298`；`SessionPanel.module.css:62-94,122-125`；实测 300×74、bg layer1 |
| A16 | 动作卡/工具卡 | `[data-slot="main"] .???` 无稳定属性（`ui-action-cards/Card.module.css .card` 哈希类） | 转录内 | 底材/卡片 | 0 / 0（若直接在底色上可轻 blur 8px） | `--dsw-alias-bg-layer-1`、border l2、radius 16 | 无稳定选择器；卡片可能在玻璃面板内（应抑制嵌套玻璃）；用令牌统一 | `ui-action-cards/src/client/Card.module.css:1` |
| A17 | 插件页/配置卡 | `ul > li`（哈希类 `X_2TxG_cardLink`） | 主面板页 | 无材质 | 0 / 0 | 不覆盖（透明+边框，hover 用交互色） | 无稳定选择器；不要为卡片单独造材质 | 实测 `radius 20px; bg transparent; hover fill`；`PluginManagerPage.module.css` |
| A18 | 菜单/弹层参与叠加的页面底层 | 见 A1-A9 | — | — | — | — | 菜单材质只盖一层（根透明），弹层盖一层；不要把菜单所在祖先也变成玻璃 | 实测 menu 根 bg 透明 |

### 8.3 B. 浮动层（可 blur / 受预算约束的透镜）

| ID | 表面 | 稳定选择器（rc.4 实测） | 挂载/层级 | 角色 | 模糊 / 透镜预算 | 需覆盖的宿主样式/令牌 | 风险点 | 证据 |
|---|---|---|---|---|---|---|---|---|
| B1 | 设置对话框（大面板） | `[data-shortcut-modal="settings"]`（父 `[data-document-portal] [role="presentation"]`） | 主文档 body，fixed z1000 | 浮动层/大面板 | frost 12–16px；liquid 大面板额外 blur ≤2px；透镜默认关闭（可仅透镜 1 个、非重叠） | `--dsw-alias-bg-layer-2`（alpha 化）；给面板加 `backdrop-filter`；mask 统一走 `--dsw-mask-blur`；不要动 `overflow:hidden`/radius28 | 与 A13 卡片叠两层；`options` 滚动区不要加 filter；≤767px 全屏时面板 `radius:0; bg layer2`（`SettingsRoot.module.css:272-279`）——全屏 blur 成本高应降级；菜单在 body portal；`--dsw-mask-blur` 同时影响 Modal/Settings | `SettingsRoot.module.css:81-133,259-279`；实测 824×800 bg `#fff`/`#2c2c2e`、mask `rgba(0,0,0,.24)`/`.5`、`bf=none` |
| B2 | Modal 对话框（确认/重命名/删除/目录选择/新建文件夹） | `body > div[role="presentation"] > div[role="dialog"]` | 主文档 body，fixed z1000 | 浮动层 | frost 16–24px；liquid 透镜允许 1 个（小面积） | `--dsw-alias-bg-layer-2`；加 `backdrop-filter`；保留 `radius:28`、`overflow:hidden`、`elevation-prominent`、`modalEnter` | 目录选择场景同时存在 **2 个** `body > [role=presentation]`（外层选择器 + 内层新建文件夹）→ 两个 dialog 都加 blur 成本高且两层遮罩叠加；动画 opacity 进场期间影响采样；`backdropBlur=false` 的 3 个调用方内联 `none`；内联无其它 token | `Modal.tsx:59-87`；`Modal.module.css:1-48`；实测 `_7dXmda_dialog` bg layer2/radius28/shadow prominent；实测 2 个 `_7dXmda_mask` |
| B3 | Modal 遮罩 | `body > div[role="presentation"] > [aria-hidden="true"]` | 主文档 body，absolute 铺满 | 无材质/遮罩 | 由 `--dsw-mask-blur` 控制；不建议叠加第二层 blur | 可全局调 `--dsw-mask-blur`（插件现策略：frost 16px / liquid 8px）；不要给 mask 加 background（`::after` 已画 `bg-mask-1`）；目录选择双 mask 只保留顶层效果 | `Modal.module.css:17-31`；`Modal.tsx:61` |
| B4 | MenuSurface 菜单（账号/右键/工作区/预设/模型/输入触发器） | `[data-menu-material="translucent"]`；材质子节点 `[data-menu-material="translucent"] > :first-child` | portal body（fixed z1100；子菜单 1101）；旧式非 portal z100 | 浮动层/可透镜 | 优先复用于 B 系列令牌：建议 frost 18–28px（可保留宿主 40px 或统一到 24px）+ 高饱和；liquid 8–12px + 透镜（同时最多 1 个菜单相关透镜，子菜单展开时不透镜） | 覆盖 `--dsw-menu-surface-fill`、`--dsw-menu-backdrop-filter`；**不要**给根加 background/filter；`--dsw-alias-menu-group-header-fill` 可保留（94% 不透明吸顶组头）；暗色 stroke 由宿主重绑 | 根 `isolation:isolate`；`.material` z-index:-1；phase 动画只作用子内容，根不能透明度动画；compact 圆角 12；菜单可 `overflow` 滚 viewport；若透镜要替换 `.material` 的滤镜必须保持半径/尺寸；实测 `bg rgba(48,49,54,.64)`、`bf blur(40px) saturate(1.5)` | `MenuSurface.tsx:43-51`；`MenuSurface.module.css:14-28,53-64`；实测账号/会话/工作区菜单 |
| B5 | `/` 命令弹层（composer 内） | `[data-composer-overlay] [data-menu-material]` | **不 portal**，absolute bottom:100% z100（在 composerSeat z9 内） | 浮动层/可透镜（受父级上下文限制） | 同 B4 令牌；面积可达 774×400（≈31 万 px²），透镜可选但要与输入卡不重叠（它压在卡片上方，若两者都透镜则重叠→只留一个）；liquid 大弹层 blur 2–8px | 令牌随 B4；不要给 [data-composer-card] 设 overflow:hidden；保留 `max-height:320px; overflow:hidden` | 若给卡片加 `backdrop-filter`，卡片成 stacking context，弹层 z100 在其中；仍在转录之上，但无法盖过 body portal（z1000+）；键盘/滚动行为不要改 | `PopupSelectView.module.css:3-31`；实测 `_3e4SsG_menu` z100、`blur(40px) saturate(1.5)` |
| B6 | 统计/上下文 popover | `body > [role="dialog"]`（`body > div[role="dialog"]`，非 `[data-shortcut-modal]`） | portal body，fixed z1100 | 宿主已具材质/浮动层 | **仅令牌**；不重复加 filter（除非明确接管并替换宿主滤镜） | `--dsw-specific-menu` + `--dsw-menu-backdrop-filter`；`--dsh-scrollbar-*` l2；保留半径/阴影 | 已自带 `backdrop-filter`，插件色扫描若再贴 `data-vx-glass` 会重复/覆盖；锚点定位靠 `anchor()` + inline style，不要动 | `stat-dialog.module.css:3-39`；`ContextMeter.module.css:53-64`；`StatsPills.tsx:223-228` |
| B7 | Tooltip | `[role="tooltip"]`（`span`，`[data-portal]` 时 z1100） | 默认就地 fixed z100；portal 时 body | 浮动层 | 8–10px；无透镜（太小且常与菜单/对话框同屏） | `--dsw-alias-tooltip-bg`（可 alpha 化少量并加 backdrop-filter）；保留 `radius:8`、文字对比 | 非 portal 的 tooltip 依赖祖先无 transform/filter；**不要把消息行/会话根变成包含块**；`transform` 由 side 决定；`pointer-events:none`；`opacity/动画` 在自身 | `Tooltip.tsx:223-230,279`；`Tooltip.module.css:1-66`；实测 `rect 1051,176,40,26; bg #43454a; fixed z100; transform translateX(-20px)` |
| B8 | Toast | `body > [role="alert"]` | portal body，fixed z1100 | 浮动层 | 可选 8–12px；无透镜；若做透明需保持深色底对比 | `--dsw-alias-toast-bg`（谨慎）；保留 `radius:16`、`shadow-lv3`、`translateX(-50%)` | 根有进入/淡出动画和 `transform`；`pointer-events:none`（仅 action 可点）；inline `--dsh-toast-hold` 与 anchor `left` 不要覆盖；`role=alert` 也用于行内错误，需限定 `body > [role=alert]` | `Toast.tsx:75-105`；`Toast.module.css:7-34`；实测 `575,40,290,46; bg rgb(67,69,74)`（深色） |
| B9 | HoverCard | 无稳定属性：`body > span(display:contents) > div`（fixed；`[data-closing]` 可选） | portal body，fixed z100（compact 用 anchor 定位） | 浮动层（不稳定选择） | 建议仅令牌；若加 blur 需运行时发现并保证不盖菜单 | `--dsw-alias-hovercard-bg`（双主题深色）；`surface="theme"` 用 `--dsw-alias-bg-layer-1`；radius 16、`shadow-lv3` | 无 `role`/`data-*` 钩子；卡片内容可能较大（会话预览）；不要用哈希类；建议纳入运行时 DOM 发现而非静态选择器 | `HoverCard.tsx:300-390`；`HoverCard.module.css:1-30,169-171` |
| B10 | 右栏浮动窗 | `[data-dockkit-float]` | 右栏 floatingCell（z60），自身 fixed | 浮动层 | 8–16px / 透镜可选（非重叠） | `--dsw-alias-bg-layer-2`；加 blur；保留 radius 28、elevation-prominent | 在右栏 `overflow:clip` 的 panel 内但 fixed 逃逸；内容可能含终端/预览（内部不透明）；不要给宿主 dock 层加 filter | `dockkit.module.css:802-824`；`SidebarRight.module.css:37-58,69-86` |
| B11 | 抽屉遮罩 | `[data-slot="root"] > div[data-sidebar-drawer] [data-sidebar-mask]` | frame 内 absolute z70 | 无材质/遮罩 | 由宿主 `backdrop-filter: var(--dsw-mask-blur)` + `bg-mask-1`；可统一令牌 | 不改背景；窄屏抽屉打开时注意与 sidebar 的层叠 | `AppFrame.module.css:343-358`；实测非抽屉态未挂载 |

### 8.4 C. 宿主已具材质（只统一令牌，不二次叠加）

| ID | 表面 | 选择器/标识 | 宿主实现 | 插件动作 | 风险 |
|---|---|---|---|---|---|
| C1 | Menu 材质层 | `[data-menu-material] > :first-child` | `bg: --dsw-menu-surface-fill`；`backdrop-filter: --dsw-menu-backdrop-filter`；z-index:-1；radius inherit | 仅改两个令牌；色扫描引擎将 `.material` 识别为宿主材质，不要重复加 `data-vx-glass` 或第二层 blur | 重复叠加→更糊/更亮；不透明度异常；若替换滤镜需同步 `--dsw-menu-backdrop-filter` 才能覆盖所有消费者 |
| C2 | 弹层 popover | `body > [role="dialog"]` | `--dsw-specific-menu` + `--dsw-menu-backdrop-filter` | 同上；`--dsw-specific-menu` 默认 = `--dsw-menu-surface-fill`，若只改后者即可联动（darwin 覆盖例外，见 §4.5） | 锚点定位靠 `anchor()`；不要改定位/尺寸；不要把 .panel 当卡片再贴 blur |
| C3 | Composer 停靠卡 | `[data-composer-dock]` 内的 `QueueDock`/`TodoPanel`/`GoalBar`（父级有稳定钩子，卡片自身仅哈希类；`QueueDock`/`GoalBar` 用 `::before z-index:-1`） | 同上两令牌 + `isolation:isolate` | 仅令牌 | 与 A11 输入卡相邻，避免两个透镜同时覆盖相邻区域；卡片内部不透明内容不要当玻璃 |
| C4 | macOS 侧栏 vibrancy | `html[data-platform='darwin'] .frame/.sidebarCol` | 原生 vibrancy + tint/wash 令牌 + 菜单 0.94 | 保留；不要把菜单/侧栏令牌降太低；`prefers-reduced-transparency` 回退已在宿主 CSS | 插件 `overrideTokens` 内联会覆盖 darwin 的 0.94 规则，若降 alpha 需自行验证可读性 |
| C5 | 模态遮罩 | `Modal`/Settings/drawer 的 mask | `backdrop-filter: var(--dsw-mask-blur)` + `bg-mask-1` | 已由插件统一 `--dsw-mask-blur`；保留例外列表 | 3 处 `backdropBlur=false` 内联 `none`；双 Modal root |

### 8.5 D. 无材质 / 不覆盖（保持内容可读与性能）

| ID | 表面 | 选择器/位置 | 原因 |
|---|---|---|---|
| D1 | 工作区/会话行、hover/选中态 | `[data-sidebar-scrollport] [role="treeitem"]` | 行级透明交互态；加材质会与侧栏底叠加、滚动性能差 |
| D2 | 会话 header/tabs、title cluster | `header[data-window-drag]`、`[data-conversation-tabs]` | 透明、拖拽区、mask 渐隐；无材质 |
| D3 | 助手正文/Markdown/代码块/工具行/错误行 | `[data-chat-flow]` 下普通流 | 文字可读性优先；宿主只给行内代码/代码块轻微底色；不要给每行加 blur |
| D4 | 设置导航/输入/表单行 | `[data-shortcut-modal="settings"]` 内部交互控件 | 内容密集；只面板/卡片层级做底材 |
| D5 | 终端（xterm）、文件树、PDF/Office 预览 | 右栏/文档预览内部 | 第三方/画布渲染，不透明内容，不能玻璃化 |
| D6 | 滚动条 | 宿主 `scrollbar.css` | 通过 `--dsw-alias-scrollbar-*` 令牌控制，不是材质表面 |
| D7 | 插件页列表卡片 | 插件页 `li` | 透明卡片，hover 有交互色；无材质 |
| D8 | 内联图片/附件卡 | 消息内 `fileCard`（哈希类） | 内容承载；可用 `input-major` 代币但无滤镜 |

### 8.6 E. 不可安全覆盖 / 不可覆盖项

| 项 | 原因 | 证据 |
|---|---|---|
| Electron 原生窗口 chrome（红绿灯/Windows caption/窗口 vibrancy/原生菜单） | 不在 DOM 内，无法用 CSS 触达；宿主只通过 `html[data-platform='darwin']`、`html[data-windows-titlebar]` 标记配合原生层 | `darwin-desktop.ts:1-10`；`AppFrame.module.css:27-57,90-94`；npm 包无 Electron main |
| `iframe[data-html-preview]`（HTML 预览，sandbox） | 独立文档、沙箱隔离；宿主令牌与插件样式不会注入；只能保持外部面板 | `HtmlBody.tsx:68,102` |
| `iframe[data-sidebar-browser-frame]`（浏览器预览） | 独立文档/可能跨源；无法样式穿透 | `client/shortcuts/src/client/native.ts:41`；`ui-sidebar-browser` |
| 终端 xterm / 文档预览画布 / 图片 | 内部自带绘制，不透明，非宿主令牌可控 | `ui-sidebar-terminal`、`ui-sidebar-documentpreview` |
| HoverCard 卡片 | 无 role/data 钩子，类名为构建哈希；静态选择器不可稳定定位；只能令牌或运行时发现 | `HoverCard.tsx:300-390`；`HoverCard.module.css:169-171` |
| 设置卡片 / QueueDock / TodoPanel / GoalBar / 插件页卡片 | 卡片自身无稳定 data/role 钩子（仅哈希类；QueueDock/TodoPanel/GoalBar 仅父级 `[data-composer-dock]` 稳定）；只能通过令牌或运行时样式发现，无法安全写死卡片选择器 | 对应 CSS 模块实测/源码；`InputBar.tsx:602` |
| 目录选择“新建文件夹”嵌套对话框 | 第二个 Modal root 与已有 root 同 z1000，叠两层遮罩/材质易双重模糊；且属于临时输入态，建议保持轻量/不追加透镜 | 实测两个 `_7dXmda_root`/`_7dXmda_mask` |
| 依赖祖先可滚动/定位的 fixed 子元素 | 一旦给祖先加 `backdrop-filter`/`filter`/`transform`，fixed 会相对祖先定位或被裁剪：`[data-sidebar-toggle]`、消息内非 portal tooltip、`/` 弹层、`[data-dockkit-float]`、composer 内未 portal 的浮层 | `SidebarRoot.module.css:44-53`；`ConversationRoot.module.css:675-681`；`SidebarRight.module.css:69-86`；`Tooltip.tsx:279` |
| Desktop 独立文档中的设置（若存在） | npm 包无法证实 Desktop 窗口拓扑；跨文档 CSS 变量/样式需单独注入，不能假定继承 | 见 §6.2、§12 待确认 |

### 8.7 宿主内联样式清单（覆盖时需知道）

| 表面 | 内联写法 | 来源 | 覆盖注意 |
|---|---|---|---|
| `<html>` | `style="--dsh-hairline-width: 1px; color-scheme: light"` | `ui-theme/src/client/styles.ts:25-40` | 不要覆盖 |
| `<body>` | 字体变量、`active.tokens`（含插件 overrideTokens 结果） | `theme-presenter.ts:86-101` | 插件通过 `overrideTokens` 写入，天然内联优先 |
| frame | `gridTemplateColumns`、Windows `--dsh-windows-sidebar-width` | `AppFrame.tsx:315-322` | 不要改布局 |
| 菜单卡片 | `position-anchor`、`--dsh-menu-anchor`、`--dsh-menu-enter/dismiss/replace`、`--dsh-menu-visible-rows`、可选 `visibility` | `MenuSurface.tsx:35-42`、`Menu.tsx:620-626` | 不要清掉；`position-anchor` 决定定位 |
| Tooltip | `left`、`top`、`visibility`、`maxWidth` | `Tooltip.tsx:182-200`；实测 `style="left:1071px; top:176px; visibility:visible"` | 不要覆盖定位 |
| Toast | `--dsh-toast-hold`、可能的 `left`（anchor 居中） | `Toast.tsx:80-85` | 不要覆盖 |
| HoverCard | `left/top/width/maxWidth/maxHeight/minHeight`、`--dsh-hover-preview-fade`、compact `--dsh-hover-card-gap` | `HoverCard.tsx:314-324` | 不要覆盖 |
| 会话 scrollBody / body | `--dsh-composer-height`、`--dsh-conversation-viewport-height`、`padding-inline-end`（动态） | `ConversationContent.tsx:76-86`；`ConversationRoot.module.css` | 不要覆盖 |
| 会话 body | `--dsh-conversation-column-width`、`--dsh-conversation-viewport-width` | `ConversationContent.tsx:86`；实测 `style` | 不要覆盖 |
| 右栏 panel / dock 元素 | `--dsh-sidebar-right-panel-width`、grid `grid-template-columns/grid-area/order` | 实测 `style="--dsh-sidebar-right-panel-width: 648px"`；`DockSurface` 运行时写 | 不要覆盖 |
| Modal mask | `style="backdrop-filter: none"`（仅 `backdropBlur={false}` 的 3 个调用方） | `Modal.tsx:61`；`CurrentVersionRow.tsx:72`、`DeviceSection.tsx:180`、`OnboardingConfirmation.tsx:23` | 要统一需 `!important` 或接受不统一 |
| MenuSurface 根、对话元素等 | 无其它影响材质的 inline `background`/`backdrop-filter`；唯一需要覆盖的宿主内联材质是上述 Modal mask 例外 | — | — |

---

## 9. 一致性校验方法（真实浏览器断言）

目标：不让「这里亮一点、那里糊一点」，并让每次 dsh 升级/插件改动能自动暴露失配。建议做成一个独立的 headless-Chrome 校验脚本（与 `scripts/` 现有 bench/smoke 同思路），输出一份「表面 × 计算样式签名」矩阵。

### 9.1 覆盖清单（manifest）

为每个表面维护一条记录，**只允许稳定选择器**（`role`/`data-*`/`data-slot`/`data-plugin`/`aria-*`），并带上出现状态：

```ts
type Role = 'substrate' | 'floating' | 'host-material' | 'none' | 'blocked'
interface SurfaceSpec {
  id: string
  selector: string
  state: Array<'hero' | 'active' | 'menu' | 'dialog' | 'settings' | 'picker' | 'tooltip' | 'toast' | 'right-panel' | 'light' | 'dark'>
  role: Role
  // 期望的材质签名（来自设计目标，而不是当前实现）
  expect: {
    fillToken?: string            // e.g. '--dsw-alias-bg-layer-2'
    allowBackdrop?: boolean       // false for substrate
    blurBudgetPx?: [min, max]
    lens?: 'forbidden' | 'optional' | 'required'
    radiusPx?: number
    noFilterAncestors?: string[]  // 需要检查的祖先属性
    excludeAncestors?: string[]   // 禁止出现 backdrop-filter 的祖先选择器
  }
}
```

覆盖表的每一行（§8 的 A/B/C/D 列）就是一条 manifest；`selector` 命中数为 0 就是失败（说明宿主 DOM 漂移，需要更新选择器或运行时发现）。

### 9.2 计算样式签名与断言

对每个命中元素 `el` 收集：

```js
const cs = getComputedStyle(el)
const sig = {
  bg: cs.backgroundColor,
  bgImage: cs.backgroundImage,
  backdropFilter: cs.backdropFilter,
  filter: cs.filter,
  transform: cs.transform,
  opacity: cs.opacity,
  isolation: cs.isolation,
  contain: cs.contain,
  willChange: cs.willChange,
  maskImage: cs.maskImage,
  overflow: [cs.overflowX, cs.overflowY],
  radius: cs.borderRadius,
  boxShadow: cs.boxShadow,
  position: cs.position,
  zIndex: cs.zIndex,
}
```

断言：
1. **填充来源**：期望 `fillToken` 的 `rgb/rgba` 与解析后的令牌值一致（允许 ±1 舍入）；`rgba` 的 alpha 与设计档位一致（如 frost/liquid 目标 ±0.02）；禁止出现「预期玻璃但实际 alpha=1」的退化。
2. **模糊预算**：`role=substrate` 必须 `backdropFilter === 'none'`；`floating` 的 `blur(N)` 落在预算内；`host-material` 不得被追加第二层（元素的 `data-vx-glass` 不存在，或由引擎显式标记为 `host-material` 并不覆盖 `backdrop-filter`）。
3. **宿主类名隔离**：manifest 中不得出现哈希类名（正则 `^[A-Za-z0-9_-]{5,}_` 或 builder hash 形状），CI 静态检查。
4. **阻塞祖先**：对每个 `expect.noFilterAncestors`，向上遍历 `parentElement`：
   - 断言不存在 `backdrop-filter !== 'none'` / `filter !== 'none'` 的祖先（除非该祖先就是被允许的 `composerSeat` 的 `will-change`）；
   - 若表面是 `fixed`，断言其祖先链中没有 `transform !== 'none'`、`filter !== 'none'`、`backdrop-filter !== 'none'`、`will-change` 含 transform/filter/perspective、`contain: paint/layout/strict` 的节点（否则 fixed 会被改变包含块）。
5. **hash/静态令牌**：读取 `body` 上计算后的 `--dsw-*`，与预期表格比对（light 用 `body:not([data-ds-dark-theme])`，dark 用 `body[data-ds-dark-theme]`），并断言插件没有覆盖黑名单令牌（`--dsw-alias-label-*`、`--dsw-alias-state-*`、`--dsw-radius-*`、`--dsh-*` 等）。
6. **alpha 栈**：对每条「表面 → body」路径收集实际绘制背景的祖先（`backgroundColor` 非透明、或带 `backgroundImage` 渐变），用 `1 - Π(1 - α_i)`（忽略渐变取底部实色段）给出有效不透明度；断言在目标区间。例如：侧栏路径 = `body(base)` → `frame(base)` → `sidebarCol(sidebar-fill)` → `sidebarRoot(sidebar-fill)`；中栏路径 = `body(base)` → `frame(base)` → `convoRoot(base)`（+ Windows/darwin 额外 `centerCol(base)`）。
7. **透镜预算**：统计当前可见且带 `url(#…)` 的 `backdrop-filter` 表面数 ≤ 2；任意两者的 `getBoundingClientRect()` 不相交（交叠面积 > 0 即失败）；大于 `400000 px²` 的表面不得带 `url(#…)` 或只允许额外 blur ≤ 2px（与既有 `liquidBlurForArea` 策略一致）；圆角与 SDF 几何的 `radius` 一致（16/12/28 分别验证）。

### 9.3 像素与对比度抽样（防“看起来差不多”）

在固定条件下截图：`--force-device-scale-factor=1`、`--force-color-profile=srgb`、固定 1440×900、禁用动画（`prefers-reduced-motion: reduce` 或注入 `*{animation:none!important;transition:none!important}`）、滚动条隐藏或固定、禁用光标。

对每个覆盖表面：
- 取表面内部中心区域（避开文字/图标）与相邻背景区域（同一截图）的平均颜色，计算：
  - **透射率**：表面取样与无纹理底色的色差不应为 0（证明 backdrop 真的可见），但也不应超过阈值（证明没有变成透明玻璃导致文字不可读）。
  - **对比度**：取该表面主要文字像素与背景，按 WCAG 相对亮度计算对比度（正文 ≥ 4.5:1，次要文字 ≥ 3:1；具体阈值可按设计系统约定）；特别检查 `dark` 下的菜单、设置面板、气泡、tooltip/toast（宿主 toast/tooltip 本来双主题深底，若 alpha 化要重新验证）。
  - **一致性**：同角色表面（所有菜单、所有对话框、所有卡片）的「背景平均 alpha / 模糊半径 / 边框亮度」落在同一档位的容差内（如 alpha ±0.03、blur ±2px、stroke 亮度 ±2%）；跨 light/dark 分别校验。
- 用 `page.emulateMediaFeatures` 或 Chrome flag 跑两套：`prefers-reduced-motion: reduce`、`prefers-reduced-transparency: reduce`（验证回退到不透明/近不透明，不出现文字不可读）。
- 再跑一套禁用 `backdrop-filter` 的降级（如注入 `* { backdrop-filter: none !important }` 或模拟不支持）：断言所有表面仍有可读的实色/近实色 fallback（宿主已有 `prefers-reduced-transparency` 与 `--vx-opaque-fill` 思路）。

### 9.4 状态矩阵与动态发现

- 需要走到的状态至少：未登录/已登录（账号分区）、Hero（`data-phase=hero`）/活动会话（`data-phase=active`）/设置（4+分区、6 分组）/目录选择/新建文件夹/右键菜单/`/` 弹层/工作区菜单/预设菜单/tooltip/toast/右栏打开+浮窗/插件页/light+dark。
- 对每个状态重新跑 manifest；未在 manifest 中但「计算背景等于被插件改写后的某个 fill 令牌」的可见元素，视为**未覆盖宿主表面候选**，输出到报告（而不是静默跳过）——这正是插件现有颜色扫描能发现、但需要人工确认材质角色/预算的地方。
- 记录每个状态的 `data-plugin` 根与 portal 归属，断言：
  - 所有 `[data-menu-material]` 都来自宿主且其 `.material` 的 `backdrop-filter` 等于 `--dsw-menu-backdrop-filter` 的解析值；
  - 所有 `body > [role="dialog"]`、`[data-shortcut-modal="settings"]`、`body > [role="presentation"] > [role="dialog"]` 都在预期挂载点；
  - 没有重复注入的 `style[data-plugin="@alexpeng/..."]` 或残留的 `data-vx-glass` 指向已卸载节点。

### 9.5 回归与多版本

- 同一脚本对 rc.4（主目标）与 rc.3（源码等价，应 0 差异）运行；对 0.2.1-rc.5 运行时把「菜单 fill 期望值」换成 rc.5 档位（或只比对角色/预算，不硬编码 alpha），避免把版本差异误报成缺陷。
- 输出机器可读的 `glass-coverage-report.json`：`{ hostVersion, browser, state, surfaceId, selectorMatched, signature, alphaStack, coverageOk, candidates[] }`，并在 CI 中：
  - 选择器 0 命中 → 失败；
  - 新增未分类候选 > 0 → 警告/失败（按团队策略）；
  - 令牌黑名单被覆盖、substrate 出现 backdrop-filter、fixed 祖先链含阻塞属性、透镜重叠/超预算、对比度不达标 → 失败。

---

## 10. 风险与不可覆盖项（汇总）

### 10.1 高风险清单（按严重度）

| 风险 | 触发方式 | 后果 | 规避 |
|---|---|---|---|
| 给壳层/滚动容器加 `backdrop-filter` | 对 frame/sidebar/center/conversation root/scrollBody/right dock 加 filter | fixed 后代（Windows 折叠按钮、消息 tooltip、`/` 弹层、Dockkit 浮窗）错位/被裁；整页重绘卡顿；backdrop 采样被截断 | 这些只改 fill 令牌；filter 只加在具体卡片/浮层上 |
| 菜单双材质 | 给 `[data-menu-material]` 根或 `.material` 再贴 plugin 玻璃样式/滤镜 | 菜单变亮/变糊，圆角与相变动画错位；嵌套菜单/backdrop 层级异常 | 令牌统一 `--dsw-menu-surface-fill` + `--dsw-menu-backdrop-filter`；识别 `host-material` 并跳过 |
| 宿主遮罩例外 | 全局 `--dsw-mask-blur` 对 `backdropBlur=false` 无效；目录选择双 Modal root | 有的对话框背景模糊、有的不模糊；双 root 叠加模糊 | 明确例外清单；双 root 只让顶层/或保持默认 none；或 `!important` 统一并实测性能 |
| alpha 叠加 | 只看单令牌值 | 侧栏/中栏实际比预期更不透明（或反过来），背景层看不见/文字被纹理干扰 | 按 §9.2 的路径 alpha 栈计算并锁定每路径有效值 |
| `isolation: isolate` / `will-change: transform` / 右栏 transform | 在这些祖先内部放 fixed 浮层 | 浮层被限制在局部 stacking context 或包含块 | 浮层一律 portal 到 `document.body`；不要改宿主这些属性；不要在自己的容器里新增 transform/filter 包裹浮层 |
| Composer 卡片 `overflow:hidden` | 为圆角裁剪给 `[data-composer-card]` 加 overflow hidden | 裁掉 `/` 命令弹层（定位在卡片上方） | 保持 `overflow: visible`；圆角由半径与背景裁剪即可 |
| 暗/亮对比度 | 降低 toast/tooltip/hovercard/菜单 alpha、或在 darwin 覆盖 0.94 规则 | 双主题深色浮层文字变灰、可读性下降 | 对这三类保持较高 alpha 或不透明；darwin 单独验证；用对比度断言 |
| 透镜与重叠/数量 | 同时打开菜单+子菜单+弹层或大面板也套透镜 | Chromium 两个以上 SVG 背景滤镜 surface 会停止出帧/截图超时；重叠发灰 | 同时 ≤2、不重叠、大面板（设置 824×800）禁用或仅 2px blur；按面积与 `floating` 判定 |
| 选择器漂移 | 用哈希类名或依赖 `nth-child` 深层结构 | 版本升级后覆盖静默失效或误伤 | 只用稳定钩子（§8 表）；选择器 0 命中即测试失败；不稳定表面走令牌/运行时发现 |
| 设置卡片 glass-on-glass | 面板与卡片同时半透明/同时滤镜 | 叠加成乳白/双层模糊，字糊 | 面板做玻璃时卡片保持近实色（或 `dropNestedSurfaces` 抑制嵌套）；只嵌套一层 |
| 目录选择双 Modal | 同时渲染两个 `_7dXmda_root` | 双遮罩/双对话框同时被玻璃化，重绘与观感异常 | 按顶层 dialog 处理，或对嵌套层禁用滤镜 |
| 样式 race/启动 | 插件样式早于/晚于宿主 238 个 style 注入；boot 样式先写 `body` 背景 | 首帧闪烁、主题不同步 | 通过 `overrideTokens`（随 `theme/change` 重放）+ 自带 `data-plugin` 样式；不直接写 body 背景；用 `MutationObserver` 监测 `body[data-ds-dark-theme]` 而非只读 `matchMedia` |

### 10.2 明确不可覆盖 / 不可安全覆盖

见 §8.6 表：原生 Electron chrome / 预览 iframe / 终端与文档画布 / 无稳定钩子的 HoverCard 与内部卡片 / 嵌套 Modal / 依赖 fixed 逃逸的浮层祖先 / Desktop 独立文档（待确认）。

---

## 11. 交接与待确认

### 11.1 给开发实施的输入

- **第一优先（低风险、覆盖最大）**：用 `ctx.theme.overrideTokens` 统一以下令牌（每令牌 light/dark 成对）：
  - 壳层：`--dsw-alias-bg-base`、`--dsw-alias-bg-layer-1/-2/-3`、`--dsw-specific-sidebar-fill`、`--dsw-specific-input-major`、`--dsw-alias-settings-card-fill`、`--dsw-alias-card-fill`；
  - 浮层：`--dsw-menu-surface-fill`（联动 `--dsw-specific-menu`）、`--dsw-menu-backdrop-filter`、`--dsw-mask-blur`；
  - 文案/状态/圆角/动效/滚动条/运行期变量保持不动。
- **第二优先（结构玻璃）**：只给 §8.3 的 B1/B2/B4/B5/B7/B8/B10 与 A11/A15 补 `backdrop-filter`（及其圆角/裁剪/层级约束），并复用 `[data-menu-material]` 的材质层，不要重造。
- **禁止清单**：§8.6、§10.1 中“不要”项；不要对 frame/sidebar/center/conversation root/scrollBody/dock host 加 filter/transform；不要给 composer card 加 `overflow:hidden`；不要改 `--dsw-alias-label-*`/`--dsw-alias-state-*`/`--dsw-radius-*`/`--ds-*`/`--dsh-*`；不要依赖哈希类。
- **验收标准**（对应 §9）：覆盖清单选择器全命中；所有目标表面在 light/dark 下样式签名符合预算；substrate 0 个 backdrop-filter；fixed 阻塞祖先 0 个；同时透镜 ≤2 且不重叠；alpha 栈在目标区间；关键文字对比度达标；rc.4 与 rc.3 回归 0 差异；rc.5 无未解释差异。

### 11.2 待确认（无法从 npm 包证实）

1. **Desktop 0.3.0-rc.4 的 Electron 主进程**：设置/对话框是否运行在独立 `BrowserWindow` / `WebContentsView` / 独立 document；`html[data-platform]` 与 `data-windows-titlebar` 之外是否还有额外窗口级表面。需在 Desktop 真机复测（现有 `scripts/desktop-shape-probe.mjs` 只能测 HTTP 路由形态，不能测多文档 DOM）。
2. **登录态设置分区**：账号分区 `order:-10` 在已登录且 `remoteAccess` 可用时出现；本次未登录环境只验证 4 个分区，登录态的第 5 个分区及插件额外注册的分区需在带凭据环境复测（不影响玻璃覆盖表，因为设置面板外壳/卡片材质相同）。
3. **0.2.1-rc.5 的独立 `ui-session-panel`**：npm 上无该独立包（可能内嵌于 `ui-conversation` 或其他包），本报告未对其 rc.5 会话面板做逐行对比。

---

## 12. 附录：复现命令与源码索引

### 12.1 复现（临时目录，不污染仓库）

```bash
mkdir -p /tmp/dsh-research/rc4 && cd /tmp/dsh-research/rc4
npm init -y >/dev/null && npm install @deepseek-ai/dsh@0.3.0-rc.4 --no-audit --no-fund
DSH_HOME=/tmp/dsh-research/home-rc4 \
  node node_modules/@deepseek-ai/dsh/lib/bin.js --profile web --no-open --port 13871
# 用打印出的 http://127.0.0.1:13871/?token=... 在 Chrome（1440×900）打开
# 截图/DOM 证据见 docs/research/evidence/
```

### 12.2 关键源码位置（rc.4 安装目录 `node_modules/@deepseek-ai/` 下）

| 主题 | 文件：行 |
|---|---|
| 令牌定义（浅/深） | `dsh-client-ui-theme/src/styles/design-platform.css:176-329,331-483` |
| 菜单填充/遮罩/菜单模糊 | `dsh-client-ui-theme/src/styles/gradient-shadow-text.css:17-40,19,20,23-25` |
| elevation 三档 | `dsh-client-ui-theme/src/styles/gradient-shadow-text.css:33-40` |
| 圆角/动效/`--ds-*`/字号 | `dsh-client-ui-theme/src/styles/base.css:13-23,30-33` |
| 主题切换 presenter | `dsh-client-ui-layout/src/client/theme-presenter.ts:74-104` |
| `overrideTokens` | `dsh-client-ui-theme/src/client/index.ts:390-418` |
| 主框架/列/覆盖层 | `dsh-client-ui-layout/src/client/AppFrame.module.css:1-9,59-84,292-298,397-406`；`AppFrame.tsx:315-327` |
| 侧栏/滚动区/scrollFade | `dsh-client-ui-sidebar/src/client/SidebarRoot.module.css:9-24,44-53`；`SidebarRoot.tsx:391-392,433` |
| 工作区/会话行 | `dsh-client-ui-workspace/src/client/rows/Rows.tsx:214-216,592-598`；`Rows.module.css:1-26,112-123` |
| 会话根/滚动/composerSeat | `dsh-client-ui-conversation/src/client/skeleton/ConversationRoot.module.css:1-15,444-446,600-618,659-696,782-785`；`ConversationContent.tsx:209-230` |
| 输入卡/overlayAnchor | `dsh-client-ui-conversation/src/client/skeleton/InputBar.module.css:54-83,136-152`；`InputBar.tsx:465-471` |
| 气泡 | `dsh-client-ui-primitives/src/client/UserMessageBubble.module.css:1-9`；`ui-chat/src/client/chat/UserContent.tsx:47` |
| Chat 滚动/侧栏面板槽 | `dsh-client-ui-chat/src/client/chat/ChatView.module.css:11-49,60-76,422-443,446-483`；`StatsPills.tsx:223-228` |
| 会话面板 | `dsh-client-ui-session-panel/src/client/SessionPanel.tsx:287-298`；`SessionPanel.module.css:62-94,122-125` |
| 右栏/Dockkit | `dsh-client-ui-sidebar-right/src/client/shell/SidebarRight.module.css:37-58,69-86`；`dsh-client-ui-dockkit/src/client/components/dockkit.module.css:127-177,802-824` |
| 设置对话框 | `dsh-client-ui-settings-general/src/client/SettingsRoot.tsx:60-108,128-130,267-276`；`SettingsRoot.module.css:81-133,259-279` |
| 菜单材质 | `dsh-client-ui-primitives/src/client/MenuSurface.tsx:25-51`；`MenuSurface.module.css:1-64`；`Menu.module.css:7-35,44-59,146-160` |
| Modal/Mask | `dsh-client-ui-primitives/src/client/Modal.tsx:59-87`；`Modal.module.css:1-48` |
| Tooltip/Toast/HoverCard | `Tooltip.tsx:223-230,279`、`Tooltip.module.css:1-30`；`Toast.tsx:75-105`、`Toast.module.css:7-34`；`HoverCard.tsx:300-390`、`HoverCard.module.css:1-30,169-171` |
| `/` 命令弹层 | `dsh-client-ui-commands/src/client/PopupSelectView.tsx:130-199`；`PopupSelectView.module.css:3-31` |
| 弹层 popover 材质 | `dsh-client-ui-chat/src/client/chat/stat-dialog.module.css:3-19`；`dsh-client-ui-conversation/src/client/skeleton/ContextMeter.module.css:53-64`；`QueueDock.module.css:28-47`；`TodoPanel.module.css:1-30`；`GoalBar.module.css:22-45` |
| Portal/样式注入 | `dsh-client-ui-renderer/src/client/document-portal.tsx:30-56`；`renderer.ts:75-81`；`styles/document-styles.ts`；`styles/style-scope.ts:29-65` |
| 桌面标记/iframe | `dsh-client-ui-primitives/src/client/darwin-desktop.ts:1-10`；`dsh-client-ui-sidebar-documentpreview/src/client/html/HtmlBody.tsx:68,102`；`client/shortcuts/src/client/native.ts:41` |
| 设置分区注册 | `ui-settings-general/src/client/index.ts:151-179,318-324`；`ui-settings-models/src/client/index.ts:143-149`；`ui-agent-preset/src/client/index.ts:314-321`；`client/remote-connection/src/client/index.ts:153-160`；`ui-settings-account/src/client/index.ts:336-343` |
