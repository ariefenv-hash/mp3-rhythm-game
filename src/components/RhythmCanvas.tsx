import React, {useEffect, useRef} from 'react';
import {
  type AnalyzedTrack,
  type ChartNote,
  DIFFICULTY_META,
  type Difficulty,
  type GameSettings,
  type HudSnapshot,
  JUDGMENT_WINDOWS_MS,
  type JudgmentCounts,
  type JudgmentType,
  LANE_CODES,
  LANE_KEYS,
  type LaneIndex,
  type PlayResult,
  type RankGrade,
} from '../types/game';
import {studioSfx} from '../audio/sfx';
import {currentPalette, getJudgmentColors, getLaneColors} from '../theme/palette';

export interface PlaySessionOutcome extends Omit<PlayResult, 'isNewBest' | 'previousBestScore'> {}

interface RhythmCanvasProps {
  track: AnalyzedTrack;
  difficulty: Difficulty;
  settings: GameSettings;
  mode: 'preview' | 'playing' | 'paused';
  /** Incremented whenever a fresh playthrough starts */
  sessionKey: number;
  /** Brief countdown remaining (3, 2, 1, or 0) when resuming from pause */
  countdown: number;
  /** Callback fired ~20fps for lightweight React HUD updates */
  onHudUpdate?: (hud: HudSnapshot) => void;
  /** Callback fired once on clear or fail */
  onFinish?: (outcome: PlaySessionOutcome) => void;
}

interface RuntimeNote extends ChartNote {
  state: 'pending' | 'holding' | 'hit' | 'missed' | 'hold_broken';
  holdProgress: number; // 0..1
  lastHoldTickTime: number;
  holdCompleted: boolean;
}

interface HitBurst {
  lane: LaneIndex;
  time: number;
  color: string;
  intensity: number;
}

interface FloatingFeedback {
  text: string;
  subText: string;
  color: string;
  createdAt: number;
}

// 第 r55 轮：四轨色由当前调色板派生，图片主题切换后下一帧即生效
let LANE_COLORS = getLaneColors();

// 画布字体常量：避免每帧拼接字符串；显示体与 CSS 三角色保持一致
const FONT_KEYCAP = (compact: boolean) => `600 ${compact ? 13 : 12}px "JetBrains Mono", monospace`;
const FONT_JUDGE_BIG = '700 42px "JetBrains Mono", monospace';
const FONT_JUDGE_SUB = '500 11px "Noto Sans SC", sans-serif';
const FONT_JUDGE_LABEL = '700 22px "Fraunces", "Noto Serif SC", serif';
const FONT_JUDGE_HINT = '500 11px "JetBrains Mono", monospace';

let JUDGMENT_LABEL: Record<JudgmentType, {text: string; color: string}> = {
  perfect: {text: '完美', color: '#f5ce80'},
  great: {text: '精准', color: '#7fc2cc'},
  good: {text: '良好', color: '#c9c4b9'},
  miss: {text: '失误', color: '#d96b6b'},
};

/** 主题注入后同步 Canvas 用色（render 期执行，rAF 下一帧即取到新值）。 */
function syncCanvasPalette(): void {
  LANE_COLORS = getLaneColors();
  const c = getJudgmentColors();
  JUDGMENT_LABEL = {
    perfect: {text: '完美', color: c.perfect},
    great: {text: '精准', color: c.great},
    good: {text: '良好', color: c.good},
    miss: {text: '失误', color: c.miss},
  };
}

const JUDGMENT_SCORE: Record<JudgmentType, number> = {
  perfect: 300,
  great: 200,
  good: 100,
  miss: 0,
};

function getMultiplier(combo: number): number {
  if (combo >= 50) return 4;
  if (combo >= 25) return 3;
  if (combo >= 10) return 2;
  return 1;
}

function computeRank(accuracy: number, cleared: boolean): RankGrade {
  if (!cleared) return 'D';
  if (accuracy >= 98.5) return 'S+';
  if (accuracy >= 95.0) return 'S';
  if (accuracy >= 89.0) return 'A';
  if (accuracy >= 80.0) return 'B';
  if (accuracy >= 68.0) return 'C';
  return 'D';
}

function calcMedian(arr: number[]): number | null {
  if (arr.length === 0) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) * 0.5 : s[mid];
}

