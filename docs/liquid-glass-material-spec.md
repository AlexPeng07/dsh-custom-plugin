# 液态玻璃材质规范评审：设置页左缘硬边 / 断层

日期：2026-12-19
范围：用户附图（333×719 裁切，浅色主题、液态玻璃）+ 当前 `src/client` 材质实现只读核对。未运行应用、未修改源码。
说明：Apple 未公开 Liquid Glass 的 CSS/SVG 数值；第 3 节参数是按观感原则推导的工程规范，不是 Apple 官方规格。

## 1. 成因排序与判别

### 1.1 先看结论

- 放大图确认：红框处的竖线是**设置面板外缘**（圆角与“外观”标题同属一张面板，内容距左缘约 16px），不是内容错位。
- 这条边由三件事叠出来：**面层填充的亮度台阶**（左灰右白）+ **约 0.5px 暗环** + **1px 近白高光**。在 2px 内完成了“暗—亮—面”的过冲。
- **前两项是共因**：只降 fill，仍会剩一条亮描边；只去掉 rim，仍会剩一块白板边界。必须一起改。
- 从代码路径看，更深一层是**材质所有权被拆散**：宿主面板承担 fill / rim，`.vx-settings-page` 被清空 background / shadow / filter，`.vx-card` 又叠一层 0.58 白。没有单一元素对“一整块玻璃”的填充、边缘、阴影负责，于是边是边、面是面。

### 1.2 附图读数与历史代码证据（改动前快照）

截图像素读数（仅用于判断方向与量级，不能直接换算成精确 CSS px）：

| 采样 | 外侧 | 暗线 | 亮线 | 面内 | 读数 |
| --- | --- | --- | --- | --- | --- |
| 左缘 y=300 | x=164: 175 | x=166: 162 | x=168: 222 | x=170+: 213 | 台阶 +38，暗冲 −13，亮冲 +9 |
| 左缘 y=420 | x=164: 174 | x=166: 160 | x=168: 220 | x=170+: 206 | 台阶 +32，暗冲 −14，亮冲 +14 |
| 上缘 x=200 | y=109: 176.5 | — | y=111: 240.5 | y=112+: 226.8→220 | 亮冲 +15 以上，3px 内完成 |

外侧 175、面内 213，与“约 0.42 白料覆盖在 175 上”的理论值 208.6 基本吻合；也就是说，灰色到白色的主体台阶来自表层面料本身，亮暗线再把边界锐化。

以下为 2026-12-19 改动前的历史快照，仅用于解释当时的成因；行号锚点已改为文件 + 符号引用，当前落地实现以 §3 与 §4.4 为准：

- 液体填充：纯白渐变 `.32–.38`，`saturate(1.6) brightness(1.05)`，并含 `inset 1px rgba(255,255,255,.95)`、`inset 0 0 0 1px .42`、`0 0 0 .5px rgba(18,28,45,.2)`（`src/client/styles.ts` 的 `STATIC_CSS` 历史液态填充/镜面环规则）。
- 镜面环：整圈 1px conic，最亮 .95 纯白，最暗也保留 .10–.12（`src/client/styles.ts` 的 `STATIC_CSS` 历史镜面环规则）。
- 嵌套设置页：祖先一旦带 `data-vx-glass`，`.vx-settings-page` 的 background / shadow / backdrop-filter 全部清零（`src/client/styles.ts` 的 `STATIC_CSS` 嵌套 `.vx-settings-page` 清零规则）。
- 宿主面板与侧栏：`--vx-host-filter: none`；只有 card / input / 浮层拿 blur（`src/client/styles.ts` 的 `STATIC_CSS` `--vx-host-filter` 规则）。
- 设置页内卡片：液态下单独叠 `rgba(255,255,255,.58)`，另有 inset 1px 白 .4 / 顶部 .8 / 外 0.5px 暗 .08（`src/client/styles.ts` 的 `STATIC_CSS` `.vx-settings-page.vx-glass-on .vx-card` 历史规则）。
- 宿主 token：液态 settingsCard .40、layer-3 .42，叠加插件卡片的 .58 后等效白料 = 1 − (1−.42)(1−.58) = **.756**（`src/client/glass/glass-tokens.ts` 的 `GLASS_ALPHA` / `glassTokenSet`）。
- 面板/浮层遮罩：液态 mask blur 8px（`src/client/glass/glass-tokens.ts` 的 `GLASS_MASK_BLUR`），所以外侧先被压暗、模糊，再被面层白料覆盖。
- 折射：SVG 位移图 bevel 8–26px、shift 约 4.4–14.3px（`src/client/glass/liquid-filter.ts` 的 `buildLiquidMap` / `roundedRectSdf`）；但宿主 panel / 嵌套 sheet 没有 backdrop-filter，且 filter 区域就是元素自身矩形（`src/client/glass/liquid-filter.ts` 的 `buildLiquidMap` filter 区域）。
- 材质决策：嵌套面板会被丢掉（`src/client/glass/host-surfaces.ts` 的 `dropNestedSurfaces`），设置页也被视为 nested 而不拿 lens（`src/client/glass/glass-engine.ts` 的 `runSync` 中 `nested` 判定）。

