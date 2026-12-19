# dsh-custom-plugin 液态玻璃技术调研与落地方案

- 调研日期：2026-12-19
- 范围：只读调研，不改源码；目标是给出可实现的视觉定义、方案取舍、统一设置语义、性能预算与验收标准。
- 结论口径：本文把“真·液态玻璃”定义为 **Web 平台可交付的 Apple Liquid Glass 近似**，不把原生专属能力伪装成可实现承诺。

---

## 0. 结论先行

1. **当前 `glassMode: 'liquid'` 看起来只是“更强的磨砂”，主要原因不是少了某个滤镜，而是三个实现事实叠加：**
   - 只有“浮动且在最上层”的部件才拿到位移滤镜，且全局最多 2 个；卡片、输入框、设置页、侧栏、中心面板、全屏框架全部没有透镜。见 `src/client/glass/glass-policy.ts` 的 `lensEligible()` 与 `GLASS_MAX_LIQUID_SURFACES = 2`。
   - 拿到透镜的小型浮层，在位移之后又串了 `blur(10px)`（`liquidFilterChain()` + `liquidBlurForArea()`），4–14px 的边缘偏移被 10px 模糊抹平，视觉上退化成磨砂。
   - 不支持 `backdrop-filter: url()` 的浏览器会静默退回 `frost`（`resolveGlassMode()`），用户在 Safari/Firefox 看到的液态就是磨砂。
2. **推荐路线：全表面“液态材质” + 受控“活动透镜”。**
   - 所有被标记的玻璃表面都获得同一套液态材质：更清透的底色、低模糊、白色镜面边、内侧底部暗影、外侧软阴影、随指针移动的高光。
   - 真正的背景折射只给 **最上层浮动层** 和 **当前悬停/聚焦的卡片或输入框**；同一时刻最多 2 个、互不重叠、绝不叠在已有滤镜的后代上。
   - 侧栏、中心面板、全屏框架不做整面 `backdrop-filter`（会破坏 `position: fixed` 子元素并糊掉背景动效），只用材质、边框高光和内侧阴影表达玻璃。
3. **不建议把 WebGL/WebGPU 截图方案（liquidGL、liquid-glass-js 等）作为全量宿主界面的实现。** 它们需要抓取页面纹理、要求目标为 fixed/sticky、动态内容要注册、CSS 动画/流式 DOM 会过期；同时会往宿主 DOM 注入 canvas/wrapper，违反本仓库的 DOM 基线约束。可以借鉴其 SDF、镜面与降级参数，不移植其运行时。
4. **本仓库已有的 SVG SDF 位移核心方向是对的，不需要推倒重来。** 它已经继承了 `shuding/liquid-glass` 的圆角矩形 SDF + `feDisplacementMap` 思路，并且用 `userSpaceOnUse` 解决了共享 `objectBoundingBox` 滤镜在小卡片/大面板上边框宽度不一致的问题。需要改的是 **材质参数、覆盖策略、模糊预算、回退语义和设置入口**。
5. **设置语义建议：一个总开关 + 两个材质档，而不是“一个开关 + 一档强度”。**
   - `玻璃效果` 一个开关，统管插件自有表面和宿主界面表面。
   - 开启后选 `磨砂` / `液态` 两档；不再保留独立的 `全局界面玻璃` 开关。
   - 兼容旧配置：`glass`、`glassMode` 原样保留；默认值仍为 `glass: true`、`glassMode: 'frost'`。旧 `globalGlass: false` 的迁移需要产品拍板，见第 5 节。
6. **验收目标（摘要）：**
   - 液态与磨砂在边缘带的高频纹理对比度至少 1.5–2 倍，边缘带平均亮度差 ≥ 10 luma；液态有白色镜面环、磨砂没有；指针移动 200px 时高光弧段可测地转动。
   - 真实 Chromium/DSH Desktop：1280×822 与 1920×1080 下平均 ≥ 58fps，p95 帧间隔 ≤ 20ms；稳态 10 秒无 >50ms 长任务；打开设置/弹窗最多 1 个 ≤100ms 长任务。
   - 同时存在的位移滤镜 ≤ 2；不重叠；侧栏/面板/框架为 0。
   - 低端或帧率不达标时自动降级为 `liquid-body`（保留清透材质与高光，去除位移），不退回磨砂，不崩溃。
   - 宿主 DOM 零新增/删除节点，只允许既有玻璃引擎写入的 `data-vx-glass*`、`--vx-*` 与 `backdrop-filter` 内联样式。

---

## 1. 现状诊断：为什么现在的液态像“更强磨砂”

| 位置 | 当前行为 | 导致的视觉结果 |
|---|---|---|
| `src/client/glass/glass-policy.ts` `lensEligible()` | 必须 `liquid && floating && !blocked && !nested && !overlaps && kind !== 'surface' && area <= 1.2M && claimedCount < 2` | 非浮动卡片、输入框、侧栏、中心面板、设置页内卡片一律没有透镜；最多只有两个浮动层能折射 |
| `src/client/glass/glass-engine.ts` 第 372–420 行 | `nested = hasGlassAncestor(el) && (!floating || el.matches('.vx-settings-page'))` | 只要祖先带 `data-vx-glass`，设置页/卡片就被判为 nested，拿不到透镜；主文档里的设置页通常位于宿主设置面板内 |
| `src/client/glass/glass-policy.ts` 第 33–40 行 | 小浮层 `blur(10px) saturate(1.6) brightness(1.05)`；大面板 `blur(2px)` | 位移量只有约 4–14px，随后再模糊 10px，边缘折射被抹平；这是“液态≈磨砂”的直接视觉原因 |
| `src/client/styles.ts` 第 359–400 行 | 侧栏/面板 `--vx-host-filter: none`；卡片/输入框液态只有 `blur(2px)`；浮动层 `blur(6px)` | 除弹窗/菜单/浮层外，大多数表面只有“更透明的填充 + 更小的模糊”，与磨砂差异弱 |
| `src/client/styles.ts` 第 784–811 行 | 设置页卡片液态为 `rgba(255,255,255,.58)`，明确禁止 `backdrop-filter` | 设置页卡片是静态白玻璃片，没有任何背景位移或透镜 |
| `src/client/glass/glass-tokens.ts` 第 25–29 行 | `resolveGlassMode()` 在 `backdrop-filter: url()` 不支持时返回 `'frost'` | Safari/Firefox 用户选液态，实际得到的是磨砂，不是“无透镜的液态” |
| `src/client/glass/glass-apply.ts` 第 38–62 行 | `hostGlass = glassOn && globalGlass` | `globalGlass` 关闭时只给插件浮层用液态，宿主表面完全不标记；“液态”和“全局界面玻璃”分裂 |
| `src/client/glass/host-surfaces.ts` 第 149–162、214–257 行 | 通过 14×9 视口网格采样背景色 + 角色选择器识别宿主表面；未命中的背景（渐变、非 token 色）不会成为玻璃表面 | 项目卡片/宿主卡片能否被覆盖取决于其计算背景色是否等于 token 填充色；需要真实 DSH DOM 审计 |
| `src/client/glass/glass-policy.ts` `rimPseudoFor()` | 只有已定位且 `::after`/`::before` 有空位的表面才有镜面边 | 静态定位或两个伪元素都被宿主占用的卡片没有高光；液态只能靠填充和模糊表达 |
| `src/client/glass/glass-coordination.ts` 第 22–35 行 | 独立设置文档调用 `syncGlassDocument(doc, { liquid, fills: [], ... })` | 若桌面端设置页位于独立文档，`fills: []` 意味着该文档里的宿主表面不会被扫描，只剩插件自身表面 |

