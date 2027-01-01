import React, {useRef, useState} from 'react';
import {Trash2, Upload, X} from '../drop-in-icons';
import {AospExpressiveSwitch} from '../drop-in/components/AospExpressiveSwitch';
import {AospExpressiveSlider} from '../drop-in/components/AospExpressiveSlider';
import {sliderBridge, sliderBridgeFor, switchBridge, switchBridgeFor} from '../theme/expressiveBridge';
import type {GameSettings} from '../types/game';

export interface ImageThemeControls {
  active: boolean;
  seed: string;
  seeds: string[];
  blur: number;
  dim: number;
  onImage: (file: File) => void;
  onSeed: (seed: string) => void;
  onBlur: (v: number) => void;
  onDim: (v: number) => void;
  onReset: () => void;
}

interface SettingsDrawerProps {
  accentHex?: string;
  theme?: ImageThemeControls;
  open: boolean;
  settings: GameSettings;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onOpenCalibration: () => void;
  onClearRecords: () => void;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  accentHex,
  theme,
  open,
  settings,
  onUpdateSettings,
  onOpenCalibration,
  onClearRecords,
  onClose,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const sb = accentHex ? sliderBridgeFor(accentHex) : sliderBridge;
  const sw = accentHex ? switchBridgeFor(accentHex) : switchBridge;

  if (!open) return null;

