import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AudioWaveform,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Upload,
} from './drop-in-icons';
import {
  type AnalyzedTrack,
  DIFFICULTY_META,
  type Difficulty,
  type GamePhase,
  type GameSettings,
  type HudSnapshot,
  LANE_KEYS,
  MAX_AUDIO_DURATION_SEC,
  MAX_FILE_SIZE_BYTES,
  type PlayResult,
} from './types/game';
import {type AnalysisProgress, analyzeAudioBuffer} from './audio/analyzer';
import {getSharedDecodeContext} from './audio/audioContext';
import {loadMorningEtudeTrack, MORNING_ETUDE_ID} from './audio/morningEtude';
import {
  buildTrackFingerprint,
  clearAllRecords,
  getBestRecord,
  loadSettings,
  saveBestRecord,
  saveSettings,
} from './lib/storage';
import {
  type LibraryEntry,
  type LibrarySort,
  loadActiveId,
  loadLibrary,
  putEntry,
  removeEntry,
  saveActiveId,
  touchPlayed,
} from './lib/library';
import {type PlaySessionOutcome, RhythmCanvas} from './components/RhythmCanvas';
import {WaveformPreview} from './components/WaveformPreview';
import {CalibrationModal} from './components/CalibrationModal';
import {SettingsDrawer} from './components/SettingsDrawer';
import {ResultScreen} from './components/ResultScreen';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {
  AndroidNavBar,
  InsightsCard,
  LibraryDrawer,
  type NavDestination,
  StartFab,
} from './components/LibraryChrome';
import {AospRippleSurface} from './drop-in/components/AospRippleSurface';
import {type AppPalette, applyAppPalette, currentPalette, DEFAULT_PALETTE, resetAppPalette} from './theme/palette';
import {
  analyzeImageFile, buildThemeFromSeed, clearStoredTheme, INITIAL_THEME_STATE,
  type ImageThemeState, loadStoredTheme, saveStoredTheme,
} from './theme/imageTheme';
import {hexToRgbaWave} from './drop-in/aosp/dynamicColor';

const STUDIO_BACKDROP_URL = '/src/assets/images/stage_studio_backdrop_1798730932095.jpg';

const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];
const AUDIO_RE = /\.(mp3|wav|m4a|ogg|aac|flac|webm)$/i;

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatFileSize(bytes: number): string {
  if (bytes <= 0) return '内置合成';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') || AUDIO_RE.test(file.name);
}

/** 读取拖入的目录条目（webkitGetAsEntry），设备不支持时回退到普通多文件列表。 */
async function readEntry(entry: any): Promise<File[]> {
  if (entry.isFile) {
    return new Promise<File[]>((resolve, reject) => entry.file((f: File) => resolve([f]), reject));
  }
  if (!entry.isDirectory) return [];
  const reader = entry.createReader();
  const out: File[] = [];
  for (;;) {
    const batch: any[] = await new Promise((resolve, reject) =>
      reader.readEntries((entries: any[]) => resolve(entries), reject)
    );
    if (!batch.length) break;
    for (const child of batch) out.push(...(await readEntry(child)));
  }
  return out;
}

interface BatchState {
  total: number;
  index: number;
  currentTitle: string;
  errors: string[];
  newIds: string[];
  quotaWarn: boolean;
}

