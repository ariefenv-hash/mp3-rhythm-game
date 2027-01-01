# MP3 自动节奏关卡 · mp3-rhythm-game

导入本地 MP3 自动生成四轨节奏关卡：真实起音检测、BPM 估计、动态节拍跟踪、
−150～+150 ms 音画偏移校准、内置《晨光练习曲》；音乐只在本机解析。
Vite + React 19 + Tailwind 4 + PWA。

**线上**：https://ariefenv-hash.github.io/mp3-rhythm-game/

## 来源与排除

本仓由 `mp3-rhythm-game.zip`（上传时带 `.txt` 后缀）去后缀解压而来，44 个条目原样解出：
ZIP 完整性 `testzip()` 无损坏，sha256 前缀 `7baa72040b234b18`。

排除 AI Studio 模板文件与痕迹：

| 项 | 处理 |
|---|---|
| `.env.example`、`metadata.json`、`bun.lock` | 删除（含 `GEMINI_API_KEY` / `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API` 声明） |
| `package.json` | `react-example` → 仓库名；删 `@google/genai` / `express` / `dotenv` / `tsx` / `@types/express` / `autoprefixer` / `esbuild` / `lucide-react` 零引用依赖，**版本号一个不动** |
| `vite.config.ts` | 去 `DISABLE_HMR` 与 `__dirname` 脚手架；保留 `src/assets` → `dist` 资产复制（包内背景图以 `/src/assets/images/...` 引用）并改用 ESM `fileURLToPath`；base 由 `VITE_BASE_PATH` 注入 |
| `.gitignore` | 删 `!.env.example` |
| `index.html` | Google Fonts 外链改非阻塞加载 |

`dist/` 预构建产物不入库，由 CI 从源码构建。

## 组件贯穿（实验田 main 分支）

组件来源统一为 **`ariefenv-hash/md3e-try` 的 `main` 分支 `6fd488cb` 的 `drop-in/`**：
整份 44 文件逐字节复制到 `src/drop-in/`（11 个 AOSP 引擎/令牌、26 个组件、官方 Material Symbols 内联图标、公共资源路径助手与随包自检）。

- **图标**：5 个业务 `.tsx` 全部从 `lucide-react` 改为 `src/drop-in-icons.ts`；
  该文件只做重导出，pathData 一律来自 `src/drop-in/icons/materialSymbols.ts`（官方 Material Symbols Rounded）。
  10 个在官方图标集无同名项的 lucide 用名按语义近似映射，逐项登记在文件注释里，业务 JSX 一字未动。
- **开关**：`SettingsDrawer` 两个原生 checkbox → `AospExpressiveSwitch`（MDC-Android 1.14.0 materialswitch 逐值移植，52×32 轨道 / 24↔28 小球 / 弹簧跟手）。
- **滑块**：`SettingsDrawer` 两个 + `CalibrationModal` 一个原生 range → `AospExpressiveSlider`（XS 16dp 轨道 / 4→2dp 手柄 / rAF 命令式跟手）。
- **涟漪**：`App` 三个主按钮包 `AospRippleSurface`（A17 RippleShader WebGL2 真移植），不传 onClick 避免与内部按钮双触发。
- **统一桥**：`src/theme/expressiveBridge.ts` 提供全部实验田控件共用的 AOSP 参数（琥珀主色 `#e8a849` 经 `hexToRgbaWave` 派生波色），避免各处自造取值。

原生按钮与暗色琥珀主题保留，不与 M3 组件体系强行混排；`Loader2` 等图标仍走实验田图标通道。

## 运行

```bash
npm install
npm run dev          # http://localhost:3000
npm run lint         # tsc --noEmit
npm run build        # dist/
node src/drop-in/verify.mjs   # 随包自检（零依赖）
```

## 部署

`.github/workflows/deploy-pages.yml`：push `main` 或手动触发 → Node 22 装依赖 →
`VITE_BASE_PATH=/mp3-rhythm-game/` 构建 → 子路径适配（manifest / 图标 / 背景图引用）→
同步 `dist/` 到 `gh-pages`。Pages 为 legacy 模式、`gh-pages /root`、强制 HTTPS。
本侧直访 `*.github.io` 受出口策略限制，线上状态以 Pages API `built` + 产物回读为准。

