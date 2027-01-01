import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Minus, Play, Plus, RotateCcw, Square, X} from '../drop-in-icons';
import {AospExpressiveSlider} from '../drop-in/components/AospExpressiveSlider';
import {sliderBridge} from '../theme/expressiveBridge';
import {clampOffsetMs} from '../lib/storage';
import {studioSfx} from '../audio/sfx';

interface CalibrationModalProps {
  open: boolean;
  offsetMs: number;
  volume: number;
  onChangeOffset: (nextOffsetMs: number) => void;
  onClose: () => void;
}

const CALIBRATION_BPM = 120;
const BEAT_SEC = 60 / CALIBRATION_BPM; // 0.5 s
const TARGET_TAPS = 8;

function calcMedian(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) * 0.5 : s[mid];
}

export const CalibrationModal: React.FC<CalibrationModalProps> = ({
  open,
  offsetMs,
  volume,
  onChangeOffset,
  onClose,
}) => {
  const [isTesting, setIsTesting] = useState(false);
  const [pulseBeat, setPulseBeat] = useState(0); // 0..3 visual beat indicator
  const [isPulsing, setIsPulsing] = useState(false);
  const [tapDeltas, setTapDeltas] = useState<number[]>([]);
  const [suggestedOffset, setSuggestedOffset] = useState<number | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const schedulerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const beatOriginRef = useRef<number>(0);
  const nextBeatIndexRef = useRef<number>(0);
  const lastVisualBeatRef = useRef<number>(-1);

  const stopMetronome = useCallback(() => {
    if (schedulerRef.current !== null) {
      window.clearInterval(schedulerRef.current);
      schedulerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setIsTesting(false);
    setIsPulsing(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopMetronome();
      setTapDeltas([]);
      setSuggestedOffset(null);
    }
    return () => {
      stopMetronome();
    };
  }, [open, stopMetronome]);

  const startMetronome = () => {
    const AC =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AC) return;

    if (!audioCtxRef.current) {
      audioCtxRef.current = new AC({latencyHint: 'interactive'});
    }
    const ac = audioCtxRef.current;
    if (ac.state === 'suspended') {
      void ac.resume();
    }

    setTapDeltas([]);
    setSuggestedOffset(null);
    setIsTesting(true);
    beatOriginRef.current = ac.currentTime + 0.12;
    nextBeatIndexRef.current = 0;
    lastVisualBeatRef.current = -1;

    // Lookahead scheduler for sample-accurate metronome clicks
    const schedule = () => {
      const lookahead = ac.currentTime + 0.14;
      while (beatOriginRef.current + nextBeatIndexRef.current * BEAT_SEC < lookahead) {
        const idx = nextBeatIndexRef.current;
        const when = beatOriginRef.current + idx * BEAT_SEC;
        studioSfx.playMetronomeTick(ac, when, idx % 4 === 0, Math.max(0.35, volume));
        nextBeatIndexRef.current++;
      }
    };
    schedule();
    schedulerRef.current = window.setInterval(schedule, 30);

    const visualLoop = () => {
      const elapsed = ac.currentTime - beatOriginRef.current;
      if (elapsed >= -0.02) {
        const beatFloat = Math.max(0, elapsed / BEAT_SEC);
        const beatInt = Math.floor(beatFloat);
        const phase = beatFloat - beatInt;
        if (beatInt !== lastVisualBeatRef.current) {
          lastVisualBeatRef.current = beatInt;
          setPulseBeat(beatInt % 4);
        }
        setIsPulsing(phase < 0.22);
      }
      rafRef.current = window.requestAnimationFrame(visualLoop);
    };
    rafRef.current = window.requestAnimationFrame(visualLoop);
  };

  const handleTap = useCallback(() => {
    if (!isTesting || !audioCtxRef.current) return;
    const elapsed = audioCtxRef.current.currentTime - beatOriginRef.current;
    if (elapsed < 0.2) return; // Ignore tap before first beat

    const beatPos = elapsed / BEAT_SEC;
    const nearestBeat = Math.round(beatPos);
    const deltaMs = (elapsed - nearestBeat * BEAT_SEC) * 1000;
    // Ignore wild outliers (> 220 ms)
    if (Math.abs(deltaMs) > 220) return;

    setTapDeltas((prev) => {
      const next = [...prev, Math.round(deltaMs)];
      if (next.length >= TARGET_TAPS) {
        const med = clampOffsetMs(calcMedian(next));
        setSuggestedOffset(med);
        stopMetronome();
      }
      return next.slice(-TARGET_TAPS);
    });
  }, [isTesting, stopMetronome]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (isTesting && !e.repeat && (e.code === 'Space' || ['KeyD', 'KeyF', 'KeyJ', 'KeyK'].includes(e.code))) {
        e.preventDefault();
        handleTap();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, isTesting, handleTap, onClose]);

  if (!open) return null;

  return (
    <div
      className="micro-enter fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calibration-title"
    >
      <div className="micro-enter w-full max-w-lg rounded-2xl border border-hairline bg-[#181b22] p-6 text-[#f3f0e8]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="calibration-title" className="font-display text-lg font-semibold tracking-tight">
              音画偏移校准
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9e9a90]">
              蓝牙耳机或自由速度乐曲出现音画不同步时，可在 −150～+150 ms 间微调。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#9e9a90] transition-colors hover:bg-[#252a35] hover:text-[#f3f0e8]"
            aria-label="关闭校准"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Offset readout & slider */}
        <div className="mt-6 rounded-xl border border-hairline bg-[#12151a] p-5">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-xs text-[#9e9a90]">当前偏移量</span>
            <span className="font-mono text-2xl font-semibold tabular-nums text-[#e8a849]">
              {offsetMs > 0 ? `+${offsetMs}` : offsetMs}
              <span className="ml-1 text-xs font-normal text-[#9e9a90]">ms</span>
            </span>
          </div>

          <div className="mt-4">
            <AospExpressiveSlider
              {...sliderBridge}
              label="音画偏移毫秒数"
              value={offsetMs}
              min={-150}
              max={150}
              step={1}
              unit="ms"
              formatValue={(v) => `${v > 0 ? '+' : ''}${Math.round(v)} ms`}
              onChange={(v) => onChangeOffset(clampOffsetMs(v))}
            />
            <div className="mt-2 flex justify-between font-mono text-[11px] tabular-nums text-[#9e9a90]">
              <span>−150 ms</span>
              <span>0 ms</span>
              <span>+150 ms</span>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {[-5, -1, 1, 5].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => onChangeOffset(clampOffsetMs(offsetMs + delta))}
                  className="micro-press micro-focus inline-flex h-8 items-center gap-1 rounded-md border border-hairline bg-[#1b1f27] px-2.5 font-mono text-xs tabular-nums text-[#f3f0e8] transition-colors hover:border-[#e8a849] hover:text-[#e8a849]"
                >
                  {delta < 0 ? <Minus className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                  {Math.abs(delta)}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onChangeOffset(0)}
              className="micro-press micro-focus inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-[#9e9a90] transition-colors hover:bg-[#252a35] hover:text-[#f3f0e8]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>归零</span>
            </button>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-[#9e9a90]">
            若击打总显示「偏慢」，请向右增大正值；若总显示「偏快」，请向左调至负值。
          </p>
        </div>

        {/* Interactive Tap Calibration Metronome */}
        <div className="mt-5 rounded-xl border border-hairline bg-[#12151a] p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-medium text-[#f3f0e8]">听拍点击校准</h3>
              <p className="mt-0.5 text-xs text-[#9e9a90]">
                跟随 120 BPM 节拍器按空格 / D / F / J / K 或轻点下方按钮 {TARGET_TAPS} 次
              </p>
            </div>
            {!isTesting ? (
              <button
                type="button"
                onClick={startMetronome}
                className="micro-press micro-focus inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#e8a849] bg-[#252a35] px-3 text-xs font-medium text-[#e8a849] transition-colors hover:bg-[#2c303a] whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                <span>开始测拍</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopMetronome}
                className="micro-press micro-focus inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-hairline bg-[#252a35] px-3 text-xs font-medium text-[#f3f0e8] transition-colors hover:bg-[#252a35] whitespace-nowrap"
              >
                <Square className="h-3 w-3" />
                <span>停止</span>
              </button>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              {[0, 1, 2, 3].map((b) => {
                const active = isTesting && pulseBeat === b && isPulsing;
                return (
                  <div
                    key={b}
                    className={`h-3 w-8 rounded-full transition-all duration-100 ${
                      active
                        ? b === 0
                          ? 'bg-[#e8a849] scale-y-125'
                          : 'bg-[#5da9b4] scale-y-125'
                        : 'bg-[#252a35]'
                    }`}
                  />
                );
              })}
            </div>
            <span className="font-mono text-xs tabular-nums text-[#9e9a90]">
              {tapDeltas.length} / {TARGET_TAPS} 次
            </span>
          </div>

          {isTesting && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                handleTap();
              }}
              className="micro-press micro-focus mt-4 flex h-14 w-full items-center justify-center rounded-lg border border-[#e8a849] bg-[#252a35] text-sm font-semibold text-[#e8a849] transition-transform active:scale-[0.98]"
            >
              听声轻点这里（或按任意轨道键）
            </button>
          )}

          {suggestedOffset !== null && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#5da9b4]/35 bg-[#5da9b4]/10 px-3.5 py-2.5">
              <div className="text-xs text-[#d6edf0]">
                测得中位偏移：
                <span className="ml-1 font-mono font-semibold tabular-nums text-[#f3f0e8]">
                  {suggestedOffset > 0 ? `+${suggestedOffset}` : suggestedOffset} ms
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onChangeOffset(suggestedOffset);
                  setSuggestedOffset(null);
                }}
                className="micro-press micro-focus rounded-md bg-[#e8a849] px-3 py-1.5 text-xs font-semibold text-[#111317] transition-colors hover:bg-[#e8a849]"
              >
                应用此数值
              </button>
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="micro-press micro-focus rounded-lg bg-[#e8a849] px-5 py-2.5 text-sm font-semibold text-[#111317] transition-colors hover:bg-[#e8a849]"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
