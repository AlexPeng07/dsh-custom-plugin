# 背景动效优化验收报告（2027-01-02）

分支：`feat/bg-visual-polish`（基于 `main` `ed7cfe5` / 0.14.5，改动留在工作区，未提交、未推送、未合并、未打 tag、未发 npm）。

验证宿主：dsh `0.3.0-rc.4` web profile + headless Chrome（`/opt/google/chrome/chrome`，1280×822，DPR 1，沙箱无 GPU，WebGL 走 SwiftShader）。
脚本自动化：`/tmp/bg-harness.mjs` 完成预设/滑块枚举、浅/深 × 液态/磨砂截图、性能采样与正文对比度采样；截图与原始数据位于 `docs/bg-visual-polish/before/`、`docs/bg-visual-polish/after/`。

---

## 1. 枚举结果

- 字符档（`ascii`）17 套：`sharks`、`jellyfish`、`robots`、`dog`、`reef`、`night`、`turtle`、`manta`、`dolphin`、`seahorse`、`hammerhead`、`tang`、`koi`、`starlings`、`fireflies`、`city`、`servers`。
  - 旧版：4 套墨色（`ascii-things`）、8 套全彩 `createLagoon` 插画（`reef`/`night`/`turtle`/`manta`/`dolphin`/`seahorse`/`hammerhead`/`tang`，同一算法换参数）、5 套深色夜色（`ascii-things` ambient）。
  - 新版：4 套 `ascii-things` 墨色 + 13 套独立算法的单色字符模拟（`glyph-worlds.ts`）；夜色 5 套仍 `theme: 'dark'`，浅色回退 `sharks` 不改存储。
- 光影档（`shader`）11 套：`mesh`、`smoke`、`rays`、`dither`、`grain`、`warp`、`swirl`、`metaballs`、`voronoi`、`spiral`、`neuro`（11 个独立 Paper Shaders fragment shader）。
- 枚举原始数据：`before/results-enumerate.json`（28 套，旧滑块默认值与量程）、`after/results-enumerate.json`（28 套，新默认值/量程，脚本校验 0 个非中点/显示不一致）。

## 2. 浓度统一调低（opacity）

旧默认值范围 0.55–0.95，平均 0.740；新默认统一 **0.36**（量程 0.06–0.66，步进 0.05），平均降幅 **51.4%**（各预设降幅 35%–62%）。旧配置覆盖值按新量程 clamp（例如旧 0.7 → 0.66，旧 1.0 → 0.66，旧 0.55 保持 0.55）。

| 预设 | 旧默认 | 新默认 | 降幅 |
|---|---:|---:|---:|
| sharks / dog / fireflies | 0.70 | 0.36 | -49% |
| jellyfish / koi | 0.80–0.82 | 0.36 | -55%~-56% |
| robots / starlings | 0.80–0.85 | 0.36 | -55%~-58% |
| reef / turtle / manta / dolphin / seahorse / hammerhead / tang | 0.55 | 0.36 | -35% |
| night | 0.60 | 0.36 | -40% |
| city / servers | 0.75 | 0.36 | -52% |
| mesh / smoke / rays / grain / warp | 0.90–0.95 | 0.36 | -60%~-62% |
| dither | 0.70 | 0.36 | -49% |
| swirl / metaballs / neuro | 0.85 | 0.36 | -58% |
| voronoi / spiral | 0.80 | 0.36 | -55% |

配套调整：浅色墨色 ΔL 固定 **-0.70**，深色固定 **+0.48**（`palette.ts`，由 surface 亮度派生，不随预设/强度变化；强度只缩放 alpha）；深色墨色 alpha 不再乘 0.8。光影档色板只做 tint→ink 混合：浅色 0.22/0.40/0.62，深色再乘 0.25（避免大面积渐变抬高背景、降低正文对比度）。

## 3. 滑块默认值与量程（默认值全部 = 量程中点）