### 1.3 可能性排序

| 排序 | 假设 | 可能性 | 为什么 | 判别方法（DevTools） |
| --- | --- | --- | --- | --- |
| 1 | 面层填充有效 α 过高 / 与下层透射不匹配 | **高** | 灰→白主体台阶 +32~38 luma；0.42 覆盖的计算值与读数吻合；卡片叠加后可达 .756。首先造成“偏白、像塑料”。 | 把边界所属元素的 background 临时设为透明：白面明显退掉、只剩细线 → 主因成立；再单独看 `.vx-card` 是否在同一位置贡献第二层白。 |
| 2 | 1px 硬边 / 镜面环过强 | **高（共因）** | 截图为 1px 暗线 + 1px 亮点；代码同时有 .95 / .8 / .42 / .4 多道 1px 白线和 .2 / .08 暗环，彼此叠加。决定“像刀切的线”。 | 同时禁用该元素的 `::before/::after`（content:none）和 `box-shadow`：若线明显消失但白面仍在 → 本项成立；恢复后逐项开关确认是哪一道。 |
| 3 | 缺少边缘厚度 / backdrop-filter 在边界截断 | **中** | panel 与嵌套 sheet 明确没有 filter；独立 sheet 的 lens 也被裁在 border box 内，只能弯折内侧背景，无法向外形成过渡；高填充又把 2px blur / 2–14px 位移盖住。 | 记录 computed `backdrop-filter`。为 none → 本项是“无折射”，不是截断；有 `url(#…)` 则临时切到 `none` 做 A/B，并在背后放高对比棋盘格看边缘是否仍直切。 |
| 4 | 嵌套玻璃层叠加 / 材质所有权拆分 | **中低** | 对截图这条外缘是背景条件，不是直接 owner；但对卡片内部发白、边缘材质不连续是主因。代码里 panel、sheet、card 各自贡献不同材料，却没有第二道 backdrop 过滤。 | 用 `elementsFromPoint(x−2,y)` / `(x+2,y)` 找边缘 owner；列出祖先链的 `data-vx-glass*`、background、filter、shadow。临时隐藏 `.vx-card`：外缘还在 → 它不拥有这条外缘；内区变白消失 → 卡片白料是内区主因。 |
| 5 | 内容层与玻璃层错位 | **低** | 边缘与圆角同属一张面板，内容内边距对称，未见裁切或偏移；读图不支持。 | 对比材料元素、rim 伪元素、首个内容子元素的 `getBoundingClientRect()`；在 100% / 125% / 150% 缩放与 DPR 1 / 2 下看边是否仍对齐。 |

**最小编号判别流程**：① 冻结环境 → ② `elementsFromPoint` 确定 owner → ③ 关伪元素与 box-shadow → ④ 关 background → ⑤ 关 backdrop-filter → ⑥ 隐藏内层 card → ⑦ 每步截 2× 放大图。哪一步让“暗线 / 亮线 / 白台阶”分别消失，就能把责任分给 H2 / H1 / H3–H4。

### 1.4 需要开发采集的证据

1. **环境**：DSH / Desktop 版本、视口、DPR、页面缩放、主题、色板族、玻璃模式、`hostSurfaces` 开关。
2. **边缘归属**：边界左右各 2px 的 `elementsFromPoint` 结果；owner 的 `getBoundingClientRect()`、四角半径、`classes`、`data-vx-glass` / `data-vx-glass-rim` / `data-vx-glass-mode`。
3. **计算样式**：owner 与祖先链的 `background-color`、`background-image`、`backdrop-filter`、`box-shadow`、`border`、`border-radius`，以及 `::before/::after` 的 `content` / `background` / `padding` / `mask`。
4. **有效 α**：从卡片到 body 列出每层非透明 fill，计算 `α_eff = 1 − Π(1 − α_i)`；同时记录内外采样点 RGB。
5. **A/B 截图**：上述六步开关各一张，2× 放大、去掉红框标注；边缘裁切范围至少上下各 40px。
6. **若 lens 在跑**：SVG filter id、`feDisplacementMap scale`、bevel、filter 区域、祖先是否有 filter / opacity / mask / clip-path；是否处于 2 个 lens 预算内。
7. **边缘亮度剖面**：在边缘 40% / 60% / 80% 高度各取一条 20px 水平采样，记录外侧、暗谷、亮峰、内侧四值。

## 2. 对照 Apple Liquid Glass：具体差在哪

