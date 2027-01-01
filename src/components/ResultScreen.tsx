import React, {useMemo} from 'react';
import {Music, RotateCcw, SlidersHorizontal} from '../drop-in-icons';
import {DIFFICULTY_META, type PlayResult} from '../types/game';
import {clampOffsetMs} from '../lib/storage';

interface ResultScreenProps {
  result: PlayResult;
  currentOffsetMs: number;
  onRetry: () => void;
  onBackToLobby: () => void;
  onApplySuggestedOffset: (nextOffsetMs: number) => void;
}

const RANK_STYLES: Record<string, string> = {
  'S+': 'text-[var(--c-accent-bright)]',
  S: 'text-[var(--c-accent)]',
  A: 'text-[var(--c-teal-soft)]',
  B: 'text-[var(--c-ivory-dim)]',
  C: 'text-[var(--c-muted)]',
  D: 'text-[var(--c-danger)]',
};

export const ResultScreen: React.FC<ResultScreenProps> = ({
  result,
  currentOffsetMs,
  onRetry,
  onBackToLobby,
  onApplySuggestedOffset,
}) => {
  // Build compact timing error histogram across [-130, +130] ms in 13 bins (20ms each)
  const histogram = useMemo(() => {
    const bins = new Array<number>(13).fill(0);
    for (const err of result.timingErrorsMs) {
      const idx = Math.max(0, Math.min(12, Math.floor((err + 130) / 20)));
      bins[idx]++;
    }
    const maxBin = Math.max(1, ...bins);
    return {bins, maxBin};
  }, [result.timingErrorsMs]);

  const suggestedNextOffset =
    result.medianSignedErrorMs !== null && Math.abs(result.medianSignedErrorMs) >= 8
      ? clampOffsetMs(currentOffsetMs + Math.round(result.medianSignedErrorMs))
      : null;

  const progressPct = Math.min(
    100,
    Math.round((result.endedAtTime / Math.max(0.1, result.trackDuration)) * 100)
  );

  return (
    <div className="flex min-h-full w-full items-center justify-center px-4 py-8 md:py-12">
      <div className="micro-enter w-full max-w-2xl rounded-2xl border border-hairline bg-[var(--c-surface)] p-6 backdrop-blur-md md:p-8">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--c-muted)]">
              <span>{result.cleared ? '演奏完成' : `演奏失败 · 进度 ${progressPct}%`}</span>
              <span aria-hidden="true">·</span>
              <span>{DIFFICULTY_META[result.difficulty].label}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{result.bpm} BPM</span>
            </div>
            <h2 className="mt-1.5 truncate font-display text-2xl font-semibold tracking-tight text-[var(--c-ivory)] md:text-3xl">
              {result.trackTitle}
            </h2>
            {result.isNewBest && (
              <p className="mt-1.5 text-xs font-medium text-[var(--c-accent)]">
                已刷新此曲目与难度的本地最佳成绩
                {result.previousBestScore !== null && (
                  <span className="ml-2 font-mono tabular-nums text-[var(--c-muted)]">
                    (+{(result.score - result.previousBestScore).toLocaleString()})
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="text-right">
            <div
              className={`font-display text-5xl font-bold leading-none tracking-tight md:text-6xl ${
                RANK_STYLES[result.rank] ?? 'text-[var(--c-ivory)]'
              }`}
            >
              {result.rank}
            </div>
            <div className="mt-1 font-mono text-xs tabular-nums text-[var(--c-muted)]">
              准确度 {result.accuracy.toFixed(1)}%
            </div>
          </div>
        </div>

        {/* Key metrics row */}
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <div className="text-xs text-[var(--c-muted)]">总分</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--c-ivory)]">
              {result.score.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--c-muted)]">最大连击</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--c-ivory)]">
              {result.maxCombo}
              <span className="ml-1 text-xs font-normal text-[var(--c-muted)]">/ {result.totalNotes}</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--c-muted)]">中位绝对误差</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--c-accent)]">
              {result.medianAbsErrorMs !== null ? `${result.medianAbsErrorMs.toFixed(1)}` : '—'}
              {result.medianAbsErrorMs !== null && (
                <span className="ml-1 text-xs font-normal text-[var(--c-muted)]">ms</span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--c-muted)]">平均偏移倾向</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--c-ivory)]">
              {result.medianSignedErrorMs !== null
                ? `${result.medianSignedErrorMs > 0 ? '+' : ''}${result.medianSignedErrorMs.toFixed(0)}`
                : '—'}
              {result.medianSignedErrorMs !== null && (
                <span className="ml-1 text-xs font-normal text-[var(--c-muted)]">ms</span>
              )}
            </div>
          </div>
        </div>

        {/* Judgment counts */}
        <div className="mt-6 grid grid-cols-4 gap-3 border-t border-hairline pt-5 text-center">
          <div>
            <div className="text-xs text-[var(--c-accent-bright)]">完美</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--c-ivory)]">
              {result.counts.perfect}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--c-teal-soft)]">精准</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--c-ivory)]">
              {result.counts.great}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--c-ivory-soft)]">良好</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--c-ivory)]">
              {result.counts.good}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--c-danger)]">失误</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--c-ivory)]">
              {result.counts.miss}
            </div>
          </div>
        </div>

        {/* Timing distribution histogram */}
        {result.timingErrorsMs.length >= 3 && (
          <div className="mt-6 rounded-xl border border-hairline bg-[var(--c-inset)] p-4">
            <div className="flex items-center justify-between text-xs text-[var(--c-muted)]">
              <span>击打落点分布</span>
              <span className="font-mono tabular-nums">偏快 ← 0 ms → 偏慢</span>
            </div>
            <div className="mt-3 flex h-16 items-end gap-1">
              {histogram.bins.map((count, i) => {
                const heightPct = count > 0 ? Math.max(12, Math.round((count / histogram.maxBin) * 100)) : 4;
                const isCenter = i >= 5 && i <= 7;
                return (
                  <div
                    key={i}
                    className="flex flex-1 flex-col items-center justify-end"
                    title={`${-130 + i * 20}～${-110 + i * 20} ms: ${count} 次`}
                  >
                    <div
                      className={`w-full rounded-t-sm transition-all ${
                        count === 0
                          ? 'bg-[var(--c-selected)]'
                          : isCenter
                          ? 'bg-[var(--c-accent)]'
                          : 'bg-teal-75'
                      }`}
                      style={{height: `${heightPct}%`}}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[10px] tabular-nums text-[var(--c-muted)]">
              <span>−128</span>
              <span>−42</span>
              <span>0</span>
              <span>+42</span>
              <span>+128</span>
            </div>

            {suggestedNextOffset !== null && suggestedNextOffset !== currentOffsetMs && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
                <span className="text-xs text-[var(--c-ivory-soft)]">
                  检测到整体{result.medianSignedErrorMs! > 0 ? '偏慢' : '偏快'}约{' '}
                  <span className="font-mono tabular-nums text-[var(--c-accent)]">
                    {Math.abs(Math.round(result.medianSignedErrorMs!))} ms
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onApplySuggestedOffset(suggestedNextOffset)}
                  className="micro-press micro-focus inline-flex items-center gap-1.5 rounded-md border border-[var(--c-accent)] bg-[var(--c-selected)] px-2.5 py-1 text-xs font-medium text-[var(--c-accent)] transition-colors hover:bg-[var(--c-track)]"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>
                    校准至 {suggestedNextOffset > 0 ? `+${suggestedNextOffset}` : suggestedNextOffset} ms
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Primary actions */}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={onRetry}
            className="micro-press micro-focus inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--c-accent)] px-5 text-sm font-semibold text-[var(--c-stage)] transition-colors hover:bg-[var(--c-accent)]"
          >
            <RotateCcw className="h-4 w-4" />
            <span>重新演奏（Space）</span>
          </button>
          <button
            type="button"
            onClick={onBackToLobby}
            className="micro-press micro-focus inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-hairline bg-[var(--c-raised)] px-5 text-sm font-medium text-[var(--c-ivory)] transition-colors hover:border-hairline hover:bg-[var(--c-track)]"
          >
            <Music className="h-4 w-4 text-[var(--c-muted)]" />
            <span>返回选曲 / 换歌</span>
          </button>
        </div>
      </div>
    </div>
  );
};