## 字体搭配（先网络调研，再选型落地）

调研口径：一个 **display voice** + 一个 **text workhorse** + 可选一个仅用于数据的等宽体，
最多三档角色；可变字体用一个文件覆盖多字重，`opsz` 光学尺寸交给浏览器自动 [citation:27][citation:29]；
游戏 UI 用有性格的展示体做标题与大数字、清晰无衬线做设置与说明，
分数/计时/BPM 交给等宽体与 `tabular-nums` [citation:21][citation:28]；中文宋体配衬线西文、中文黑体配无衬线西文 [citation:24][citation:26]；
高对比游戏区应避免渐变与柔和发光 [citation:28][citation:23]。

| 角色 | 字体 | 承担 |
|---|---|---|
| display | **Fraunces**（可变 `opsz 9..144` / `wght 400..900`，软衬线带 wonk 气质）+ **Noto Serif SC** 承接中文 | 曲名、标题、成绩大字 |
| text | **Noto Sans SC** | UI、正文、设置、说明 |
| mono | **JetBrains Mono** | BPM、ms、计时、成绩（`tabular-nums`） |

Fraunces 属「warm / crafted / artisanal」的软衬线可变展示体，
`opsz` 轴让大字号自动收紧笔画细节，正是「优雅又有表现力」而不吵的那一类 [citation:29]；
搭配表里的 `Fraunces + 中性无衬线` 也是 2026 常用组合之一 [citation:30]。
中文侧用思源宋体承接衬线标题、思源黑体承接正文，符合「中文宋体配衬线西文」的混排口径 [citation:26][citation:31]。

实现：`index.html` 一条 Google Fonts CSS2 链接（四族、非阻塞 `media="print" onload`）、
`src/index.css` 的 `@theme` 三变量 + `font-optical-sizing: auto`；
PWA 的 runtimeCaching 已覆盖 `fonts.googleapis.com` / `fonts.gstatic.com`。

## 扁平化：去掉多余渐变色与伪高光色

- **CSS 渐变 2 处**：背景压暗层、封面占位 → 纯色
- **画布渐变 4 处**：highway 底、按键闪光柱、判定线、顶部渐隐 → 纯色／两段纯色带
  （顶部带只保留音符进场的功能性淡入，不再用渐变）
- **伪高光亮色**：`#f2c472`（比主色亮一档）34 处全部收敛为主色 `#e8a849`；
  判定线「中间提亮、两端压暗」的伪高光渐变改扁平主色；未使用的 `glow` 字段删掉
- **半透明白描边 37 处** → 扁平纯色 `--color-hairline: #2b303a`；
  **半透明白底 12 处** → 纯色 tonal container；**装饰投影 9 处**退役；
  退役 `studio-slider` 残留样式（含 `box-shadow` 伪高光与 hover 缩放）
- 层级改由 `surface / surface-raised / hairline` 纯色分层承担，与「扁平态、无渐变干扰」一致，
  也呼应游戏区「避免渐变、外发光和柔和阴影」的取向 [citation:23][citation:28] 

**如实保留**：`#f5ce80` 是 `perfect` 判定文字与 1/4 轨音符的语义色（不是装饰高光，去掉会抹掉判定分级）；
画布 `rgba(243,240,232,…)` 是 hairline 分隔线、节拍网格线与未播放波形的功能性层级；
`backdrop-blur` 是氛围层；实验田 `src/drop-in/` 44 文件逐字节未动（内部状态层属 M3 真源语义）。

## 性能与分析速率优化（DSP / Worker / 预渲染 PCM）

**先测基线再动手**：71.5 秒合成信号的 DSP 基准 179.7ms；浏览器端到端「内置曲目就绪」中位
28,497ms（其中约 26 秒耗在每次启动的 `OfflineAudioContext` 离线合成）；导入 WAV 落地中位
164.7ms；JS 堆 36MB；长任务含 390–490ms。