核心判断：Apple 的观感是“**高透射的整块材料 + 有厚度的边缘 + 克制的方向性高光**”；当前更像“**半透明白卡片 + 一圈亮描边**”。不是透明度不够，而是白料、描边、模糊三者的分工错了。

| 维度 | 现在是什么样 | 应该是什么样 | 为什么 |
| --- | --- | --- | --- |
| 镜面环 | 整圈都有值的 1px conic，峰值 .95；再叠 inset 1px .42 和顶部 .95。截图亮线比内侧高 9–15 luma，外侧紧贴暗线；暗侧仍保留 .10–.12。 | 只有最外层 base / floating 使用方向性 conic；亮带 1.25–1.5px；光色用 `rgb(248 251 255)` / 深色 `rgb(230 238 250)`，不用纯白；峰值浅色 .40–.44、深色 .14–.16；约 90° 内衰减到 ≤ .02，暗侧接近 0；内侧再用 4–6px bevel 渐隐。raised 不画第二圈。 | 真实高光是“方向性反射 + 曲面厚度”的结果，不是闭合描边。1px 纯白在 1× 和缩放下会抗锯齿成 2px 硬线，形成过冲和贴纸边。 |
| 边缘厚度 | 视觉上只有 1px rim + inset；填充到几何边界立刻开始。bevel 只存在于 SVG 位移图，嵌套 sheet 连 lens 都没有。 | 三档分别有 4 / 4 / 6px 视觉厚度：0.75px contact、1.25–1.5px 高光带（raised 仅顶部 1.25px 线性薄光）、向内 4–6px 渐隐 bevel；层数越高厚度略增。 | 玻璃的“实”来自有限厚度内的折射与明暗过渡。没有厚度带，元素边界就只是平面裁切，再亮的高光也像描上去的。 |
| 模糊与折射比例 | 宿主 panel / 嵌套 sheet / 卡片均无 filter；独立大 sheet 只有 2px blur，浮层 6px；lens 的 bevel 最大 26px、shift 约 14px，但被 .42–.58 白料盖住；`saturate(1.6) brightness(1.05)` 又整体提亮。 | base 2px / 1.12 / 1.00；raised 无二次 blur；floating 6px / 1.20 / 1.01–1.02；lens 位移降到 2 / 0 / 4px。透射率：浅色 base ≥ 65%、raised / floating 约 50%；深色 base 约 57%、floating 约 39%（保证白字可读）。 | 玻璃感来自“透射 + 边缘折射”，模糊只是抑制高频噪声。高模糊 + 高白填 = 磨砂塑料；零模糊 + 高白填 = 白塑料板；位移大于填充可见度则白做工。 |
| 填充 | 纯白 255 的 .32–.38 渐变，宿主 .40–.42，卡片再叠 .58；等效白料可到 .756；`brightness(1.05)` 雪上加霜。在灰页上发粉笔白，色板族不参与。 | 冷调低彩度锚点：浅 `#F2F6FA`（H≈210°，RGB 最大差 8），深 `#1A1F29`（H≈220°，最大差 15）；可混入当前色板主色 12–18%。浅色有效 α：base .31、raised 叠加 .49、floating .49；深色 base .43、floating .61。 | 玻璃本体没有白色颜料，颜色来自透过的场景 + 少量散射。高 α 纯白会杀掉背景色相和纹理，只剩“实心白片”。 |
| 内外阴影 | 多道 0-spread 细环：外 0.5px 暗 .2 / .08，内 1px 白 .95 / .8 / .42 / .4；外投影只有一层 26/60px，缺少贴近边缘的接触阴影。0.5px 在 1× 下会吸附成整像素，暗线比设计更强。 | 取消 0-spread 描边，接触边由边缘带承担；外阴影用 2–3 层柔和投影（2/6px、12/28px、32/64px）；内阴影用带模糊的顶部薄光（blur 2px，浅 α .20–.28 / 深 .09–.14）、6–8px bevel halo、底部 neg-offset 柔暗。 | 环境遮蔽和投影是连续衰减；0-spread 环是“画线”，既硬又会随 DPR / 缩放闪烁。阴影应托起体积，不应替代轮廓。 |
| 圆角是否连续 | 设置页 22px、内卡 16px、padding 16px：不共心（共心应为内 6px 或外 32px）。CSS 是正圆弧；SVG lens 只读取 `border-top-left-radius` 一个值。 | 28px 面板 + 16px 间距 + 12px 内卡，严格 `R_outer = R_inner + gap`；浮层 18 / 22px；在支持时用超椭圆 1.6–1.8，回退正圆。fill 遮罩、rim、SVG SDF 共用同一套四角几何与形状函数。 | “整块材料”依赖内外轮廓共心、曲率连续。不共心时转角处边缘带忽宽忽窄，rim 看起来粗细不均；lens 与可见圆角不一致时边缘会露馅。 |

