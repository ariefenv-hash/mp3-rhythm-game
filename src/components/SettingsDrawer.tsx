import React, {useState} from 'react';
import {Trash2, X} from '../drop-in-icons';
import {AospExpressiveSwitch} from '../drop-in/components/AospExpressiveSwitch';
import {AospExpressiveSlider} from '../drop-in/components/AospExpressiveSlider';
import {sliderBridge, switchBridge} from '../theme/expressiveBridge';
import type {GameSettings} from '../types/game';

interface SettingsDrawerProps {
  open: boolean;
  settings: GameSettings;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onOpenCalibration: () => void;
  onClearRecords: () => void;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  settings,
  onUpdateSettings,
  onOpenCalibration,
  onClearRecords,
  onClose,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#181b22] p-6 text-[#f3f0e8] shadow-2xl">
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
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9e9a90] transition-colors hover:bg-white/8 hover:text-[#f3f0e8]"
            aria-label="关闭设置"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 space-y-5">
          {/* Scroll Speed */}
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#d6d2c8]">音符下落速度</span>
              <span className="font-mono tabular-nums text-[#f2c472]">
                {settings.scrollSpeed.toFixed(2)}x
              </span>
            </div>
            <div className="mt-3">
              <AospExpressiveSlider
                {...sliderBridge}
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
            <div className="mt-1.5 flex justify-between font-mono text-[11px] text-[#9e9a90]">
              <span>0.70x 较慢</span>
              <span>1.00x 标准</span>
              <span>1.60x 极速</span>
            </div>
          </div>

          {/* Volume */}
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#d6d2c8]">音乐音量</span>
              <span className="font-mono tabular-nums text-[#f2c472]">
                {Math.round(settings.volume * 100)}%
              </span>
            </div>
            <div className="mt-3">
              <AospExpressiveSlider
                {...sliderBridge}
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
          <div className="flex items-center justify-between rounded-xl border border-white/8 bg-[#12151a] px-4 py-3">
            <div>
              <div className="text-xs font-medium text-[#f3f0e8]">音画偏移校准</div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#9e9a90]">
                当前 {settings.offsetMs > 0 ? `+${settings.offsetMs}` : settings.offsetMs} ms
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCalibration();
              }}
              className="rounded-md border border-white/12 bg-[#1e222b] px-3 py-1.5 text-xs font-medium text-[#f3f0e8] transition-colors hover:border-[#e8a849]/50 hover:text-[#f2c472]"
            >
              打开校准
            </button>
          </div>

          {/* Toggle switches */}
          <div className="space-y-3 border-t border-white/8 pt-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[#f3f0e8]">轻击反馈音效</div>
                <div className="text-[11px] text-[#9e9a90]">命中音符时发出柔和木琴轻击声</div>
              </div>
              <div data-expressive-switch="sfx" className="shrink-0">
                <AospExpressiveSwitch
                  {...switchBridge}
                  checked={settings.sfxEnabled}
                  ariaLabel="轻击反馈音效"
                  onChange={(v) => onUpdateSettings({sfxEnabled: v})}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[#f3f0e8]">显示节拍网格线</div>
                <div className="text-[11px] text-[#9e9a90]">在轨道上叠加动态跟踪的小节与拍线</div>
              </div>
              <div data-expressive-switch="beat" className="shrink-0">
                <AospExpressiveSwitch
                  {...switchBridge}
                  checked={settings.showBeatLines}
                  ariaLabel="显示节拍网格线"
                  onChange={(v) => onUpdateSettings({showBeatLines: v})}
                />
              </div>
            </div>
          </div>

          {/* Clear local records */}
          <div className="border-t border-white/8 pt-4">
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-2 text-xs text-[#9e9a90] transition-colors hover:text-[#d96b6b]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>清空当前浏览器本地最佳成绩</span>
              </button>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#d96b6b]/35 bg-[#d96b6b]/10 px-3 py-2">
                <span className="text-xs text-[#f0c7c7]">确定清空全部本地成绩？</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-xs text-[#c9c4b9] hover:text-[#f3f0e8]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClearRecords();
                      setConfirmClear(false);
                    }}
                    className="rounded bg-[#d96b6b] px-2.5 py-1 text-xs font-semibold text-[#111317] hover:bg-[#e58585]"
                  >
                    确认清空
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <p className="mt-5 text-[11px] text-[#9e9a90]">
          所有设置与最佳成绩仅保存在当前浏览器的本地存储中。
        </p>
      </div>
    </div>
  );
};