### 1. 内置曲目：一次确定性预渲染，取代每次启动的合成

`public/builtin/morning-etude-22050.wav` 是**在真实浏览器里跑一次原合成器**导出的
(L+R)/2、22050 Hz、16-bit PCM（3.15 MB）。运行时用纯 JS 解析 RIFF 头还原成双声道
AudioBuffer（不走 `decodeAudioData`，避免被重采样到 AudioContext 采样率而偏离分析基准）。
因为原合成用的是确定性 PRNG，mixdown(step=2) 与预渲染产物同口径，谱面/BPM/起音数不变。
静态资源不可用时自动回退到原 `renderMorningEtudeBuffer(44100)` 合成链路。

PWA 侧把 `wav` 纳入 `globPatterns`，并把 `maximumFileSizeToCacheInBytes` 放宽到 4 MiB，
保证 3.15 MB 资源进 precache、离线可用；`sw.js` 里已实测同时包含 wav 与 worker chunk。

### 2. DSP 算法全量优化（输出逐值一致）

| 优化 | 原来 | 现在 |
|---|---|---|
| FFT 旋转因子 | 每层递推 `wlenR/wlenI` | 预计算 cos/sin 表，按增量索引查表 |
| FFT 位反转 | 每帧 511 次迭代 + swap | 预计算 rev 表，窗函数填充时直接按位反转序写入 |
| FFT 蝶形 | 反复读 q 侧数组、`k*stride` | 缓存读数、`ti` 递增、`k=0` 免乘分支 |
| 频谱幅值 | `Math.hypot` | `Math.sqrt(re²+im²)` |
| 对数压缩 | 每 bin `Math.log1p` | sqrt 均匀索引 LUT + 线性插值（偏差 <1e-6） |
| 幅值缓冲 | 每帧 256 次赋值 | `mag/prevMag` 双缓冲交换 |
| 节拍 DP | O(n×step) 次 `Math.log` | 罚分只依赖 dist，预计算 `penaltyByStep` |
| 起音持续能量 | 每个起音扫一段 RMS | `rmsPrefix` 前缀和 O(1) |
| 密度守卫 | 内层回扫 | 双指针 |
| 声道降混 | 三层嵌套循环 | 常见 1/2 声道 × step 1/2 单层顺序访存特化 |

`dsp.ts` 为纯函数层（可在 Worker/主线程共用），10 项输出指纹（BPM、置信度、起音数、
节拍数、前 8 拍、三档谱面音符数、前 10 个音符、波形/能量前 8 项）与优化前**逐值一致**。

### 3. Web Worker 分析 + 共享解码上下文

`analyzer.worker.ts` 承接 DSP；`analyzer.ts` 只做声道拷贝（transfer）与结果组装，
进度通过 `postMessage` 回传。Worker 内 `cooperativeYield=false`，不再有 `setTimeout(0)`
让出开销；主线程回退路径仍按宏任务让出保证进度可见。Worker 创建失败/运行报错时
自动重新拷贝声道并在主线程重跑。另抽出 `audioContext.ts` 共享一个轻量 AudioContext
用于 `decodeAudioData` 与 `createBuffer`，避免每次导入新建再关闭。

### 4. 实测结果（同一无头 Chromium、同一合成信号）

| 指标 | 优化前 | 优化后 |
|---|---|---|
| 内置曲目就绪（中位） | 28,497 ms | **1,219 ms**（≈23×） |
| DSP 纯耗时（中位） | 179.7 ms | **113.5 ms**（−37%） |
| 导入 WAV 落地（中位） | 164.7 ms | 171 ms（端到端持平；decode 11–43ms、React 进度重渲染占主导） |
| JS 堆 | 36 MB | 25 MB |
| 最长长任务 | 390–490 ms | 261–337 ms |
| 输出指纹 | 基准 | 10/10 逐值一致 |

**如实说明**：导入链路的端到端墙钟未明显下降，收益集中在 DSP 计算本身与主线程不再阻塞；
内置曲目的巨大提速来自把 26 秒的重复离线合成换成一次预渲染资源加载。
CI 的 `Build` 步骤现在在失败时把日志尾部回显为 annotation，便于定位构建问题。

