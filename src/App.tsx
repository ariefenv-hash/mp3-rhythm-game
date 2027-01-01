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
import {type PlaySessionOutcome, RhythmCanvas} from './components/RhythmCanvas';
import {WaveformPreview} from './components/WaveformPreview';
import {CalibrationModal} from './components/CalibrationModal';
import {SettingsDrawer} from './components/SettingsDrawer';
import {ResultScreen} from './components/ResultScreen';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {AospRippleSurface} from './drop-in/components/AospRippleSurface';
import {ACCENT_HEX} from './theme/expressiveBridge';
import {hexToRgbaWave} from './drop-in/aosp/dynamicColor';

const STUDIO_BACKDROP_URL = '/src/assets/images/stage_studio_backdrop_1798730932095.jpg';

const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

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

export default function App() {
  const [phase, setPhase] = useState<GamePhase>('lobby');
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [track, setTrack] = useState<AnalyzedTrack | null>(null);
  const [builtInTrack, setBuiltInTrack] = useState<AnalyzedTrack | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgress>({
    stage: '准备加载内置曲目《晨光练习曲》',
    percent: 0,
  });
  const [isInitializingBuiltIn, setIsInitializingBuiltIn] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [sessionKey, setSessionKey] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [result, setResult] = useState<PlayResult | null>(null);
  const [recordsVersion, setRecordsVersion] = useState(0);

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
  const countdownTimerRef = useRef<number | null>(null);
  const prevPhaseRef = useRef<GamePhase>('lobby');

  // Persist settings on change
  const updateSettings = useCallback((patch: Partial<GameSettings>) => {
    setSettings((prev) => {
      const next = {...prev, ...patch};
      saveSettings(next);
      return next;
    });
  }, []);

  // Load built-in 《晨光练习曲》 immediately on mount so users can play with zero prep
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const etude = await loadMorningEtudeTrack((p) => {
          if (!cancelled) setAnalysisProgress(p);
        });
        if (!cancelled) {
          setBuiltInTrack(etude);
          setTrack(etude);
          setIsInitializingBuiltIn(false);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : '初始化内置曲目失败，请刷新重试。');
          setIsInitializingBuiltIn(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const clearCountdownTimer = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(0);
  }, []);

  useEffect(() => () => clearCountdownTimer(), [clearCountdownTimer]);

  // Decode & analyze imported local MP3/audio file completely on-device
  const handleAudioFile = useCallback(
    async (file: File) => {
      setErrorMsg(null);

      if (file.size > MAX_FILE_SIZE_BYTES) {
        setErrorMsg(`文件大小 ${(file.size / 1024 / 1024).toFixed(1)} MB，超过 100 MB 上限。`);
        return;
      }

      const looksLikeAudio =
        file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac|webm)$/i.test(file.name);
      if (!looksLikeAudio) {
        setErrorMsg('请选择有效的 MP3 或常见音频文件（WAV / M4A / OGG / AAC）。');
        return;
      }

      prevPhaseRef.current = phase;
      setPhase('analyzing');
      setAnalysisProgress({stage: '读取本地音频文件', percent: 6});

      try {
        const arrayBuf = await file.arrayBuffer();
        setAnalysisProgress({stage: '解码音频波形', percent: 12});

        const decodeCtx = getSharedDecodeContext();
        const decoded: AudioBuffer = await decodeCtx.decodeAudioData(arrayBuf.slice(0));

        if (decoded.duration > MAX_AUDIO_DURATION_SEC + 1) {
          throw new Error(
            `音频时长 ${formatDuration(decoded.duration)}，超过最长 8 分钟（8:00）限制。`
          );
        }

        const cleanTitle = file.name.replace(/\.[^/.]+$/, '').trim() || '未命名音频';
        const analyzed = await analyzeAudioBuffer(decoded, {
          id: buildTrackFingerprint(file),
          title: cleanTitle,
          subtitle: `本地音频 · ${formatFileSize(file.size)} · 未上传`,
          isBuiltIn: false,
          fileSizeBytes: file.size,
          onProgress: setAnalysisProgress,
        });

        setTrack(analyzed);
        setResult(null);
        setPhase('lobby');
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : '无法解码此音频文件，请确认它是未损坏的 MP3 或常见音频格式。';
        setErrorMsg(message);
        setPhase(prevPhaseRef.current === 'analyzing' ? 'lobby' : 'lobby');
      }
    },
    [phase]
  );

  const openFilePicker = () => {
    fileInputRef.current?.click();
  };

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void handleAudioFile(file);
  };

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
    setPhase('playing');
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

  const switchToBuiltIn = () => {
    if (builtInTrack) {
      setTrack(builtInTrack);
      setErrorMsg(null);
      setResult(null);
    }
  };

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
      if (showCalibration || showSettings) return;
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
  }, [phase, showCalibration, showSettings, track, isInitializingBuiltIn, pausePlay, resumePlay, startPlay]);

  // Drag & drop MP3 anywhere on window during lobby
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
      const file = e.dataTransfer?.files?.[0];
      if (file) void handleAudioFile(file);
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
  }, [phase, handleAudioFile]);

  const activeNotes = track ? track.charts[difficulty] : [];
  const holdCount = activeNotes.filter((n) => n.duration > 0).length;
  const bestRecord =
    track && recordsVersion >= 0 ? getBestRecord(track.id, difficulty) : null;

  const isGameActiveView = phase === 'playing' || phase === 'paused';

  return (
    <div className="relative min-h-dvh w-full bg-[#111317] text-[#f3f0e8]">
      {/* Hidden file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/mpeg,audio/mp3,audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
        onChange={onFileInputChange}
        className="hidden"
      />

      {/* Subtle architectural concert studio backdrop */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <img
          src={STUDIO_BACKDROP_URL}
          alt=""
          referrerPolicy="no-referrer"
          className={`h-full w-full object-cover transition-opacity duration-500 ${
            isGameActiveView ? 'opacity-22' : 'opacity-30'
          }`}
        />
        <div className="absolute inset-0 bg-[#111317]/88" />
      </div>

      {/* Drag & drop overlay */}
      {isDragging && phase === 'lobby' && (
        <div className="micro-enter fixed inset-0 z-40 flex items-center justify-center bg-[#111317]/82 p-6 backdrop-blur-sm">
          <div className="flex w-full max-w-md flex-col items-center rounded-2xl border border-dashed border-[#e8a849] bg-[#181b22] px-8 py-12 text-center">
            <Upload className="h-9 w-9 text-[#e8a849]" />
            <p className="mt-4 font-display text-lg font-semibold text-[#f3f0e8]">
              松开即可导入本地音频
            </p>
            <p className="mt-1.5 text-xs text-[#9e9a90]">
              支持 100 MB 以内、最长 8 分钟 · 仅在本机浏览器解析
            </p>
          </div>
        </div>
      )}

      {/* ==================== LOBBY VIEW ==================== */}
      {phase === 'lobby' && (
        <div className="relative z-10 flex min-h-dvh flex-col">
          {/* Clean 3-zone Top Bar */}
          <header className="pt-safe border-b border-hairline bg-[#111317]/75 backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8 lg:px-8">
              {/* Zone 1: Wordmark */}
              <span className="font-display text-[15px] font-semibold tracking-tight text-[#f3f0e8] whitespace-nowrap shrink-0 sm:text-lg">
                <span className="sm:hidden">节奏关卡</span>
                <span className="hidden sm:inline">MP3 自动节奏关卡</span>
              </span>

              {/* Zone 2: Single-line navigation actions */}
              <nav className="flex items-center gap-4 text-xs font-medium text-[#c9c4b9] sm:gap-6 sm:text-sm">
                <button
                  type="button"
                  onClick={openFilePicker}
                  className="micro-nav micro-press micro-focus py-3 transition-colors hover:text-[#e8a849] whitespace-nowrap shrink-0"
                >
                  <span className="sm:hidden">导入</span>
                  <span className="hidden sm:inline">导入音频</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCalibration(true)}
                  className="micro-nav micro-press micro-focus py-3 transition-colors hover:text-[#e8a849] whitespace-nowrap shrink-0"
                >
                  <span className="sm:hidden">校准</span>
                  <span className="hidden sm:inline">音画校准</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings(true)}
                  className="micro-nav micro-press micro-focus py-3 transition-colors hover:text-[#e8a849] whitespace-nowrap shrink-0"
                >
                  设置
                </button>
              </nav>

              {/* Zone 3: Install action on supported devices */}
              <div className="hidden items-center sm:flex shrink-0">
                <PWAInstallButton />
                <AospRippleSurface
                  className="ml-3 rounded-lg bg-[#e8a849] shrink-0"
                  color={hexToRgbaWave(ACCENT_HEX, 0.22)}
                  maskRadius={8}
                >
                  <button
                    type="button"
                    onClick={startPlay}
                    disabled={!track || isInitializingBuiltIn}
                    className="micro-press micro-focus px-4 py-2 text-xs font-semibold text-[#111317] transition-colors hover:bg-[#e8a849] disabled:opacity-40 whitespace-nowrap"
                  >
                    开始演奏
                  </button>
                </AospRippleSurface>
              </div>
            </div>
          </header>

          {/* Main 1440px Studio Workspace */}
          <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
            {errorMsg && (
              <div className="micro-enter mb-5 flex items-center justify-between gap-4 rounded-xl border border-[#d96b6b]/40 bg-[#d96b6b]/10 px-4 py-3 text-sm text-[#f0c7c7]">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="micro-nav micro-press micro-focus text-xs font-medium text-[#f3f0e8] underline-offset-4 hover:underline shrink-0"
                >
                  知道了
                </button>
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_420px] lg:items-stretch xl:grid-cols-[minmax(0,1.18fr)_460px] xl:gap-8">
              {/* Left Column: Track Deck & Controls */}
              <section className="flex flex-col justify-between rounded-2xl border border-hairline bg-[#181b22] p-5 backdrop-blur-sm sm:p-7">
                <div>
                  {/* Hero Track Header */}
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                    <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-xl border border-hairline bg-[#12151a] sm:h-28 sm:w-36">
                      {track?.coverUrl ? (
                        <img
                          src={track.coverUrl}
                          alt={track.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-[#20242d] text-[#e8a849]">
                          <AudioWaveform className="h-8 w-8" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9e9a90]">
                        <span>{track?.isBuiltIn ? '内置示例' : '本地导入'}</span>
                        {track && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{track.bpm} BPM</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDuration(track.duration)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {track.onsetCount} 处起音
                            </span>
                          </>
                        )}
                      </div>
                      <h1 className="mt-1.5 truncate font-display text-2xl font-semibold tracking-tight text-[#f3f0e8] sm:text-3xl">
                        {track ? track.title : '晨光练习曲'}
                      </h1>
                      <p className="mt-1 text-xs text-[#9e9a90] sm:text-sm">
                        {isInitializingBuiltIn
                          ? `${analysisProgress.stage}（${analysisProgress.percent}%）`
                          : track?.subtitle ?? '准备就绪'}
                      </p>

                      {track && !track.isBuiltIn && builtInTrack && (
                        <button
                          type="button"
                          onClick={switchToBuiltIn}
                          className="micro-press micro-focus mt-1 py-2 text-xs font-medium text-[#e8a849] transition-colors hover:text-[#e8a849]"
                        >
                          切换回内置《晨光练习曲》
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Waveform Energy Overview */}
                  <div className="mt-6 rounded-xl border border-hairline bg-[#12151a] px-4 py-3.5">
                    <div className="mb-2 flex items-center justify-between text-[11px] text-[#9e9a90]">
                      <span>音频波形与动态包络</span>
                      <span className="font-mono tabular-nums">
                        {track ? `校准偏移 ${settings.offsetMs > 0 ? `+${settings.offsetMs}` : settings.offsetMs} ms` : '等待解析'}
                      </span>
                    </div>
                    {track ? (
                      <WaveformPreview waveform={track.waveform} progress={0} height={48} />
                    ) : (
                      <div className="flex h-12 items-center gap-2 text-xs text-[#9e9a90]">
                        <Loader2 className="h-4 w-4 animate-spin text-[#e8a849]" />
                        <span>正在本机渲染并分析音频…</span>
                      </div>
                    )}
                  </div>

                  {/* Difficulty Segmented Control */}
                  <div className="mt-6">
                    <div className="flex items-center justify-between text-xs text-[#9e9a90]">
                      <span>谱面密度</span>
                      <span className="font-mono tabular-nums text-[#c9c4b9]">
                        {track ? `${activeNotes.length} 音符 · ${holdCount} 长按` : '—'}
                      </span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-[#12151a] p-1.5">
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
                                ? 'bg-[#252a35] text-[#e8a849]'
                                : 'text-[#9e9a90] hover:text-[#f3f0e8]'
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
                    <p className="mt-2 text-xs text-[#9e9a90]">
                      {DIFFICULTY_META[difficulty].description}
                    </p>
                  </div>

                  {/* Local Best Record Line */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-4 text-xs">
                    <span className="text-[#9e9a90]">当前难度本地最佳</span>
                    {bestRecord ? (
                      <div className="flex items-center gap-2 font-mono tabular-nums text-[#f3f0e8]">
                        <span className="font-semibold text-[#e8a849]">{bestRecord.rank}</span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span>{bestRecord.score.toLocaleString()}</span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span>{bestRecord.accuracy.toFixed(1)}%</span>
                        {bestRecord.medianAbsErrorMs !== null && (
                          <>
                            <span aria-hidden="true" className="text-white/20">·</span>
                            <span className="text-[#9e9a90]">
                              误差 {bestRecord.medianAbsErrorMs.toFixed(1)}ms
                            </span>
                          </>
                        )}
                      </div>
                    ) : (
                      <span className="text-[#9e9a90]">尚无演奏记录</span>
                    )}
                  </div>
                </div>

                {/* Primary Actions & Key Legend */}
                <div className="mt-7">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <AospRippleSurface
                      className="h-12 flex-1 rounded-xl bg-[#e8a849]"
                      color={hexToRgbaWave(ACCENT_HEX, 0.22)}
                      maskRadius={12}
                    >
                    <button
                      type="button"
                      onClick={startPlay}
                      disabled={!track || isInitializingBuiltIn}
                      className="micro-press micro-focus inline-flex h-12 w-full items-center justify-center gap-2.5 px-6 text-sm font-semibold text-[#111317] transition-colors hover:bg-[#e8a849] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {isInitializingBuiltIn ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Play className="h-4 w-4 fill-current" />
                      )}
                      <span>
                        {isInitializingBuiltIn ? '正在准备曲目…' : '开始演奏'}
                      </span>
                    </button>
                    </AospRippleSurface>

                    <AospRippleSurface
                      className="h-12 rounded-xl border border-hairline bg-[#20242d] sm:shrink-0"
                      color={hexToRgbaWave(ACCENT_HEX, 0.22)}
                      maskRadius={12}
                    >
                    <button
                      type="button"
                      onClick={openFilePicker}
                      className="micro-press micro-focus inline-flex h-12 items-center justify-center gap-2 px-5 text-sm font-medium text-[#f3f0e8] transition-colors hover:border-[#e8a849] hover:text-[#e8a849]"
                    >
                      <Upload className="h-4 w-4 text-[#e8a849]" />
                      <span>导入 MP3</span>
                    </button>
                    </AospRippleSurface>
                  </div>

                  {/* Mobile Install Prompt */}
                  <div className="mt-3 flex sm:hidden">
                    <PWAInstallButton className="w-full justify-center py-2.5" />
                  </div>

                  {/* Unboxed clean usage guide */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 text-[11px] leading-relaxed text-[#9e9a90]">
                    <span>
                      轨道键位：<strong className="font-mono text-[#d6d2c8]">{LANE_KEYS.join(' · ')}</strong>（手机直接触控四轨）
                    </span>
                    <span>Esc 暂停 / 继续 · Space 开始 / 重开</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-[#9e9a90]/85">
                    <span>支持 100 MB 以内、最长 8 分钟音频 · 仅在本机解析，绝不上传</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setShowCalibration(true)}
                        className="micro-nav micro-press micro-focus inline-flex items-center gap-1 py-2 text-[#c9c4b9] transition-colors hover:text-[#e8a849]"
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        <span>校准</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSettings(true)}
                        className="micro-nav micro-press micro-focus inline-flex items-center gap-1 py-2 text-[#c9c4b9] transition-colors hover:text-[#e8a849]"
                      >
                        <Settings className="h-3 w-3" />
                        <span>速度 {settings.scrollSpeed.toFixed(1)}x</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* Right Column: Live 4-Lane Preview Highway (Desktop) */}
              <aside className="relative hidden min-h-[520px] flex-col overflow-hidden rounded-2xl border border-hairline bg-[#14171c]/90 lg:flex">
                <div className="flex items-center justify-between border-b border-hairline px-5 py-3.5 text-xs">
                  <span className="font-medium text-[#d6d2c8]">谱面实时预览</span>
                  <span className="font-mono tabular-nums text-[#9e9a90]">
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
                    <div className="flex h-full items-center justify-center text-xs text-[#9e9a90]">
                      正在生成预览谱面…
                    </div>
                  )}
                </div>
              </aside>
            </div>
          </main>
        </div>
      )}

      {/* ==================== ANALYZING VIEW ==================== */}
      {phase === 'analyzing' && (
        <div className="relative z-20 flex min-h-dvh items-center justify-center px-6">
          <div className="micro-enter w-full max-w-md rounded-2xl border border-hairline bg-[#181b22] p-7 text-center backdrop-blur-md">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#e8a849]" />
            <h2 className="mt-4 font-display text-lg font-semibold text-[#f3f0e8]">
              正在本机解析音频
            </h2>
            <p className="mt-1.5 text-xs text-[#9e9a90]">{analysisProgress.stage}</p>
            <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-[#252a35]">
              <div
                className="h-full rounded-full bg-[#e8a849] transition-all duration-150"
                style={{width: `${Math.max(4, Math.min(100, analysisProgress.percent))}%`}}
              />
            </div>
            <p className="micro-num mt-2 font-mono text-xs tabular-nums text-[#9e9a90]">
              {analysisProgress.percent}% · 音乐不会离开你的设备
            </p>
          </div>
        </div>
      )}

      {/* ==================== ACTIVE GAMEPLAY & PAUSED VIEW ==================== */}
      {isGameActiveView && track && (
        <div className="relative z-10 flex h-dvh-safe flex-col overflow-hidden">
          {/* Compact top HUD (<= 56px tall, well within 15% mobile cap) */}
          <header className="pt-safe shrink-0 border-b border-hairline bg-[#111317]/90 backdrop-blur-md">
            <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-3 sm:px-6">
              {/* Left: HP & Song */}
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="w-24 shrink-0 sm:w-32">
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                    <span className={hud.hp <= 30 ? 'text-[#d96b6b]' : 'text-[#c9c4b9]'}>
                      生命
                    </span>
                    <span className={hud.hp <= 30 ? 'text-[#d96b6b]' : 'text-[#f3f0e8]'}>
                      {Math.round(hud.hp)}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#252a35]">
                    <div
                      className={`h-full rounded-full transition-all duration-100 ${
                        hud.hp <= 30
                          ? 'bg-[#d96b6b]'
                          : hud.hp <= 60
                          ? 'bg-[#e8a849]'
                          : 'bg-[#5da9b4]'
                      }`}
                      style={{width: `${Math.max(0, Math.min(100, hud.hp))}%`}}
                    />
                  </div>
                </div>
                <span className="hidden truncate text-xs text-[#9e9a90] md:inline">
                  {track.title} · {DIFFICULTY_META[difficulty].label}
                </span>
              </div>

              {/* Center: Live Score & Time */}
              <div className="text-center shrink-0">
                <div className="font-mono text-lg font-semibold leading-none tabular-nums text-[#f3f0e8] sm:text-xl">
                  {hud.score.toLocaleString()}
                </div>
                <div className="mt-1 font-mono text-[10px] tabular-nums text-[#9e9a90]">
                  {formatDuration(hud.currentTime)} / {formatDuration(hud.duration)}
                </div>
              </div>

              {/* Right: Accuracy & Pause */}
              <div className="flex flex-1 items-center justify-end gap-3">
                <span className="hidden font-mono text-xs tabular-nums text-[#c9c4b9] sm:inline">
                  {hud.accuracy.toFixed(1)}%
                </span>
                <button
                  type="button"
                  onClick={phase === 'paused' ? resumePlay : pausePlay}
                  className="micro-press micro-focus inline-flex h-10 w-10 items-center justify-center rounded-lg border border-hairline bg-[#1c2028] text-[#f3f0e8] transition-colors hover:border-[#e8a849] hover:text-[#e8a849]"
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
            <div className="h-[2px] w-full bg-[#252a35]">
              <div
                className="h-full bg-[#e8a849] transition-[width] duration-75"
                style={{width: `${Math.min(100, Math.max(0, hud.progress * 100))}%`}}
              />
            </div>
          </header>

          {/* Centered 4-Lane Stage with Quiet Desktop Side Readouts */}
          <div className="relative flex min-h-0 flex-1 items-stretch justify-center pb-safe">
            {/* Desktop left telemetry margin */}
            <div className="hidden w-52 flex-col justify-between px-6 py-10 text-right lg:flex">
              <div>
                <div className="text-xs text-[#9e9a90]">连击倍率</div>
                <div className="mt-1 font-mono text-3xl font-semibold tabular-nums text-[#e8a849]">
                  {hud.multiplier}x
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#9e9a90]">
                  {hud.combo} 连击
                </div>
              </div>
              <div className="space-y-1.5 text-xs text-[#9e9a90]">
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
                <div className="micro-enter pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#111317]/40 backdrop-blur-[2px]">
                  <div className="text-center">
                    <div className="font-display text-7xl font-bold leading-none text-[#e8a849]">
                      {countdown}
                    </div>
                    <p className="mt-2 text-xs text-[#d6d2c8]">准备恢复演奏</p>
                  </div>
                </div>
              )}
            </div>

            {/* Desktop right judgment margin */}
            <div className="hidden w-52 flex-col justify-between px-6 py-10 text-left lg:flex">
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#f5ce80]">完美</span>
                  <span className="font-mono tabular-nums text-[#f3f0e8]">{hud.counts.perfect}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#7fc2cc]">精准</span>
                  <span className="font-mono tabular-nums text-[#f3f0e8]">{hud.counts.great}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#c9c4b9]">良好</span>
                  <span className="font-mono tabular-nums text-[#f3f0e8]">{hud.counts.good}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#d96b6b]">失误</span>
                  <span className="font-mono tabular-nums text-[#f3f0e8]">{hud.counts.miss}</span>
                </div>
              </div>
              <div className="text-[11px] leading-relaxed text-[#9e9a90]">
                按键 D · F · J · K
                <br />
                Esc 暂停
              </div>
            </div>
          </div>

          {/* Pause Overlay Modal */}
          {phase === 'paused' && (
            <div className="micro-enter fixed inset-0 z-40 flex items-center justify-center bg-black/68 p-4 backdrop-blur-sm">
              <div className="micro-enter w-full max-w-sm rounded-2xl border border-hairline bg-[#181b22] p-6 text-center">
                <h2 className="font-display text-xl font-semibold text-[#f3f0e8]">已暂停</h2>
                <p className="mt-1 truncate text-xs text-[#9e9a90]">
                  {track.title} · {DIFFICULTY_META[difficulty].label} · {formatDuration(hud.currentTime)} / {formatDuration(hud.duration)}
                </p>

                <div className="mt-6 space-y-2.5">
                  <button
                    type="button"
                    onClick={resumePlay}
                    className="micro-press micro-focus inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#e8a849] text-sm font-semibold text-[#111317] transition-colors hover:bg-[#e8a849]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>继续演奏（Esc）</span>
                  </button>
                  <button
                    type="button"
                    onClick={startPlay}
                    className="micro-press micro-focus inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-hairline bg-[#20242d] text-sm font-medium text-[#f3f0e8] transition-colors hover:border-hairline"
                  >
                    <RotateCcw className="h-4 w-4 text-[#9e9a90]" />
                    <span>重新演奏</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowCalibration(true)}
                      className="micro-press micro-focus inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-hairline bg-[#14171c] text-xs font-medium text-[#d6d2c8] transition-colors hover:border-[#e8a849] hover:text-[#e8a849]"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>音画校准</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSettings(true)}
                      className="micro-press micro-focus inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-hairline bg-[#14171c] text-xs font-medium text-[#d6d2c8] transition-colors hover:border-[#e8a849] hover:text-[#e8a849]"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>设置</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={backToLobby}
                    className="micro-press micro-focus mt-1 inline-flex h-10 w-full items-center justify-center rounded-lg text-xs text-[#9e9a90] transition-colors hover:bg-[#252a35] hover:text-[#f3f0e8]"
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
        open={showCalibration}
        offsetMs={settings.offsetMs}
        volume={settings.volume}
        onChangeOffset={(next) => updateSettings({offsetMs: next})}
        onClose={() => setShowCalibration(false)}
      />

      <SettingsDrawer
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
