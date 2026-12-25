import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useI18n } from '../lib/i18n';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const { t } = useI18n();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2 text-xs font-medium text-[#92400E] shadow-md"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
      <span>{t.offlineBanner}</span>
    </div>
  );
}