补充：指针反馈目前也不统一。`--vx-liquid-fill` 的径向高光只画在插件自绘表面，宿主面板只有 rim 角度在动，内层 card 没有；径向峰值 +.32、覆盖 120%×90%，且每帧直接写值没有阻尼，移动时容易“跳”。规范见 §3.4。

## 3. 材质参数规范 v1

### 3.0 全局约束

- **一个面只有一个材质 owner**：最外层材料面负责 fill、filter、rim、外阴影与指针高光；内层 raised 只做“同平面提亮”，不再开第二层 backdrop-filter，也不画独立的整圈 conic rim——它的边缘靠顶部线性薄光与内阴影表达。
- **有效覆盖预算**：`α_eff = 1 − Π(1 − α_i)`。浅色目标：base .28–.34、raised 叠加 .46–.50、floating .46–.52；深色：base .40–.46、floating .58–.64；任何叠加不超过浅 .55 / 深 .66。
- **色相**：以冷中性锚点为基础，混入当前色板主色 12–18%；混合后保持通道差 ≤ 20。色板为中性/无颜色时直接用锚点。禁止纯白 `255 255 255` 作为高 α 本体或高光。
- **禁止**：`0 0 0` 扩散环、`border: 1px` 作为轮廓、峰值 > .44（浅）/ .16（深）的 rim、1px inset 白 > .30（浅）/ .14（深）、`brightness() > 1.02`、重叠栈内第二个 lens、raised 上使用 backdrop-filter。
- **宿主 composer 明确例外**：`[data-composer-card]` 保留宿主 `--dsw-menu-backdrop-filter`（与 `main` 一致，无 inline `backdrop-filter`、不新增 SVG lens），它由宿主官方菜单/输入区令牌驱动，不计入插件新增的 raised backdrop-filter；插件只在其上叠加冷调填充、顶部薄光、4px bevel、方向性 rim 与指针高光。
- **结构壳层**：frame / sidebar / centre panel、`[data-composer-seat]`、`[data-conversation-scroll]`、Dockkit pane/float 等结构壳层必须保持 computed `backdrop-filter: none`，不得用任何 blur(0px) 或 lens 破坏包含块。

### 3.1 三档核心参数

| 参数 | base（大面 / 常驻 shell / 设置页） | raised（面上卡片） | floating（弹层 / 浮窗） |
| --- | --- | --- | --- |
| fill 浅色 | `linear-gradient(180deg, rgba(242,246,250,.34), rgba(239,244,250,.28))`；H≈210° | `linear-gradient(180deg, rgba(248,250,253,.30), rgba(245,248,252,.22))`；H≈210° | `linear-gradient(180deg, rgba(248,250,253,.52), rgba(245,248,252,.46))`；H≈210° |
| fill 深色 | `linear-gradient(180deg, rgba(28,33,43,.46), rgba(22,26,35,.40))`；H≈220° | `linear-gradient(180deg, rgba(230,238,250,.09), rgba(230,238,250,.04))`；H≈216°，仅作提亮 | `linear-gradient(180deg, rgba(34,40,51,.64), rgba(25,30,40,.58))`；H≈220° |
| 有效覆盖 | 浅 .31（.28–.34）；深 .43（.40–.46） | 叠加后浅色 α_eff≈.49（.46–.50）；深色是 base + 6.5% 冷白提亮 | 浅 .49（.46–.52）；深 .61（.58–.64） |
| blur / 饱和 / 亮度 | `blur(2px) saturate(1.12) brightness(1.00)`；常驻宿主 shell：`backdrop-filter: none`（不挂任何 backdrop-filter） | `backdrop-filter: none`，系数 1.00（唯一例外：宿主 composer `[data-composer-card]` 保留 `--dsw-menu-backdrop-filter`，无 inline filter、无 lens） | 浅 `blur(6px) saturate(1.20) brightness(1.01)`；深 `brightness(1.02)`；面积 > 400k px² 的 dialog 用 `blur(4px)` |
| SVG 折射 | bevel 6px / shift 2px / scale 8 / post-blur 0.4px；常驻 shell 不做 lens | 无 lens、无 filter | bevel 8px / shift 4px / scale 16 / post-blur 0.4px；重叠栈只允许 1 个 lens |
| 圆角 | 28px（设置页，padding 16）；通用 shell 24px | 12px（与 28 − 16 共心） | 18px 小浮层 / 22px 大 dialog |
| 不透明回退 | 浅 `#F6F9FC` / 深 `#1E232C` | 跟随所在 base | 浅 `#F6F9FC` / 深 `#1E232C` |