## 交互细节增强

沿既有的扁平纯色视觉纪律补了一批微反馈，**不新增渐变、阴影、白伪高光与新配色**，
也不新增任何设置项；全局 `prefers-reduced-motion` 降级继续生效。

**界面层（CSS 微交互类，仅挂 className）**
- `micro-press`：按下时 1px 下沉 + 0.985 缩放，140ms 回弹；禁用态与减弱动效自动跳过
- `micro-focus`：键盘走查统一 2px 焦点环，用 `outline` 而非投影
- `micro-nav`：文字导航 hover 才浮出 2px 下划线，位置固定不挤动布局
- `micro-enter`：弹窗 / 错误条 / 拖放层 / 解析卡片 / 倒计时 / 暂停页 170ms 上浮淡入
- `micro-num`：数值读数等宽化，跳数不抖

覆盖大厅、设置、校准、结果页、暂停页、PWA 引导与离线指示共 45 处挂接。

**画布层（7 项，全为纯色绘制）**
- 轻触震动（8ms），借已有「轻击反馈音效」开关门控，无能力浏览器静默跳过
- 判定线在按下轨道段局部压实加粗，并在上方浮出 12px 小刻度
- 接收器按下整体下沉 2px，键帽文字同步位移
- 长按时接收器底边显示推进刻度（长度随 `holdProgress`）
- 命中瞬间判定线出现与涟漪同生命周期的同步短横
- 判定文字 90ms 内轻微上浮 6px
- 整十连击的短暂里程碑：连击数字切到强调色

**验收**：全流程演示 219/219 ALL PASS；交互细节专项 18/18 ALL PASS（真实按下态
transform 变化、hover 下划线、Tab 焦点环、弹窗动画名/时长、减弱动效降级、
画布 fillRect 探针确认压实段与小刻度、键帽 y 位移恰好 2px、震动调用、零 pageerror）。
A/B 交替实测确认微交互对首屏与导入耗时的影响落在环境噪声范围内，无系统性回退。

## 第 r54 轮：批量曲库、分析增强与安卓标准重排

### 1. 导入乐曲的功能性增强（含文件夹一次性导入）

- **多文件选择**：`<input type="file" multiple>` 一次选多首；曲库抽屉内「多首音频」按钮直连。
- **整个文件夹**：`<input webkitdirectory>`（挂载后补 DOM 属性，React 类型无此字段）一次导入目录内全部音频；拖放走 `DataTransferItem.webkitGetAsEntry()` 递归读取目录条目，支持直接把文件夹拖进窗口。
- **系统目录选择器**：设备支持 File System Access API 时（桌面 Chromium 的 `showDirectoryPicker`），抽屉多出「系统目录选择」按钮，遍历 `dir.values()` 取文件；不支持时自动隐藏，不假装有能力。
- **批量队列解析**：逐首串行（共享单个分析 Worker，避免并发 postMessage 冲突），失败的单首记录原因不中断，进度显示「第 i/N 首 + 当前阶段 + 总体进度 + 已完成/跳过数」；完成后自动选中第一首新曲并打开曲库。
- **曲库持久化**：IndexedDB `rhythm_library_v2` 存「原始文件 Blob + 可序列化分析结果」，不存 AudioBuffer；重开秒开，选中时仅走 `decodeAudioData`（11–43ms）还原播放缓冲，不重跑 DSP。配额不足时曲目仅本次会话可用并如实提示。

### 2. 多首切换与选择

- M3 Navigation drawer（桌面 360dp standard / 手机 modal bottom sheet，scrim 32%）承载曲库：56dp 项高、inset 12dp、secondaryContainer 胶囊选中态、24dp 图标位。
- 搜索（曲名/来源）、5 档排序（最近演奏 / 最近导入 / 曲名 / BPM / 时长）、逐首移除、切回内置《晨光练习曲》；列表项直接副标题展示 BPM / 时长 / 标准谱面键密度。
- 上次选中的曲目由 localStorage 记录，刷新自动恢复。