export default function App() {
  const [phase, setPhase] = useState<GamePhase>('lobby');
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [track, setTrack] = useState<AnalyzedTrack | null>(null);
  const [builtInTrack, setBuiltInTrack] = useState<AnalyzedTrack | null>(null);
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [activeId, setActiveId] = useState<string | null>(() => loadActiveId());
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [librarySort, setLibrarySort] = useState<LibrarySort>('added');
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [batch, setBatch] = useState<BatchState | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgress>({
    stage: '准备加载内置曲目《晨光练习曲》',
    percent: 0,
  });
  const [isInitializingBuiltIn, setIsInitializingBuiltIn] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [canPickFolder] = useState(
    () => typeof (window as unknown as {showDirectoryPicker?: unknown}).showDirectoryPicker === 'function'
  );

  const [sessionKey, setSessionKey] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [result, setResult] = useState<PlayResult | null>(null);
  const [recordsVersion, setRecordsVersion] = useState(0);

  // —— 第 r55 轮：图片主题（AOSP 真源取色 → 整套 M3 色角色）——
  const [imageTheme, setImageTheme] = useState<ImageThemeState>(INITIAL_THEME_STATE);
  const [themePalette, setThemePalette] = useState<AppPalette>(DEFAULT_PALETTE);
  const themeFileRef = useRef<File | null>(null);
  const bgUrlRef = useRef<string | null>(null);

    const [showCalibration, setShowCalibration] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const [hud, setHud] = useState<HudSnapshot>({
    score: 0,
    combo: 0,
    multiplier: 1,
    hp: 100,
    progress: 0,
    currentTime: 0,
    duration: 1,
    accuracy: 100,
    counts: {perfect: 0, great: 0, good: 0, miss: 0},
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const prevPhaseRef = useRef<GamePhase>('lobby');
  /** 已解码/已分析的曲目内存缓存，切换时零解码开销 */
  const tracksRef = useRef<Map<string, AnalyzedTrack>>(new Map());
  const bootRef = useRef(false);

  const updateSettings = useCallback((patch: Partial<GameSettings>) => {
    setSettings((prev) => {
      const next = {...prev, ...patch};
      saveSettings(next);
      return next;
    });
  }, []);

  /** 曲库条目 → 解码 Blob → 组装 AnalyzedTrack（分析结果无需重跑 DSP）。 */
  const materialize = useCallback(async (entry: LibraryEntry): Promise<AnalyzedTrack> => {
    const cached = tracksRef.current.get(entry.id);
    if (cached) return cached;
    const decodeCtx = getSharedDecodeContext();
    const buf = await entry.file.arrayBuffer();
    const audioBuffer = await decodeCtx.decodeAudioData(buf.slice(0));
    const made: AnalyzedTrack = {...entry.meta, audioBuffer};
    tracksRef.current.set(entry.id, made);
    return made;
  }, []);

  const selectTrack = useCallback(
    async (id: string) => {
      const entry = library.find((e) => e.id === id);
      if (!entry) return;
      setErrorMsg(null);
      try {
        const made = await materialize(entry);
        setTrack(made);
        setActiveId(id);
        saveActiveId(id);
        setResult(null);
        setLibraryOpen(false);
        setPhase('lobby');
      } catch {
        setErrorMsg(`无法解码「${entry.meta.title}」，可能文件已损坏，请重新导入。`);
      }
    },
    [library, materialize]
  );

  // 启动：内置曲目与本机曲库并行加载；曲库有上次选中项时直接恢复
  useEffect(() => {
    if (bootRef.current) return;
    bootRef.current = true;
    let cancelled = false;
    (async () => {
      const [etude, entries] = await Promise.all([
        loadMorningEtudeTrack((p) => {
          if (!cancelled) setAnalysisProgress(p);
        }).catch((err) => {
          if (!cancelled) setErrorMsg(err instanceof Error ? err.message : '初始化内置曲目失败');
          return null;
        }),
        loadLibrary(),
      ]);
      if (cancelled) return;
      if (etude) {
        setBuiltInTrack(etude);
        tracksRef.current.set(etude.id, etude);
      }
      setLibrary(entries);
      setIsInitializingBuiltIn(false);
      const wanted = loadActiveId();
      if (wanted === MORNING_ETUDE_ID && etude) {
        setTrack(etude);
      } else {
        const entry = entries.find((e) => e.id === wanted);
        if (entry) {
          try {
            setTrack(await materialize(entry));
          } catch {
            if (etude) setTrack(etude);
          }
        } else if (etude) {
          setTrack(etude);
          setActiveId(etude.id);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [materialize]);

  const clearCountdownTimer = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(0);
  }, []);

  useEffect(() => () => clearCountdownTimer(), [clearCountdownTimer]);

  /** 单首：校验 → 解码 → Worker DSP → 分析结果 + 内存缓存 */
  const analyzeFile = useCallback(async (file: File): Promise<AnalyzedTrack> => {
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`超过 100 MB 上限（${formatFileSize(file.size)}）`);
    }
    if (!isAudioFile(file)) throw new Error('不是支持的音频格式');
    const arrayBuf = await file.arrayBuffer();
    const decodeCtx = getSharedDecodeContext();
    const decoded: AudioBuffer = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    if (decoded.duration > MAX_AUDIO_DURATION_SEC + 1) {
      throw new Error(`时长 ${formatDuration(decoded.duration)} 超过 8 分钟`);
    }
    const cleanTitle = file.name.replace(/\.[^/.]+$/, '').trim() || '未命名音频';
    return analyzeAudioBuffer(decoded, {
      id: buildTrackFingerprint(file),
      title: cleanTitle,
      subtitle: `本地音频 · ${formatFileSize(file.size)} · 未上传`,
      isBuiltIn: false,
      fileSizeBytes: file.size,
      onProgress: setAnalysisProgress,
    });
  }, []);

  /** 批量队列导入：逐首串行（共享 Worker 单通道），失败不中断，自动选中第一首新曲。 */
  const handleAudioFiles = useCallback(
    async (files: File[]) => {
      const audio = files.filter(isAudioFile);
      if (!audio.length) {
        setErrorMsg('未发现可解析的音频文件（MP3 / WAV / M4A / OGG / AAC）。');
        return;
      }
      setErrorMsg(null);
      setLibraryOpen(false);
      prevPhaseRef.current = phase;
      const state: BatchState = {
        total: audio.length,
        index: 0,
        currentTitle: audio[0].name,
        errors: [],
        newIds: [],
        quotaWarn: false,
      };
      setBatch(state);
      setPhase('analyzing');
      setAnalysisProgress({stage: '读取本地音频文件', percent: 6});

      for (let i = 0; i < audio.length; i++) {
        const file = audio[i];
        setBatch((s) => (s ? {...s, index: i, currentTitle: file.name} : s));
        setAnalysisProgress({stage: `第 ${i + 1}/${audio.length} 首 · 读取本地音频文件`, percent: 6});
        try {
          const analyzed = await analyzeFile(file);
          const {audioBuffer: _buffer, ...meta} = analyzed;
          void _buffer;
          const entry: LibraryEntry = {
            id: analyzed.id,
            meta,
            file,
            addedAt: Date.now(),
            lastPlayedAt: 0,
          };
          tracksRef.current.set(analyzed.id, analyzed);
          setLibrary((prev) => [entry, ...prev.filter((e) => e.id !== entry.id)]);
          const persisted = await putEntry(entry);
          if (!persisted && !state.quotaWarn) {
            state.quotaWarn = true;
            setBatch((s) => (s ? {...s, quotaWarn: true} : s));
          }
          state.newIds.push(analyzed.id);
          if (i === 0) {
            setTrack(analyzed);
            setActiveId(analyzed.id);
            saveActiveId(analyzed.id);
          }
        } catch (err) {
          state.errors.push(
            `${file.name}：${err instanceof Error ? err.message : '无法解码此音频'}`
          );
        }
      }

      setResult(null);
      setPhase('lobby');
      setBatch(null);
      if (state.newIds.length) {
        setLibraryOpen(true);
        setLibrarySort('added');
      }
      if (state.errors.length) {
        setErrorMsg(
          `${state.errors.length} 首未能导入：${state.errors.slice(0, 3).join('；')}${
            state.errors.length > 3 ? ' …' : ''
          }`
        );
      }
      if (state.quotaWarn) {
        setErrorMsg((prev) =>
          [prev, '本机存储空间不足，部分曲目仅本次会话可用（分析结果保存在内存）。']
            .filter(Boolean)
            .join(' ')
        );
      }
    },
    [phase, analyzeFile]
  );

  const openFilePicker = () => fileInputRef.current?.click();
  const openFolderPicker = () => folderInputRef.current?.click();

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length) void handleAudioFiles(files);
  };

  /** File System Access API：设备允许时直接选择整个目录（Chromium 桌面）。 */
  const pickFolderNative = useCallback(async () => {
    const picker = (window as unknown as {
      showDirectoryPicker?: () => Promise<{
        values: () => AsyncIterable<{kind: string; getFile: () => Promise<File>}>;
      }>;
    }).showDirectoryPicker;
    if (!picker) return;
    try {
      const dir = await picker();
      const files: File[] = [];
      for await (const handle of dir.values()) {
        if (handle.kind === 'file') {
          const f = await handle.getFile();
          if (isAudioFile(f)) files.push(f);
        }
      }
      if (files.length) await handleAudioFiles(files);
      else setErrorMsg('所选文件夹内没有可解析的音频文件。');
    } catch (err) {
      // 用户取消：静默；其余错误如实提示
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorMsg(err instanceof Error ? err.message : '无法读取所选文件夹');
    }
  }, [handleAudioFiles]);

  const removeFromLibrary = useCallback(
    (id: string) => {
      void removeEntry(id);
      tracksRef.current.delete(id);
      setLibrary((prev) => prev.filter((e) => e.id !== id));
      if (activeId === id && builtInTrack) {
        setTrack(builtInTrack);
        setActiveId(builtInTrack.id);
        saveActiveId(builtInTrack.id);
      }
    },
    [activeId, builtInTrack]
  );

  const startPlay = useCallback(() => {
    if (!track || isInitializingBuiltIn) return;
    clearCountdownTimer();
    setResult(null);
    setHud({
      score: 0,
      combo: 0,
      multiplier: 1,
      hp: 100,
      progress: 0,
      currentTime: 0,
      duration: track.duration,
      accuracy: 100,
      counts: {perfect: 0, great: 0, good: 0, miss: 0},
    });
    setSessionKey((k) => k + 1);
    setLibraryOpen(false);
    setPhase('playing');
    if (!track.isBuiltIn) void touchPlayed(track.id);
  }, [track, isInitializingBuiltIn, clearCountdownTimer]);

  const pausePlay = useCallback(() => {
    clearCountdownTimer();
    setPhase((cur) => (cur === 'playing' ? 'paused' : cur));
  }, [clearCountdownTimer]);

  const resumePlay = useCallback(() => {
    setPhase('playing');
    setCountdown(3);
    let left = 3;
    clearCountdownTimer();
    setCountdown(left);
    countdownTimerRef.current = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearCountdownTimer();
      } else {
        setCountdown(left);
      }
    }, 620);
  }, [clearCountdownTimer]);

  const backToLobby = useCallback(() => {
    clearCountdownTimer();
    setResult(null);
    setPhase('lobby');
  }, [clearCountdownTimer]);

  const switchToBuiltIn = useCallback(() => {
    if (builtInTrack) {
      setTrack(builtInTrack);
      setActiveId(builtInTrack.id);
      saveActiveId(builtInTrack.id);
      setErrorMsg(null);
      setResult(null);
      setLibraryOpen(false);
    }
  }, [builtInTrack]);

  const handleNav = useCallback((d: NavDestination) => {
    if (d === 'library') setLibraryOpen((v) => !v);
    else if (d === 'insights') {
      setInsightsOpen(true);
      document.getElementById('insights-anchor')?.scrollIntoView({block: 'center', behavior: 'smooth'});
    } else if (d === 'calibration') setShowCalibration(true);
    else setShowSettings(true);
  }, []);

  const persistTheme = useCallback((patch: Partial<ImageThemeState> & {seed?: string}) => {
    setImageTheme((prev) => {
      const next = {...prev, ...patch};
      void saveStoredTheme({
        seed: next.seed, seeds: next.seeds, blur: next.blur, dim: next.dim,
        file: themeFileRef.current,
      });
      return next;
    });
    document.documentElement.style.setProperty('--bg-blur', `${patch.blur ?? imageTheme.blur}px`);
    document.documentElement.style.setProperty('--bg-dim', String(patch.dim ?? imageTheme.dim));
  }, [imageTheme.blur, imageTheme.dim]);

  const applySeed = useCallback((seed: string, seeds?: string[], file?: File | null) => {
    const palette = buildThemeFromSeed(seed).palette;
    applyAppPalette(palette);
    setThemePalette(palette);
    if (file) themeFileRef.current = file;
    persistTheme({seed, ...(seeds ? {seeds} : {})});
  }, [persistTheme]);

  const handleThemeImage = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('请选择图片文件（JPG / PNG / WebP）。');
      return;
    }
    try {
      const analysis = await analyzeImageFile(file);
      const url = URL.createObjectURL(file);
      if (bgUrlRef.current) URL.revokeObjectURL(bgUrlRef.current);
      bgUrlRef.current = url;
      applySeed(analysis.seeds[0] ?? '#e8a849', analysis.seeds, file);
      setImageTheme((prev) => ({...prev, bgUrl: url}));
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '无法在本机解析图片');
    }
  }, [applySeed]);

  const resetTheme = useCallback(() => {
    resetAppPalette();
    setThemePalette(DEFAULT_PALETTE);
    void clearStoredTheme();
    themeFileRef.current = null;
    if (bgUrlRef.current) URL.revokeObjectURL(bgUrlRef.current);
    bgUrlRef.current = null;
    document.documentElement.style.setProperty('--bg-blur', '0px');
    document.documentElement.style.setProperty('--bg-dim', '0.88');
    setImageTheme(INITIAL_THEME_STATE);
  }, []);

  // 启动时恢复上次图片主题（种子 + 背景 Blob），与曲库恢复并行、互不阻塞
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await loadStoredTheme();
      if (cancelled || !stored) return;
      const palette = buildThemeFromSeed(stored.seed).palette;
      applyAppPalette(palette);
      setThemePalette(palette);
      themeFileRef.current = stored.file
        ? new File([stored.file], 'theme-background', {type: stored.file.type || 'image/jpeg'})
        : null;
      let url: string | null = null;
      if (stored.file) url = URL.createObjectURL(stored.file);
      bgUrlRef.current = url;
      document.documentElement.style.setProperty('--bg-blur', `${stored.blur}px`);
      document.documentElement.style.setProperty('--bg-dim', String(stored.dim));
      setImageTheme({
        seed: stored.seed, seeds: stored.seeds, blur: stored.blur, dim: stored.dim, bgUrl: url,
      });
    })();
    return () => { cancelled = true; };
  }, []);

  const activeNav: NavDestination | null = showCalibration
    ? 'calibration'
    : showSettings
    ? 'settings'
    : libraryOpen
    ? 'library'
    : insightsOpen
    ? 'insights'
    : null;

  const handleFinish = useCallback((outcome: PlaySessionOutcome) => {
    const {isNewBest, previousBestScore} = saveBestRecord(outcome.trackId, outcome.difficulty, {
      score: outcome.score,
      rank: outcome.rank,
      accuracy: outcome.accuracy,
      maxCombo: outcome.maxCombo,
      cleared: outcome.cleared,
      medianAbsErrorMs: outcome.medianAbsErrorMs,
    });
    setRecordsVersion((v) => v + 1);
    setResult({
      ...outcome,
      isNewBest,
      previousBestScore,
    });
    setPhase('result');
  }, []);

  // Global keyboard shortcuts: Esc pause/resume, Space start/restart
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showCalibration || showSettings || libraryOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Escape') {
        if (phase === 'playing') {
          e.preventDefault();
          pausePlay();
        } else if (phase === 'paused') {
          e.preventDefault();
          resumePlay();
        }
        return;
      }

      if (e.code === 'Space' && !e.repeat) {
        if (phase === 'lobby' && track && !isInitializingBuiltIn) {
          e.preventDefault();
          startPlay();
        } else if (phase === 'result') {
          e.preventDefault();
          startPlay();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, showCalibration, showSettings, libraryOpen, track, isInitializingBuiltIn, pausePlay, resumePlay, startPlay]);

  // Drag & drop：支持多文件与整个文件夹（webkitGetAsEntry 递归）
  useEffect(() => {
    if (phase !== 'lobby') return;
    let dragDepth = 0;

    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragDepth++;
      setIsDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setIsDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepth = 0;
      setIsDragging(false);
      const items = Array.from(e.dataTransfer?.items ?? []);
      const entries = items
        .map((it) => (it as unknown as {webkitGetAsEntry?: () => unknown}).webkitGetAsEntry?.())
        .filter(Boolean);
      if (entries.length) {
        void Promise.all(entries.map((en) => readEntry(en))).then((groups) =>
          handleAudioFiles(groups.flat())
        );
      } else {
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (files.length) void handleAudioFiles(files);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [phase, handleAudioFiles]);

  // webkitdirectory 属性不在 React 类型定义里，挂载后补 DOM 属性
  useEffect(() => {
    folderInputRef.current?.setAttribute('webkitdirectory', '');
  }, []);

  const activeNotes = track ? track.charts[difficulty] : [];
  const holdCount = activeNotes.filter((n) => n.duration > 0).length;
  const bestRecord =
    track && recordsVersion >= 0 ? getBestRecord(track.id, difficulty) : null;

  const isGameActiveView = phase === 'playing' || phase === 'paused';

  return (
    <div className="relative min-h-dvh w-full bg-[var(--c-stage)] text-[var(--c-ivory)]">
      {/* Hidden file pickers：多选 + 文件夹 */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/mpeg,audio/mp3,audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
        onChange={onFileInputChange}
        className="hidden"
        data-testid="files-input"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={onFileInputChange}
        className="hidden"
        data-testid="folder-input"
      />

      {/* 背景：默认建筑摄影 / 图片主题时为上传图（模糊与压暗可调），PWA 与 APK 共用 */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true" data-testid="app-backdrop">
        <img
          src={imageTheme.bgUrl ?? STUDIO_BACKDROP_URL}
          alt=""
          referrerPolicy="no-referrer"
          data-testid={imageTheme.bgUrl ? 'theme-backdrop-img' : undefined}
          className={`h-full w-full object-cover transition-opacity duration-500 ${
            imageTheme.bgUrl ? '' : (isGameActiveView ? 'opacity-22' : 'opacity-30')
          }`}
          style={imageTheme.bgUrl ? {filter: `blur(${imageTheme.blur}px)`} : undefined}
        />
        <div
          className={imageTheme.bgUrl ? '' : 'absolute inset-0 bg-stage-88'}
          style={imageTheme.bgUrl ? {
            position: 'absolute', inset: 0,
            backgroundColor: `color-mix(in srgb, var(--c-stage) ${Math.round(imageTheme.dim * 100)}%, transparent)`,
          } : undefined}
        />
      </div>

      {/* Drag & drop overlay */}
      {isDragging && phase === 'lobby' && (
        <div className="micro-enter fixed inset-0 z-40 flex items-center justify-center bg-stage-82 p-6 backdrop-blur-sm">
          <div className="flex w-full max-w-md flex-col items-center rounded-2xl border border-dashed border-[var(--c-accent)] bg-[var(--c-surface)] px-8 py-12 text-center">
            <Upload className="h-9 w-9 text-[var(--c-accent)]" />
            <p className="mt-4 font-display text-lg font-semibold text-[var(--c-ivory)]">
              松开即可导入音频或整个文件夹
            </p>
            <p className="mt-1.5 text-xs text-[var(--c-muted)]">
              支持一次多首 · 100 MB / 8 分钟以内 · 仅在本机浏览器解析
            </p>
          </div>
        </div>
      )}

      {/* ==================== LOBBY VIEW（Android 标准结构：无 Top App Bar / Navigation bar / FAB / Drawer） ==================== */}
      {phase === 'lobby' && (
        <div className="relative z-10 flex min-h-dvh flex-col">
          {/* 应用图标与名称已由浏览器标签页的 favicon + <title> 呈现，顶部不再重复 App Bar */}
          <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pt-8">
            {errorMsg && (
              <div className="micro-enter mb-5 flex items-center justify-between gap-4 rounded-xl border border-danger-40 bg-danger-10 px-4 py-3 text-sm text-[var(--c-danger-soft)]">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="micro-nav micro-press micro-focus text-xs font-medium text-[var(--c-ivory)] underline-offset-4 hover:underline shrink-0"
                >
                  知道了
                </button>
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_420px] lg:items-stretch xl:grid-cols-[minmax(0,1.18fr)_460px] xl:gap-8">
              {/* 当前曲目 Filled Card：12dp 圆角 / level0 无投影 */}
              <section className="flex flex-col rounded-xl border border-hairline bg-[var(--c-surface)] p-5 sm:p-7">
                {/* Hero Track Header */}
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-xl border border-hairline bg-[var(--c-inset)] sm:h-28 sm:w-36">
                    {track?.coverUrl ? (
                      <img
                        src={track.coverUrl}
                        alt={track.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center bg-[var(--c-raised)] text-[var(--c-accent)]">
                        <AudioWaveform className="h-8 w-8" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--c-muted)]">
                      <span>{track?.isBuiltIn ? '内置示例' : '本地导入'}</span>
                      {track && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{track.bpm} BPM</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatDuration(track.duration)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{track.onsetCount} 处起音</span>
                        </>
                      )}
                    </div>
                    <h1 className="mt-1.5 truncate font-display text-2xl font-semibold tracking-tight text-[var(--c-ivory)] sm:text-3xl">
                      {track ? track.title : '晨光练习曲'}
                    </h1>
                    <p className="mt-1 text-xs text-[var(--c-muted)] sm:text-sm">
                      {isInitializingBuiltIn
                        ? `${analysisProgress.stage}（${analysisProgress.percent}%）`
                        : track?.subtitle ?? '准备就绪'}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <button
                        type="button"
                        onClick={() => setLibraryOpen(true)}
                        className="micro-press micro-focus py-1.5 text-xs font-medium text-[var(--c-accent)]"
                        data-testid="open-library"
                      >
                        曲库切换{library.length > 0 ? `（${library.length} 首）` : ''} ›
                      </button>
                      {track && !track.isBuiltIn && builtInTrack && (
                        <button
                          type="button"
                          onClick={switchToBuiltIn}
                          className="micro-press micro-focus py-1.5 text-xs font-medium text-[var(--c-muted)] hover:text-[var(--c-accent)]"
                        >
                          切换回内置《晨光练习曲》
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Waveform Energy Overview */}
                <div className="mt-6 rounded-xl border border-hairline bg-[var(--c-inset)] px-4 py-3.5">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-[var(--c-muted)]">
                    <span>音频波形与动态包络</span>
                    <span className="font-mono tabular-nums">
                      {track ? `校准偏移 ${settings.offsetMs > 0 ? `+${settings.offsetMs}` : settings.offsetMs} ms` : '等待解析'}
                    </span>
                  </div>
                  {track ? (
                    <WaveformPreview waveform={track.waveform} progress={0} height={48} />
                  ) : (
                    <div className="flex h-12 items-center gap-2 text-xs text-[var(--c-muted)]">
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--c-accent)]" />
                      <span>正在本机渲染并分析音频…</span>
                    </div>
                  )}
                </div>

                {/* Difficulty Segmented Button：连接描边三档 */}
                <div className="mt-6">
                  <div className="flex items-center justify-between text-xs text-[var(--c-muted)]">
                    <span>谱面密度</span>
                    <span className="font-mono tabular-nums text-[var(--c-ivory-soft)]">
                      {track ? `${activeNotes.length} 音符 · ${holdCount} 长按` : '—'}
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--c-inset)] p-1.5">
                    {DIFFICULTIES.map((d) => {
                      const active = difficulty === d;
                      const count = track ? track.charts[d].length : 0;
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDifficulty(d)}
                          className={`micro-press micro-focus flex min-h-[48px] flex-col items-center justify-center rounded-lg px-2 py-2 text-center transition-colors ${
                            active
                              ? 'bg-[var(--c-selected)] text-[var(--c-accent)]'
                              : 'text-[var(--c-muted)] hover:text-[var(--c-ivory)]'
                          }`}
                        >
                          <span className="text-sm font-semibold whitespace-nowrap">
                            {DIFFICULTY_META[d].label}
                          </span>
                          <span className="mt-0.5 font-mono text-[11px] tabular-nums opacity-75">
                            {track ? `${count} 键` : '—'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-xs text-[var(--c-muted)]">
                    {DIFFICULTY_META[difficulty].description}
                  </p>
                </div>

                {/* Local Best Record Line */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-4 text-xs">
                  <span className="text-[var(--c-muted)]">当前难度本地最佳</span>
                  {bestRecord ? (
                    <div className="flex items-center gap-2 font-mono tabular-nums text-[var(--c-ivory)]">
                      <span className="font-semibold text-[var(--c-accent)]">{bestRecord.rank}</span>
                      <span aria-hidden="true" className="text-white/20">·</span>
                      <span>{bestRecord.score.toLocaleString()}</span>
                      <span aria-hidden="true" className="text-white/20">·</span>
                      <span>{bestRecord.accuracy.toFixed(1)}%</span>
                      {bestRecord.medianAbsErrorMs !== null && (
                        <>
                          <span aria-hidden="true" className="text-white/20">·</span>
                          <span className="text-[var(--c-muted)]">
                            误差 {bestRecord.medianAbsErrorMs.toFixed(1)}ms
                          </span>
                        </>
                      )}
                    </div>
                  ) : (
                    <span className="text-[var(--c-muted)]">尚无演奏记录</span>
                  )}
                </div>

                {/* 分析洞察（底栏「分析」目的地的落点） */}
                <div id="insights-anchor">
                  {track && (
                    <InsightsCard
                      track={track}
                      difficulty={difficulty}
                      open={insightsOpen}
                      onToggle={() => setInsightsOpen((v) => !v)}
                    />
                  )}
                </div>

                {/* 导入动作（涟漪包裹，沿用实验田 A17 RippleShader） */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
                  <AospRippleSurface
                    className="rounded-xl border border-hairline bg-[var(--c-raised)]"
                    color={hexToRgbaWave(currentPalette().accent, 0.22)}
                    maskRadius={12}
                  >
                    <button
                      type="button"
                      onClick={openFilePicker}
                      className="micro-press micro-focus inline-flex h-11 items-center justify-center gap-2 px-5 text-sm font-medium text-[var(--c-ivory)] hover:text-[var(--c-accent)]"
                    >
                      <Upload className="h-4 w-4 text-[var(--c-accent)]" />
                      <span>导入音频（可多选）</span>
                    </button>
                  </AospRippleSurface>
                  <span className="text-[11px] leading-relaxed text-[var(--c-muted)]">
                    轨道键位：<strong className="font-mono text-[var(--c-ivory-dim)]">{LANE_KEYS.join(' · ')}</strong>（手机直接触控四轨）
                    <br />
                    Esc 暂停 / 继续 · Space 开始 / 重开 · 仅在本机解析，绝不上传
                  </span>
                </div>
                <div className="mt-3 flex sm:hidden">
                  <PWAInstallButton className="w-full justify-center py-2.5" />
                </div>
                <div className="mt-3 hidden items-center sm:flex">
                  <PWAInstallButton />
                </div>
              </section>

              {/* 桌面右侧：谱面实时预览（M3 双栏 / 宽屏布局） */}
              <aside className="relative hidden min-h-[520px] flex-col overflow-hidden rounded-xl border border-hairline bg-preview-90 lg:flex">
                <div className="flex items-center justify-between border-b border-hairline px-5 py-3.5 text-xs">
                  <span className="font-medium text-[var(--c-ivory-dim)]">谱面实时预览</span>
                  <span className="font-mono tabular-nums text-[var(--c-muted)]">
                    {track ? `${track.bpm} BPM · ${DIFFICULTY_META[difficulty].label}` : '准备中'}
                  </span>
                </div>
                <div className="relative flex-1">
                  {track ? (
                    <RhythmCanvas
                      track={track}
                      difficulty={difficulty}
                      settings={settings}
                      mode="preview"
                      sessionKey={track.id === MORNING_ETUDE_ID ? 0 : 1}
                      countdown={0}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-[var(--c-muted)]">
                      正在生成预览谱面…
                    </div>
                  )}
                </div>
              </aside>
            </div>
          </main>

          <AndroidNavBar active={activeNav} onSelect={handleNav} />
          <StartFab onClick={startPlay} disabled={!track || isInitializingBuiltIn} />
          <LibraryDrawer
            open={libraryOpen}
            onClose={() => setLibraryOpen(false)}
            entries={library}
            activeId={activeId}
            builtIn={builtInTrack}
            onSelect={(id) => void selectTrack(id)}
            onSelectBuiltIn={switchToBuiltIn}
            onRemove={removeFromLibrary}
            query={libraryQuery}
            onQuery={setLibraryQuery}
            sort={librarySort}
            onSort={setLibrarySort}
            onFiles={openFilePicker}
            onFolder={openFolderPicker}
            onPickFolder={pickFolderNative}
            canPickFolder={canPickFolder}
            busy={Boolean(batch)}
          />
        </div>
      )}

      {/* ==================== ANALYZING VIEW（批量队列进度） ==================== */}
      {phase === 'analyzing' && (
        <div className="relative z-20 flex min-h-dvh items-center justify-center px-6">
          <div className="micro-enter w-full max-w-md rounded-2xl border border-hairline bg-[var(--c-surface)] p-7 text-center backdrop-blur-md">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-[var(--c-accent)]" />
            <h2 className="mt-4 font-display text-lg font-semibold text-[var(--c-ivory)]">
              正在本机批量解析音频
            </h2>
            <p className="mt-1.5 truncate text-xs text-[var(--c-muted)]">
              {batch ? `第 ${batch.index + 1}/${batch.total} 首 · ${batch.currentTitle}` : analysisProgress.stage}
            </p>
            <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--c-selected)]">
              <div
                className="h-full rounded-full bg-[var(--c-accent)] transition-all duration-150"
                style={{width: `${Math.max(4, Math.min(100, analysisProgress.percent))}%`}}
              />
            </div>
            <p className="micro-num mt-2 font-mono text-xs tabular-nums text-[var(--c-muted)]">
              {analysisProgress.percent}% · {analysisProgress.stage}
            </p>
            {batch && batch.total > 1 && (
              <>
                <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[var(--c-selected)]">
                  <div
                    className="h-full rounded-full bg-[var(--c-teal)] transition-all duration-200"
                    style={{
                      width: `${Math.min(100, ((batch.index + analysisProgress.percent / 100) / batch.total) * 100)}%`,
                    }}
                  />
                </div>
                <p className="mt-2 font-mono text-[11px] tabular-nums text-[var(--c-muted)]">
                  总进度 {Math.min(100, Math.round(((batch.index + analysisProgress.percent / 100) / batch.total) * 100))}% · 已完成 {batch.newIds.length} · 跳过 {batch.errors.length}
                </p>
              </>
            )}
            <p className="mt-3 text-[11px] text-[var(--c-muted)]">音乐不会离开你的设备</p>
          </div>
        </div>
      )}

      {/* ==================== ACTIVE GAMEPLAY & PAUSED VIEW ==================== */}
      {isGameActiveView && track && (
        <div className="relative z-10 flex h-dvh-safe flex-col overflow-hidden">
          {/* Compact top HUD (<= 56px tall, well within 15% mobile cap) */}
          <header className="pt-safe shrink-0 border-b border-hairline bg-stage-90 backdrop-blur-md">
            <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-3 sm:px-6">
              {/* Left: HP & Song */}
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="w-24 shrink-0 sm:w-32">
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                    <span className={hud.hp <= 30 ? 'text-[var(--c-danger)]' : 'text-[var(--c-ivory-soft)]'}>
                      生命
                    </span>
                    <span className={hud.hp <= 30 ? 'text-[var(--c-danger)]' : 'text-[var(--c-ivory)]'}>
                      {Math.round(hud.hp)}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--c-selected)]">
                    <div
                      className={`h-full rounded-full transition-all duration-100 ${
                        hud.hp <= 30
                          ? 'bg-[var(--c-danger)]'
                          : hud.hp <= 60
                          ? 'bg-[var(--c-accent)]'
                          : 'bg-[var(--c-teal)]'
                      }`}
                      style={{width: `${Math.max(0, Math.min(100, hud.hp))}%`}}
                    />
                  </div>
                </div>
                <span className="hidden truncate text-xs text-[var(--c-muted)] md:inline">
                  {track.title} · {DIFFICULTY_META[difficulty].label}
                </span>
              </div>

              {/* Center: Live Score & Time */}
              <div className="text-center shrink-0">
                <div className="font-mono text-lg font-semibold leading-none tabular-nums text-[var(--c-ivory)] sm:text-xl">
                  {hud.score.toLocaleString()}
                </div>
                <div className="mt-1 font-mono text-[10px] tabular-nums text-[var(--c-muted)]">
                  {formatDuration(hud.currentTime)} / {formatDuration(hud.duration)}
                </div>
              </div>

              {/* Right: Accuracy & Pause */}
              <div className="flex flex-1 items-center justify-end gap-3">
                <span className="hidden font-mono text-xs tabular-nums text-[var(--c-ivory-soft)] sm:inline">
                  {hud.accuracy.toFixed(1)}%
                </span>
                <button
                  type="button"
                  onClick={phase === 'paused' ? resumePlay : pausePlay}
                  className="micro-press micro-focus inline-flex h-10 w-10 items-center justify-center rounded-lg border border-hairline bg-[var(--c-drawer)] text-[var(--c-ivory)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent)]"
                  aria-label={phase === 'paused' ? '继续演奏' : '暂停演奏'}
                >
                  {phase === 'paused' ? (
                    <Play className="h-4 w-4 fill-current" />
                  ) : (
                    <Pause className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            {/* Razor-thin progress bar */}
            <div className="h-[2px] w-full bg-[var(--c-selected)]">
              <div
                className="h-full bg-[var(--c-accent)] transition-[width] duration-75"
                style={{width: `${Math.min(100, Math.max(0, hud.progress * 100))}%`}}
              />
            </div>
          </header>

          {/* Centered 4-Lane Stage with Quiet Desktop Side Readouts */}
          <div className="relative flex min-h-0 flex-1 items-stretch justify-center pb-safe">
            {/* Desktop left telemetry margin */}
            <div className="hidden w-52 flex-col justify-between px-6 py-10 text-right lg:flex">
              <div>
                <div className="text-xs text-[var(--c-muted)]">连击倍率</div>
                <div className="mt-1 font-mono text-3xl font-semibold tabular-nums text-[var(--c-accent)]">
                  {hud.multiplier}x
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[var(--c-muted)]">
                  {hud.combo} 连击
                </div>
              </div>
              <div className="space-y-1.5 text-xs text-[var(--c-muted)]">
                <div>速度 {settings.scrollSpeed.toFixed(2)}x</div>
                <div className="font-mono tabular-nums">
                  偏移 {settings.offsetMs > 0 ? `+${settings.offsetMs}` : settings.offsetMs} ms
                </div>
              </div>
            </div>

            {/* Active 4-Lane Canvas */}
            <div className="relative h-full w-full flex-1 lg:max-w-[496px]">
              <RhythmCanvas
                track={track}
                difficulty={difficulty}
                settings={settings}
                mode={phase}
                sessionKey={sessionKey}
                countdown={countdown}
                onHudUpdate={setHud}
                onFinish={handleFinish}
              />

              {/* Resume Countdown Overlay */}
              {phase === 'playing' && countdown > 0 && (
                <div className="micro-enter pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-stage-40 backdrop-blur-[2px]">
                  <div className="text-center">
                    <div className="font-display text-7xl font-bold leading-none text-[var(--c-accent)]">
                      {countdown}
                    </div>
                    <p className="mt-2 text-xs text-[var(--c-ivory-dim)]">准备恢复演奏</p>
                  </div>
                </div>
              )}
            </div>

            {/* Desktop right judgment margin */}
            <div className="hidden w-52 flex-col justify-between px-6 py-10 text-left lg:flex">
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--c-accent-bright)]">完美</span>
                  <span className="font-mono tabular-nums text-[var(--c-ivory)]">{hud.counts.perfect}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--c-teal-soft)]">精准</span>
                  <span className="font-mono tabular-nums text-[var(--c-ivory)]">{hud.counts.great}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--c-ivory-soft)]">良好</span>
                  <span className="font-mono tabular-nums text-[var(--c-ivory)]">{hud.counts.good}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--c-danger)]">失误</span>
                  <span className="font-mono tabular-nums text-[var(--c-ivory)]">{hud.counts.miss}</span>
                </div>
              </div>
              <div className="text-[11px] leading-relaxed text-[var(--c-muted)]">
                按键 D · F · J · K
                <br />
                Esc 暂停
              </div>
            </div>
          </div>

          {/* Pause Overlay Modal */}
          {phase === 'paused' && (
            <div className="micro-enter fixed inset-0 z-40 flex items-center justify-center bg-black/68 p-4 backdrop-blur-sm">
              <div className="micro-enter w-full max-w-sm rounded-2xl border border-hairline bg-[var(--c-surface)] p-6 text-center">
                <h2 className="font-display text-xl font-semibold text-[var(--c-ivory)]">已暂停</h2>
                <p className="mt-1 truncate text-xs text-[var(--c-muted)]">
                  {track.title} · {DIFFICULTY_META[difficulty].label} · {formatDuration(hud.currentTime)} / {formatDuration(hud.duration)}
                </p>

                <div className="mt-6 space-y-2.5">
                  <button
                    type="button"
                    onClick={resumePlay}
                    className="micro-press micro-focus inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--c-accent)] text-sm font-semibold text-[var(--c-stage)] transition-colors hover:bg-[var(--c-accent)]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>继续演奏（Esc）</span>
                  </button>
                  <button
                    type="button"
                    onClick={startPlay}
                    className="micro-press micro-focus inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-hairline bg-[var(--c-raised)] text-sm font-medium text-[var(--c-ivory)] transition-colors hover:border-hairline"
                  >
                    <RotateCcw className="h-4 w-4 text-[var(--c-muted)]" />
                    <span>重新演奏</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowCalibration(true)}
                      className="micro-press micro-focus inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-hairline bg-[var(--c-preview)] text-xs font-medium text-[var(--c-ivory-dim)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent)]"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>音画校准</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSettings(true)}
                      className="micro-press micro-focus inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-hairline bg-[var(--c-preview)] text-xs font-medium text-[var(--c-ivory-dim)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent)]"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>设置</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={backToLobby}
                    className="micro-press micro-focus mt-1 inline-flex h-10 w-full items-center justify-center rounded-lg text-xs text-[var(--c-muted)] transition-colors hover:bg-[var(--c-selected)] hover:text-[var(--c-ivory)]"
                  >
                    返回选曲 / 换歌
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== RESULT / SETTLEMENT VIEW ==================== */}
      {phase === 'result' && result && (
        <div className="relative z-10 min-h-dvh overflow-y-auto">
          <ResultScreen
            result={result}
            currentOffsetMs={settings.offsetMs}
            onRetry={startPlay}
            onBackToLobby={backToLobby}
            onApplySuggestedOffset={(nextOffset) => {
              updateSettings({offsetMs: nextOffset});
            }}
          />
        </div>
      )}

      {/* Shared Modals */}
      <CalibrationModal
        accentHex={themePalette.accent}
        open={showCalibration}
        offsetMs={settings.offsetMs}
        volume={settings.volume}
        onChangeOffset={(next) => updateSettings({offsetMs: next})}
        onClose={() => setShowCalibration(false)}
      />

      <SettingsDrawer
        accentHex={themePalette.accent}
        theme={{
          active: Boolean(imageTheme.seed),
          seed: imageTheme.seed,
          seeds: imageTheme.seeds,
          blur: imageTheme.blur,
          dim: imageTheme.dim,
          onImage: (file) => void handleThemeImage(file),
          onSeed: (seed) => applySeed(seed),
          onBlur: (v) => persistTheme({blur: v}),
          onDim: (v) => persistTheme({dim: v}),
          onReset: resetTheme,
        }}
        open={showSettings}
        settings={settings}
        onUpdateSettings={updateSettings}
        onOpenCalibration={() => setShowCalibration(true)}
        onClearRecords={() => {
          clearAllRecords();
          setRecordsVersion((v) => v + 1);
        }}
        onClose={() => setShowSettings(false)}
      />

      <OfflineIndicator />
    </div>
  );
}
