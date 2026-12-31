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
