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
  // 第 r54 轮批量曲库 / 安卓标准排布新增：仍为官方图标集中已有 pathData 的语义近似映射，
  // 不新增自制路径。Archive→文件夹、MonitorHeart→分析洞察、AlignLeft→排序、
  // Inbox→队列、Volume2→曲库、ChevronDown→折叠、Home→大厅、RefreshCw→重新分析。
  Archive as Folder,
  MonitorHeart as Insights,
  AlignLeft as Sort,
  Inbox as Queue,
  Volume2 as Library,
  ChevronDown,
  Home,
  RefreshCw,
  Search,
  Sliders,
} from './drop-in/icons';