**结论：** 只调大位移 `scale` 或降低填充透明度不会解决问题。必须同时做三件事：

1. 把“清透材质 + 镜面边 + 内阴影”铺到所有玻璃表面；
2. 让位移发生在正确的表面上，且不要把位移结果再模糊掉；
3. 把“液态”的降级目标从“磨砂”改成“无透镜的液态材质”。

---

## 2. Apple 官方定义与 Web 可实现性

### 2.1 官方资料提炼的视觉要素

来源：WWDC25《Meet Liquid Glass》、HIG《Materials》、《Get to know the new design system》、《Adopting Liquid Glass》及 SwiftUI `glassEffect` / `GlassEffectContainer` 文档。

| 要素 | Apple 的表述 | Web 可实现性 | 本插件建议 |
|---|---|---|---|
| 背景透镜与边缘折射 | Lensing：边缘弯曲、聚集背后光线；大尺寸元素“更厚”、折射与阴影更明显 | **部分可做，Chromium 为主**：`backdrop-filter: url(#svg)` + `feDisplacementMap` 可以弯曲表面背后的实时内容；Safari/Firefox 不支持该组合 | 保留逐几何 SDF 滤镜，但只给活动表面；大面板/侧栏不做整面滤镜 |
| 镜面高光 / specular | 光源在材质上形成高光，移动时沿轮廓流动；Apple 的液态高光是中性白光 | **可做**：`::after`/`::before` + `conic-gradient`/`linear-gradient` + `mask`；指针变量驱动弧段 | 去掉彩色色散，保留白到透明的 1px 环 + 顶部内高光；指针驱动 |
| 内阴影与外侧软阴影 | 材质有厚度；内缘有明暗，外侧有落影；阴影随背后内容明暗变化 | **部分可做**：`box-shadow`/伪元素可做固定内阴影与软阴影；随内容自适应需要读像素，Web 做不到 | 用固定但分层的 inset/outer shadow；按表面类型分配强度 |
| 随内容明暗自适应 | 每一层根据背后内容连续适应；文字滚到下方时阴影加深、色调变化；小元素可在明暗间翻转 | **原生专属**（不截图读像素无法可靠采样）；Web 只能按主题/表面类型近似 | 跟随 `vx-dark` 与色板；不承诺逐表面自动翻转 |
| Regular / Clear 变体 | Regular 模糊并调整亮度以保证可读性，适合文字、弹窗、侧栏、浮层；Clear 高度透明，只用于媒体丰富背景，并需要 35% 暗化层 | **可做语义分层**：文字密集表面用 Regular 语义；媒体/背景演示可用 Clear 语义 | 卡片、设置页、侧栏、弹窗一律采用 Regular 语义的液态，不做纯 Clear；避免文字对比度崩塌 |
| 形状与圆角 | 同心圆角、胶囊、容器圆角减去内边距；形状需与窗口/容器同心 | **部分可做**：插件自有表面可用宿主 radius token 和 `corner-shape` 渐进增强；宿主表面圆角由宿主样式固定，不能改 | 宿主表面保持原 radius；SDF 使用实际圆角；`corner-shape: squircle` 只对插件自有表面做渐进增强 |
| 动态与流体响应 | 按下时弹性形变、发光从触点扩散、控件可临时“浮起”、元素间可 morph | **插件自有表面可做少量**：指针高光、hover/focus 抬升、CSS 过渡；宿主表面和跨元素 morph 做不到，且受 DOM 基线/性能限制 | 只做指针高光与 hover/focus 透镜；不做弹性缩放/宿主 morph |
| 层叠 blending | 避免 glass on glass；上层元素用填充/透明度/vibrancy，不叠第二层材质；`GlassEffectContainer` 让相邻玻璃形状合并/变形 | **可做约束**：同一视觉栈只留一个滤镜；嵌套面只做填充/边光；原生合并/光溢入阴影不可做 | 保持“无玻璃叠玻璃”；顶层拿透镜，下层保留材质；不模拟彩色光溢 |
| 滚动边缘效果 | 内容滚到玻璃下方时，边缘渐隐/模糊以保持可读性 | **有限**：插件自己拥有的滚动区可做 CSS mask；宿主滚动容器结构不可控 | 不在 P0 做宿主级 scroll edge effect；作为 P2 仅插件弹窗内可评估 |

补充两点：

- **Squircle/连续曲率不是当前液态感的主要矛盾。** Apple 在 WWDC25 的几何章节强调的是 concentricity（同心圆角、胶囊、按父容器减内边距），连续曲率是平台形状语言的一部分。Web 侧 `corner-shape` 目前仍属有限可用特性（MDN 标注 Limited availability，非 Baseline），宿主表面更不能被强改。建议 P0 保持 `border-radius`，把精力放在透镜、镜面边、阴影和覆盖上；P1 再对插件自有表面评估 `corner-shape: squircle` 与对应 SDF。
- **Apple 明确不建议把 Liquid Glass 用在内容层，也不建议过度使用。** 但本产品的用户要求覆盖项目卡片、设置卡片。折中方案是：卡片使用“Regular 语义的液态材质”，保留足够的 tint 与可读性，并把真正的折射限制在 hover/focus 的活动卡片；不把 Clear 变体铺到文字密集卡片。

### 2.2 本插件可交付的“真·液态玻璃”定义

满足以下六条，才算与 `frost` 形成明确不同的表达：

