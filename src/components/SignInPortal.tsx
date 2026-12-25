import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Globe,
  Info,
  Loader2,
  Mail,
  Moon,
  Server,
  Sun,
} from 'lucide-react';
import type { ConnectionTestResult, MailLoginPayload, MailServerConfig } from '../types/mail';
import { loginMailServer, saveServerPrefs, testMailConnection } from '../lib/api';
import { isNativeMailApp } from '../lib/nativeMail';
import { useI18n } from '../lib/i18n';
import type { AppLocale, AppPreferences } from '../lib/preferences';
import { PWAInstallButton } from './PWAInstallButton';
import { ServerFields } from './ServerFields';

interface SignInPortalProps {
  initialConfig: MailServerConfig;
  prefs: AppPreferences;
  isDark: boolean;
  onChangePrefs: (patch: Partial<AppPreferences>) => void;
  onAuthenticated: (token: string, config: MailServerConfig, messageCount: number) => void;
}

type ProviderKey = 'legacy' | 'standard' | 'gmail';

function detectProvider(config: MailServerConfig): ProviderKey {
  const host = config.pop3Host.trim().toLowerCase();
  if (host === 'pop.gmail.com' || host === 'imap.gmail.com') return 'gmail';
  if (config.allowLegacyTls) return 'legacy';
  return 'standard';
}

function deriveSenderEmail(username: string, explicitEmail: string, host: string): string {
  const cleanEmail = explicitEmail.trim();
  if (cleanEmail) return cleanEmail;
  const cleanUser = username.trim();
  if (!cleanUser) return '';
  if (cleanUser.includes('@')) return cleanUser;
  const bareUser = cleanUser.includes('\\') ? cleanUser.split('\\', 2)[1] : cleanUser;
  const cleanHost = host.trim().replace(/^(pop|mail|imap)\./i, '') || 'example.com';
  return `${bareUser}@${cleanHost}`;
}

