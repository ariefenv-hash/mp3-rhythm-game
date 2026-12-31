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
