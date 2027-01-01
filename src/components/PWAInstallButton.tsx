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
        className={`inline-flex items-center gap-2 rounded-lg border border-hairline bg-[#20242d] px-3.5 py-2 text-xs font-medium text-[#f3f0e8] transition-colors hover:border-[#e8a849] hover:text-[#e8a849] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8a849] ${className}`}
      >
        <Download className="h-3.5 w-3.5 text-[#e8a849]" />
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
          className={`inline-flex items-center gap-2 rounded-lg border border-hairline bg-[#20242d] px-3.5 py-2 text-xs font-medium text-[#f3f0e8] transition-colors hover:border-[#e8a849] hover:text-[#e8a849] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8a849] ${className}`}
        >
          <Share className="h-3.5 w-3.5 text-[#e8a849]" />
          <span>添加到主屏幕</span>
        </button>

        {showIOSGuide && (
          <div className="micro-enter fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="micro-enter w-full max-w-sm rounded-2xl border border-hairline bg-[#181b22] p-6 text-[#f3f0e8]">
              <div className="flex items-start justify-between gap-4">
                <h3 className="text-base font-semibold tracking-tight">添加到 iPhone / iPad 主屏幕</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9e9a90] transition-colors hover:bg-[#252a35] hover:text-[#f3f0e8]"
                  aria-label="关闭"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-[#c9c4b9]">
                <li>1. 点击 Safari 浏览器底部的「分享」按钮。</li>
                <li>2. 向下滑动菜单，选择「添加到主屏幕」。</li>
                <li>3. 确认名称后点击右上角「添加」，即可作为独立应用启动。</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="micro-press micro-focus mt-6 w-full rounded-lg bg-[#e8a849] px-4 py-2.5 text-sm font-semibold text-[#111317] transition-colors hover:bg-[#e8a849]"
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
    <div className="micro-enter fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-[#e8a849] bg-[#181b22] px-3 py-2 text-xs text-[#e8a849] backdrop-blur-sm">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>当前离线，本地音乐解析与已缓存界面仍可正常使用</span>
    </div>
  );
};