- `feDisplacementMap scale = 4 × shift`（与当前位移图 0.25 振幅一致）。
- `raised` 的 fill 是叠在 `base` 上的增量，不是独立面层；若卡片直接贴在页面上，按 `base` 处理，不要在下面再造一个假的 base 底色。
- base 的 2px blur 只给独立设置 sheet；常驻 sidebar / centre panel 保持 0，避免 fixed 子元素包含块与背景动效被糊掉的老问题。
- floating 的 400k px² 断点沿用现有大 sheet 规则；小浮层不要加到 10px 以上。

### 3.2 边缘厚度与高光渐变

结构由外到内：**接触边（柔和暗/亮过渡）→ 高光带 → 向内 bevel 渐隐 → 本体**。不要用单条 1px 边框。

| 参数 | base | raised | floating |
| --- | --- | --- | --- |
| 视觉厚度 | 4px | 4px | 6px |
| contact（最外沿） | 0.75px；浅 `rgba(15,23,42,.04)` / 深 `rgba(0,0,0,.16)` | 0.75px；浅 `.04` / 深 `.12` | 1px；浅 `.05` / 深 `.18` |
| 高光带宽度 | 1.25px | 1.25px，仅顶部线性薄光（不绕圈） | 1.5px |
| 高光色 | 浅 `rgb(248 251 255)` / 深 `rgb(230 238 250)` | 同左 | 同左 |
| rim 峰值 α | 浅 .40 / 深 .14 | 不使用 conic rim | 浅 .44 / 深 .16 |
| 向内 bevel 渐变 | 0–4px：高光色 .12 → 0；背光/底部 contact 色 浅 .06 / 深 .28 → 0 | 0–4px：高光色 .08 → 0；底部 浅 .05 / 深 .20 → 0 | 0–6px：高光色 .14 → 0；底部 浅 .08 / 深 .30 → 0 |
| conic 原点 | `50% 42%`，`from var(--vx-light-angle, 0deg)` | 不适用 | 同 base |

**沿周向的 conic stops**（实际 α = 峰值 × 系数；不要加纯白硬 stop）：

`0° ×1.00 · 20° ×.82 · 45° ×.48 · 75° ×.18 · 110° ×.06 · 150° ×.06 · 180° ×.20（次级反光） · 210° ×.08 · 245° ×.04 · 275° ×.10 · 310° ×.38 · 340° ×.82 · 360° ×1.00`

可直接落为 CSS 的模板（`--rim-rgb` 取 `248 251 255` / `230 238 250`，`--rim-peak` 取上表）：

```css
background: conic-gradient(from var(--vx-light-angle, 0deg) at 50% 42%,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * 1.00)) 0deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .82)) 20deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .48)) 45deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .18)) 75deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .06)) 110deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .06)) 150deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .20)) 180deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .08)) 210deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .04)) 245deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .10)) 275deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .38)) 310deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * .82)) 340deg,
  rgb(var(--rim-rgb) / calc(var(--rim-peak) * 1.00)) 360deg);
```

要点：conic 原点固定在面心偏上（`50% 42%`），不要像当前实现那样放在指针坐标——指针贴近边缘时会把亮弧压成楔形热斑。高光只亮一侧，另一侧靠次级反光和 bevel 保持体积。raised 的顶部线性薄光与 §3.3 的 `inset 0 1px 2px` 是同一件事，不重复叠加。

### 3.3 内阴影与外阴影

格式：`x y blur spread rgba`。所有外阴影 spread 均为 0；不再用 0-spread 细环做描边。

| 层级 / 主题 | 外阴影 | 内阴影（inset） |
| --- | --- | --- |
| base 浅 | `0 2px 6px 0 rgba(15,23,42,.04), 0 16px 40px 0 rgba(15,23,42,.10)` | `inset 0 1px 2px 0 rgba(248,251,255,.20), inset 0 0 6px 0 rgba(248,251,255,.12), inset 0 -2px 6px 0 rgba(15,23,42,.06)` |
| base 深 | `0 2px 8px 0 rgba(0,0,0,.24), 0 16px 40px 0 rgba(0,0,0,.38)` | `inset 0 1px 2px 0 rgba(230,238,250,.09), inset 0 0 6px 0 rgba(230,238,250,.06), inset 0 -2px 6px 0 rgba(0,0,0,.28)` |
| raised 浅 | `0 1px 2px 0 rgba(15,23,42,.04), 0 8px 20px 0 rgba(15,23,42,.08)` | `inset 0 1px 2px 0 rgba(248,251,255,.24), inset 0 0 6px 0 rgba(248,251,255,.10), inset 0 -2px 6px 0 rgba(15,23,42,.06)` |
| raised 深 | `0 1px 2px 0 rgba(0,0,0,.22), 0 8px 20px 0 rgba(0,0,0,.30)` | `inset 0 1px 2px 0 rgba(230,238,250,.12), inset 0 0 6px 0 rgba(230,238,250,.05), inset 0 -2px 6px 0 rgba(0,0,0,.20)` |
| floating 浅 | `0 2px 6px 0 rgba(15,23,42,.06), 0 12px 28px 0 rgba(15,23,42,.12), 0 32px 64px 0 rgba(15,23,42,.16)` | `inset 0 1px 2px 0 rgba(248,251,255,.28), inset 0 0 8px 0 rgba(248,251,255,.14), inset 0 -3px 8px 0 rgba(15,23,42,.08)` |
| floating 深 | `0 2px 8px 0 rgba(0,0,0,.32), 0 14px 32px 0 rgba(0,0,0,.44), 0 36px 72px 0 rgba(0,0,0,.50)` | `inset 0 1px 2px 0 rgba(230,238,250,.14), inset 0 0 8px 0 rgba(230,238,250,.07), inset 0 -3px 8px 0 rgba(0,0,0,.30)` |

