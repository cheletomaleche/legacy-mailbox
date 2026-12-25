import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BatteryCharging,
  Bell,
  CheckCircle2,
  Globe,
  Inbox,
  Loader2,
  Monitor,
  Moon,
  PenSquare,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Star,
  Sun,
  Type,
  X,
} from 'lucide-react';
import type { MailServerConfig } from '../types/mail';
import {
  checkNativePushNow,
  getNativePushConfig,
  openNativeBatterySettings,
  pinNativeHomeShortcut,
  saveServerPrefs,
  setNativePushConfig,
  updateMailSettings,
} from '../lib/api';
import {
  isNativeMailApp,
  type HomeShortcutAction,
  type NativePushConfig,
} from '../lib/nativeMail';
import { formatFullDateTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import type { AppLocale, AppPreferences, FontSizeLevel, ThemeMode } from '../lib/preferences';
import { ServerFields } from './ServerFields';

export type SettingsTab = 'appearance' | 'push' | 'server';

interface SettingsModalProps {
  token: string;
  config: MailServerConfig;
  initialTab?: SettingsTab;
  prefs: AppPreferences;
  onChangePrefs: (patch: Partial<AppPreferences>) => void;
  onClose: () => void;
  onUpdated: (nextConfig: MailServerConfig, messageCount: number) => void;
  onToast: (text: string, tone?: 'success' | 'error') => void;
}

const HOURS_24 = Array.from({ length: 24 }, (_, i) => i);

export function SettingsModal({
  token,
  config,
  initialTab = 'appearance',
  prefs,
  onChangePrefs,
  onClose,
  onUpdated,
  onToast,
}: SettingsModalProps) {
  const { t, locale } = useI18n();
  const nativeApp = isNativeMailApp();
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);

  // Server settings state
  const [draft, setDraft] = useState<MailServerConfig>(config);
  const [newPassword, setNewPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Optional push settings state
  const [pushCfg, setPushCfg] = useState<NativePushConfig>({
    enabled: false,
    intervalMinutes: 15,
    quietHoursEnabled: false,
    quietStartHour: 22,
    quietEndHour: 8,
    locale,
    lastCheckAt: 0,
    lastError: '',
    hasPermission: true,
    hasSavedCredentials: true,
  });
  const [isLoadingPush, setIsLoadingPush] = useState(nativeApp);
  const [isUpdatingPush, setIsUpdatingPush] = useState(false);
  const [isCheckingNow, setIsCheckingNow] = useState(false);
  const [pushNotice, setPushNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!nativeApp) return;
    let cancelled = false;
    setIsLoadingPush(true);
    void getNativePushConfig()
      .then((res) => {
        if (!cancelled && res) setPushCfg(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingPush(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nativeApp]);

  const applyPushUpdate = async (next: {
    enabled: boolean;
    intervalMinutes: number;
    quietHoursEnabled: boolean;
    quietStartHour: number;
    quietEndHour: number;
  }) => {
    if (!nativeApp) return;
    setIsUpdatingPush(true);
    setPushNotice(null);
    try {
      const updated = await setNativePushConfig({
        token,
        ...next,
        locale,
      });
      if (!updated) return;
      setPushCfg(updated);
      if (updated.permissionDenied) {
        setPushNotice({ tone: 'error', text: t.pushPermissionDenied });
        return;
      }
      if (next.enabled !== pushCfg.enabled) {
        onToast(next.enabled ? t.pushEnabledToast : t.pushDisabledToast);
      }
    } catch (err) {
      setPushNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : t.saveSettingsFailed,
      });
    } finally {
      setIsUpdatingPush(false);
    }
  };

  const handleCheckPushNow = async () => {
    if (!nativeApp) return;
    setIsCheckingNow(true);
    setPushNotice(null);
    try {
      const res = await checkNativePushNow(token, locale);
      const refreshed = await getNativePushConfig().catch(() => null);
      if (refreshed) setPushCfg(refreshed);
      if (res?.baselineInitialized) {
        setPushNotice({ tone: 'success', text: t.pushBaselineReady });
      } else if ((res?.newCount ?? 0) > 0) {
        setPushNotice({ tone: 'success', text: t.pushFoundNewMail(res?.newCount ?? 0) });
      } else {
        setPushNotice({ tone: 'success', text: t.pushNoNewMail });
      }
    } catch (err) {
      setPushNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : t.errTestFailed,
      });
    } finally {
      setIsCheckingNow(false);
    }
  };

  const handleSaveServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSaving(true);
    try {
      const { config: updated, messageCount } = await updateMailSettings(
        token,
        draft,
        newPassword || undefined
      );
      saveServerPrefs(updated);
      setSuccessMessage(t.serverVerifiedMsg(messageCount));
      onUpdated(updated, messageCount);
      setTimeout(() => onClose(), 700);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : t.saveSettingsFailed);
    } finally {
      setIsSaving(false);
    }
  };

  const localeOptions: Array<{ id: AppLocale; label: string }> = [
    { id: 'zh-TW', label: '繁體中文' },
    { id: 'en', label: 'English' },
    { id: 'es', label: 'Español' },
  ];

  const themeOptions: Array<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
    { id: 'system', label: t.themeSystem, icon: Monitor },
    { id: 'light', label: t.themeLight, icon: Sun },
    { id: 'dark', label: t.themeDark, icon: Moon },
  ];

  const fontOptions: Array<{ id: FontSizeLevel; label: string; samplePx: string }> = [
    { id: 'sm', label: t.fontSm, samplePx: '14px' },
    { id: 'md', label: t.fontMd, samplePx: '16px' },
    { id: 'lg', label: t.fontLg, samplePx: '18px' },
    { id: 'xl', label: t.fontXl, samplePx: '20px' },
  ];

  const formatHour = (h: number) => `${String(h).padStart(2, '0')}:00`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="bg-white border border-[#E5E7EB] rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2 id="settings-modal-title" className="font-display text-base font-bold text-[#0F172A]">
              {t.settingsModalTitle}
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5 truncate">
              {config.username} · {config.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeSettings}
            className="p-2 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Strip */}
        <div className="px-5 pt-3 pb-2 border-b border-[#E5E7EB] bg-[#F8F9FB]/60 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F1F5F9] rounded-xl">
            {(
              [
                { id: 'appearance', label: t.tabAppearance, icon: SlidersHorizontal },
                { id: 'push', label: t.tabPush, icon: Bell },
                { id: 'server', label: t.tabServer, icon: Server },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-2 px-2 text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white text-[#0F172A] font-semibold shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {activeTab === 'appearance' && (
            <div className="space-y-6">
              {/* Language */}
              <section className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#2563EB] shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">{t.languageTitle}</div>
                    <div className="text-xs text-[#64748B]">{t.languageDesc}</div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F1F5F9] rounded-xl">
                  {localeOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangePrefs({ locale: opt.id })}
                      className={`py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        prefs.locale === opt.id
                          ? 'bg-white text-[#0F172A] font-semibold shadow-xs'
                          : 'text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </section>

              {/* System Theme */}
              <section className="space-y-2.5 pt-4 border-t border-[#E5E7EB]">
                <div className="flex items-center gap-2">
                  <Moon className="w-4 h-4 text-[#2563EB] shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">{t.themeTitle}</div>
                    <div className="text-xs text-[#64748B]">{t.themeDesc}</div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F1F5F9] rounded-xl">
                  {themeOptions.map((opt) => {
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangePrefs({ theme: opt.id })}
                        className={`py-2 text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                          prefs.theme === opt.id
                            ? 'bg-white text-[#0F172A] font-semibold shadow-xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Font Size + Cambria Preview */}
              <section className="space-y-3 pt-4 border-t border-[#E5E7EB]">
                <div className="flex items-center gap-2">
                  <Type className="w-4 h-4 text-[#2563EB] shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">{t.fontSizeTitle}</div>
                    <div className="text-xs text-[#64748B]">{t.fontSizeDesc}</div>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1.5 p-1 bg-[#F1F5F9] rounded-xl">
                  {fontOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangePrefs({ fontSize: opt.id })}
                      className={`py-2 text-xs font-medium rounded-lg transition-colors flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                        prefs.fontSize === opt.id
                          ? 'bg-white text-[#0F172A] font-semibold shadow-xs'
                          : 'text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      <span style={{ fontSize: opt.samplePx }} className="leading-none">
                        Aa
                      </span>
                      <span className="text-[11px]">{opt.label}</span>
                    </button>
                  ))}
                </div>

                {/* Live Font Preview */}
                <div className="p-3.5 rounded-xl bg-[#F8F9FB] border border-[#E5E7EB] space-y-1.5">
                  <div className="text-[11px] font-medium text-[#64748B]">{t.fontPreviewTitle}</div>
                  <div
                    style={{ fontSize: 'var(--fs-folder)' }}
                    className="font-semibold text-[#0F172A] leading-snug break-words"
                  >
                    {t.fontPreviewSample}
                  </div>
                  <div className="text-[11px] text-[#64748B] leading-relaxed">
                    {t.fontCambriaNote}
                  </div>
                </div>
              </section>

              {/* Gmail-style Home Screen Shortcuts (Android APK) */}
              {nativeApp && (
                <section className="space-y-3 pt-4 border-t border-[#E5E7EB]">
                  <div className="flex items-start gap-2">
                    <Smartphone className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold text-[#0F172A]">{t.shortcutsTitle}</div>
                      <div className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                        {t.shortcutsDesc}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { action: 'compose' as HomeShortcutAction, label: t.shortcutCompose, icon: PenSquare },
                        { action: 'inbox' as HomeShortcutAction, label: t.shortcutInbox, icon: Inbox },
                        { action: 'starred' as HomeShortcutAction, label: t.shortcutStarred, icon: Star },
                        { action: 'search' as HomeShortcutAction, label: t.shortcutSearch, icon: Search },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.action}
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await pinNativeHomeShortcut(item.action, item.label);
                              if (res.ok) {
                                onToast(t.shortcutPinSuccess(item.label));
                              } else {
                                onToast(t.shortcutPinUnsupported, 'error');
                              }
                            } catch (err) {
                              onToast(
                                err instanceof Error ? err.message : t.shortcutPinUnsupported,
                                'error'
                              );
                            }
                          }}
                          className="h-10 px-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] hover:bg-[#EFF4FF] hover:border-[#BFDBFE] hover:text-[#2563EB] text-xs font-medium text-[#334155] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0 text-[#2563EB] dark:text-[#60A5FA]" />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}

          {activeTab === 'push' && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#0F172A]">{t.pushTitle}</h3>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#EFF4FF] text-[#1D4ED8] border border-[#BFDBFE]">
                      {t.pushOptionalBadge}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748B] mt-1 leading-relaxed">{t.pushDesc}</p>
                </div>
              </div>

              {!nativeApp ? (
                <div className="p-4 rounded-xl bg-[#F8F9FB] border border-[#E5E7EB] text-xs text-[#475569] leading-relaxed">
                  {t.pushWebOnlyNotice}
                </div>
              ) : isLoadingPush ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
                </div>
              ) : (
                <>
                  {/* Master Opt-In Toggle */}
                  <label className="p-4 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB]/60 flex items-start justify-between gap-3 cursor-pointer select-none">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0F172A]">{t.pushEnableLabel}</div>
                      <div className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                        {t.pushEnableHint}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      disabled={isUpdatingPush}
                      checked={pushCfg.enabled}
                      onChange={(e) =>
                        void applyPushUpdate({
                          enabled: e.target.checked,
                          intervalMinutes: pushCfg.intervalMinutes,
                          quietHoursEnabled: pushCfg.quietHoursEnabled,
                          quietStartHour: pushCfg.quietStartHour,
                          quietEndHour: pushCfg.quietEndHour,
                        })
                      }
                      className="mt-1 w-5 h-5 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB] shrink-0"
                    />
                  </label>

                  {/* Schedule & Quiet Hours when enabled */}
                  {pushCfg.enabled && (
                    <div className="space-y-4 pt-1">
                      <div>
                        <label className="block text-xs font-medium text-[#475569] mb-1.5">
                          {t.pushIntervalLabel}
                        </label>
                        <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F1F5F9] rounded-xl">
                          {[
                            { val: 15, label: t.pushEveryMinutes(15) },
                            { val: 30, label: t.pushEveryMinutes(30) },
                            { val: 60, label: t.pushEveryHour },
                          ].map((opt) => (
                            <button
                              key={opt.val}
                              type="button"
                              disabled={isUpdatingPush}
                              onClick={() =>
                                void applyPushUpdate({
                                  enabled: pushCfg.enabled,
                                  intervalMinutes: opt.val,
                                  quietHoursEnabled: pushCfg.quietHoursEnabled,
                                  quietStartHour: pushCfg.quietStartHour,
                                  quietEndHour: pushCfg.quietEndHour,
                                })
                              }
                              className={`py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                                pushCfg.intervalMinutes === opt.val
                                  ? 'bg-white text-[#0F172A] font-semibold shadow-xs'
                                  : 'text-[#475569] hover:text-[#0F172A]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Quiet Hours */}
                      <div className="p-3.5 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB]/60 space-y-3">
                        <label className="flex items-start justify-between gap-3 cursor-pointer select-none">
                          <div>
                            <div className="text-xs font-semibold text-[#0F172A]">
                              {t.pushQuietHoursLabel}
                            </div>
                            <div className="text-[11px] text-[#64748B] mt-0.5">
                              {t.pushQuietHoursHint}
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            disabled={isUpdatingPush}
                            checked={pushCfg.quietHoursEnabled}
                            onChange={(e) =>
                              void applyPushUpdate({
                                enabled: pushCfg.enabled,
                                intervalMinutes: pushCfg.intervalMinutes,
                                quietHoursEnabled: e.target.checked,
                                quietStartHour: pushCfg.quietStartHour,
                                quietEndHour: pushCfg.quietEndHour,
                              })
                            }
                            className="mt-0.5 w-4 h-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB] shrink-0"
                          />
                        </label>

                        {pushCfg.quietHoursEnabled && (
                          <div className="grid grid-cols-2 gap-3 pt-1">
                            <div>
                              <label className="block text-[11px] text-[#64748B] mb-1">
                                {t.pushQuietStart}
                              </label>
                              <select
                                disabled={isUpdatingPush}
                                value={pushCfg.quietStartHour}
                                onChange={(e) =>
                                  void applyPushUpdate({
                                    enabled: pushCfg.enabled,
                                    intervalMinutes: pushCfg.intervalMinutes,
                                    quietHoursEnabled: true,
                                    quietStartHour: Number(e.target.value),
                                    quietEndHour: pushCfg.quietEndHour,
                                  })
                                }
                                className="w-full h-9 px-2.5 rounded-lg border border-[#E5E7EB] bg-white text-xs font-mono tabular-nums text-[#0F172A]"
                              >
                                {HOURS_24.map((h) => (
                                  <option key={h} value={h}>
                                    {formatHour(h)}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#64748B] mb-1">
                                {t.pushQuietEnd}
                              </label>
                              <select
                                disabled={isUpdatingPush}
                                value={pushCfg.quietEndHour}
                                onChange={(e) =>
                                  void applyPushUpdate({
                                    enabled: pushCfg.enabled,
                                    intervalMinutes: pushCfg.intervalMinutes,
                                    quietHoursEnabled: true,
                                    quietStartHour: pushCfg.quietStartHour,
                                    quietEndHour: Number(e.target.value),
                                  })
                                }
                                className="w-full h-9 px-2.5 rounded-lg border border-[#E5E7EB] bg-white text-xs font-mono tabular-nums text-[#0F172A]"
                              >
                                {HOURS_24.map((h) => (
                                  <option key={h} value={h}>
                                    {formatHour(h)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Last check status + Test Check + Battery settings */}
                      <div className="p-3.5 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB]/60 space-y-3">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-[#64748B]">{t.pushLastCheck}</span>
                          <span className="font-mono tabular-nums text-[#0F172A]">
                            {pushCfg.lastCheckAt > 0
                              ? formatFullDateTime(new Date(pushCfg.lastCheckAt).toISOString())
                              : t.pushNeverChecked}
                          </span>
                        </div>

                        {pushCfg.lastError && (
                          <div className="text-[11px] text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-2.5 py-1.5">
                            {pushCfg.lastError}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isCheckingNow || isUpdatingPush}
                            onClick={() => void handleCheckPushNow()}
                            className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            {isCheckingNow ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                            <span>{isCheckingNow ? t.pushCheckingNow : t.pushCheckNow}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void openNativeBatterySettings()}
                            className="h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F1F5F9] text-xs font-medium text-[#334155] flex items-center gap-1.5 cursor-pointer"
                          >
                            <BatteryCharging className="w-3.5 h-3.5 text-[#64748B]" />
                            <span>{t.pushBatterySettings}</span>
                          </button>
                        </div>

                        <p className="text-[11px] text-[#64748B] leading-relaxed">
                          {t.pushBatteryHint}
                        </p>
                      </div>
                    </div>
                  )}

                  {pushNotice && (
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                        pushNotice.tone === 'error'
                          ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                          : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                      }`}
                    >
                      {pushNotice.tone === 'error' ? (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]" />
                      )}
                      <span>{pushNotice.text}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'server' && (
            <form onSubmit={handleSaveServer} className="space-y-5">
              <ServerFields config={draft} onChange={setDraft} disabled={isSaving} />

              <div className="pt-3 border-t border-[#E5E7EB]">
                <label className="block text-xs text-[#475569] mb-1">{t.updatePasswordLabel}</label>
                <input
                  type="password"
                  disabled={isSaving}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={t.keepSessionPasswordPlaceholder}
                  className="w-full h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-[#F8F9FB] border border-[#E5E7EB] flex items-start gap-2.5 text-xs text-[#475569] leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <div>{t.pop3ReadOnlyGuarantee}</div>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {successMessage && (
                <div className="p-3 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]" />
                  <span>{successMessage}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={onClose}
                  className="h-9 px-4 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-xs font-medium text-[#334155] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isSaving ? t.verifyingAndSaving : t.verifyAndSave}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