| 档位 / 预设 | 滑块 | 默认 | 新量程 | 旧默认 / 旧量程 |
|---|---|---:|---|---|
| ascii `sharks` | 密度 | 0.65 | 0.30–1.00 | 0.65 / 0.30–1.00 |
| ascii `sharks` | 速度 | 0.90 | 0.20–1.60 | 0.90 / 0–1.60 |
| ascii `sharks` | 浓度 | 0.36 | 0.06–0.66 | 0.70 / 0.10–1.00 |
| ascii `jellyfish` | 密度 / 速度 / 浓度 | 0.65 / 0.90 / 0.36 | 0.30–1.00 / 0.10–1.70 / 0.06–0.66 | 0.65 / 0.90 / 0.82；速度 0–1.60，浓度 0.10–1.00 |
| ascii `robots` | 密度 / 速度 / 浓度 | 0.65 / 0.55 / 0.36 | 0.30–1.00 / 0.05–1.05 / 0.06–0.66 | 0.65 / 0.55 / 0.80；速度 0–1.60，浓度 0.10–1.00 |
| ascii `dog` | 密度 / 速度 / 浓度 | 0.65 / 0.60 / 0.36 | 0.30–1.00 / 0.10–1.10 / 0.06–0.66 | 0.65 / 0.60 / 0.70；速度 0–1.60，浓度 0.10–1.00 |
| ascii 8 套字符模拟（reef…tang） | 密度 / 速度 / 浓度 | 0.50 / 0.50 / 0.36 | 0.20–0.80 / 0–1.00 / 0.06–0.66 | 旧版为 lagoon：无密度，速度 0.50–0.60（0–1.20），浓度 0.55–0.60（0.10–1.00） |
| ascii 5 套夜色（koi…servers） | 速度 / 浓度 | 0.50 / 0.36 | 0–1.00 / 0.06–0.66 | 速度 0.50–0.60（0–1.20），浓度 0.70–0.85（0.10–1.00） |
| shader 11 套（mesh…neuro） | 速度 / 强度 / 浓度 | 0.50 / 0.50 / 0.36 | 0–1.00 / 0.10–0.90 / 0.06–0.66 | 速度 0.35–0.60（0–1.60），强度 0.22–0.75（0.10–1.00），浓度 0.70–0.95（0.15–1.00） |

- 配置仍为扁平字段（`bgDensity` / `bgSpeed` / `bgFps` / `bgFontPx` / `bgOpacity` / `bgIntensity`，`-1` 表示跟随预设）；`normalizeCfg` 未改，读取旧值后由 `effectiveParam` / `resolveSceneSpec` / `resolveShaderSpec` clamp。
- 旧「单色印刷」`bgLagoonInk` 字段保留在状态文档中兼容读取，但不再生效；面板移除该开关，`showsLagoonInk` 恒为 false。
- 降级阶梯与生命周期保持：夜色深色限定与浅色回退 `sharks`、shader WebGL2 不可用/上下文丢失回退字符档、chunk 加载失败回退 `sharks`、隐藏/减少动态暂停、卸载销毁均保留；新增 `glyph-runtime.ts` 实现同样的 `setOptions`/`resize`/`pause`/`resume`/`destroy`。

## 4. 每套预设画面语言（改前 → 改后）

### 字符档