function calcMaxPossibleScore(notes: ChartNote[]): number {
  let total = 0;
  let simCombo = 0;
  for (const n of notes) {
    simCombo++;
    total += 300 * getMultiplier(simCombo);
    if (n.duration > 0) {
      const ticks = Math.floor(n.duration / 0.12);
      total += ticks * 25 * getMultiplier(simCombo);
    }
  }
  return Math.max(300, total);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export const RhythmCanvas: React.FC<RhythmCanvasProps> = ({
  track,
  difficulty,
  settings,
  mode,
  sessionKey,
  countdown,
  onHudUpdate,
  onFinish,
}) => {
  syncCanvasPalette();
  const P = currentPalette();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Refs kept fresh across render updates without resetting the active audio engine
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const countdownRef = useRef(countdown);
  countdownRef.current = countdown;
  const onHudUpdateRef = useRef(onHudUpdate);
  onHudUpdateRef.current = onHudUpdate;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  // Audio playback nodes (active play mode only)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const isAudioRunningRef = useRef(false);
  const songOffsetAtStartRef = useRef(0);
  const ctxTimeAtStartRef = useRef(0);
  const pausedSongTimeRef = useRef(0);
  const finishedRef = useRef(false);

  // Update music volume immediately when slider changes
  useEffect(() => {
    if (gainNodeRef.current && audioCtxRef.current) {
      gainNodeRef.current.gain.setTargetAtTime(
        settings.volume,
        audioCtxRef.current.currentTime,
        0.02
      );
    }
  }, [settings.volume]);

  // Helper refs so pause/resume effect can control audio cleanly
  const startAudioFromRef = useRef<(offsetSec: number) => void>(() => {});
  const stopAudioRef = useRef<() => void>(() => {});

  // React to mode changes (pause <-> resume) within the same session
  useEffect(() => {
    if (mode === 'paused') {
      if (isAudioRunningRef.current && audioCtxRef.current) {
        const elapsed = Math.max(0, audioCtxRef.current.currentTime - ctxTimeAtStartRef.current);
        pausedSongTimeRef.current = songOffsetAtStartRef.current + elapsed;
        stopAudioRef.current();
      }
    } else if (mode === 'playing' && countdown === 0 && !finishedRef.current) {
      if (!isAudioRunningRef.current) {
        startAudioFromRef.current(pausedSongTimeRef.current);
      }
    }
  }, [mode, countdown]);

  // Main session effect: initializes runtime state, input listeners, audio, and 60fps loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx2d = canvas.getContext('2d', {alpha: true});
    if (!ctx2d) return;

    const isPreview = modeRef.current === 'preview';
    const chartSource = track.charts[difficulty];
    const maxPossibleScore = calcMaxPossibleScore(chartSource);
    const missHpPenalty = DIFFICULTY_META[difficulty].missHpPenalty;

    const notes: RuntimeNote[] = chartSource.map((n) => ({
      ...n,
      state: 'pending',
      holdProgress: 0,
      lastHoldTickTime: n.time,
      holdCompleted: false,
    }));

    // Gameplay telemetry state (kept in mutable locals for zero GC overhead at 60fps)
    let score = 0;
    let combo = 0;
    let maxCombo = 0;
    let hp = 100;
    let counts: JudgmentCounts = {perfect: 0, great: 0, good: 0, miss: 0};
    let judgedWeightedSum = 0;
    let judgedCount = 0;
    const timingErrorsMs: number[] = [];
    let feedback: FloatingFeedback | null = null;
    const bursts: HitBurst[] = [];
    const holdProgressByLane: [number, number, number, number] = [0, 0, 0, 0];

    const lanePressed: [boolean, boolean, boolean, boolean] = [false, false, false, false];
    const laneFlash: [number, number, number, number] = [0, 0, 0, 0];
    const activePointers = new Map<number, LaneIndex>();

    finishedRef.current = false;
    pausedSongTimeRef.current = 0;
    let lastHudPush = 0;
    let previewStartTime = performance.now();
    let lastPreviewSongTime = 0;
    let previewLoopOffset = Math.min(10, Math.max(0, track.duration * 0.16));

    // Geometry cache updated on resize
    let viewW = 480;
    let viewH = 640;
    let highwayX = 0;
    let highwayW = 480;
    let laneW = 120;
    let judgeY = 510;
    let isCompactMobile = false;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      viewW = Math.max(260, rect.width);
      viewH = Math.max(260, rect.height);
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

      isCompactMobile = viewW <= 540;
      highwayW = isPreview
        ? Math.min(viewW - 16, 400)
        : isCompactMobile
        ? viewW
        : Math.min(viewW - 32, 464);
      highwayX = (viewW - highwayW) * 0.5;
      laneW = highwayW / 4;
      judgeY = isPreview
        ? viewH * 0.8
        : isCompactMobile
        ? viewH * 0.77
        : viewH * 0.815;
    };

    updateSize();
    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(container);

    // Audio helpers
    const stopAudio = () => {
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.onended = null;
          sourceNodeRef.current.stop();
          sourceNodeRef.current.disconnect();
        } catch {
          // Ignore already stopped buffer source
        }
        sourceNodeRef.current = null;
      }
      isAudioRunningRef.current = false;
    };
    stopAudioRef.current = stopAudio;

    const startAudioFrom = (offsetSec: number) => {
      if (isPreview || finishedRef.current) return;
      stopAudio();

      if (!audioCtxRef.current) {
        const AC =
          window.AudioContext ||
          (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
        if (!AC) return;
        audioCtxRef.current = new AC({latencyHint: 'interactive'});
        studioSfx.attachContext(audioCtxRef.current);
      }

      const ac = audioCtxRef.current;
      if (ac.state === 'suspended') {
        void ac.resume();
      }

      const gainNode = gainNodeRef.current ?? ac.createGain();
      gainNode.gain.value = settingsRef.current.volume;
      if (!gainNodeRef.current) {
        gainNode.connect(ac.destination);
        gainNodeRef.current = gainNode;
      }

      const clampedOffset = Math.max(0, Math.min(track.duration - 0.05, offsetSec));
      const source = ac.createBufferSource();
      source.buffer = track.audioBuffer;
      source.connect(gainNode);

      // Schedule slightly ahead (15ms) so audio thread & RAF clock align cleanly
      const startAt = ac.currentTime + 0.015;
      source.start(startAt, clampedOffset);

      ctxTimeAtStartRef.current = startAt;
      songOffsetAtStartRef.current = clampedOffset;
      sourceNodeRef.current = source;
      isAudioRunningRef.current = true;
    };
    startAudioFromRef.current = startAudioFrom;

    if (!isPreview && modeRef.current === 'playing' && countdownRef.current === 0) {
      startAudioFrom(0);
    }

    const getRawSongTime = (): number => {
      if (isPreview) {
        const span = Math.max(8, track.duration - previewLoopOffset - 2);
        return previewLoopOffset + (((performance.now() - previewStartTime) / 1000) % span);
      }
      if (modeRef.current === 'paused' || countdownRef.current > 0 || !isAudioRunningRef.current) {
        return pausedSongTimeRef.current;
      }
      const ac = audioCtxRef.current;
      if (!ac) return pausedSongTimeRef.current;
      return Math.max(0, songOffsetAtStartRef.current + (ac.currentTime - ctxTimeAtStartRef.current));
    };

    const getJudgeTime = (): number => {
      const raw = getRawSongTime();
      if (isPreview) return raw;
      return raw - settingsRef.current.offsetMs / 1000;
    };

    const triggerJudgment = (
      type: JudgmentType,
      lane: LaneIndex,
      signedErrorMs?: number
    ) => {
      counts[type]++;
      judgedCount++;

      if (type === 'perfect') judgedWeightedSum += 1.0;
      else if (type === 'great') judgedWeightedSum += 0.72;
      else if (type === 'good') judgedWeightedSum += 0.4;

      if (type === 'miss') {
        combo = 0;
        hp = Math.max(0, hp - missHpPenalty);
      } else {
        combo++;
        if (combo > maxCombo) maxCombo = combo;
        const mult = getMultiplier(combo);
        score += JUDGMENT_SCORE[type] * mult;
        const heal = type === 'perfect' ? 2.5 : type === 'great' ? 1.2 : 0.35;
        hp = Math.min(100, hp + heal);
      }

      if (typeof signedErrorMs === 'number') {
        timingErrorsMs.push(signedErrorMs);
      }

      const meta = JUDGMENT_LABEL[type];
      let subText = '';
      if (typeof signedErrorMs === 'number' && Math.abs(signedErrorMs) >= 8 && type !== 'miss') {
        const rounded = Math.round(signedErrorMs);
        subText = rounded < 0 ? `偏快 ${Math.abs(rounded)} ms` : `偏慢 +${rounded} ms`;
      }

      feedback = {
        text: meta.text,
        subText,
        color: meta.color,
        createdAt: performance.now(),
      };

      if (type !== 'miss') {
        bursts.push({
          lane,
          time: performance.now(),
          color: type === 'perfect' ? P.accentBright : LANE_COLORS[lane].bright,
          intensity: type === 'perfect' ? 1.0 : type === 'great' ? 0.78 : 0.55,
        });
        if (settingsRef.current.sfxEnabled) {
          studioSfx.playHit(type, lane, Math.max(0.2, settingsRef.current.volume * 0.55));
        }
      }
    };

    const finishSession = (cleared: boolean, endSongTime: number) => {
      if (finishedRef.current || isPreview) return;
      finishedRef.current = true;
      stopAudio();

      const accuracy = judgedCount > 0 ? (judgedWeightedSum / judgedCount) * 100 : cleared ? 100 : 0;
      const absErrors = timingErrorsMs.map((e) => Math.abs(e));
      const medianAbsErrorMs = calcMedian(absErrors);
      const medianSignedErrorMs = calcMedian(timingErrorsMs);
      const meanSignedErrorMs =
        timingErrorsMs.length > 0
          ? timingErrorsMs.reduce((a, b) => a + b, 0) / timingErrorsMs.length
          : null;

      onFinishRef.current?.({
        cleared,
        score: Math.round(score),
        maxPossibleScore,
        accuracy: Number(accuracy.toFixed(1)),
        rank: computeRank(accuracy, cleared),
        maxCombo,
        counts: {...counts},
        totalNotes: notes.length,
        timingErrorsMs,
        medianAbsErrorMs: medianAbsErrorMs !== null ? Number(medianAbsErrorMs.toFixed(1)) : null,
        medianSignedErrorMs:
          medianSignedErrorMs !== null ? Number(medianSignedErrorMs.toFixed(1)) : null,
        meanSignedErrorMs: meanSignedErrorMs !== null ? Number(meanSignedErrorMs.toFixed(1)) : null,
        endedAtTime: endSongTime,
        trackDuration: track.duration,
        difficulty,
        trackId: track.id,
        trackTitle: track.title,
        bpm: track.bpm,
      });
    };

    // Note press handler
    const pressLane = (lane: LaneIndex) => {
      lanePressed[lane] = true;
      laneFlash[lane] = 1.0;

      // 轻触震动：与「轻击反馈音效」同一开关，无该能力的浏览器静默跳过
      if (!isPreview && settingsRef.current.sfxEnabled) {
        (navigator as Navigator & {vibrate?: (ms: number) => boolean}).vibrate?.(8);
      }

      if (isPreview || modeRef.current !== 'playing' || countdownRef.current > 0 || finishedRef.current) {
        return;
      }

      const t = getJudgeTime();
      const goodWinSec = JUDGMENT_WINDOWS_MS.good / 1000;
      const earlyIgnoreWin = goodWinSec + 0.035;

      // Find earliest pending note in this lane within hit window
      let candidate: RuntimeNote | null = null;
      let bestAbs = Infinity;

      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.lane !== lane || n.state !== 'pending') continue;
        const diff = t - n.time; // negative = early, positive = late
        if (diff < -earlyIgnoreWin) break; // notes are sorted by time
        const abs = Math.abs(diff);
        if (abs <= goodWinSec && abs < bestAbs) {
          bestAbs = abs;
          candidate = n;
        }
      }

      if (!candidate) return;

      const signedErrorMs = (t - candidate.time) * 1000;
      const absMs = Math.abs(signedErrorMs);
      const judgment: JudgmentType =
        absMs <= JUDGMENT_WINDOWS_MS.perfect
          ? 'perfect'
          : absMs <= JUDGMENT_WINDOWS_MS.great
          ? 'great'
          : 'good';

      triggerJudgment(judgment, lane, signedErrorMs);

      if (candidate.duration > 0) {
        candidate.state = 'holding';
        candidate.lastHoldTickTime = Math.max(candidate.time, t);
      } else {
        candidate.state = 'hit';
      }

      if (hp <= 0) {
        finishSession(false, getRawSongTime());
      }
    };

    const releaseLane = (lane: LaneIndex) => {
      lanePressed[lane] = false;
      if (isPreview || modeRef.current !== 'playing' || finishedRef.current) return;

      const t = getJudgeTime();
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.lane === lane && n.state === 'holding') {
          const endT = n.time + n.duration;
          const remaining = endT - t;
          const ratio = Math.max(0, Math.min(1, (t - n.time) / Math.max(0.05, n.duration)));
          if (remaining <= 0.11 || ratio >= 0.78) {
            // Gracefully complete hold
            n.state = 'hit';
            n.holdCompleted = true;
            n.holdProgress = 1;
            score += 50 * getMultiplier(combo);
            bursts.push({
              lane,
              time: performance.now(),
              color: LANE_COLORS[lane].bright,
              intensity: 0.9,
            });
          } else {
            n.state = 'hold_broken';
            n.holdProgress = ratio;
            combo = 0;
            hp = Math.max(0, hp - Math.round(missHpPenalty * 0.55));
            feedback = {
              text: '提前松开',
              subText: '',
              color: P.danger,
              createdAt: performance.now(),
            };
            if (hp <= 0) {
              finishSession(false, getRawSongTime());
            }
          }
        }
      }
    };

    // Keyboard input handlers (D, F, J, K)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || isPreview) return;
      const idx = LANE_CODES.indexOf(e.code);
      if (idx === -1) return;
      e.preventDefault();
      pressLane(idx as LaneIndex);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isPreview) return;
      const idx = LANE_CODES.indexOf(e.code);
      if (idx === -1) return;
      releaseLane(idx as LaneIndex);
    };

    // Multi-touch pointer handlers directly across the 4 vertical lane strips
    const laneFromClientX = (clientX: number): LaneIndex => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left - highwayX;
      const clamped = Math.max(0, Math.min(3, Math.floor(x / laneW)));
      return clamped as LaneIndex;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (isPreview) return;
      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on synthetic events
      }
      const lane = laneFromClientX(e.clientX);
      activePointers.set(e.pointerId, lane);
      pressLane(lane);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isPreview || !activePointers.has(e.pointerId)) return;
      const prevLane = activePointers.get(e.pointerId)!;
      const nextLane = laneFromClientX(e.clientX);
      if (nextLane !== prevLane) {
        activePointers.set(e.pointerId, nextLane);
        // Only release prevLane if no other finger is holding it
        const stillHeld = Array.from(activePointers.values()).includes(prevLane);
        if (!stillHeld) releaseLane(prevLane);
        pressLane(nextLane);
      }
    };

    const onPointerUpOrCancel = (e: PointerEvent) => {
      if (isPreview || !activePointers.has(e.pointerId)) return;
      const lane = activePointers.get(e.pointerId)!;
      activePointers.delete(e.pointerId);
      const stillHeld = Array.from(activePointers.values()).includes(lane);
      if (!stillHeld) releaseLane(lane);
    };

    const onWindowBlur = () => {
      for (let l = 0; l < 4; l++) {
        if (lanePressed[l]) releaseLane(l as LaneIndex);
      }
      activePointers.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUpOrCancel);
    canvas.addEventListener('pointercancel', onPointerUpOrCancel);

    // Main 60fps animation & judgment loop
    let rafId = 0;
    const render = () => {
      const nowMs = performance.now();
      const rawSongTime = getRawSongTime();
      const judgeTime = isPreview ? rawSongTime : rawSongTime - settingsRef.current.offsetMs / 1000;

      // Pixels per second: scales smoothly with viewport height and user scroll speed
      const baseApproachSec = isPreview ? 1.55 : isCompactMobile ? 1.25 : 1.38;
      const approachSec = baseApproachSec / Math.max(0.7, settingsRef.current.scrollSpeed);
      const pxPerSec = judgeY / approachSec;

      // Preview auto-pulse flashes when notes cross the judgment line
      if (isPreview) {
        if (rawSongTime < lastPreviewSongTime) {
          bursts.length = 0;
        }
        for (let i = 0; i < notes.length; i++) {
          const n = notes[i];
          if (n.time >= lastPreviewSongTime && n.time < rawSongTime) {
            laneFlash[n.lane] = 0.78;
            bursts.push({
              lane: n.lane,
              time: nowMs,
              color: LANE_COLORS[n.lane].bright,
              intensity: 0.65,
            });
          }
        }
        lastPreviewSongTime = rawSongTime;
      }

      // Active gameplay: update misses, active holds, and end-of-song check
      if (!isPreview && modeRef.current === 'playing' && countdownRef.current === 0 && !finishedRef.current) {
        const missAfterSec = JUDGMENT_WINDOWS_MS.good / 1000;
        holdProgressByLane[0] = holdProgressByLane[1] = holdProgressByLane[2] = holdProgressByLane[3] = 0;

        for (let i = 0; i < notes.length; i++) {
          const n = notes[i];
          if (n.state === 'pending' && judgeTime - n.time > missAfterSec) {
            n.state = 'missed';
            triggerJudgment('miss', n.lane);
            if (hp <= 0) {
              finishSession(false, rawSongTime);
              break;
            }
          } else if (n.state === 'holding') {
            const endT = n.time + n.duration;
            n.holdProgress = Math.max(0, Math.min(1, (judgeTime - n.time) / Math.max(0.05, n.duration)));
            holdProgressByLane[n.lane] = n.holdProgress;

            // Tick points & subtle spark while holding
            if (judgeTime - n.lastHoldTickTime >= 0.12 && judgeTime < endT) {
              n.lastHoldTickTime += 0.12;
              score += 25 * getMultiplier(combo);
              hp = Math.min(100, hp + 0.35);
              laneFlash[n.lane] = Math.max(laneFlash[n.lane], 0.65);
            }

            if (judgeTime >= endT) {
              n.state = 'hit';
              n.holdCompleted = true;
              n.holdProgress = 1;
              score += 50 * getMultiplier(combo);
              bursts.push({
                lane: n.lane,
                time: nowMs,
                color: LANE_COLORS[n.lane].bright,
                intensity: 1.0,
              });
            }
          }
        }

        // Complete song cleanly once audio ends + short visual grace tail
        const lastNoteEnd = notes.length > 0 ? notes[notes.length - 1].time + notes[notes.length - 1].duration : 0;
        const finishTarget = Math.min(track.duration + 0.35, Math.max(track.duration - 0.15, lastNoteEnd + 0.9));
        if (!finishedRef.current && rawSongTime >= finishTarget) {
          finishSession(hp > 0, rawSongTime);
        }

        // Push HUD snapshot at ~20Hz so React never stalls 60fps canvas rendering
        if (nowMs - lastHudPush > 48) {
          lastHudPush = nowMs;
          const acc = judgedCount > 0 ? (judgedWeightedSum / judgedCount) * 100 : 100;
          onHudUpdateRef.current?.({
            score: Math.round(score),
            combo,
            multiplier: getMultiplier(combo),
            hp,
            progress: Math.max(0, Math.min(1, rawSongTime / Math.max(0.1, track.duration))),
            currentTime: Math.min(track.duration, rawSongTime),
            duration: track.duration,
            accuracy: Number(acc.toFixed(1)),
            counts: {...counts},
          });
        }
      }

      // Decay lane flashes smoothly
      for (let l = 0; l < 4; l++) {
        laneFlash[l] = lanePressed[l] ? Math.max(0.88, laneFlash[l]) : Math.max(0, laneFlash[l] - 0.065);
      }

      // ============================================================
      // DRAW HIGHWAY
      // ============================================================
      ctx2d.clearRect(0, 0, viewW, viewH);

      // 扁平态 highway 底：纯色，无纵向渐变
      ctx2d.fillStyle = 'rgba(18, 21, 27, 0.94)';
      ctx2d.fillRect(highwayX, 0, highwayW, viewH);

      // Active lane glow columns
      for (let l = 0; l < 4; l++) {
        const lx = highwayX + l * laneW;
        if (laneFlash[l] > 0.01) {
          const rgb = LANE_COLORS[l].rgb;
          ctx2d.fillStyle = `rgba(${rgb}, ${laneFlash[l] * 0.16})`;
          ctx2d.fillRect(lx + 1, judgeY - viewH * 0.42, laneW - 2, viewH * 0.42 + 34);
        }
      }

      // Outer & inner hairline dividers
      for (let l = 0; l <= 4; l++) {
        const x = Math.round(highwayX + l * laneW) + 0.5;
        ctx2d.beginPath();
        ctx2d.moveTo(x, 0);
        ctx2d.lineTo(x, viewH);
        ctx2d.strokeStyle =
          l === 0 || l === 4
            ? 'rgba(243, 240, 232, 0.14)'
            : l === 2
            ? 'rgba(243, 240, 232, 0.11)'
            : 'rgba(243, 240, 232, 0.055)';
        ctx2d.lineWidth = 1;
        ctx2d.stroke();
      }

      // Beat & measure grid lines synced to real DP-tracked beat times
      if (settingsRef.current.showBeatLines) {
        const minVisT = judgeTime - 0.18;
        const maxVisT = judgeTime + approachSec + 0.08;

        for (let bi = 0; bi < track.beatTimes.length; bi++) {
          const bt = track.beatTimes[bi];
          if (bt < minVisT) continue;
          if (bt > maxVisT) break;
          const y = judgeY - (bt - judgeTime) * pxPerSec;
          if (y < 0 || y > judgeY + 24) continue;
          const alphaFade = Math.min(1, y / 110);
          ctx2d.beginPath();
          ctx2d.moveTo(highwayX + 1, Math.round(y) + 0.5);
          ctx2d.lineTo(highwayX + highwayW - 1, Math.round(y) + 0.5);
          ctx2d.strokeStyle = `rgba(243, 240, 232, ${0.055 * alphaFade})`;
          ctx2d.lineWidth = 1;
          ctx2d.stroke();
        }

        for (let mi = 0; mi < track.measureTimes.length; mi++) {
          const mt = track.measureTimes[mi];
          if (mt < minVisT) continue;
          if (mt > maxVisT) break;
          const y = judgeY - (mt - judgeTime) * pxPerSec;
          if (y < 0 || y > judgeY + 24) continue;
          const alphaFade = Math.min(1, y / 110);
          ctx2d.beginPath();
          ctx2d.moveTo(highwayX + 1, Math.round(y) + 0.5);
          ctx2d.lineTo(highwayX + highwayW - 1, Math.round(y) + 0.5);
          ctx2d.strokeStyle = `rgba(232, 168, 73, ${0.18 * alphaFade})`;
          ctx2d.lineWidth = 1.25;
          ctx2d.stroke();
        }
      }

      // Judgment line：扁平主色，无提亮高光
      ctx2d.fillStyle = P.accent;
      ctx2d.fillRect(highwayX, judgeY - 1.5, highwayW, 3);

      // 按下时该轨判定线局部压实：纯色短段 + 上方小刻度，给出「按到线」的即时反馈
      for (let l = 0; l < 4; l++) {
        if (!lanePressed[l]) continue;
        const lx = highwayX + l * laneW;
        ctx2d.fillStyle = LANE_COLORS[l].bright;
        ctx2d.fillRect(lx + 5, judgeY - 2.5, laneW - 10, 5);
        ctx2d.fillRect(lx + laneW * 0.5 - 6, judgeY - 11, 12, 2);
      }

      // Subtle receptor slots below judgment line
      const padH = isCompactMobile ? Math.max(58, viewH - judgeY - 18) : 48;
      for (let l = 0; l < 4; l++) {
        const lx = highwayX + l * laneW;
        const padX = lx + 6;
        const padW = laneW - 12;
        const isDown = lanePressed[l] || (isPreview && laneFlash[l] > 0.25);
        const padY = judgeY + 8 + (isDown ? 2 : 0);
        const rgb = LANE_COLORS[l].rgb;

        drawRoundedRect(ctx2d, padX, padY, padW, padH, 8);
        ctx2d.fillStyle = isDown
          ? `rgba(${rgb}, 0.22)`
          : 'rgba(243, 240, 232, 0.035)';
        ctx2d.fill();
        ctx2d.strokeStyle = isDown
          ? `rgba(${rgb}, 0.72)`
          : 'rgba(243, 240, 232, 0.1)';
        ctx2d.lineWidth = 1;
        ctx2d.stroke();

        // Keycap legend inside receptor
        ctx2d.font = FONT_KEYCAP(isCompactMobile);
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'middle';
        ctx2d.fillStyle = isDown ? LANE_COLORS[l].bright : 'rgba(243, 240, 232, 0.42)';
        ctx2d.fillText(LANE_KEYS[l], lx + laneW * 0.5, padY + padH * 0.5);

        // 长按推进刻度：接收器底边一条纯色细条，长度随 holdProgress 增长
        if (holdProgressByLane[l] > 0) {
          ctx2d.fillStyle = LANE_COLORS[l].bright;
          ctx2d.fillRect(padX + 6, padY + padH - 6, (padW - 12) * holdProgressByLane[l], 2.5);
        }
      }

      // Draw notes (sustain tails first, then crisp note heads on top)
      const noteMarginX = Math.max(6, laneW * 0.09);
      const noteW = laneW - noteMarginX * 2;
      const noteH = isCompactMobile ? 18 : 16;
      const minNoteVisT = judgeTime - 0.25;
      const maxNoteVisT = judgeTime + approachSec + 0.15;

      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        const endT = n.time + n.duration;
        if (endT < minNoteVisT) continue;
        if (n.time > maxNoteVisT) break;
        if (n.state === 'hit' && !n.duration) continue;
        if (n.state === 'hit' && n.holdCompleted) continue;

        const color = LANE_COLORS[n.lane];
        const lx = highwayX + n.lane * laneW + noteMarginX;
        const headY = judgeY - (n.time - judgeTime) * pxPerSec;

        // Sustain tail
        if (n.duration > 0) {
          const tailY = judgeY - (endT - judgeTime) * pxPerSec;
          const clampedHeadY = n.state === 'holding' ? judgeY : headY;
          const clampedTailY = Math.max(-16, tailY);
          const bodyH = clampedHeadY - clampedTailY;

          if (bodyH > 2) {
            const tailW = noteW * 0.62;
            const tailX = lx + (noteW - tailW) * 0.5;
            const isBroken = n.state === 'hold_broken' || n.state === 'missed';
            const isActiveHold = n.state === 'holding';
            const tailAlpha = isBroken ? 0.16 : isActiveHold ? 0.56 : 0.3;

            drawRoundedRect(ctx2d, tailX, clampedTailY, tailW, bodyH, 6);
            ctx2d.fillStyle = isBroken
              ? `rgba(158,154,144,${tailAlpha})`
              : `rgba(${color.rgb}, ${tailAlpha})`;
            ctx2d.fill();

            // Center glowing spine line inside sustain ribbon
            ctx2d.fillStyle = isBroken
              ? 'rgba(200,200,200,0.18)'
              : isActiveHold
              ? color.bright
              : `rgba(${color.rgb}, 0.72)`;
            ctx2d.fillRect(
              tailX + tailW * 0.5 - (isActiveHold ? 2 : 1),
              clampedTailY + 3,
              isActiveHold ? 4 : 2,
              Math.max(0, bodyH - 6)
            );
          }
        }

        // Note head cap
        if (n.state !== 'missed' && !(n.state === 'holding' && judgeTime >= endT)) {
          const drawY = n.state === 'holding' ? judgeY : headY;
          if (drawY >= -noteH && drawY <= viewH + noteH) {
            const isBroken = n.state === 'hold_broken';
            const fadeTop = Math.min(1, Math.max(0.25, (drawY + 20) / 100));
            ctx2d.save();
            ctx2d.globalAlpha = isBroken ? 0.38 : fadeTop;

            drawRoundedRect(ctx2d, lx, drawY - noteH * 0.5, noteW, noteH, 5);
            ctx2d.fillStyle = isBroken ? P.disabled : color.main;
            ctx2d.fill();

            // Crisp specular top highlight strip for fast readability at 60fps
            drawRoundedRect(ctx2d, lx + 4, drawY - noteH * 0.5 + 2.5, noteW - 8, 3.5, 2);
            ctx2d.fillStyle = isBroken ? 'rgba(255,255,255,0.2)' : color.bright;
            ctx2d.fill();

            // Tiny center tick distinguishing tap vs hold notes (non-hue-only cue)
            if (n.duration > 0) {
              ctx2d.fillStyle = P.stage;
              ctx2d.beginPath();
              ctx2d.arc(lx + noteW * 0.5, drawY + 1, 2.3, 0, Math.PI * 2);
              ctx2d.fill();
            } else if (n.isFilled) {
              // Filled sparse-section beat note gets subtle hollow inner line
              ctx2d.strokeStyle = 'rgba(17,19,23,0.45)';
              ctx2d.lineWidth = 1.2;
              ctx2d.beginPath();
              ctx2d.moveTo(lx + noteW * 0.35, drawY + 1.5);
              ctx2d.lineTo(lx + noteW * 0.65, drawY + 1.5);
              ctx2d.stroke();
            }

            ctx2d.restore();
          }
        }
      }

      // Draw crisp hit burst ripples on judgment line
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        const age = (nowMs - b.time) / 260;
        if (age >= 1) {
          bursts.splice(i, 1);
          continue;
        }
        const ease = 1 - Math.pow(1 - age, 3);
        const cx = highwayX + (b.lane + 0.5) * laneW;
        const w = (laneW * 0.58 + ease * laneW * 0.52);
        const h = 4 + ease * 18;
        ctx2d.save();
        ctx2d.globalAlpha = (1 - age) * 0.72 * b.intensity;
        ctx2d.strokeStyle = b.color;
        ctx2d.lineWidth = 2 * (1 - age * 0.5);
        drawRoundedRect(ctx2d, cx - w * 0.5, judgeY - h * 0.5, w, h, 8);
        ctx2d.stroke();
        // 判定线上的同步短横：与涟漪同一生命周期，向两侧展开后淡出
        ctx2d.fillStyle = b.color;
        ctx2d.fillRect(cx - w * 0.5, judgeY - 1, w, 2);
        ctx2d.restore();
      }

      // Floating judgment feedback + combo inside upper-middle highway
      if (!isPreview && feedback) {
        const ageMs = nowMs - feedback.createdAt;
        if (ageMs < 560) {
          const popScale = ageMs < 75 ? 0.9 + (ageMs / 75) * 0.16 : 1.06 - Math.min(0.06, (ageMs - 75) / 160);
          const alpha = ageMs > 360 ? 1 - (ageMs - 360) / 200 : 1;
          const centerX = highwayX + highwayW * 0.5;
          const textY = judgeY - Math.min(185, viewH * 0.27);

          ctx2d.save();
          ctx2d.translate(centerX, textY - Math.min(6, ageMs / 90));
          ctx2d.scale(popScale, popScale);
          ctx2d.globalAlpha = Math.max(0, alpha);
          ctx2d.textAlign = 'center';
          ctx2d.textBaseline = 'middle';

          if (combo >= 2) {
            ctx2d.font = FONT_JUDGE_BIG;
            // 整十连击的短暂里程碑提示（纯色，非渐变/发光）
            ctx2d.fillStyle = combo >= 10 && combo % 10 === 0 ? P.accent : P.ivory;
            ctx2d.fillText(String(combo), 0, -44);
            ctx2d.font = FONT_JUDGE_SUB;
            ctx2d.fillStyle = 'rgba(243, 240, 232, 0.58)';
            ctx2d.fillText(`连击 · ${getMultiplier(combo)}x`, 0, -16);
          }

          ctx2d.font = FONT_JUDGE_LABEL;
          ctx2d.fillStyle = feedback.color;
          ctx2d.fillText(feedback.text, 0, 12);

          if (feedback.subText) {
            ctx2d.font = FONT_JUDGE_HINT;
            ctx2d.fillStyle = 'rgba(243, 240, 232, 0.72)';
            ctx2d.fillText(feedback.subText, 0, 32);
          }

          ctx2d.restore();
        }
      }

      // 音符进场淡入：两段扁平纯色带，无渐变
      ctx2d.fillStyle = 'rgba(17, 19, 23, 0.95)';
      ctx2d.fillRect(highwayX, 0, highwayW, 26);
      ctx2d.fillStyle = 'rgba(17, 19, 23, 0.55)';
      ctx2d.fillRect(highwayX, 26, highwayW, 24);

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      stopAudio();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUpOrCancel);
      canvas.removeEventListener('pointercancel', onPointerUpOrCancel);
      if (audioCtxRef.current) {
        void audioCtxRef.current.close();
        audioCtxRef.current = null;
        gainNodeRef.current = null;
      }
    };
  }, [track, difficulty, sessionKey]);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden select-none"
      style={{touchAction: 'none'}}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none"
        style={{touchAction: 'none'}}
        aria-label="四轨节奏演奏区，桌面按键 D、F、J、K，手机触控四条轨道"
      />
    </div>
  );
};
