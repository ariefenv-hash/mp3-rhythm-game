/**
 * 实验田 main 分支 drop-in/icons 的兼容层。
 * 业务侧 7 个 .tsx 原用 lucide-react；现全部改从此处导入，
 * 图标 pathData 一律来自 src/drop-in/icons/materialSymbols.ts（官方 Material Symbols Rounded）。
 * 其中 10 个用名在官方图标集里无同名项，按语义近似映射（如实登记，不新增自制路径）。
 */
export {
  Download, Loader2, Pause, Play, Plus, RotateCcw, X,
  Volume2 as Music,
  Mic as AudioWaveform,
  Underline as Minus,
  Share2 as Share,
  Sliders as Settings,
  Sliders as SlidersHorizontal,
  CloseSmall as Square,
  Eraser as Trash2,
  ImagePlus as Upload,
  Wifi as WifiOff,
} from './drop-in/icons';
