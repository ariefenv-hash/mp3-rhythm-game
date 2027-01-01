import React, {useState} from 'react';
import {Download, Share, WifiOff, X} from '../drop-in-icons';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{className?: string}> = ({className = ''}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center gap-2 rounded-lg border border-hairline bg-[var(--c-raised)] px-3.5 py-2 text-xs font-medium text-[var(--c-ivory)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--c-accent)] ${className}`}
      >
        <Download className="h-3.5 w-3.5 text-[var(--c-accent)]" />
        <span>安装到主屏幕</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-2 rounded-lg border border-hairline bg-[var(--c-raised)] px-3.5 py-2 text-xs font-medium text-[var(--c-ivory)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--c-accent)] ${className}`}
        >
          <Share className="h-3.5 w-3.5 text-[var(--c-accent)]" />
          <span>添加到主屏幕</span>
        </button>

        {showIOSGuide && (
          <div className="micro-enter fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="micro-enter w-full max-w-sm rounded-2xl border border-hairline bg-[var(--c-surface)] p-6 text-[var(--c-ivory)]">
              <div className="flex items-start justify-between gap-4">
                <h3 className="text-base font-semibold tracking-tight">添加到 iPhone / iPad 主屏幕</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--c-muted)] transition-colors hover:bg-[var(--c-selected)] hover:text-[var(--c-ivory)]"
                  aria-label="关闭"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-[var(--c-ivory-soft)]">
                <li>1. 点击 Safari 浏览器底部的「分享」按钮。</li>
                <li>2. 向下滑动菜单，选择「添加到主屏幕」。</li>
                <li>3. 确认名称后点击右上角「添加」，即可作为独立应用启动。</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="micro-press micro-focus mt-6 w-full rounded-lg bg-[var(--c-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--c-stage)] transition-colors hover:bg-[var(--c-accent)]"
              >
                知道了
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="micro-enter fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-[var(--c-accent)] bg-[var(--c-surface)] px-3 py-2 text-xs text-[var(--c-accent)] backdrop-blur-sm">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>当前离线，本地音乐解析与已缓存界面仍可正常使用</span>
    </div>
  );
};
