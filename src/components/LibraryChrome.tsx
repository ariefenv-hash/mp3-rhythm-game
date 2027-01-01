import React, {useMemo, useState} from 'react';
import {
  ChevronDown, Folder, Insights, Library, Play, Plus, Queue, Search, Sliders,
  Sort, Trash2, Upload, X,
} from '../drop-in-icons';
import type {LibraryEntry, LibrarySort} from '../lib/library';
import {SORT_LABELS, noteDensity, sortEntries} from '../lib/library';
import type {AnalyzedTrack, Difficulty} from '../types/game';
import {DIFFICULTY_META} from '../types/game';

/**
 * 第 r54 轮：按普通 Android 应用构建标准重排 UI 的结构层。
 * 几何真值取自 `src/drop-in/components/M3StructuralComponentsGallery.tsx` 组件头注释
 * 所引 MDC-Android 1.14.0 tokens（✓ = AAR/token 逐行核实，◇ = 源码未 token 化 / M3 规范）：
 *  - m3_comp_nav_bar_container_height = 64dp ✓；指示条 56×32dp ✓；label labelMedium ✓
 *  - m3_comp_navigation_drawer_container_width = 360dp ✓；inset 12dp ✓；图标 24dp ✓
 *  - modal drawer 容器 surfaceContainerLow ✓；layout 圆角 16dp ✓；scrim 32% ◇
 *  - m3_comp_filled_card_container_shape = shapeAppearanceCornerMedium = 12dp ✓
 *  - FAB 56dp primary container（m3_comp_fab_*）✓
 * 配色沿用本仓既有琥珀深色扁平主题，不与 M3 色角色强行混排（README 已说明的取舍）。
 */

export type NavDestination = 'library' | 'insights' | 'calibration' | 'settings';

const NAV_ITEMS: {id: NavDestination; label: string; Icon: typeof Library}[] = [
  {id: 'library', label: '曲库', Icon: Library},
  {id: 'insights', label: '分析', Icon: Insights},
  {id: 'calibration', label: '校准', Icon: Sort},
  {id: 'settings', label: '设置', Icon: Sliders},
];