内阴影不要用 `.95` / `.8` 的 1px 实线；顶光 blur 2px，bevel halo 6–8px，底部柔暗 6–8px。这样“厚度”由渐变和 halo 产生，边缘不会出现硬描边。

### 3.4 指针高光

只作用于最外层材料面；加在 fill 之上、内容之下；reduced-motion 下固定在默认位置（`50% 0%`），不跟随。

| 参数 | base | raised | floating |
| --- | --- | --- | --- |
| 半径 | 240px | 不适用（继承 base） | 180px |
| 峰值强度 | 浅 +.10 / 深 +.06 | 0 | 浅 +.12 / 深 +.08 |
| 衰减 stops | 0% ×1.0 · 35% ×.6 · 72% ×.12 · 100% 0 | — | 0% ×1.0 · 40% ×.5 · 75% ×.10 · 100% 0 |
| 光色 | 同 rim 高光色 | — | 同左 |
| 跟随 | 140ms ease-out 插值；静态默认 `50% 0%` | — | 120ms ease-out 插值 |

高光颜色是“冷白微光”，不是白色雾罩：当前 `.32` 峰值、120%×90% 的径向覆盖过大，降到上表后只保留局部反射。宿主面板也必须拿到同一层径向高光，不能只有 rim 角度在变。

### 3.5 圆角与连续曲率

- **共心**：设置页 `R=28`、padding `16`、内卡 `R=12`；通用 shell `24 / 12 / 12`；小浮层 `18 / 6 / 12`；大 dialog `22 / 10 / 12`。
- **连续曲率**：支持 `corner-shape` 时用 `squircle` / `superellipse(1.6–1.8)`；不支持时回退正圆弧，但内外面必须继续共心。
- **几何一致**：填充遮罩、rim 伪元素、SVG SDF 位移图使用同一套圆角与形状；四角半径不一致时，lens 要么接收四个半径，要么关闭，不能只读 `border-top-left-radius`。

## 4. 验收与交接

### 4.1 验收标准

1. **边缘剖面**：平滑灰底下，跨边过渡带 ≥ 3 CSS px；非高光弧的相邻像素亮度差 ≤ 10–12 luma；暗侧无 > 6 luma 的孤立暗谷。受光弧允许有高光，但带宽 ≥ 1.25px、不得出现 1px 单像素尖峰（浅色峰值约面内 +8~+22 luma，深色 +15~+30 luma）。当前截图为 1–2px 内 43–50 luma 的暗谷 + 亮峰，应显著下降。
2. **覆盖预算**：浅色 base .28–.34、raised 叠加 .46–.50、floating .46–.52；深色 base .40–.46、floating .58–.64；任何叠加 ≤ 浅 .55 / 深 .66。
3. **边缘与高光**：无 `0 0 0` 暗环；rim 峰值浅 ≤ .44、深 ≤ .16；无纯白闭合高光，暗侧亮度增量 ≤ 4 luma；1px inset 白浅 ≤ .30、深 ≤ .14。
4. **折射**：raised 无 backdrop-filter（唯一例外：宿主 composer `[data-composer-card]` 保留宿主 `--dsw-menu-backdrop-filter`，与 main 一致、无 inline filter、不新增 lens）；结构壳层必须 computed `backdrop-filter: none`；重叠栈最多 1 个 lens；base shift ≤ 2px、floating ≤ 4px；SVG 几何与圆角一致。
5. **圆角**：设置页内外角共心（28 / 16 / 12）；四角、浅/深、100% / 125% / 150% 缩放下边缘厚度均匀。
6. **可读性**：正文在深浅两套与最坏背景下对比度 ≥ 4.5:1；不透明回退（reduced-transparency / 无 backdrop-filter）不依赖半透明填充。
7. **性能不回退**：不增加持久 backdrop-filter 表面；保留现有每文档 2 个 lens 的上限。

### 4.2 待确认