export function SignInPortal({
  initialConfig,
  prefs,
  isDark,
  onChangePrefs,
  onAuthenticated,
}: SignInPortalProps) {
  const { t } = useI18n();
  const nativeApp = isNativeMailApp();
  const [config, setConfig] = useState<MailServerConfig>(initialConfig);
  const [provider, setProvider] = useState<ProviderKey>(() => detectProvider(initialConfig));
  const [password, setPassword] = useState('');
  const [rememberLogin, setRememberLogin] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(() => detectProvider(initialConfig) !== 'gmail');

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  const derivedEmail = deriveSenderEmail(config.username, config.email, config.pop3Host);

  const selectProvider = (next: ProviderKey) => {
    setProvider(next);
    setErrorMessage(null);
    setTestResult(null);

    if (next === 'legacy') {
      setConfig((prev) => ({
        ...prev,
        incomingProtocol: 'POP3',
        pop3Host: prev.pop3Host === 'imap.gmail.com' || prev.pop3Host === 'pop.gmail.com' ? '' : prev.pop3Host,
        pop3Port: 110,
        pop3Security: 'STARTTLS',
        pop3UseSpa: false,
        smtpHost: prev.smtpHost === 'smtp.gmail.com' ? '' : prev.smtpHost,
        smtpPort: 587,
        smtpSecurity: 'STARTTLS',
        smtpAuth: true,
        smtpUseSpa: false,
        trustSelfSigned: true,
        allowLegacyTls: true,
        imapReadOnly: false,
      }));
      setShowAdvanced(true);
    } else if (next === 'gmail') {
      setConfig((prev) => ({
        ...prev,
        email: '',
        incomingProtocol: nativeApp ? 'IMAP' : 'POP3',
        pop3Host: nativeApp ? 'imap.gmail.com' : 'pop.gmail.com',
        pop3Port: nativeApp ? 993 : 995,
        pop3Security: 'SSL',
        pop3UseSpa: false,
        smtpHost: 'smtp.gmail.com',
        smtpPort: 465,
        smtpSecurity: 'SSL',
        smtpAuth: true,
        smtpUseSpa: false,
        trustSelfSigned: false,
        allowLegacyTls: false,
        imapReadOnly: false,
      }));
      setShowAdvanced(false);
    } else {
      setConfig((prev) => ({
        ...prev,
        incomingProtocol: nativeApp ? 'IMAP' : 'POP3',
        pop3Host: prev.pop3Host === 'imap.gmail.com' || prev.pop3Host === 'pop.gmail.com' ? '' : prev.pop3Host,
        pop3Port: nativeApp ? 993 : 995,
        pop3Security: 'SSL',
        pop3UseSpa: false,
        smtpHost: prev.smtpHost === 'smtp.gmail.com' ? '' : prev.smtpHost,
        smtpPort: 465,
        smtpSecurity: 'SSL',
        smtpAuth: true,
        smtpUseSpa: false,
        trustSelfSigned: false,
        allowLegacyTls: false,
        imapReadOnly: false,
      }));
      setShowAdvanced(true);
    }
  };

  const buildPayload = (): MailLoginPayload => ({
    ...config,
    username: config.username.trim(),
    email: derivedEmail,
    password,
  });

  const handleTest = async () => {
    setErrorMessage(null);
    setTestResult(null);

    const payload = buildPayload();
    if (!payload.username) {
      setErrorMessage(provider === 'gmail' ? t.errEnterGmail : t.errEnterAccount);
      return;
    }
    if (!payload.password) {
      setErrorMessage(provider === 'gmail' ? t.errEnterGmailPass : t.errEnterPassTest);
      return;
    }

    setIsTesting(true);
    try {
      const result = await testMailConnection(payload);
      setTestResult(result);
      if (!result.pop3.ok || !result.smtp.ok) {
        setShowAdvanced(true);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : t.errTestFailed);
      setShowAdvanced(true);
    } finally {
      setIsTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const payload = buildPayload();
    if (!payload.username) {
      setErrorMessage(provider === 'gmail' ? t.errEnterGmail : t.errEnterAccount);
      return;
    }
    if (!payload.password) {
      setErrorMessage(provider === 'gmail' ? t.errEnterGmailPass : t.errEnterPass);
      return;
    }

    setIsLoggingIn(true);
    try {
      const { token, config: verifiedConfig, messageCount } = await loginMailServer(
        payload,
        nativeApp ? rememberLogin : false
      );
      saveServerPrefs(verifiedConfig);
      onAuthenticated(token, verifiedConfig, messageCount);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : t.errLoginFailed);
      setShowAdvanced(true);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const cycleLocale = () => {
    const order: AppLocale[] = ['zh-TW', 'en', 'es'];
    const idx = order.indexOf(prefs.locale);
    onChangePrefs({ locale: order[(idx + 1) % order.length] });
  };

  const localeShortLabel = prefs.locale === 'zh-TW' ? '繁中' : prefs.locale === 'en' ? 'EN' : 'ES';
  const busy = isLoggingIn || isTesting;

  return (
    <div className="min-h-screen bg-[#F8F9FB] flex flex-col justify-between px-4 py-6 sm:px-6">
      {/* Top brand bar + quick Language & Theme switches */}
      <header className="w-full max-w-5xl mx-auto flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#0F172A] dark:bg-[#2563EB] text-white flex items-center justify-center">
            <Mail className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-[#0F172A] whitespace-nowrap">
            {t.appName}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={cycleLocale}
            title={t.languageTitle}
            className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F1F5F9] text-xs font-medium text-[#334155] flex items-center gap-1.5 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-[#64748B]" />
            <span>{localeShortLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => onChangePrefs({ theme: isDark ? 'light' : 'dark' })}
            title={isDark ? t.themeLight : t.themeDark}
            aria-label={isDark ? t.themeLight : t.themeDark}
            className="h-8 w-8 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F1F5F9] flex items-center justify-center text-[#334155] cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-[#F59E0B]" /> : <Moon className="w-4 h-4" />}
          </button>
          <PWAInstallButton variant="compact" />
        </div>
      </header>

      {/* Main Sign-in Surface */}
      <main className="w-full max-w-[460px] mx-auto my-6">
        <div className="bg-white border border-[#E5E7EB] rounded-2xl p-7 sm:p-8 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="mb-6">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] text-balance">
              {t.signInTitle}
            </h1>
            <p className="mt-1.5 text-sm text-[#64748B]">{t.signInSubtitle}</p>
          </div>

          {/* Provider Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F1F5F9] rounded-xl mb-5">
            {(
              [
                { id: 'legacy', label: t.providerLegacy },
                { id: 'standard', label: t.providerCustom },
                { id: 'gmail', label: t.providerGmail },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={busy}
                onClick={() => selectProvider(item.id)}
                className={`py-2 px-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  provider === item.id
                    ? 'bg-white text-[#0F172A] shadow-xs font-semibold'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Gmail App Password Helper */}
          {provider === 'gmail' && (
            <div className="mb-4 p-3 rounded-xl bg-[#EFF4FF] border border-[#BFDBFE] text-xs text-[#1E3A8A] leading-relaxed flex items-start gap-2">
              <Info className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
              <div>
                {t.gmailHelperPrefix}
                <strong>{t.gmailPopAccess}</strong>
                {t.gmailHelperMid}
                <strong>{t.gmailAppPasswordBold}</strong>
                {t.gmailHelperSuffix}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Username */}
            <div>
              <label htmlFor="mail-username" className="block text-xs font-medium text-[#334155] mb-1.5">
                {t.emailAccountLabel}
              </label>
              <input
                id="mail-username"
                type="text"
                autoComplete="username"
                disabled={busy}
                value={config.username}
                onChange={(e) => setConfig({ ...config, username: e.target.value, email: '' })}
                placeholder={
                  provider === 'gmail'
                    ? t.accountPlaceholderGmail
                    : t.accountPlaceholderCustom
                }
                className="w-full h-11 px-3.5 rounded-xl border border-[#E5E7EB] bg-white text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-colors"
              />
              {derivedEmail && config.pop3Host && provider !== 'gmail' && (
                <p className="mt-1.5 text-xs text-[#64748B] truncate">
                  {t.emailAddressPreview}
                  {derivedEmail}
                </p>
              )}
            </div>

            {/* Password */}
            <div>
              <label htmlFor="mail-password" className="block text-xs font-medium text-[#334155] mb-1.5">
                {provider === 'gmail' ? t.gmailPasswordLabel : t.passwordLabel}
              </label>
              <div className="relative">
                <input
                  id="mail-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  disabled={busy}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={provider === 'gmail' ? t.gmailPasswordPlaceholder : t.passwordPlaceholder}
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-[#E5E7EB] bg-white text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? t.hidePassword : t.showPassword}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#64748B] hover:text-[#0F172A] rounded-md cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {nativeApp ? (
                <label className="mt-2.5 flex items-start gap-2 text-xs text-[#475569] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={rememberLogin}
                    onChange={(e) => setRememberLogin(e.target.checked)}
                    className="mt-0.5 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]/30"
                  />
                  <span className="leading-snug">{t.rememberLoginNative}</span>
                </label>
              ) : (
                <p className="mt-1.5 text-[11px] text-[#64748B]">{t.passwordSessionOnlyWeb}</p>
              )}
            </div>

            {/* Expandable Server Settings */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="w-full flex items-center justify-between py-2.5 px-3 rounded-xl bg-[#F8F9FB] hover:bg-[#F1F5F9] border border-[#E5E7EB] text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Server className="w-4 h-4 text-[#64748B] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#0F172A]">{t.serverConnectionSettings}</div>
                    <div className="text-xs tabular-nums text-[#64748B] truncate">
                      {config.incomingProtocol || 'POP3'} {config.pop3Host}:{config.pop3Port}
                      {config.pop3UseSpa
                        ? ' (SPA)'
                        : config.pop3Security !== 'NONE'
                          ? ` (${config.pop3Security})`
                          : ''}
                      {config.allowLegacyTls ? ' · TLS 1.0/1.1' : ''} · SMTP:{config.smtpPort}
                    </div>
                  </div>
                </div>
                {showAdvanced ? (
                  <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
                )}
              </button>

              {showAdvanced && (
                <div className="mt-3 p-4 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB]/60">
                  <ServerFields config={config} onChange={setConfig} disabled={busy} />
                </div>
              )}
            </div>

            {/* Error Notice */}
            {errorMessage && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs leading-relaxed flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Connection Test Diagnostic */}
            {testResult && (
              <div className="p-3.5 rounded-xl bg-[#F8F9FB] border border-[#E5E7EB] space-y-2.5 text-xs">
                <div className="flex items-start gap-2">
                  {testResult.pop3.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-medium text-[#0F172A]">
                      {config.incomingProtocol === 'IMAP' ? t.imapReceiveStatus : t.pop3ReceiveStatus}
                      {testResult.pop3.ok ? t.statusOk : t.statusFailed}
                    </div>
                    <div className="text-[#475569]">{testResult.pop3.message}</div>
                    {testResult.pop3.hint && (
                      <div className="text-[#64748B]">{testResult.pop3.hint}</div>
                    )}
                  </div>
                </div>
                <div className="border-t border-[#E5E7EB] pt-2.5 flex items-start gap-2">
                  {testResult.smtp.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-medium text-[#0F172A]">
                      {t.smtpSendStatus}
                      {testResult.smtp.ok ? t.statusOk : t.statusUnreachable}
                    </div>
                    <div className="text-[#475569]">{testResult.smtp.message}</div>
                    {testResult.smtp.hint && (
                      <div className="text-[#64748B]">{testResult.smtp.hint}</div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="pt-2 flex items-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={handleTest}
                className="h-11 px-4 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] disabled:opacity-50 text-sm font-medium text-[#334155] transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isTesting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isTesting ? t.testing : t.testConnection}</span>
              </button>

              <button
                type="submit"
                disabled={busy}
                className="flex-1 h-11 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                {isLoggingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isLoggingIn ? t.verifyingServer : t.signInButton}</span>
              </button>
            </div>
          </form>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="w-full max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#64748B]">
        <span>© 2026 OTO Garment · {t.appName}</span>
        <span>{t.footerReadOnlyNote}</span>
      </footer>
    </div>
  );
}