### 3. 分析能力增强（不改任何既有输出）

在 `dsp.ts` 末尾由既有中间量派生 `TrackInsights`：动态范围 dB、峰值/均值 RMS、静音占比、起音密度、四频段谱通量占比、能量离差系数、三档每秒音符数与长按占比、节拍/小节数。BPM、置信度、节拍、起音、波形、三档谱面等 10 项指纹逐值不变。UI 的「曲目分析洞察」卡（M3 Filled Card + 折叠）展示指标网格、频段平衡条与三档对比表，底栏「分析」目的地可直达。

### 4. 按普通 Android 应用构建标准重排 UI

几何取值来自 `src/drop-in/components/M3StructuralComponentsGallery.tsx` 组件头注释所引 MDC-Android 1.14.0 tokens（✓ token 核实 / ◇ 规范值）：

| 结构 | 真值 | 落地 |
|---|---|---|
| Navigation bar | `m3_comp_nav_bar_container_height=64dp` ✓ · 指示条 56×32dp ✓ · labelMedium ✓ | 底部四目的地：曲库 / 分析 / 校准 / 设置 |
| FAB | 56dp primary container ✓ | 右下「开始演奏」，bottom 避开 64dp 导航栏 |
| Navigation drawer | 宽 360dp ✓ · inset 12dp ✓ · 图标 24dp ✓ · scrim 32% ◇ | 曲库抽屉，手机为 modal bottom sheet |
| Filled Card | `shapeAppearanceCornerMedium=12dp` ✓ · level0 ✓ | 当前曲目卡、波形区、洞察区 |

**顶部带图标与名称的 App Bar 完全省略**：应用图标与名称已由浏览器标签页的 favicon + `<title>` 呈现，去掉后可把垂直空间还给内容区。游戏进行中仍是沉浸式 HUD（无 App Bar），暂停/结果页沿用原有弹层。配色维持本仓既有琥珀深色扁平主题，不与 M3 色角色强行混排。

### 5. 验收

`npm run lint`（tsc）、`node src/drop-in/verify.mjs`（随包自检）、`npm run build` 与真 Chrome + Playwright `node scripts/verify-browser.mjs`；证据 `docs/verify-r54.json`。验证脚本自行生成 5 段本机 WAV（不发网络请求），覆盖多文件/文件夹批量导入、曲库搜索排序切换删除、刷新恢复、洞察卡、安卓结构尺寸与三档视口零溢出。

### 6. 落地证据（第 r54 轮）

- `docs/verify-r54.json`：真 Chrome 153 + Playwright **34/34 全过**（部署副本口径，与 CI 子路径适配一致）。
- `docs/shot-lobby-desktop.png`（曲库抽屉打开）、`docs/shot-lobby-mobile.png`、`docs/shot-settings.png`。
- **被改动板块全量核查 · 滑块手柄**：设置抽屉与校准弹窗仍全部走实验田 `AospExpressiveSlider`，源码中 `type="range"` 出现 0 次；真浏览器 DOM 实测 `input[type=range]` = 0，两个竖柄为 **4px 宽 × 32px 高**（`compact` + `size="xs"` 真值：4dp 手柄 / 32dp 高 / 6dp 断隙 / 4dp stop indicator），非浏览器默认圆点。
- `npm run verify`（tsc + drop-in 自检）、`npm run verify:browser`、`npm run build` 与 CI `Static audit (r54)` 7 项静态断言同轮全绿。

## 第 r55 轮：图片主题色 · APK · 统一图标

### 1. 新增一套主题色：上传图片自动分析

把实验田/color-notes 同口径的 AOSP 真源取色接进本仓，直接消费 `src/drop-in/aosp/dynamicColor.ts` 已移植的实现：

```
图片 → 64px 本机 canvas 降采样 → quantizeWsmeans (QuantizerWsmeans.java)
     → scoreWallpaperColors (Score.java) 得最多 4 个候选种子
     → buildM3Theme(seed, 'fidelity', dark) 生成整套 M3 色角色
     → 27 个 --c-* CSS 变量 + AppPalette 同时注入 DOM / Canvas / 实验田组件桥
```