1. **清透玻璃体**：低模糊、低雾度，页面纹理/背景动效透得出来；不是 30px 磨砂。
2. **边缘透镜**：在活动表面边缘 8–26px 的 bevel 带内，背景内容发生可见位移；中心区域基本不扭曲。
3. **白色镜面边**：1px 左右的白色环形高光，外加上缘内高光和下缘内侧暗影；没有彩色色散边。
4. **悬浮层次**：外侧软阴影 + 细暗边，卡片/弹窗从内容上“浮起来”，但不靠堆叠不透明填充。
5. **交互光**：指针在表面上移动时，高光弧段角度变化；hover/focus 时活动表面获得透镜；reduced-motion 下静止。
6. **统一覆盖与诚实降级**：所有玻璃表面共享同一材质；不支持透镜或性能不足时降级为 `liquid-body`（保留清透材质、镜面边、阴影），不静默退回 `frost`。

---

## 3. 开源实现横向对比

> Star 数为 2026-12-19 通过 GitHub API 读取的近似量级；仓库状态会变化，引用时请以链接为准。

| 仓库 | License | Star 量级 | 实现原理 | 浏览器支持 | 已知性能 / 限制 | 可借鉴 / 不借鉴 |
|---|---|---:|---|---|---|---|---|
| [rdev/liquid-glass-react](https://github.com/rdev/liquid-glass-react) | MIT | 约 6.5k（6,538） | React 组件；Canvas 生成位移图；SVG 内 3 路 `feDisplacementMap`（R/G/B 分别偏移）做色散，再 `feColorMatrix` + `feBlend`；容器上 `backdrop-filter: blur/saturate`，内部 warp 层加 `filter: url(#)`；指针驱动弹性缩放 | README 明确：Safari / Firefox 只部分支持，**位移不可见** | 滤镜图很长（3 次位移 + 多次矩阵/混合），成本高；最后代码 push 2025-06-13，25 个 open issue；默认带色散 | 借鉴指针响应与高光思路；**不借鉴** 默认 RGB 色散（本仓库已实测边缘泛色），也不直接照搬重滤镜图 |
| [shuding/liquid-glass](https://github.com/shuding/liquid-glass) | MIT | 约 1.25k（1,252） | 单文件 JS：Canvas 生成圆角矩形 SDF 位移图，`feImage` + `feDisplacementMap`，`backdrop-filter: url(#id) blur(0.25px) contrast(1.2) brightness(1.05) saturate(1.1)` | 依赖 `backdrop-filter: url()`，折射仅 Chromium；其余浏览器只剩模糊 | 每次鼠标移动重算整张位移图；固定 300×200 演示件；无生产 API | 本仓库 `liquid-filter.ts` 的直接思想来源；**保留** SDF + 单次位移，**补上** 缓存、几何重建和降级 |
| [naughtyduk/liquidGL](https://github.com/naughtyduk/liquidGL) | MIT（`LICENSE` 明确只覆盖 `scripts/`、`package/`，`assets/` 排除） | 约 1.15k（1,148） | WebGPU → WebGL2 → WebGL1 → CSS 自动降级；用自带离屏光栅器把页面抓成纹理，再在 shader 里做真实折射、色散、高光、着色、流体交互 | 现代浏览器 WebGPU/WebGL；最终 CSS fallback | 目标必须是 fixed/sticky；动态元素（GSAP/CSS 动画）需要 `registerDynamic`；README 自述 CSS 动画折射不支持；整页快照 `resolution` 默认 2.0，内存/带宽高；多镜头共享 canvas | 借鉴折射/高光/色散参数模型与降级链；**不移植**全量运行时：无法在不改宿主 DOM 的前提下覆盖流式聊天与设置页卡片 |
| [dashersw/liquid-glass-js](https://github.com/dashersw/liquid-glass-js) | MIT | 约 2.0k（1,974） | WebGL2 shader：`html2canvas` 抓页面截图做纹理，13×13 高斯采样，边缘/rim/base 三层折射；提供 Container/Button 类 | 宣称 Chrome/Firefox/Safari/Edge；依赖 WebGL2 与全局 html2canvas | 截图是静态的，动态内容/滚动会过期；需要外部 html2canvas；最后 push 2025-06-12，README 仍列性能/无障碍为 roadmap | **不用于本插件**；作为“截图纹理方案会过期”的反例 |
| [samasante/liquid-glass](https://github.com/samasante/liquid-glass) | MIT | 约 0.7k（701） | React 无头组件；在**被包裹的 DOM 元素**上用 `filter: url(#)`，R/G 编码位移、B 编码高光，3 路 RGB split；支持 `refract` 传入要折射的节点，做复制层；Safari 专用 1×/ID 递增/按形状重建 | 包裹内容在 Chrome/Safari/Firefox 可折射；但任意背景（不包裹）的实时折射仍依赖 `backdrop-filter: url()`，仅 Chromium；Safari/Firefox 需复制一份内容 | README 自述 SVG 滤镜 GPU 密集、超大镜头/多实例会掉帧、超宽面板会“椭圆化”；复制模式需要维护副本 | **借鉴** SDF 参数、Safari 修复经验、以及“降级而不是假折射”的产品说明；**不借鉴**复制 DOM 的路线（宿主 DOM 基线不允许） |

**横向结论：**

- 所有“背景实时折射”方案最终都绕不开两条路：**Chromium 的 `backdrop-filter: url()`**，或 **复制/截图后对副本做 `filter`/WebGL**。
- 复制/截图路线无法满足本插件的三个硬约束：宿主 DOM 不可改、流式内容不能过期、项目卡片/设置页数量多且滚动频繁。
- 因此本插件应继续走“**CSS 材质 + Chromium SVG 背景透镜 + 非 Chromium 液态材质降级**”，而不是引入 WebGL 运行时。
- 若移植任何 MIT 代码片段，需在 `NOTICE` 中保留原作者版权与许可文本；`liquidGL` 的 assets 明确不可复用。

---

## 4. 结合本插件的可行性判断

### 4.1 各方案能覆盖的表面

| 表面 | 识别方式 | 方案 A：CSS 材质（清透填充 + 镜面边 + 阴影） | 方案 B：SVG `backdrop-filter` 透镜 | 方案 C：包裹/filter 或复制 DOM | 方案 D：WebGL/WebGPU 快照 | 主要限制 |
|---|---|---|---|---|---|---|
| 插件浮层：`.vx-popover`、`.vx-dialog`、`.vx-toast` | 插件自有 class | 全量覆盖 | 顶层浮层可覆盖；需非 nested、非 blocked、面积 ≤ 1.2M | 仅能包裹自身内容，不能折射背后任意宿主内容 | 可做但需快照 | 同一时刻最多 1 个浮层透镜；与 hover 卡片二选一 |
| 插件设置页 `.vx-settings-page` | 插件自有 class | 全量覆盖；若在宿主玻璃面板内保持“不叠填充、不叠滤镜” | 视作大表面：默认不整面透镜；若独立文档且无宿主面板，可评估只做边缘/不透镜 | 不适用 | 不适用 | 文字密集，按 Regular 语义；不能和宿主面板叠两层材质 |
| 设置页内卡片/项目卡片 | `.vx-card`、宿主 `data-vx-glass="card"` | 全量覆盖 | hover/focus 时可拿 1 个透镜；静止时不做 | 不适用（复制卡片会破坏 DOM/可访问性） | 不适用 | 不能同时给多个卡片透镜；祖先有真实 `backdrop-filter` 时不能做 |
| 宿主设置弹窗/面板 | 角色 `dialog` + 面积分类为 `panel`/`dialog` | 全量覆盖 | 作为顶层浮动可评估；大面板建议只保留材质，不占透镜预算 | 不适用 | 不适用 | 若在独立文档，`glass-coordination.ts` 目前 `fills: []`，扫描不到宿主表面，需补 |
| 宿主菜单/提示/Toast | `role=menu/listbox/tooltip/alertdialog`、`data-menu-material` | 全量覆盖 | 顶层可覆盖；与下方玻璃面板重叠时，顶层拿透镜、下层丢掉 | 不适用 | 不适用 | 不能叠玻璃；多级菜单同时打开时只给最上层 |
| 项目卡片/会话卡片（宿主） | 颜色扫描命中 `--dsw-alias-card-fill` 等 | 全量覆盖 | hover/focus 透镜；静止材质 | 不适用 | 不适用 | 颜色采样可能漏掉渐变/非 token 背景；需要真实 DOM 审计并补识别 |
| 输入框 | 颜色扫描 `input` + 含 textbox | 全量覆盖 | 聚焦时可拿 1 个透镜；静止不透镜 | 不适用 | 不适用 | 聚焦时仍需保证文字清晰；不能遮挡光标/选区 |
| 侧栏 | 面积/位置分类 `sidebar` | 全量覆盖（清透填充 + 边光 + 内侧阴影） | **不做整面滤镜**：会成为 fixed 子元素的 containing block，导致折叠按钮位移；还会糊掉页面背景动效 | 不适用 | 不适用 | 可评估 P1 的窄条伪元素透镜，但必须先证明不覆盖内容、不抢伪元素、不掉帧 |
| 中心面板/全屏框架 | `panel` / `surface` | 全量覆盖；框架只改填充，不加滤镜 | 不做 | 不适用 | 不适用 | 全屏框架本来就不该有滤镜；面板过滤会糊背景动效 |
| 嵌套玻璃（设置页在宿主面板内、卡片在面板内） | `hasGlassAncestor` / 实际 `backdrop-filter` 祖先 | 内层保持透明/无第二层填充 | 仅最上层可做；若祖先只有材质、没有实际滤镜，可评估允许一个后代透镜 | 不适用 | 不适用 | 真实 `backdrop-filter` 祖先会建立 backdrop root，子级采样的是父级组合，变暗且不可控 |

### 4.2 宿主 DOM / 层级 / 滚动容器造成的硬限制

1. **`backdrop-filter: url()` 仅 Chromium 系支持。** Safari/WebKit 的加速滤镜不支持 SVG filter；Firefox 也不支持 `backdrop-filter: url()`。这不是参数问题，是平台能力边界（WebKit bug 297770；多个开源库的 README 均有相同说明）。
2. **祖先滤镜/透明度/遮罩会截断背景采样。** `backdropRootBlocked()` 已检查 `backdrop-filter`、`filter`、`opacity < 1`、`mask-image`、`clip-path`、`mix-blend-mode` 与相关 `will-change`。这些祖先之下的表面即使强行加透镜，也只能采样父级组合，结果发灰/发暗，必须降级为材质。
3. **侧栏和中心面板不能加整面 `backdrop-filter`。** 宿主把侧栏折叠按钮 `position: fixed` 放在侧栏内部；滤镜会让侧栏成为 fixed 子元素的 containing block，按钮会偏移（仓库已有 live 记录）。同时面板滤镜会把页面背景动效抹掉。因此这两个表面只能用填充/边光/阴影。
4. **独立设置文档可能没有宿主表面。** `glass-coordination.ts` 只在 `pageRef` 的 ownerDocument 与主文档不同且 `glassOn` 时同步，并传 `fills: []`、`hostSurfaces: false`。若桌面端设置页确实是独立文档，宿主面板/卡片不会被扫描；需要先确认真实结构，必要时把 token fills 传入该文档的同步。
5. **宿主表面发现依赖颜色，不是选择器。** 宿主类名是构建哈希，所以 `scanHostSurfaces()` 用 14×9 网格 + `elementsFromPoint` + 计算背景色匹配 token 填充，浮动层才用 role/data 属性。渐变背景、被遮挡的卡片、极小的卡片（<24px）或不在网格命中点上的卡片会漏检。项目卡片必须用真实 DSH DOM 做一次覆盖审计。
6. **伪元素不是无限资源。** 镜面边需要 `::after` 或 `::before`；若宿主两个伪元素都被占用或元素是 `position: static`，`rimPseudoFor()` 会返回 `none`。这类表面只能靠填充和阴影表达，或评估不覆盖宿主伪元素的替代方案（不能破坏宿主装饰）。
7. **DOM 基线约束。** 不能为了折射包裹宿主节点、克隆卡片、插入 canvas 或改变滚动容器结构；只能使用既有属性/内联样式和伪元素。这直接排除了“包裹 DOM 的 filter 方案”和“WebGL 快照方案”作为全量实现。

### 4.3 推荐的混合架构

#### 层 A：全表面液态材质（P0）

保持 `--vx-mat-fill` / `--vx-mat-filter` / `--vx-mat-shadow` / `--vx-rim*` 的继承体系，但把液态配方改成“清透 + 低模糊 + 强边光”，与磨砂明显分层：

| 参数 | 磨砂 frost（保持） | 液态 liquid（建议起始值，验收时校准） |
|---|---|---|
| 小浮层/弹窗的透镜后模糊 | 30px（无透镜） | **0–2px**（不要 10px；用填充与边光保证可读性） |
| 卡片/输入框 | 14px blur | 1.5–2.5px blur + hover/focus 透镜 |
| 侧栏/面板 | 无 blur 或很轻 | 无 blur（只保留填充、边光、内侧阴影） |
| 填充透明度（浅色） | 约 0.56–0.62 浮层、0.50 卡片 | 约 0.28–0.42，按文字密度分档 |
| 填充透明度（深色） | 约 0.56–0.62 浮层、0.30–0.40 卡片 | 约 0.26–0.40，按文字密度分档 |
| 噪点 | 有（monochrome grain） | 无 |
| 镜面边 | 无 | 1px 白色环 + 顶部内高光 + 底部内侧暗影 |
| 外侧阴影 | 中等 | 更柔、更宽，配合细暗边提升“悬浮感” |

注意：以上是设计起点，不能直接当成最终值。必须用现有 `scripts/glass-visual.mjs` 的 A/B 截图与真实文字对比度校准，尤其防止清透后文字对比度低于 4.5:1。

#### 层 B：受控透镜策略（P0/P1）

保留 `GLASS_MAX_LIQUID_SURFACES = 2` 与 `GLASS_MAX_LIQUID_PIXELS = 1_200_000`，但修改候选规则：

1. **主透镜（最多 1 个）**：最上层的浮动表面（popover / dialog / menu / tooltip / alertdialog / data-menu-material / 插件浮层），排除 `surface` 类型、全屏框架、超大面板、被真实滤镜祖先阻断的表面。
2. **交互透镜（最多 1 个）**：当前 hover 或 focus 的 `card` / `input`（包括项目卡片、设置卡片），前提是：
   - 与主透镜不重叠，或由交互透镜临时接管（指针进入卡片时，外层浮层让出透镜，离开后恢复；需防抖，避免闪烁）；
   - 没有真实 `backdrop-filter` 祖先；
   - 面积在预算内。
3. **材质面（不限数量，但不占滤镜）**：其余所有被标记表面；只做层 A，不写 `backdrop-filter: url()`，不进入 `#vx-glass-defs` 的滤镜引用。
4. **嵌套判定修正**：把“祖先带 `data-vx-glass`”与“祖先有实际 `backdrop-filter`”分开。只有后者才是真正的 backdrop root 阻断；前者若只有材质填充，应允许内部单个活动透镜（但绝不允许父子同时持滤镜）。
5. **状态命名**：建议显式区分 `frost` / `liquid-body` / `liquid`（有透镜）/ `off`，并写入 `data-vx-glass-mode`；不要再把无透镜液态叫 `liquid-blur` 或退回 `frost`。旧测试若断言 `liquid-blur`，需要同步迁移。
6. **位移之后不再重模糊**：`liquidFilterChain()` 改为 `url(#id) blur(0–2px) saturate(1.6) brightness(1.04)`；大面板是否去掉 `url()` 取决于面积与是否被遮罩覆盖。当前“小浮层 blur(10px)”必须删除或降到不掩盖透镜的量级。
7. **几何与缓存**：保留 `liquidGeometry()`、240k 像素地图上限、8 个 LRU；在 `ResizeObserver` 稳定后重建。指针移动只更新 CSS 变量，不重建地图。

#### 层 C：光与形状（P0/P1）

- 指针高光：保留 `--vx-light-x / -y / -angle`；`pointermove` 只在命中表面时通过 rAF 更新；触摸/无指针时使用固定的左上高光；`prefers-reduced-motion` 下不追随、不启用过渡。
- 镜面环：只使用白色到透明的渐变，不加青/粉色散；环的角度与指针位置一致。
- 形状：宿主表面沿用宿主 `border-radius`；SDF 读取实际圆角（至少 `borderTopLeftRadius`，理想是四角一致或胶囊 `min(w,h)/2`）；`corner-shape: squircle` 只作为插件自有表面的渐进增强，P1 再评估。

#### 层 D：降级链（P0）

```
T0 无可视背景滤镜 / prefers-reduced-transparency → 不透明实色（现有 --vx-opaque-fill）
T1 仅支持 backdrop-filter: blur（Safari/Firefox）→ liquid-body（清透填充 + 镜面边 + 阴影，无位移）
T2 Chromium + GPU 预算内 → liquid（1 主透镜 + 1 交互透镜，最多 2 个）
T3 低端/帧率不足 → 自动退回 liquid-body（保留材质，不退回 frost）
```

- 浏览器能力检测继续用 `CSS.supports('backdrop-filter', 'url(#…)')`，但只决定“能否透镜”，不决定“是不是液态”。
- 性能降级建议用真实帧时间：仅在有透镜且页面可见时采样 60 帧；若平均帧间隔 > 24ms 持续 1 秒，先移除交互透镜，再移除主透镜，写 `liquid-body`；避免在 20ms 附近反复抖动（需冷却时间或本次会话不再自动恢复）。
- `prefers-contrast: more` 下提高填充 alpha 与边线对比；`prefers-reduced-transparency` 下强制 T0；`prefers-reduced-motion` 下禁用指针追随动画和弹性，保留静态材质/静态透镜或直接 T1（产品可二选一，推荐保留静态透镜但不动）。

### 4.4 性能预算

| 指标 | 预算 |
|---|---|
| 目标刷新率 | 60fps（桌面 Chromium / DSH Desktop） |
| 帧率 | 1280×822 与 1920×1080，DPR 1/2：平均 ≥ 58fps；p95 帧间隔 ≤ 20ms；>33ms 长帧占比 ≤ 1% |
| 长任务 | 稳态 10 秒滚动/背景动效：0 个 >50ms 长任务；打开设置/弹窗：最多 1 个，且 ≤ 100ms；TBT ≤ 50ms/10s |
| 透镜上限 | 同时存在 `data-vx-glass-mode="liquid"` 的表面 ≤ 2；1 主 + 1 交互；互不重叠；`surface`/`sidebar`/`panel` 为 0 |
| 滤镜定义 | 每文档同时引用的滤镜 ≤ 2；LRU ≤ 8；单张位移图 ≤ 240k 像素；地图重建必须去抖（adaptive resize settle 现有 160ms） |
| 与 frost 对比 | 液态平均帧率不低于磨砂的 90%，或差值 ≤ 3fps；不得出现持续 >50ms 卡顿 |
| 低端降级 | 4× CPU 节流 + 1280×822 下，触发降级后透镜数降为 0，`data-vx-glass-mode` 变为 `liquid-body`，页面仍可操作且不崩溃；降级后平均帧率 ≥ 30fps（参考机） |
| 动画/空闲 | 无玻璃相关的常驻 rAF；只有指针移动或背景渲染时才有帧工作；reduced-motion 下无玻璃动画 |
| 内存 | 位移图 data URL 与滤镜节点受 LRU 限制；切换主题/模式后旧滤镜被清理；不随打开/关闭弹窗线性增长 |

现有的“最多 2 个位移滤镜”上限不要轻易提高：仓库已有实测记录，第三个 SVG 位移 backdrop 会让 Chromium 停止出帧；开源库也普遍报告 SVG filter 是 GPU 密集操作。若未来要提高到 3 个，必须先完成新的真实浏览器测量。

---

## 5. 统一设置的产品语义

### 5.1 方案对比

| 方案 | 优点 | 缺点 | 建议 |
|---|---|---|---|
| 一个开关 + 一档强度（单一材质，强度滑杆/档位） | UI 最简 | 仍然把“液态”降级成“更强/更弱”，正是当前失败模式；无法表达磨砂 vs 透镜两种不同光学行为；已有 `glassMode` 用户的选择无处安放 | 不采用 |
| **一个开关 + 两档材质（磨砂 / 液态）** | 语义清晰；与现有 `glassMode` 一一对应；可验收、可降级；保留用户既有选择 | 多一个分段控件 | **推荐** |
| 开关 + 两档 + 连续强度 | 可调空间大 | 参数组合爆炸；文字对比度/性能难以验收；容易再次滑向“强度=模糊” | P2 再考虑，P0 不做 |

### 5.2 界面结构

```
玻璃效果   [开关]
  材质     [磨砂] [液态]        （仅开启时显示）
  说明：液态玻璃使用清透玻璃体、白色镜面边与指针高光；
        弹窗、菜单和悬停/聚焦的卡片会折射背后内容。
        当前浏览器不支持背景折射时，保留清透材质与高光，不显示边缘位移。
```

- 删除独立的“全局界面玻璃”开关；`玻璃效果` 开启即覆盖插件表面与宿主表面。
- 现有“未开启背景动效时自动铺静态柔光”的说明保留，但改成中性描述，不暴露实现细节。
- 关闭玻璃时，所有表面回到宿主原生填充；不保留任何液态残留。

### 5.3 配置兼容与迁移

保留现有字段，不重命名枚举：

| 旧状态 | 新语义 | 处理 |
|---|---|---|
| `glass: false` | 关闭 | 原样保留；不标记任何玻璃表面 |
| `glass: true, glassMode: 'frost'`（或缺失） | 磨砂，覆盖全部界面 | 与当前默认一致；缺失/非法 `glassMode` 规范化为 `'frost'` |
| `glass: true, glassMode: 'liquid'` | 液态，覆盖全部界面 | 保留用户选择；浏览器不支持透镜时解析为 `liquid-body`，不改成 frost |
| `glass: true, globalGlass: false` | 旧版“仅插件玻璃” | **推荐兼容方案**：保留隐藏兼容位（如 `glassHost: false`），不突然改变宿主外观；设置页显示一行说明“当前沿用旧版仅插件玻璃，重新开启玻璃效果后统一覆盖全部界面”。用户下次操作玻璃开关/材质时清除该位，进入全表面统一。**备选**：忽略 `globalGlass`，直接升级为全表面；行为更干净，但属于可见变更，需产品确认。 |
| `globalGlass` 缺失 | 新默认：全表面 | 与当前 `DEFAULT_CONFIG.globalGlass: true` 一致 |
| 新版本写入 | 未删除 `globalGlass` 字段 | 为了降级兼容，保留并写 `true`（或保留旧值仅在兼容位场景）；不要让旧版本读到缺失字段后误解 |

其他要求：

- 默认值保持 `glass: true`、`glassMode: 'frost'`，避免升级后默认切到高成本/高争议的液态。
- `normalizeCfg()` 应显式校验 `glassMode` 属于 `'frost' | 'liquid'`，非法值归一到 `'frost'`；当前通用字符串分支会保留任意字符串，建议修正。
- 备份导入/导出沿用 `normalizeCfg()`，旧备份可恢复；恢复后按上表迁移。

### 5.4 默认可访问性

- **默认**：`glass: true`（总开关）、`glassMode: 'frost'`；液态不强制默认。
- **`prefers-reduced-transparency: reduce`**：所有玻璃表面使用 `--vx-opaque-fill`，移除 `backdrop-filter` 与透镜；保留用户配置，不写回 false。
- **`prefers-reduced-motion: reduce`**：禁用指针追随高光动画、弹性/缩放和过渡；保留静态材质；透镜可保留静态或降为 `liquid-body`，推荐保留静态但不动。
- **`prefers-contrast: more`**：提高填充 alpha、边光和文字对比；必要时液态降为磨砂语义的实色/高不透明度。
- **不支持 `backdrop-filter` 或浏览器不支持 URL filter**：不呈现“假折射”；给出一次性/设置内提示，说明已降级为无位移的液态材质。
- **键盘焦点**：hover 透镜不能是唯一发现方式；`:focus-visible` 同样触发交互透镜；焦点环不能被子元素/伪元素遮挡。

---

## 6. 验收标准

### 6.1 液态 vs 磨砂的可见差异（像素/交互）

使用 `scripts/glass-visual.mjs`（建议扩展真实 DSH 页面采样）在 1280×822、条纹/文本混合背景、浅色与深色两套主题下比较 `off / frost / liquid`：

| 验收项 | 通过标准 |
|---|---|
| 边缘带高频纹理 | 同一表面边缘带（外圈 12–16px）的相邻像素亮度差均值：液态 ≥ 磨砂的 1.5 倍；条纹背景下建议 ≥ 2 倍 |
| 背景位移 | 液态边缘带相对 `off` 的像素位移/相位偏移 ≥ 3px；磨砂边缘带不得出现定向位移（仅模糊） |
| 镜面高光 | 液态边缘带存在可测的白色亮环：最高亮度相对内侧同位置提升 ≥ 12 luma；磨砂伪元素无亮环（`content: none` 或 `--vx-rim: none`） |
| 高光随指针 | 指针从左上移动到右下（≥ 200px），液态高光弧段中心角度变化 ≥ 45°；磨砂无变化 |
| 中心清晰度 | 液态中心区域高频纹理保留率 ≥ 磨砂的 1.3 倍；不能出现“中心也糊、只有透明度不同” |
| 色散 | 液态边缘不得出现青/粉色边（RGB 通道边缘不应有可测的彩色分离）；只允许中性白高光 |
| 材质覆盖 | 所有下表表面在液态下至少满足：清透填充、边光/内阴影、外侧软阴影；无透镜表面也必须与磨砂在边缘与中心清晰度上可区分 |

### 6.2 表面覆盖清单

| 表面 | 液态期望（P0） | 验收方式 |
|---|---|---|
| 设置页（宿主设置弹窗/面板） | 材质 + 边光 + 阴影；不叠第二层填充；顶层且预算内时可有 1 个主透镜，否则只做材质 | 真实 DSH 设置页截图 + `data-vx-glass*` 检查 |
| 设置页卡片 `.vx-card` | 材质 + 边光 + 内阴影；hover/focus 时最多 1 个交互透镜；静止不透镜 | 截图对比；hover 后 `data-vx-glass-mode="liquid"` 计数 ≤ 1 |
| 项目卡片 / 会话卡片（宿主） | 静止：液态材质 + 边光；hover/focus：1 个交互透镜 | 真实 DSH 项目页审计；若扫描未命中，先修识别再验收 |
| 对话弹窗 `.vx-dialog` / 宿主 `role=dialog` | 顶层浮动：主透镜；被遮挡/嵌套/超大：材质 + 边光 | 截图；`liquid` 计数与重叠检查 |
| 浮层 `.vx-popover` / 菜单 / 提示 / Toast | 顶层：主透镜；与玻璃面板重叠时只给最上层 | 截图；重叠测试；关闭后无滤镜/监听泄漏 |
| 侧栏 | 液态材质 + 边光 + 内侧阴影；**根元素无 `backdrop-filter`**；折叠按钮位置与关闭玻璃时偏差 ≤ 1px | 计算样式断言 + 按钮 `getBoundingClientRect()` 对比 |
| 中心面板 / 全屏框架 | 材质（框架仅填充）；无 `backdrop-filter`；背景动效不被糊掉 | 计算样式断言 + 背景动效对比度 |
| 输入框 | 材质；focus 时可拿 1 个交互透镜；文字/光标清晰 | focus 截图 + 输入测试 |
| 嵌套/玻璃叠玻璃 | 同一视觉栈只有 1 个实际滤镜；内层保持透明/无第二层填充 | 检查 `data-vx-glass-mode="liquid"` 数量与祖先滤镜 |
| Safari / Firefox | 液态解析为 `liquid-body`，不是 `frost`；有边光/材质，无 URL 滤镜 | 浏览器能力探测 + 计算样式断言 |
| 独立设置文档 | 插件设置页材质正常；若文档内有宿主表面，需能扫描到（修正 `fills: []`） | Desktop 形态探针/真实环境检查 |

### 6.3 性能与长任务（真实浏览器）

测试矩阵：Chromium / DSH Desktop，1280×822 与 1920×1080，DPR 1 与 2（至少 DPR 1 全量，DPR 2 抽测），浅色/深色，背景动效开启。

场景：空闲 5s → 会话滚动 5s → 打开设置页 5s → 打开对话弹窗/菜单 5s → 悬停卡片 3s。

通过标准：

- 平均 fps ≥ 58；p95 帧间隔 ≤ 20ms；p99 ≤ 33ms；>33ms 长帧 ≤ 1%。
- 稳态 10s：`PerformanceObserver('longtask')` 记录 0 个 >50ms 任务；打开设置/弹窗最多 1 个，且 ≤ 100ms；TBT ≤ 50ms。
- 液态相对磨砂的平均 fps 下降不超过 10%，或差值 ≤ 3fps。
- 任意时刻 `[data-vx-glass-mode="liquid"]` ≤ 2；`#vx-glass-defs filter` ≤ 8（LRU 上限）；关闭弹窗后滤镜引用与监听不残留。
- 滚轮/侧栏切换/拖拽窗口时无帧停顿；地图重建不在滚动帧内发生（可用 Performance trace 检查）。

### 6.4 低端与降级

- 4× CPU throttle + 1280×822：若连续采样触发降级，2 秒内 `liquid` 计数归 0、状态为 `liquid-body`；界面可操作，无 JS 错误，无 >100ms 长任务。
- 强制 `CSS.supports('backdrop-filter','url(#x)') === false`：所有液态表面为 `liquid-body`，不出现 `frost` 解析结果。
- `prefers-reduced-transparency: reduce`：无 `backdrop-filter`，填充为 `--vx-opaque-fill`。
- `prefers-reduced-motion: reduce`：无玻璃相关 CSS 动画/过渡；指针移动不触发玻璃 rAF；静态高光保留。
- `prefers-contrast: more`：主要文字对比度不低于 4.5:1（大字号/图形 ≥ 3:1），半透明表面上实测。

### 6.5 DOM 基线不变范围

- **宿主 DOM**：零新增/删除节点；零 class/id/role/text 变更；不包裹卡片、不克隆 DOM、不插入 canvas、不改滚动容器。
- **允许的宿主变更**：仅玻璃引擎既有职责范围内的 `data-vx-glass`、`data-vx-glass-float`、`data-vx-glass-mode`、`data-vx-glass-rim` 属性，以及 `backdrop-filter` / `-webkit-backdrop-filter` / `--vx-light-*` 等内联样式；新增的透镜/镜面只允许通过伪元素和 CSS 实现。
- **插件自有 DOM**：除设置页外观区因合并开关而必然调整的控件外，其余弹窗/浮层/卡片结构保持；设置页控件调整需显式更新 `settings-appearance` 基线。
- **验证方式**：`node scripts/dom-snapshot.mjs` 在 DSH 0.3.0-rc.4 上比较 30 个快照；建议给脚本增加对 `data-vx-glass*` 与玻璃相关内联样式的白名单归一化，归一化后除 `settings-appearance` 外必须 0 difference；结构（tag/children/class/text）差异必须为 0。
- **禁止项**：不能因覆盖卡片而把宿主 `div` 改成 `filter: url()` 包裹结构；不能修改宿主 `position`/`overflow`/`border-radius`；不能修改 `z-index` 层级来抢层级。

---

## 7. 实现优先级与风险

### 7.1 优先级

**P0 — 让液态真正不同，并统一入口**

1. **校准液态材质**：去掉透镜后的 10px 重模糊；降低液态填充雾度；加强白色镜面环、顶部内高光、底部内阴影、外侧软阴影；用 `glass-visual` + 对比度测试定稿。
2. **修正透镜策略**：保留 ≤2；新增 hover/focus 卡片/输入框透镜；区分“材质祖先”与“实际滤镜祖先”；主浮层与交互透镜不重叠；状态改为 `frost / liquid-body / liquid`。
3. **修复回退语义**：不支持 URL filter 时解析为 `liquid-body`，不是 `frost`；在设置页给出明确说明。
4. **统一设置**：删除独立 `全局界面玻璃` 控件；总开关 + 磨砂/液态两档；实现第 5.3 节迁移；`normalizeCfg` 校验 `glassMode`。
5. **覆盖补齐**：设置页/设置卡片、项目卡片（先真实 DOM 审计）、宿主对话框、浮层、侧栏、输入框；侧栏/面板/框架强制无 `backdrop-filter`；检查独立设置文档 `fills`。
6. **验收工具**：扩展 `scripts/glass-visual.mjs` 统计边缘带对比度/高光/位移；新增或扩展性能脚本采集 fps、p95、长任务；扩展 `tests/glass-policy.spec.ts`、`glass-filter.spec.ts`、`styles.spec.ts`、`dom-snapshot` 白名单。

**P1 — 让体验更接近 Liquid Glass，但不冒进**

1. 交互透镜的指针调度：进入/离开防抖，避免 hover 与主透镜反复切换；键盘 `:focus-visible` 同权。
2. 侧栏窄条伪元素透镜的可行性实验（仅当不占用宿主伪元素、不盖文字、不触发 fixed 按钮偏移、测量通过才保留；否则明确不做）。
3. 插件自有表面的 `corner-shape: squircle` 渐进增强与 SDF superellipse 对齐（仅 Chromium 支持时启用，失败回退圆角）。
4. `prefers-contrast: more`、reduced-motion、低端帧率降级的完整自动化测试。
5. 独立设置文档/多文档同步的 `fills` 传递与真实 Desktop 探针。

**P2 — 可选增强**

1. 对插件自有引导页/演示组件评估 WebGL/WebGPU 折射（不用于宿主表面，不改变 DOM 基线）。
2. 可选的“透度/厚度”档位（仍不暴露连续滑杆，避免参数爆炸）。
3. 插件自有弹窗内的 scroll edge effect、materialize 入场（从无透镜渐变到透镜）等动效；必须遵守 reduced-motion。

### 7.2 风险与应对

| 风险 | 影响 | 应对 |
|---|---|---|
| Chromium 之外无法对任意背景做实时折射 | Safari/Firefox 用户认为“液态没效果” | 明确 `liquid-body` 语义；保留清透填充、白色镜面边、阴影；设置页说明；不用“假折射”代替 |
| 去掉 10px 模糊后文字对比度下降 | 设置页/弹窗可读性投诉 | 使用 Regular 语义；按文字密度分档填充 alpha；必要时加局部暗化层；对比度自动化验收；必要时保留 2–4px 模糊而不是 10px |
| 第三个位移滤镜导致掉帧 | 打开多层浮层或悬停卡片时卡死 | 严格 ≤2；悬浮主透镜与交互透镜互斥/不重叠；运行时帧时间降级；真机测量后不放宽 |
| 宿主 DOM/类名变化 | 卡片/弹窗扫描漏检或误标 | 只用颜色 token + role/data 属性，不引入哈希类名；每个 DSH 版本跑真实 DOM 审计；漏检时补稳定属性而非硬编码类名 |
| 侧栏/面板加滤镜导致 fixed 按钮错位或背景糊掉 | 已知回归 | 禁止在侧栏/面板/框架根元素加 `backdrop-filter`；相关规则加入单测与桌面探针 |
| 设置页独立文档无宿主表面 | 设置页覆盖不全 | 检查 `glass-coordination.ts` 的 `fills: []`；把 token fills 传入独立文档同步（若确有必要） |
| 旧 `globalGlass: false` 迁移引起争议 | 升级后界面突然变化或设置丢失 | 推荐隐藏兼容位 + 设置页说明；把“忽略旧值直接全表面”作为需产品确认的备选；保留 `globalGlass` 字段利于降级 |
| 移植 MIT 代码的许可合规 | 发布风险 | 只移植算法并保留版权声明；更新仓库 `NOTICE`；不复制 `liquidGL` assets；不引入不具备明确许可的片段 |
| DOM 基线被破坏 | 宿主兼容性/测试失败 | 只使用属性/内联样式/伪元素；禁止包裹、克隆、canvas；`dom-snapshot` 白名单只放行玻璃属性，结构差异必须为 0 |

---

## 8. 参考链接

### Apple 官方

- [Meet Liquid Glass — WWDC25 Session 219](https://developer.apple.com/videos/play/wwdc2025/219/)
- [Human Interface Guidelines: Materials](https://developer.apple.com/design/human-interface-guidelines/materials)
- [Get to know the new design system — WWDC25 Session 356](https://developer.apple.com/videos/play/wwdc2025/356/)
- [Adopting Liquid Glass](https://developer.apple.com/documentation/TechnologyOverviews/adopting-liquid-glass)
- [Applying Liquid Glass to custom views](https://developer.apple.com/documentation/SwiftUI/Applying-Liquid-Glass-to-custom-views)
- [GlassEffectContainer](https://developer.apple.com/documentation/swiftui/glasseffectcontainer)

### 开源实现与浏览器资料

- [rdev/liquid-glass-react](https://github.com/rdev/liquid-glass-react)
- [shuding/liquid-glass](https://github.com/shuding/liquid-glass)
- [naughtyduk/liquidGL](https://github.com/naughtyduk/liquidGL)
- [dashersw/liquid-glass-js](https://github.com/dashersw/liquid-glass-js)
- [samasante/liquid-glass](https://github.com/samasante/liquid-glass)
- [MDN: backdrop-filter](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/backdrop-filter)
- [MDN: corner-top-left-shape](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/corner-top-left-shape)
- [WebKit Bug 297770: filter: url() ignored when backdrop-filter applied](https://bugs.webkit.org/show_bug.cgi?id=297770)

### 本仓库相关文件与脚本

- `src/client/glass/glass-engine.ts`
- `src/client/glass/glass-policy.ts`
- `src/client/glass/glass-apply.ts`
- `src/client/glass/glass-tokens.ts`
- `src/client/glass/glass-coordination.ts`
- `src/client/glass/host-surfaces.ts`
- `src/client/glass/liquid-filter.ts`
- `src/client/styles.ts`
- `src/client/appearance/painter.ts`
- `src/client/ui/appearance-controls.tsx`
- `scripts/glass-visual.mjs`
- `scripts/dom-snapshot.mjs`
- `tests/glass-policy.spec.ts`
- `tests/glass-filter.spec.ts`
- `tests/styles.spec.ts`
