import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'sidebar';
  onInstalled?: () => void;
}

export function PWAInstallButton({
  variant = 'compact',
  onInstalled,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Automatically hide once running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) {
        onInstalled?.();
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  };

  const buttonLabel = isInstallable ? '安裝到手機' : '安裝手機 App';

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full h-8 px-2.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#EFF4FF] hover:border-[#BFDBFE] hover:text-[#2563EB] text-xs font-medium text-[#334155] transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          {isInstallable ? (
            <Download className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{buttonLabel}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="h-8 px-3 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#EFF4FF] hover:border-[#BFDBFE] hover:text-[#2563EB] text-xs font-medium text-[#334155] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isInstallable ? (
            <Download className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{buttonLabel}</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#0F172A]/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="bg-white border border-[#E5E7EB] sm:rounded-2xl rounded-t-2xl w-full max-w-md shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[#E5E7EB] bg-[#F8F9FB] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/pwa-192x192.png"
                  alt="Legacy MailBox 圖示"
                  className="w-9 h-9 rounded-xl border border-[#E5E7EB] shrink-0"
                />
                <div className="min-w-0">
                  <h3
                    id="pwa-install-guide-title"
                    className="font-display text-sm font-bold text-[#0F172A]"
                  >
                    將 Legacy MailBox 安裝到手機主畫面
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    免透過應用程式商店，安裝後可全螢幕獨立開啟
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="關閉安裝說明"
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Steps */}
            <div className="p-5 space-y-4 text-xs text-[#334155] leading-relaxed">
              {isInIframe && (
                <div className="p-3 rounded-xl bg-[#EFF4FF] border border-[#BFDBFE] text-[#1E3A8A]">
                  請先將本應用發布或複製下方網址，使用手機的 <strong>Safari</strong> 或{' '}
                  <strong>Chrome</strong> 直接開啟後即可安裝。
                </div>
              )}

              {/* iOS Safari Instructions */}
              <div
                className={`p-3.5 rounded-xl border ${
                  isIOS
                    ? 'border-[#BFDBFE] bg-[#EFF4FF]/60'
                    : 'border-[#E5E7EB] bg-[#F8F9FB]/70'
                }`}
              >
                <div className="font-semibold text-[#0F172A] mb-2 flex items-center justify-between">
                  <span>iPhone / iPad（Safari 瀏覽器）</span>
                  {isIOS && <span className="text-[11px] text-[#2563EB]">目前裝置</span>}
                </div>
                <ol className="space-y-1.5 list-decimal list-inside text-[#475569]">
                  <li>
                    點擊 Safari 底部工具列的{' '}
                    <span className="inline-flex items-center gap-0.5 font-medium text-[#0F172A]">
                      <Share className="w-3.5 h-3.5 inline text-[#2563EB]" /> 分享
                    </span>{' '}
                    按鈕
                  </li>
                  <li>
                    往下滑動並點選{' '}
                    <span className="inline-flex items-center gap-0.5 font-medium text-[#0F172A]">
                      <PlusSquare className="w-3.5 h-3.5 inline text-[#2563EB]" /> 加入主畫面
                    </span>
                  </li>
                  <li>點擊右上角「新增」，桌面即會出現 Legacy MailBox 圖示</li>
                </ol>
              </div>

              {/* Android Chrome Instructions */}
              <div
                className={`p-3.5 rounded-xl border ${
                  isAndroid
                    ? 'border-[#BFDBFE] bg-[#EFF4FF]/60'
                    : 'border-[#E5E7EB] bg-[#F8F9FB]/70'
                }`}
              >
                <div className="font-semibold text-[#0F172A] mb-2 flex items-center justify-between">
                  <span>Android（Chrome 瀏覽器）</span>
                  {isAndroid && <span className="text-[11px] text-[#2563EB]">目前裝置</span>}
                </div>
                <ol className="space-y-1.5 list-decimal list-inside text-[#475569]">
                  <li>
                    點擊 Chrome 右上角{' '}
                    <span className="inline-flex items-center gap-0.5 font-medium text-[#0F172A]">
                      <MoreVertical className="w-3.5 h-3.5 inline text-[#2563EB]" /> 選單
                    </span>
                  </li>
                  <li>
                    點選 <strong className="text-[#0F172A]">安裝應用程式</strong> 或{' '}
                    <strong className="text-[#0F172A]">加到主畫面</strong>
                  </li>
                  <li>確認安裝後，即可像一般 App 一樣從手機桌面開啟</li>
                </ol>
              </div>

              {/* Copy URL helper */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="flex-1 h-9 px-3.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-xs font-medium text-[#334155] transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {copiedUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span className="text-[#16A34A]">已複製網址</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#64748B]" />
                      <span>複製網址給手機開啟</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="h-9 px-4 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  知道了
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