/** M3 Navigation bar：64dp 容器、56×32dp 激活指示条、LabelMedium。 */
export function AndroidNavBar({
  active,
  onSelect,
}: {
  active: NavDestination | null;
  onSelect: (d: NavDestination) => void;
}) {
  return (
    <nav
      data-testid="android-nav-bar"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-[var(--c-surface)]"
      style={{height: 'calc(64px + env(safe-area-inset-bottom, 0px))'}}
      aria-label="主导航"
    >
      <div className="mx-auto flex h-16 max-w-7xl items-stretch justify-around px-2">
        {NAV_ITEMS.map(({id, label, Icon}) => {
          const selected = active === id;
          return (
            <button
              key={id}
              type="button"
              data-nav={id}
              aria-current={selected ? 'page' : undefined}
              onClick={() => onSelect(id)}
              className="micro-press micro-focus flex min-w-0 flex-1 flex-col items-center justify-center gap-1"
            >
              {/* 56×32dp active indicator，Corner.Full */}
              <span
                className={`inline-flex h-8 w-14 items-center justify-center rounded-full transition-colors ${
                  selected ? 'bg-[var(--c-selected)] text-[var(--c-accent)]' : 'text-[var(--c-muted)]'
                }`}
              >
                <Icon className="h-6 w-6" />
              </span>
              <span
                className={`text-[12px] leading-4 ${
                  selected ? 'font-semibold text-[var(--c-accent)]' : 'text-[var(--c-muted)]'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** M3 FAB：56dp primary container，右下 16dp，避开 64dp 底部导航。 */
export function StartFab({onClick, disabled}: {onClick: () => void; disabled?: boolean}) {
  return (
    <button
      type="button"
      data-testid="start-fab"
      onClick={onClick}
      disabled={disabled}
      aria-label="开始演奏"
      className="micro-press micro-focus fixed right-4 z-30 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--c-accent)] text-[var(--c-stage)] disabled:opacity-45 sm:right-6"
      style={{bottom: 'calc(80px + env(safe-area-inset-bottom, 0px))'}}
    >
      <Play className="h-6 w-6 fill-current" />
    </button>
  );
}

export function ImportMenu({
  onFiles,
  onFolder,
  onPickFolder,
  canPickFolder,
  compact = false,
}: {
  onFiles: () => void;
  onFolder: () => void;
  onPickFolder?: () => void;
  canPickFolder?: boolean;
  compact?: boolean;
}) {
  const cls =
    'micro-press micro-focus inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-hairline bg-[var(--c-raised)] px-3 text-xs font-medium text-[var(--c-ivory-dim)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent)]';
  return (
    <div className={compact ? 'flex flex-wrap gap-2' : 'flex flex-wrap gap-2'} data-testid="import-menu">
      <button type="button" className={cls} onClick={onFiles}>
        <Plus className="h-4 w-4" /> <span>多首音频</span>
      </button>
      <button type="button" className={cls} onClick={onFolder}>
        <Folder className="h-4 w-4" /> <span>整个文件夹</span>
      </button>
      {canPickFolder && onPickFolder && (
        <button type="button" className={cls} onClick={onPickFolder} data-testid="pick-folder">
          <Queue className="h-4 w-4" /> <span>系统目录选择</span>
        </button>
      )}
    </div>
  );
}

/** M3 Navigation drawer（桌面 360dp standard / 手机 modal bottom sheet），承载多曲切换与选择。 */
export function LibraryDrawer({
  open,
  onClose,
  entries,
  activeId,
  builtIn,
  onSelect,
  onSelectBuiltIn,
  onRemove,
  query,
  onQuery,
  sort,
  onSort,
  onFiles,
  onFolder,
  onPickFolder,
  canPickFolder,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  entries: LibraryEntry[];
  activeId: string | null;
  builtIn: AnalyzedTrack | null;
  onSelect: (id: string) => void;
  onSelectBuiltIn: () => void;
  onRemove: (id: string) => void;
  query: string;
  onQuery: (q: string) => void;
  sort: LibrarySort;
  onSort: (s: LibrarySort) => void;
  onFiles: () => void;
  onFolder: () => void;
  onPickFolder?: () => void;
  canPickFolder?: boolean;
  busy: boolean;
}) {
  const shown = useMemo(() => sortEntries(entries, sort, query), [entries, sort, query]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40" role="presentation">
      {/* scrim 32% */}
      <div
        className="micro-enter absolute inset-0 bg-black/[0.32]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        data-testid="library-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="曲库"
        className="micro-enter absolute inset-x-0 bottom-0 flex max-h-[86dvh] flex-col overflow-hidden border-t border-hairline bg-[var(--c-drawer)] sm:inset-y-0 sm:left-auto sm:right-0 sm:h-full sm:max-h-none sm:w-[360px] sm:rounded-l-2xl sm:border-l sm:border-t-0"
      >
        {/* Drag handle（modal bottom sheet 语义，仅手机） */}
        <div className="mx-auto mt-2 h-1 w-8 rounded-full bg-[var(--c-handle)] sm:hidden" />
        <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--c-ivory)]">
              曲库 <span className="font-mono text-xs tabular-nums text-[var(--c-muted)]">{entries.length} 首</span>
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--c-muted)]">仅保存在本机 · 绝不上传</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭曲库"
            className="micro-press micro-focus inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--c-muted)] hover:text-[var(--c-accent)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 border-b border-hairline px-4 pb-4 sm:px-6">
          {/* M3 filled text field 形态的搜索 */}
          <div className="flex h-11 items-center gap-2 rounded-lg border border-hairline bg-[var(--c-inset)] px-3">
            <Search className="h-4 w-4 text-[var(--c-muted)]" />
            <input
              data-testid="library-search"
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              placeholder="搜索曲名或来源"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-[var(--c-ivory)] outline-none placeholder:text-[var(--c-placeholder)]"
            />
            {query && (
              <button type="button" onClick={() => onQuery('')} aria-label="清除搜索" className="text-[var(--c-muted)]">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Filter chip 形态的排序组 */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="曲库排序">
            {(Object.keys(SORT_LABELS) as LibrarySort[]).map((s) => (
              <button
                key={s}
                type="button"
                data-sort={s}
                aria-pressed={sort === s}
                onClick={() => onSort(s)}
                className={`micro-press micro-focus h-8 rounded-lg border px-3 text-[11px] font-medium transition-colors ${
                  sort === s
                    ? 'border-[var(--c-accent)] bg-[var(--c-selected)] text-[var(--c-accent)]'
                    : 'border-hairline text-[var(--c-muted)] hover:text-[var(--c-ivory)]'
                }`}
              >
                {SORT_LABELS[s]}
              </button>
            ))}
          </div>

          <ImportMenu
            onFiles={onFiles}
            onFolder={onFolder}
            onPickFolder={onPickFolder}
            canPickFolder={canPickFolder}
          />
          {busy && <p className="text-[11px] text-[var(--c-accent)]">正在批量解析，完成后自动加入曲库…</p>}
        </div>

        {/* 曲目列表：56dp 项高、inset 12dp、secondaryContainer 胶囊 */}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4" data-testid="library-list">
          {shown.length === 0 && (
            <div className="px-3 py-10 text-center text-xs text-[var(--c-muted)]">
              {entries.length === 0 ? '曲库为空，用上方按钮一次导入多首或整个文件夹' : '没有匹配的曲目'}
            </div>
          )}
          {shown.map((e) => {
            const selected = e.id === activeId;
            return (
              <div
                key={e.id}
                data-track-row={e.id}
                className={`mb-1 flex h-14 items-center gap-2 rounded-full px-3 transition-colors ${
                  selected ? 'bg-[var(--c-selected)]' : 'hover:bg-[var(--c-raised)]'
                }`}
                style={{marginInline: 0}}
              >
                <button
                  type="button"
                  onClick={() => onSelect(e.id)}
                  aria-current={selected ? 'true' : undefined}
                  className="micro-press micro-focus flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center ${selected ? 'text-[var(--c-accent)]' : 'text-[var(--c-muted)]'}`}>
                    <Queue className="h-6 w-6" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${selected ? 'font-semibold text-[var(--c-accent)]' : 'text-[var(--c-ivory)]'}`}>
                      {e.meta.title}
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[10px] tabular-nums text-[var(--c-muted)]">
                      {e.meta.bpm} BPM · {Math.floor(e.meta.duration / 60)}:{String(Math.floor(e.meta.duration % 60)).padStart(2, '0')} · {noteDensity(e.meta, 'normal').toFixed(2)} 键/秒
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(e.id)}
                  aria-label={`从曲库移除 ${e.meta.title}`}
                  className="micro-press micro-focus inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--c-muted)] hover:text-[var(--c-danger)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}

          {builtIn && (
            <div className="mt-4 border-t border-hairline pt-3">
              <p className="mb-2 px-3 text-[11px] text-[var(--c-muted)]">内置示例</p>
              <button
                type="button"
                onClick={onSelectBuiltIn}
                data-testid="library-builtin"
                className={`micro-press micro-focus flex h-14 w-full items-center gap-3 rounded-full px-3 text-left ${
                  activeId === builtIn.id ? 'bg-[var(--c-selected)]' : 'hover:bg-[var(--c-raised)]'
                }`}
              >
                <Upload className={`h-6 w-6 shrink-0 ${activeId === builtIn.id ? 'text-[var(--c-accent)]' : 'text-[var(--c-muted)]'}`} />
                <span className="min-w-0">
                  <span className="block truncate text-sm text-[var(--c-ivory)]">{builtIn.title}</span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--c-muted)]">
                    {builtIn.bpm} BPM · 预渲染示例
                  </span>
                </span>
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function Metric({label, value, unit}: {label: string; value: string; unit?: string}) {
  return (
    <div className="rounded-xl border border-hairline bg-[var(--c-inset)] px-3 py-2.5">
      <div className="text-[11px] text-[var(--c-muted)]">{label}</div>
      <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-[var(--c-ivory)]">
        {value}
        {unit && <span className="ml-1 text-[10px] font-normal text-[var(--c-muted)]">{unit}</span>}
      </div>
    </div>
  );
}

/** 分析洞察卡：M3 Filled Card（12dp / level0）+ 折叠，消费 r54 新派生指标。 */
export function InsightsCard({
  track,
  difficulty,
  open,
  onToggle,
}: {
  track: AnalyzedTrack;
  difficulty: Difficulty;
  open: boolean;
  onToggle: () => void;
}) {
  const ins = track.insights;
  return (
    <section
      data-testid="insights-card"
      className="mt-5 rounded-xl border border-hairline bg-[var(--c-surface)]"
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="micro-press micro-focus flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-[var(--c-ivory)]">
          <Insights className="h-4 w-4 text-[var(--c-accent)]" />
          曲目分析洞察
          {ins && <span className="font-mono text-[10px] tabular-nums text-[var(--c-muted)]">动态范围 {ins.dynamicRangeDb.toFixed(1)} dB</span>}
        </span>
        <ChevronDown
          className={`h-4 w-4 text-[var(--c-muted)] transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && ins && (
        <div className="micro-enter border-t border-hairline px-4 py-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="BPM 置信度" value={(track.confidence * 100).toFixed(0)} unit="%" />
            <Metric label="起音密度" value={ins.onsetDensity.toFixed(2)} unit="次/秒" />
            <Metric label="动态范围" value={ins.dynamicRangeDb.toFixed(1)} unit="dB" />
            <Metric label="能量起伏" value={ins.loudnessVariation.toFixed(2)} />
            <Metric label="静音占比" value={(ins.silenceRatio * 100).toFixed(1)} unit="%" />
            <Metric label="节拍 / 小节" value={`${ins.beatCount} / ${ins.measureCount}`} />
            <Metric label="起音总数" value={String(track.onsetCount)} />
            <Metric label={`${DIFFICULTY_META[difficulty].label}密度`} value={ins.noteDensity[difficulty].toFixed(2)} unit="键/秒" />
          </div>

          {/* 频段平衡：低 / 中低 / 中高 / 高 */}
          <div className="mt-4">
            <p className="text-[11px] text-[var(--c-muted)]">频段谱通量占比（低 → 高）</p>
            <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-[var(--c-inset)]" data-testid="band-balance">
              {ins.bandBalance.map((v, i) => (
                <div
                  key={i}
                  style={{width: `${Math.max(0, v * 100)}%`}}
                  className={['bg-[var(--c-accent)]', 'bg-[var(--c-teal)]', 'bg-[var(--c-ivory-soft)]', 'bg-[var(--c-neutral-chip)]'][i]}
                />
              ))}
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[10px] tabular-nums text-[var(--c-muted)]">
              {ins.bandBalance.map((v, i) => <span key={i}>{(v * 100).toFixed(0)}%</span>)}
            </div>
          </div>

          {/* 三档谱面对比 */}
          <div className="mt-4 overflow-hidden rounded-xl border border-hairline">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[var(--c-inset)] text-[var(--c-muted)]">
                <tr><th className="px-3 py-2 font-medium">难度</th><th className="px-3 py-2 font-medium">音符</th><th className="px-3 py-2 font-medium">键/秒</th><th className="px-3 py-2 font-medium">长按占比</th></tr>
              </thead>
              <tbody>
                {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
                  <tr key={d} className={`border-t border-hairline ${d === difficulty ? 'text-[var(--c-accent)]' : 'text-[var(--c-ivory-dim)]'}`}>
                    <td className="px-3 py-2">{DIFFICULTY_META[d].label}</td>
                    <td className="px-3 py-2 font-mono tabular-nums">{track.charts[d].length}</td>
                    <td className="px-3 py-2 font-mono tabular-nums">{ins.noteDensity[d].toFixed(2)}</td>
                    <td className="px-3 py-2 font-mono tabular-nums">{(ins.holdRatio[d] * 100).toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-[var(--c-muted)]">
            指标由本机 DSP 中间量（频谱通量 / RMS 包络 / 起音 / 三档谱面）派生，不改动 BPM、节拍与谱面取值。
          </p>
        </div>
      )}
    </section>
  );
}