- **边缘真实 owner**：附图裁切放大后显示为设置面板外缘；仍需按 §1.4 在目标桌面版本上用 `elementsFromPoint` 确认为宿主 panel、`.vx-settings-page` 还是 `.vx-card`。
- **截图条件**：附图为 333×719 裁切，DPR / 页面缩放 / 色板族未知；亮度读数只用于量级判断。
- **宿主面板类型**：当前版本设置遮罩被标为 `panel` 还是 `dialog`，是否需要保持 `backdrop-filter: none`，需桌面实测确认。
- **超椭圆实现**：目标 Electron 的 Chromium 是否支持 `corner-shape`；若只能用 SVG 遮罩，需评估其与现有 SDF 过滤器的合成成本。

### 4.3 交接

- **输入**：本规范 + 用户截图 + §1.2 代码位置。
- **开发**：先按 §1.3 采集证据确认 owner，再改 `src/client/styles.ts`、`glass-tokens.ts`、`glass-policy.ts`、`liquid-filter.ts`、`glass-engine.ts`；期望输出为 §3 参数落地，且材质 owner 唯一。
- **测试**：按 §4.1 在浅/深主题、1×/2×、设置页 / 浮层 / dialog 上验收，并回传边缘剖面读数与 A/B 截图。


### 4.4 本仓库落地对齐（feat/composer-material）