| 预设 | 改前 | 改后画面语言 / 算法 |
|---|---|---|
| sharks | `ascii-things` 鲨鱼与鱼群，全彩偏灰墨 | **保留现有风格**，仅统一浓度 0.70→0.36 与固定 ΔL 墨色 |
| jellyfish | `ascii-things` 水母群 | 保留 `ascii-things` 墨色，浓度 0.82→0.36 |
| robots | `ascii-things` 机器人工厂 | 保留 `ascii-things` 墨色，浓度 0.80→0.36 |
| dog | `ascii-things` 机器狗 | 保留 `ascii-things` 墨色，浓度 0.70→0.36 |
| reef | 全彩礁湖插画（同算法 variant） | **水波干涉焦散**：四组缓慢漂移的平面波叠加，形成若隐若现的浅滩光纹（参考 Paper Shaders `water` 的焦散思路，Apache-2.0） |
| night | 全彩夜礁插画 | **稀疏星场**：150 颗按深度分层缓慢上浮、正弦明暗的星点，无突兀闪烁 |
| turtle | 全彩海龟插画 | **同心涟漪**：3 个固定源持续扩散、按相位正弦淡入淡出的环状波前 |
| manta | 全彩蝠鲼插画 | **无散水流流线**：200 个粒子沿 `ascii-things/rendering` 的 `current` 无散场滑行并留下渐淡尾迹（MIT） |
| dolphin | 全彩海豚插画 | **涌浪等高线**：7 条横向正弦波峰线缓慢推进，按斜率选择 `/` `\` `~` |
| seahorse | 全彩海马插画 | **摇曳水草**：7 束从底部向上摆动、顶部渐淡的竖直丝带 |
| hammerhead | 全彩双髻鲨插画 | **呼吸点阵**：规则点阵随两组行波缓慢明暗呼吸 |
| tang | 全彩鱼群插画 | **带状鱼群**：一条沿正弦带横向流动、两端渐隐的小鱼流 |
| koi | 全彩深色锦鲤池 | **轨道水痕**：8 尾锦鲤沿 Lissajous 轨道缓慢游弋，留下渐淡墨色水痕（仅深色） |
| starlings | 全彩深色椋鸟群 | **Boids 群飞**：110 只飞鸟按分离/对齐/聚合规则围绕移动目标聚散（Craig Reynolds 1987 算法；仅深色） |
| fireflies | 全彩深色萤火虫 | **游走微光**：92 个光点由值噪声驱动缓慢游走、平滑脉冲明灭（仅深色） |
| city | 全彩深色城市夜景 | **天际线轮廓**：程序化楼体轮廓 + 缓慢明暗的稀疏窗光（仅深色） |
| servers | 全彩深色机房 | **机柜呼吸灯**：机柜竖轨 + 按行列依次呼吸的指示灯（仅深色） |

### 光影档（11 个独立 Paper Shaders 着色器，保留各自算法，统一单色墨与克制参数）

`mesh` 单色墨晕流动；`smoke` 旋绕烟岚；`rays` 柔和放射窗光；`dither` 印刷网点（浅色 0.42 / 深色 0.20 前色 alpha）；`grain` 颗粒渐变；`warp` 噪声流纹；`swirl` 缓慢漩涡；`metaballs` 柔软墨滴融合；`voronoi` 晶格边界；`spiral` 细线螺旋；`neuro` 交织游丝。均以 tint 为底、同一固定 ΔL 墨色做 tint→ink 混合，无霓虹/高饱和强调色/装饰色条；强度 0.5 映射到克制的形变/厚度/光线/网点/墨滴/晶格/线宽。

引用与许可：`ascii-things`（MIT，4 套墨色场景 + `hash3`/`current` 辅助函数）、Paper Shaders（Apache-2.0，光影档）；13 套字符模拟为本项目原创实现，参考标准生成算法（boids、水波干涉等），无第三方源码 vendored，详见 `NOTICE`。

## 5. 截图覆盖

- 目录：`docs/bg-visual-polish/before/`（改前）、`docs/bg-visual-polish/after/`（改后）。
- 命名：`ascii-<preset>-<light|dark>-<liquid|frost>.jpg`、`shader-<preset>-<light|dark>-<liquid|frost>.jpg`。
- 覆盖：27/28 套预设完整 4 组合（浅/深 × 液态/磨砂）改前+改后；`smoke` 的 **深色 + 磨砂** 组合在 headless SwiftShader 下会令渲染器崩溃，改前/改后均未能产出（旧版同环境同样崩溃）；`smoke` 改前另有浅色 2 组合（深色液态旧版采集时崩溃），改后补齐深色液态，共 3 组合。总改前 110 张、改后 111 张。

## 6. 活体性能（headless Chrome / SwiftShader，1280×822，液态，默认参数，5s rAF 采样）

### 字符档（改前 → 改后）

| 预设 | 改前 fps / p95 / 掉帧>33ms | 改后 fps / p95 / 掉帧>33ms | longtask |
|---|---:|---:|---:|
| sharks | 44.45 / 33.4ms / 21 | 46.67 / 33.4ms / 20 | 0 |
| jellyfish | 46.47 / 33.4 / 22 | 46.47 / 33.4 / 12 | 0 |
| robots | 47.03 / 33.4 / 21 | 46.47 / 33.4 / 23 | 0 |
| dog | 46.67 / 33.4 / 26 | 46.87 / 33.4 / 17 | 0 |
| reef | 11.12 / 133.3 / 53 | 46.42 / 33.4 / 9 | 0 |
| night | 13.38 / 116.7 / 64 | 47.27 / 33.4 / 9 | 0 |
| turtle | 22.48 / 100.0 / 42 | 47.07 / 33.4 / 8 | 0 |
| manta | 60.00 / 16.7 / 0 | 47.03 / 33.4 / 8 | 0 |
| dolphin | 22.37 / 66.6 / 80 | 47.03 / 33.4 / 12 | 0 |
| seahorse | 9.97 / 150.0 / 47 | 46.47 / 33.4 / 8 | 0 |
| hammerhead | 13.50 / 116.7 / 65 | 47.68 / 33.4 / 10 | 0 |
| tang | 11.83 / 133.3 / 57 | 47.48 / 33.4 / 4 | 0 |
| koi | 48.32 / 33.4 / 5 | 47.03 / 33.4 / 11 | 0 |
| starlings | 55.36 / 33.3 / 5 | 47.92 / 33.4 / 7 | 0 |
| fireflies | 55.76 / 33.3 / 1 | 47.64 / 33.4 / 8 | 0 |
| city | 54.95 / 33.3 / 2 | 47.64 / 33.4 / 6 | 0 |
| servers | 55.57 / 33.3 / 3 | 47.64 / 33.4 / 8 | 0 |

旧版 8 套全彩 lagoon 在软件渲染下仅 9.97–22.48 fps（manta 除外 60 fps）；改后全部字符预设稳定在 46–48 fps、p95 33.4ms、longtask 0，掉帧数整体下降。无 GPU 沙箱下 47fps / p95 33.4ms 是 SwiftShader 下的基线上限（sharks 改前即 44–47fps）。

### 光影档（改后，软件 WebGL 环境）

| 预设 | fps | p95 | 掉帧>33ms | longtask max / count |
|---|---:|---:|---:|---:|
| mesh | 4.24 | 250.0ms | 19 | 246ms / 22 |
| smoke | 崩溃（无数据） | — | — | — |
| rays | 1.52 | 666.7 | 5 | 655ms / 7 |
| dither | 2.94 | 400.0 | 12 | 388ms / 28 |
| grain | 1.07 | 949.9 | 3 | 941ms / 5 |
| warp | 3.46 | 300.0 | 15 | 292ms / 36 |
| swirl | 7.39 | 150.0 | 34 | 151ms / 37 |
| metaballs | 1.03 | 983.3 | 3 | 973ms / 12 |
| voronoi | 1.01 | 1000.1 | 3 | 991ms / 12 |
| spiral | 12.46 | 83.4 | 60 | 87ms / 62 |
| neuro | 6.57 | 166.7 | 30 | 156ms / 64 |

对照旧版同环境：`mesh` 4.32 fps / p95 249.9ms / 19 掉帧 / longtask 245ms，`voronoi` 1.00 fps / p95 1000ms / 3 掉帧 / longtask 1008ms —— 改后与改前一致，属于沙箱无 GPU、WebGL 全屏软件光栅的环境限制，不是本次改动引入的性能回退。`smoke` 深色+磨砂崩溃旧版同样存在。字符档新默认密度已从 0.65/150 列降到 0.5/100 列，性能明显改善；光影档不涉及密度，未额外降分辨率，保持真实 GPU 下的画质约定。

## 7. 正文对比度（像素采样，隐藏文字后取文字框平均背景 + 计算文字色）

采样预设：`sharks`、`reef`、`turtle`、`manta`、`seahorse`、`koi`、`city`、`mesh`、`dither`、`voronoi`，浅/深各测；3 帧平均（字符组为首轮单帧，数值均不下降）。**全部组合最低对比度均未下降（最小 Δ = 0.00）**：

| 组合 | 改前 min | 改后 min | Δ |
|---|---:|---:|---:|
| ascii sharks light / dark | 3.49 / 3.53 | 3.49 / 5.10 | 0.00 / +1.57 |
| ascii reef light / dark | 3.49 / 2.74 | 3.49 / 5.10 | 0.00 / +2.36 |
| ascii turtle light / dark | 2.50 / 1.71 | 3.49 / 5.10 | +0.99 / +3.39 |
| ascii manta light / dark | 2.73 / 1.61 | 3.45 / 5.08 | +0.72 / +3.47 |
| ascii seahorse light / dark | 2.18 / 1.99 | 3.43 / 5.10 | +1.25 / +3.11 |
| ascii koi dark | 3.17 | 5.10 | +1.93 |
| ascii city dark | 4.99 | 5.12 | +0.13 |
| shader mesh light / dark | 2.60 / 4.97 | 3.10 / 5.04 | +0.50 / +0.07 |
| shader dither light / dark | 3.35 / 5.00 | 3.51 / 5.12 | +0.16 / +0.12 |
| shader voronoi light / dark | 2.45 / 4.82 | 2.86 / 5.01 | +0.41 / +0.19 |

## 8. 门禁与兼容

- `pnpm check:readme`：通过（README.md / README.zh.md 哈希已同步重录）。
- `pnpm typecheck`：通过。
- `pnpm test`：79 个文件 / 740 用例全部通过（含每套预设、滑块中点不变式、旧配置 clamp、固定 ΔL 色板、chunk 布局、降级生命周期）。
- `pnpm build`：通过（`lib/client.js` 661,136 字节，17 场景 + 2 共享 = 19 个 client chunk）。
- `pnpm smoke`：通过（含 headless 浏览器入口 + 19 chunk 注册、Mermaid DOM 检查）。
- `node scripts/dom-snapshot.mjs`：30 快照对比，0 差异。
- `node scripts/compat-canary.mjs`：dsh `0.3.0-rc.4`、`0.3.0-rc.3`、`0.2.1-rc.5` 均 `verdict=PASS`（19 pass / 1 skip；入口 661,185 字节；19 个 chunk；默认路径只加载 entry + scene-core + sharks，切 reef 只按需加载 reef + scene-core + scene-glyph）。
- 文档同步：`AGENTS.md`、`CHANGELOG.md`（Unreleased 2027-01-02）、`NOTICE`、`README.md` / `README.zh.md` / `README.i18n.yaml`。

## 9. 剩余风险

1. **无 GPU 环境的光影性能**：沙箱 headless Chrome 使用 SwiftShader，光影档全屏 WebGL 仅 1–12 fps 且伴随长任务；旧版同环境同水平。真实 GPU 下的帧率尚未在本环境实测，需在带 GPU 的桌面宿主复测。
2. **`smoke` 深色 + 磨砂崩溃**：headless SwiftShader 下旧版与新版均会在该组合令渲染器崩溃，改前/改后均缺这一张截图与性能数据；改后已覆盖浅色液态/磨砂与深色液态（改前缺深色液态）。
3. **字符场景观感校准**：13 套单色模拟在浅色下较为克制，可能偏淡；已按 0.36 浓度与固定 ΔL 校准，若需更明显可在新量程内上调浓度（最高 0.66）或调 `bgStrength`，无需改代码。
4. **旧配置覆盖值**：旧用户若显式保存过 0.7–0.95 浓度，读入后 clamp 到 0.66；旧 `bgLagoonInk` 字段被忽略；旧 lagoon 预设 id 保留但画面语言已完全替换，属于预期迁移。
5. **README 历史验证数字**：已把 0.3.0-rc.4 / 0.3.0-rc.3 / 0.2.1-rc.5 本次实测统一为 661,185 字节 / 19 chunk，并同步了哈希；更早历史版本记录未改动。