- 默认仍是原琥珀深色扁平主题（`:root` 逐字取值），**零视觉回归**；图片主题覆盖后可一键恢复。
- 全站硬编码色已改为 CSS 变量；Canvas 四轨色、判定色、波形、滑块/开关的 accent、涟漪色、`meta[theme-color]` 全部跟随。
- 上传图可作背景（模糊 0–60px、压暗 0–90% 可调），正文卡片仍不透明以保证可读性。
- 种子 / 候选 / 参数 / 背景 Blob 存本机 IndexedDB `rhythm_theme_v1`，刷新自动恢复；图片绝不上传。
- 控件在「设置 → 图片主题色」：上传、候选主色卡、两个实验田竖柄滑块、恢复默认。PWA 与 APK 共用同一份注入逻辑。

### 2. CI 生成 APK

`.github/workflows/build-apk.yml`（与 Pages 部署解耦）：`npm ci` → `lint` → drop-in / 图标自检 → `VITE_BASE_PATH=./ vite build` → `adapt-apk.mjs`（相对路径化 manifest / index.html / registerSW.js / bundle 背景图）→ `npx cap sync android` → 无漂移检查 → `setup-java 21` + `setup-android` 下 `gradlew assembleDebug` → 校验 APK 内图标与 Web 资产 → 上传 artifact `mp3-rhythm-game-debug-apk`。到 Actions 最新一次 `Build APK` 的 Artifacts 下载即可。

`capacitor.config.json`：`appId=com.ariefenv.mp3rhythm`、`webDir=dist`；`android/` 工程入库，`assets/public` 等生成物由 `android/.gitignore` 排除。

### 3. 图标优化：PWA 与 APK 通用

`scripts/gen-icons.mjs` 一处定义几何，产出 5 份 SVG 主源 + 4 张 PWA PNG + 20 张各密度 APK PNG + 2 份 adaptive XML + 背景色；`scripts/verify-icons.mjs --check` 为纯 Node 静态门禁（40 项）。

- 新主源：四轨 + 判定线 + 四枚错位音符 + 接收点，内容统一 `scale(.82)` 收进 maskable 中心安全区；无渐变、与站内扁平主题同色。
- PWA：`any` / `maskable` / `apple-touch-icon` 全部由主源渲染。
- APK：legacy + round + adaptive foreground（108dp 画布）+ **Android 13+ monochrome 主题图标**；`mipmap-anydpi-v26` 两份 XML 均声明 `<monochrome>`。
- 清掉 Capacitor 模板蓝色 X 启动图全套与模板矢量前景；`styles.xml` 的启动主题改指 `@color/ic_launcher_background` 与统一前景；`colors.xml` 与 Web 主色同值。

### 4. 验收

`tsc` 0 · drop-in 自检全绿 · 图标自检 **41/41** · 真 Chrome 153 + Playwright **45/45**（含上传图片取色、4 候选、五支色角色切换、候选重算、刷新持久化、恢复默认、图片主题下仍无原生 range、三档视口零溢出、零报错）· `cap sync` 无漂移。证据 `docs/verify-r55.json`、`docs/verify-icons.json`。

如实留口：M3 `error` 色角色未由 `buildM3Theme` 导出，图片主题下 danger 系列沿用既有常量；本沙盒无 Android SDK / JDK 21，Gradle 出包由 CI 侧执行，本地只验证到产物与接线。


### 5. 落地确认

`main 0f5b1b1` · **Build APK #53144086202 success**，artifact `mp3-rhythm-game-debug-apk`（7,794,039 B）可在 Actions 页下载；**Build & Deploy Pages 同轮 success**，Pages `built`，gh-pages 21 文件与本地子路径适配副本逐位一致（21/0/0）。三条 CI 红灯均已由后续成功覆盖：首次 `setup-android@v3` 出网失败 → 改用 runner 自带 SDK；二次 `colors.xml` 注释含 `--` 触发 `mergeDebugResources` 失败 → 修正并加静态门禁。

