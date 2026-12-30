import type { IncomingProtocol, MailServerConfig, SecurityMode } from '../types/mail';
import { useI18n } from '../lib/i18n';
import { isNativeMailApp } from '../lib/nativeMail';

interface ServerFieldsProps {
  config: MailServerConfig;
  onChange: (next: MailServerConfig) => void;
  disabled?: boolean;
  hidePresets?: boolean;
}

const FETCH_LIMIT_OPTIONS = [15, 30, 50];

export function ServerFields({ config, onChange, disabled, hidePresets = false }: ServerFieldsProps) {
  const { t } = useI18n();
  const nativeApp = isNativeMailApp();
  const isImap = config.incomingProtocol === 'IMAP';

  const securityOptions: Array<{ value: SecurityMode; label: string }> = [
    { value: 'NONE', label: t.secNone },
    { value: 'STARTTLS', label: t.secStarttls },
    { value: 'SSL', label: t.secSsl },
  ];

  const update = (patch: Partial<MailServerConfig>) => {
    onChange({ ...config, ...patch });
  };

  const switchProtocol = (nextProto: IncomingProtocol) => {
    if (nextProto === config.incomingProtocol) return;
    let nextPort = config.pop3Port;
    let nextHost = config.pop3Host;
    if (nextProto === 'IMAP') {
      if (nextPort === 110) nextPort = 143;
      else if (nextPort === 995) nextPort = 993;
      if (/^pop\./i.test(nextHost)) {
        nextHost = nextHost.replace(/^pop\./i, 'imap.');
      }
    } else {
      if (nextPort === 143) nextPort = 110;
      else if (nextPort === 993) nextPort = 995;
      if (/^imap\./i.test(nextHost)) {
        nextHost = nextHost.replace(/^imap\./i, 'pop.');
      }
    }
    update({
      incomingProtocol: nextProto,
      pop3Host: nextHost,
      pop3Port: nextPort,
    });
  };

  const handleIncomingSecurityChange = (nextSec: SecurityMode) => {
    let nextPort = config.pop3Port;
    if (isImap) {
      if (nextSec === 'SSL' && nextPort === 143) nextPort = 993;
      else if (nextSec !== 'SSL' && nextPort === 993) nextPort = 143;
    } else {
      if (nextSec === 'SSL' && nextPort === 110) nextPort = 995;
      else if (nextSec !== 'SSL' && nextPort === 995) nextPort = 110;
    }
    update({ pop3Security: nextSec, pop3Port: nextPort });
  };

  const applyPreset = (preset: 'legacy-tls' | 'standard-imap' | 'gmail') => {
    if (preset === 'legacy-tls') {
      update({
        incomingProtocol: 'POP3',
        pop3Port: 110,
        pop3Security: 'STARTTLS',
        pop3UseSpa: false,
        smtpPort: 587,
        smtpSecurity: 'STARTTLS',
        smtpAuth: true,
        smtpUseSpa: false,
        trustSelfSigned: true,
        allowLegacyTls: true,
        imapReadOnly: false,
      });
    } else if (preset === 'gmail') {
      update({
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
      });
    } else {
      update({
        incomingProtocol: 'IMAP',
        pop3Port: 993,
        pop3Security: 'SSL',
        pop3UseSpa: false,
        smtpPort: 465,
        smtpSecurity: 'SSL',
        smtpAuth: true,
        smtpUseSpa: false,
        trustSelfSigned: false,
        allowLegacyTls: false,
        imapReadOnly: false,
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Quick Presets */}
      {!hidePresets && (
        <div>
          <div className="text-xs font-medium text-[#475569] mb-2">{t.quickPresets}</div>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F1F5F9] rounded-lg">
            <button
              type="button"
              disabled={disabled}
              onClick={() => applyPreset('legacy-tls')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                config.allowLegacyTls
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Legacy TLS
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => applyPreset('standard-imap')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !config.allowLegacyTls && config.incomingProtocol === 'IMAP' && config.pop3Host !== 'imap.gmail.com'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              IMAP (993/465)
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => applyPreset('gmail')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                config.pop3Host === 'pop.gmail.com' || config.pop3Host === 'imap.gmail.com'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Gmail ({nativeApp ? 'IMAP' : 'SSL'})
            </button>
          </div>
        </div>
      )}

      {/* Sender Email Override */}
      <div className={hidePresets ? '' : 'pt-1 border-t border-[#E5E7EB]'}>
        <label className="block text-xs text-[#475569] mb-1 pt-2">
          {t.senderEmailOverrideLabel(config.pop3Host)}
        </label>
        <input
          type="email"
          disabled={disabled}
          value={config.email}
          onChange={(e) => update({ email: e.target.value })}
          placeholder={
            config.username.includes('@')
              ? config.username
              : `${config.username || 'user'}@${config.pop3Host.replace(/^(pop|imap|mail)\./i, '') || 'example.com'}`
          }
          className="w-full h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-colors"
        />
      </div>

      {/* Incoming Server (POP3 / IMAP) */}
      <div className="space-y-3 pt-1 border-t border-[#E5E7EB]">
        <div className="flex items-center justify-between pt-3">
          <span className="text-xs font-semibold text-[#0F172A]">
            {isImap ? t.imapServerTitle : t.pop3ServerTitle}
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
            {isImap
              ? config.imapReadOnly
                ? t.imapReadOnlyBadge
                : t.imapSyncBadge
              : t.pop3ReadOnlyBadge}
          </span>
        </div>

        {/* Protocol Switcher (POP3 / IMAP) */}
        {nativeApp && (
          <div>
            <label className="block text-xs text-[#475569] mb-1.5">{t.incomingProtocolLabel}</label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F1F5F9] rounded-lg">
              {(['POP3', 'IMAP'] as IncomingProtocol[]).map((proto) => (
                <button
                  key={proto}
                  type="button"
                  disabled={disabled}
                  onClick={() => switchProtocol(proto)}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    config.incomingProtocol === proto
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {proto}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-12 gap-2.5">
          <div className="col-span-8">
            <label className="block text-xs text-[#475569] mb-1">{t.serverHostLabel}</label>
            <input
              type="text"
              disabled={disabled}
              value={config.pop3Host}
              onChange={(e) => update({ pop3Host: e.target.value })}
              placeholder={isImap ? 'imap.example.com' : 'example.com'}
              className="w-full h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-colors"
            />
          </div>
          <div className="col-span-4">
            <label className="block text-xs text-[#475569] mb-1">{t.portLabel}</label>
            <input
              type="number"
              min={1}
              max={65535}
              disabled={disabled}
              value={config.pop3Port}
              onChange={(e) => update({ pop3Port: Number(e.target.value) || 0 })}
              className="w-full h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white text-sm font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-colors"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs text-[#475569] mb-1.5">{t.encryptionLabel}</label>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F1F5F9] rounded-lg">
            {securityOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                onClick={() => handleIncomingSecurityChange(opt.value)}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  config.pop3Security === opt.value
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-xs text-[#334155] cursor-pointer select-none">
          <input
            type="checkbox"
            disabled={disabled}
            checked={config.pop3UseSpa}
            onChange={(e) => update({ pop3UseSpa: e.target.checked })}
            className="w-4 h-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
          />
          <span>{isImap ? t.imapSpaLabel : t.pop3SpaLabel}</span>
        </label>

        {isImap && (
          <label className="flex items-start gap-2.5 text-xs text-[#334155] cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={disabled}
              checked={config.imapReadOnly}
              onChange={(e) => update({ imapReadOnly: e.target.checked })}
              className="w-4 h-4 mt-0.5 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB] shrink-0"
            />
            <span className="leading-snug">
              <span className="block font-medium text-[#0F172A]">{t.imapReadOnlyLabel}</span>
              <span className="block text-[11px] text-[#64748B] mt-0.5">{t.imapReadOnlyHint}</span>
            </span>
          </label>
        )}
      </div>

      {/* SMTP Outgoing */}
      <div className="space-y-3 pt-1 border-t border-[#E5E7EB]">
        <div className="flex items-center justify-between pt-3">
          <span className="text-xs font-semibold text-[#0F172A]">{t.smtpServerTitle}</span>
          <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
            {t.smtpRecommendedBadge}
          </span>
        </div>

        <div className="grid grid-cols-12 gap-2.5">
          <div className="col-span-8">
            <label className="block text-xs text-[#475569] mb-1">{t.serverHostLabel}</label>
            <input
              type="text"
              disabled={disabled}
              value={config.smtpHost}
              onChange={(e) => update({ smtpHost: e.target.value })}
              placeholder="example.com"
              className="w-full h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-colors"
            />
          </div>
          <div className="col-span-4">
            <label className="block text-xs text-[#475569] mb-1">{t.portLabel}</label>
            <input
              type="number"
              min={1}
              max={65535}
              disabled={disabled}
              value={config.smtpPort}
              onChange={(e) => update({ smtpPort: Number(e.target.value) || 0 })}
              className="w-full h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white text-sm font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-colors"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs text-[#475569] mb-1.5">{t.encryptionLabel}</label>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F1F5F9] rounded-lg">
            {securityOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                onClick={() => update({ smtpSecurity: opt.value })}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  config.smtpSecurity === opt.value
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-xs text-[#334155] cursor-pointer select-none">
          <input
            type="checkbox"
            disabled={disabled}
            checked={config.smtpAuth}
            onChange={(e) => update({ smtpAuth: e.target.checked })}
            className="w-4 h-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
          />
          <span>{t.smtpAuthLabel}</span>
        </label>

        {config.smtpAuth && (
          <label className="flex items-center gap-2.5 text-xs text-[#334155] cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={disabled}
              checked={config.smtpUseSpa}
              onChange={(e) => update({ smtpUseSpa: e.target.checked })}
              className="w-4 h-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
            />
            <span>{t.smtpSpaLabel}</span>
          </label>
        )}
      </div>

      {/* Additional Options */}
      <div className="space-y-3 pt-3 border-t border-[#E5E7EB]">
        <div className="flex items-center justify-between">
          <span className="text-xs text-[#475569]">{t.fetchLimitLabel}</span>
          <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] rounded-lg">
            {FETCH_LIMIT_OPTIONS.map((num) => (
              <button
                key={num}
                type="button"
                disabled={disabled}
                onClick={() => update({ fetchLimit: num })}
                className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md transition-colors cursor-pointer ${
                  config.fetchLimit === num
                    ? 'bg-white text-[#0F172A] font-medium shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {t.messagesUnit(num)}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-xs text-[#334155] cursor-pointer select-none">
          <input
            type="checkbox"
            disabled={disabled}
            checked={config.trustSelfSigned}
            onChange={(e) => update({ trustSelfSigned: e.target.checked })}
            className="w-4 h-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
          />
          <span>{t.trustSelfSignedLabel}</span>
        </label>

        {nativeApp && (
          <label className="flex items-start gap-2.5 text-xs text-[#334155] cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={disabled}
              checked={config.allowLegacyTls}
              onChange={(e) => update({ allowLegacyTls: e.target.checked })}
              className="w-4 h-4 mt-0.5 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB] shrink-0"
            />
            <span className="leading-snug">
              <span className="block font-medium text-[#0F172A]">{t.allowLegacyTlsLabel}</span>
              <span className="block text-[11px] text-[#64748B] mt-0.5">{t.allowLegacyTlsHint}</span>
            </span>
          </label>
        )}
      </div>
    </div>
  );
}