- 本规范文件位于 `docs/liquid-glass-material-spec.md`，作为材质参数与验收口径的单一规范。
- 生产选择器与角色由 `src/client/glass/host-surfaces.ts` 的 `PLUGIN_SURFACE_MANIFEST` 和 `src/client/glass/glass-policy.ts` 的 `pluginSurfaceRole` / `pluginSurfacePolicy` 驱动；`tests/surface-manifest.spec.ts` 锁定 manifest、policy 与 `styles.ts` 生产规则不漂移。
- 插件自有表面统一为：base（设置页底）、raised（卡片 / 输入 / 小按钮 / composer）、floating（popover / dialog / toast）、flat（顶部动作按钮 / 正文内按钮 / 列表行 / 表格 / 空状态）。raised 插件表面补静态方向性 rim、顶部薄光与 bevel；flat 表面（含 `.vx-header-btn` / `.vx-balance-text`）在雾面与液态、浅深色均保持透明平面，无填充/投影/rim/bevel/毛玻璃，hover 仅宿主交互底色并回到主色，列表行用合成 opacity hover。
- 宿主 composer 例外见 §3.0：`[data-composer-card]` 只保留宿主 `--dsw-menu-backdrop-filter`，不新增 inline filter 或 lens；`[data-composer-seat]` 始终 `backdrop-filter: none`。
- 几何对齐（2026-12-30）：设置页 `--dsw-radius-panel`（28px）+ padding 24；设置卡片 `--dsw-radius-xl`（20px）+ padding 16；导航项与列表行 `--dsw-radius-md`（12px）；popover `--dsw-radius-lg`（16px）；dialog `--dsw-radius-panel`（28px），雾面与液态一致，旧液态 +2px 圆角覆盖已移除。宿主自身设置结构为 panel 28 / options padding 24 / card 20，并非严格 `R_outer = R_inner + gap`（严格共心需 44px 外角或 4px 内角，观感更差），因此按宿主实际几何对齐而非强行共心。
- 实机审计、前后截图、性能与 canary 结果在 `docs/liquid-glass/composer-material/` 与 `docs/liquid-glass/coverage.json`；几何对齐的前后截图与实测值在 `docs/liquid-glass/polish-round2/`；启动连续性的 5 次时间线、首帧截图与实测值在 `docs/liquid-glass/polish-round3/`（两个 polish 目录仅作本轮证据，不入库）。
- 启动连续性（2026-12-30）：安装时即发起 `loadCfg()` 并给 `<html>` 加 `vx-boot-pending` 门控，隐藏 `.vx-root` 及插槽级插件表面（`.vx-foot-btn` / `.vx-header-btn` / `.vx-balance-wrap` / `.vx-anchor` / `.vx-mmd-wrap` / `.vx-settings-page`），首次 `applyAppearance()` 后移除门控并做 140ms 纯 opacity 淡入（无布局位移；500ms 超时兜底；reduced-motion 不淡入）；`.vx-bg` / `.vx-ambient` 入场 180ms 淡入（reduced-motion 关闭）。背景预取与配置读取并行：安装时只预取所有场景共享的 `scene-core`，配置到达后按 `cfg.bgFx === 'ascii'` 的实际预设预取对应 scene chunk（reef/koi/背景关闭不会请求 sharks，canary 按需契约保持），失败静默且不挂载任何层。
- 控件与卡片对齐（2026-12-30，round 4）：宿主 0.3.0-rc.4 实测 36px 为主按钮/下拉 selector（圆角 12，padding 0 14），32px 为文本输入（圆角 12，padding 0 10），28px 为小按钮/图标按钮/紧凑触发器，24px 为行内操作，20px 为开关。插件按语义映射：`.vx-button` 36、`.vx-button-sm` 28、`.vx-input` 32（`box-sizing: border-box`，原 UA content-box 实际渲染 42px）、`.vx-select` 36、`.vx-btn` 28、`.vx-btn-sm` 24、`.vx-segmented-item` 28；图标按钮 28/24 与开关 20 原已一致；textarea 保持 content-box 原高，设置导航项保持 31px（横向标签条，非宿主 40px 纵向导航格）。卡片描边统一为宿主设置卡的 `1px solid var(--dsw-alias-settings-card-stroke, rgba(0,0,0,.16))`（深色解析为 rgba(255,255,255,.2)）且雾面/关闭玻璃/基础卡片 `box-shadow: none`；液态卡片保留 `--vx-liquid-card-shadow`（规范 §3.0/§3.3：raised 外阴影/bevel 属材质层级，A/B 去掉会改变 79,145 px、最大 12 luma，卡片外缘约暗 7 luma、顶部 bevel 约亮 3 luma），只叠加宿主 1px 描边而不删材质阴影。宿主设置面板入场采用宿主 Modal 同款 `vx-host-settings-in var(--ds-transition-duration, .2s) var(--ds-ease-in-out, ease-in-out) both` 纯 opacity 淡入（仅 `prefers-reduced-motion: no-preference`；reduced-motion 无动画）：首帧 opacity 0 时预置 fill/shadow 已在，引擎快速通道在 opacity 仍为 0 时（+5–11ms）补上 `panel/float/rim=after`；雾面 `backdrop-filter` 在淡入中段保持生效（opacity 0.776 时 A/B 切换仍改变 84,522 px、最大 7 luma），液态面板按策略 `backdrop-filter: none` 无透镜，无先白后玻璃。实测与前后截图见 `docs/liquid-glass/polish-round4/`（不入库）。
- 控件圆角收口（2026-12-30，round 5）：按宿主语义将大控件圆角对齐 12px（36px 按钮/select、32px input、textarea 继承 `.vx-input`），`.vx-input` padding 对齐宿主 `0 10`；28px `.vx-button-sm` 显式固定 8px（不随基类变 12），24px `.vx-rename-input` 显式固定 8px（不随基类变 12），`.vx-command-input` 继承 12/0 10。全量控件清单与不改理由：保持 8px 的 28px 控件（`.vx-btn`、`.vx-icon-button`、`.vx-header-btn`、`.vx-foot-btn`、`.vx-balance-text`）与宿主 28px 一致；24px `.vx-btn-sm` / `.vx-icon-button-sm` 保持 8px（宿主 24px 行内操作 4–8px，foldToggle 为 8px）；`.vx-chip` / `.vx-mmd-btn` 行内小按钮保持 8px；`.vx-segmented-track` 8px / `.vx-segmented-item` 6px 保持共心（宿主无 segmented）；`.vx-swatch` 90×50 保持 8px（宿主 themeCube 为 171×84、20px 全宽主题卡，小色板改 20px 会近似胶囊且与 26px 内色块不共心）；`.vx-format-card` 约 54px 高保持 12px；`.vx-mini` 17–18px 与 `.vx-toast-action` / `.vx-toast-close` 保持 4px（行内操作 4–8px 区间）；`.vx-switch` 保持 999px；列表行/导航项保持 12px（宿主 navCell 12px）；容器（卡片 20 / 设置页与对话框 28 / popover 16）沿用 round 2。实测与前后截图见 `docs/liquid-glass/polish-round5/`（不入库）。
- 顶部动作按钮平面化（2026-12-31，0.14.5）：宿主 0.3.0-rc.4 会话头部 `.wSkVaW_headerActions` 中，宿主自有标题 `.wSkVaW_crumbCurrent` 与「标准模式」标签 `span.SVAs4q_label` 保持原样（透明、无投影、无 backdrop-filter、圆角 4px）；插件自有的 `.vx-header-btn`（个性化 / 提示词）与 `.vx-header-btn.vx-balance-text`（额度）从 `small-button` raised 移入 `inline-button` flat。雾面与液态、浅色与深色统一为透明底、`background-image: none`、`box-shadow: none`、`backdrop-filter: none`、`border: 1px solid transparent`、圆角 8px，无 `::after` rim/bevel；点击区域 63×28 与图标/文案不变，hover 仅宿主交互底色并把文案切回主色，`:focus-visible` 保留 2px 外轮廓。实测常态对比度：雾面浅 5.54、雾面深 12.23、液态浅 5.32、液态深 9.63，均 ≥ 5.3 chip 门槛；证据见 `docs/liquid-glass/polish-round6/`（不入库）。