  return (
    <div
      className="micro-enter fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div className="micro-enter max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-hairline bg-[var(--c-surface)] p-6 text-[var(--c-ivory)]">
        <div className="flex items-center justify-between gap-4">
          <h2 id="settings-title" className="font-display text-lg font-semibold tracking-tight">
            演奏设置
          </h2>
          <button
            type="button"
            onClick={() => {
              setConfirmClear(false);
              onClose();
            }}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--c-muted)] transition-colors hover:bg-[var(--c-selected)] hover:text-[var(--c-ivory)]"
            aria-label="关闭设置"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 space-y-5">
          {/* Scroll Speed */}
          <div>
            <div className="mt-1">
              <AospExpressiveSlider
                {...sb}
                label="音符下落速度"
                value={settings.scrollSpeed}
                min={0.7}
                max={1.6}
                step={0.05}
                unit="x"
                formatValue={(v) => `${v.toFixed(2)}x`}
                onChange={(v) => onUpdateSettings({scrollSpeed: v})}
              />
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[11px] text-[var(--c-muted)]">
              <span>0.70x 较慢</span>
              <span>1.00x 标准</span>
              <span>1.60x 极速</span>
            </div>
          </div>

          {/* Volume */}
          <div>
            <div className="mt-1">
              <AospExpressiveSlider
                {...sb}
                label="音乐音量"
                value={settings.volume}
                min={0}
                max={1}
                step={0.01}
                unit="%"
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onUpdateSettings({volume: v})}
              />
            </div>
          </div>

          {/* Audio/Visual Offset shortcut */}
          <div className="flex items-center justify-between rounded-xl border border-hairline bg-[var(--c-inset)] px-4 py-3">
            <div>
              <div className="text-xs font-medium text-[var(--c-ivory)]">音画偏移校准</div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--c-muted)]">
                当前 {settings.offsetMs > 0 ? `+${settings.offsetMs}` : settings.offsetMs} ms
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCalibration();
              }}
              className="micro-press micro-focus rounded-md border border-hairline bg-[var(--c-raised)] px-3 py-1.5 text-xs font-medium text-[var(--c-ivory)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent)]"
            >
              打开校准
            </button>
          </div>

          {/* Toggle switches */}
          <div className="space-y-3 border-t border-hairline pt-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[var(--c-ivory)]">轻击反馈音效</div>
                <div className="text-[11px] text-[var(--c-muted)]">命中音符时发出柔和木琴轻击声</div>
              </div>
              <div data-expressive-switch="sfx" className="shrink-0">
                <AospExpressiveSwitch
                  {...sw}
                  checked={settings.sfxEnabled}
                  ariaLabel="轻击反馈音效"
                  onChange={(v) => onUpdateSettings({sfxEnabled: v})}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[var(--c-ivory)]">显示节拍网格线</div>
                <div className="text-[11px] text-[var(--c-muted)]">在轨道上叠加动态跟踪的小节与拍线</div>
              </div>
              <div data-expressive-switch="beat" className="shrink-0">
                <AospExpressiveSwitch
                  {...sw}
                  checked={settings.showBeatLines}
                  ariaLabel="显示节拍网格线"
                  onChange={(v) => onUpdateSettings({showBeatLines: v})}
                />
              </div>
            </div>
          </div>


          {/* 第 r55 轮：图片主题色（AOSP 真源取色 → 整套 M3 色角色，PWA / APK 通用） */}
          {theme && (
            <div className="border-t border-hairline pt-4" data-testid="image-theme-section">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--c-ivory)]">图片主题色</div>
                  <div className="mt-0.5 text-[11px] text-[var(--c-muted)]">
                    上传图片，在本机按 AOSP 取色规则生成整套配色
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="micro-press micro-focus inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-hairline bg-[var(--c-raised)] px-3 text-xs font-medium text-[var(--c-ivory)] hover:border-[var(--c-accent)] hover:text-[var(--c-accent)]"
                  data-testid="theme-image-button"
                >
                  <Upload className="h-4 w-4" /> 上传图片
                </button>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  data-testid="theme-image-input"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) theme.onImage(f);
                  }}
                />
              </div>

              {theme.active && (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-2" data-testid="theme-seeds">
                    <span className="text-[11px] text-[var(--c-muted)]">候选主色</span>
                    {theme.seeds.map((seed, i) => (
                      <button
                        key={`${seed}-${i}`}
                        type="button"
                        data-seed={seed}
                        aria-label={`候选主色 ${i + 1} ${seed}`}
                        aria-pressed={theme.seed.toLowerCase() === seed.toLowerCase()}
                        onClick={() => theme.onSeed(seed)}
                        className="micro-press micro-focus inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[10px] font-mono"
                        style={{
                          backgroundColor: seed,
                          borderColor: theme.seed.toLowerCase() === seed.toLowerCase()
                            ? 'var(--c-ivory)' : 'var(--c-hairline)',
                          color: 'var(--c-stage)',
                        }}
                      >
                        {seed.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <AospExpressiveSlider
                    {...sb}
                    label="背景模糊"
                    value={theme.blur}
                    min={0}
                    max={60}
                    step={1}
                    unit="px"
                    formatValue={(v) => `${v.toFixed(0)}px`}
                    onChange={theme.onBlur}
                  />
                  <AospExpressiveSlider
                    {...sb}
                    label="背景压暗"
                    value={theme.dim}
                    min={0}
                    max={0.9}
                    step={0.01}
                    unit="%"
                    formatValue={(v) => `${Math.round(v * 100)}%`}
                    onChange={theme.onDim}
                  />
                  <button
                    type="button"
                    onClick={theme.onReset}
                    className="micro-press micro-focus text-xs text-[var(--c-muted)] hover:text-[var(--c-accent)]"
                    data-testid="theme-reset"
                  >
                    恢复默认琥珀主题
                  </button>
                </div>
              )}
              <p className="mt-2 text-[10px] leading-relaxed text-[var(--c-muted)]">
                QuantizerWsmeans + Score.java 取种 · ColorScheme「fidelity」派色 · 图片仅在本机解析，绝不上传
              </p>
            </div>
          )}

          {/* Clear local records */}
          <div className="border-t border-hairline pt-4">
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="micro-press micro-focus inline-flex items-center gap-2 py-2 text-xs text-[var(--c-muted)] transition-colors hover:text-[var(--c-danger)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>清空当前浏览器本地最佳成绩</span>
              </button>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-danger-35 bg-danger-10 px-3 py-2">
                <span className="text-xs text-[var(--c-danger-soft)]">确定清空全部本地成绩？</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-xs text-[var(--c-ivory-soft)] hover:text-[var(--c-ivory)]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClearRecords();
                      setConfirmClear(false);
                    }}
                    className="rounded bg-[var(--c-danger)] px-2.5 py-1 text-xs font-semibold text-[var(--c-stage)] hover:bg-[var(--c-danger-light)]"
                  >
                    确认清空
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <p className="mt-5 text-[11px] text-[var(--c-muted)]">
          所有设置与最佳成绩仅保存在当前浏览器的本地存储中。
        </p>
      </div>
    </div>
  );
};
