import { memo, useEffect, useState } from 'react';
import {
  AlertCircle,
  Archive,
  FileText,
  Folder,
  Inbox,
  Loader2,
  LogOut,
  Mail,
  Moon,
  PenSquare,
  Plus,
  Send,
  Settings,
  ShieldAlert,
  Star,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { ImapFolderInfo, MailServerConfig } from '../types/mail';
import { getNativeAppInfo } from '../lib/api';
import type { SavedAccountInfo } from '../lib/nativeMail';
import { useI18n } from '../lib/i18n';
import type { FontSizeLevel } from '../lib/preferences';
import { PWAInstallButton } from './PWAInstallButton';

export type MailFolder =
  | 'inbox'
  | 'starred'
  | 'drafts'
  | 'sent'
  | 'trash'
  | 'contacts'
  | `imap:${string}`;

const FONT_LEVELS: FontSizeLevel[] = ['sm', 'md', 'lg', 'xl'];

const ACCOUNT_DOT_COLORS = [
  'bg-blue-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-rose-500',
  'bg-violet-500',
];

function shortAccountLabel(acc: SavedAccountInfo): string {
  const email = (acc.email || acc.username || '').trim();
  if (!email) return acc.host;
  const [local, domain] = email.split('@');
  if (domain && /gmail\.com$/i.test(domain)) {
    return `${local}@gmail`;
  }
  return local || email;
}

interface MailSidebarProps {
  config: MailServerConfig;
  savedAccounts?: SavedAccountInfo[];
  activeFolder: MailFolder;
  imapFolders?: ImapFolderInfo[];
  unreadCount: number;
  starredCount: number;
  draftsCount: number;
  sentCount: number;
  outboxSendingCount?: number;
  outboxFailedCount?: number;
  trashCount: number;
  contactsCount: number;
  mobileOpen: boolean;
  isDark: boolean;
  fontSize: FontSizeLevel;
  onToggleThemeQuick: () => void;
  onChangeFontSizeQuick: (next: FontSizeLevel) => void;
  onCloseMobile: () => void;
  onSelectFolder: (folder: MailFolder) => void;
  onCompose: () => void;
  onOpenSettings: () => void;
  onOpenAddAccount: () => void;
  onSwitchAccount: (accountId: string) => void;
  onLogout: () => void;
}

export const MailSidebar = memo(function MailSidebar({
  config,
  savedAccounts = [],
  activeFolder,
  imapFolders = [],
  unreadCount,
  starredCount,
  draftsCount,
  sentCount,
  outboxSendingCount = 0,
  outboxFailedCount = 0,
  trashCount,
  contactsCount,
  mobileOpen,
  isDark,
  fontSize,
  onToggleThemeQuick,
  onChangeFontSizeQuick,
  onCloseMobile,
  onSelectFolder,
  onCompose,
  onOpenSettings,
  onOpenAddAccount,
  onSwitchAccount,
  onLogout,
}: MailSidebarProps) {
  const { t } = useI18n();

  const navItems: Array<{
    id: MailFolder;
    label: string;
    icon: typeof Inbox;
    count: number;
    emphasizeCount?: boolean;
  }> = [
    { id: 'inbox', label: t.folderInbox, icon: Inbox, count: unreadCount, emphasizeCount: unreadCount > 0 },
    { id: 'starred', label: t.folderStarred, icon: Star, count: starredCount },
    { id: 'drafts', label: t.folderDrafts, icon: FileText, count: draftsCount },
    { id: 'sent', label: t.folderSent, icon: Send, count: sentCount },
    { id: 'trash', label: t.folderTrash, icon: Trash2, count: trashCount },
    { id: 'contacts', label: t.folderContacts, icon: Users, count: contactsCount },
  ];

  // Show additional IMAP server folders (junk, archive, all, custom) that are not already mapped to primary nav items
  const extraImapFolders =
    config.incomingProtocol === 'IMAP'
      ? imapFolders.filter(
          (f) =>
            f.selectable &&
            f.role !== 'inbox' &&
            f.role !== 'sent' &&
            f.role !== 'trash' &&
            f.role !== 'drafts'
        )
      : [];

  const handleSelect = (folder: MailFolder) => {
    onSelectFolder(folder);
    onCloseMobile();
  };

  const [appVersion, setAppVersion] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getNativeAppInfo().then((info) => {
      if (active && info?.versionName) {
        setAppVersion(info.versionName);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const fontIdx = FONT_LEVELS.indexOf(fontSize);

  const sidebarContent = (
    <div className="h-full flex flex-col bg-[#F8F9FB] border-r border-[#E5E7EB] w-[256px] shrink-0 select-none">
      {/* Brand Row */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#E5E7EB] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#0F172A] dark:bg-[#2563EB] text-white flex items-center justify-center shrink-0">
            <Mail className="w-3.5 h-3.5" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-[#0F172A] whitespace-nowrap">
            {t.appName}
          </span>
          {appVersion && (
            <span className="text-[11px] font-mono font-semibold tabular-nums px-1.5 py-0.5 rounded-md bg-slate-800 text-white dark:bg-slate-100 dark:text-slate-950 shrink-0">
              v{appVersion}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label={t.closeMenu}
          className="lg:hidden p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Account Labels / Quick Switcher */}
      <div className="px-3 pt-2.5 pb-2 border-b border-[#E5E7EB] shrink-0">
        <div className="flex items-center justify-between mb-1.5 px-0.5">
          <span className="text-[11px] font-semibold text-[#64748B] tracking-wide">
            {t.sidebarAccountsLabel}
          </span>
          <button
            type="button"
            onClick={() => {
              onOpenAddAccount();
              onCloseMobile();
            }}
            title={t.addAccountBtn}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF4FF] transition-colors cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>{t.addAccountTitle}</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(savedAccounts.length > 0
            ? savedAccounts
            : [
                {
                  accountId: `${config.email}|${config.pop3Host}`,
                  email: config.email,
                  username: config.username,
                  host: config.pop3Host,
                  incomingProtocol: config.incomingProtocol,
                  isActive: true,
                },
              ]
          ).map((acc, idx) => {
            const dotColor = ACCOUNT_DOT_COLORS[idx % ACCOUNT_DOT_COLORS.length];
            return (
              <button
                key={acc.accountId}
                type="button"
                title={`${acc.email} (${acc.incomingProtocol} · ${acc.host})`}
                onClick={() => {
                  if (!acc.isActive) {
                    onSwitchAccount(acc.accountId);
                    onCloseMobile();
                  }
                }}
                className={`max-w-full inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer border ${
                  acc.isActive
                    ? 'bg-[#2563EB] text-white border-[#2563EB] shadow-xs font-semibold'
                    : 'bg-white text-[#334155] border-[#E5E7EB] hover:border-[#BFDBFE] hover:bg-[#EFF4FF]'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    acc.isActive ? 'bg-white' : dotColor
                  }`}
                />
                <span className="truncate max-w-[165px]">{shortAccountLabel(acc)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Primary Compose Action */}
      <div className="p-3.5">
        <button
          type="button"
          onClick={() => {
            onCompose();
            onCloseMobile();
          }}
          className="w-full h-11 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer shadow-[0_1px_2px_rgba(37,99,235,0.2)]"
        >
          <PenSquare className="w-4 h-4 shrink-0" />
          <span>{t.composeNew}</span>
        </button>
      </div>

      {/* Folder Navigation (scalable font size via --fs-folder) */}
      <nav aria-label={t.openFolderMenu} className="flex-1 px-2.5 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeFolder === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full min-h-[44px] py-2 px-3 rounded-xl flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#EFF4FF] text-[#1D4ED8] font-semibold'
                  : 'text-[#334155] hover:bg-[#F1F5F9] font-medium'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    active ? 'text-[#2563EB] dark:text-[#60A5FA]' : 'text-[#64748B]'
                  }`}
                />
                <span
                  style={{ fontSize: 'var(--fs-folder)' }}
                  className="truncate whitespace-nowrap leading-snug"
                >
                  {item.label}
                </span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                {item.id === 'sent' && outboxSendingCount > 0 && (
                  <Loader2
                    aria-label={t.outboxSending}
                    className="w-3.5 h-3.5 animate-spin text-[#2563EB] dark:text-[#60A5FA]"
                  />
                )}
                {item.id === 'sent' && outboxFailedCount > 0 && (
                  <span
                    title={t.outboxFailed}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-[11px] font-semibold tabular-nums"
                  >
                    <AlertCircle className="w-3 h-3" />
                    {outboxFailedCount}
                  </span>
                )}
                {item.count > 0 && (
                  <span
                    style={{ fontSize: 'var(--fs-folder-count)' }}
                    className={`tabular-nums shrink-0 ${
                      item.emphasizeCount
                        ? 'text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                        : 'text-[#64748B]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </span>
            </button>
          );
        })}

        {extraImapFolders.length > 0 && (
          <div className="pt-3 mt-2 border-t border-[#E5E7EB]/80 space-y-1">
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              {t.imapServerFoldersSection}
            </div>
            {extraImapFolders.map((folder) => {
              const folderId: MailFolder = `imap:${folder.name}`;
              const active = activeFolder === folderId;
              const Icon =
                folder.role === 'junk'
                  ? ShieldAlert
                  : folder.role === 'archive'
                    ? Archive
                    : Folder;
              const unread = folder.unreadCount ?? 0;
              return (
                <button
                  key={folder.name}
                  type="button"
                  onClick={() => handleSelect(folderId)}
                  className={`w-full min-h-[40px] py-1.5 px-3 rounded-xl flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EFF4FF] text-[#1D4ED8] font-semibold'
                      : 'text-[#334155] hover:bg-[#F1F5F9] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-[17px] h-[17px] shrink-0 ${
                        active ? 'text-[#2563EB] dark:text-[#60A5FA]' : 'text-[#64748B]'
                      }`}
                    />
                    <span
                      style={{ fontSize: 'var(--fs-folder)' }}
                      className="truncate whitespace-nowrap leading-snug"
                      title={folder.displayName}
                    >
                      {folder.displayName}
                    </span>
                  </span>
                  {unread > 0 && (
                    <span
                      style={{ fontSize: 'var(--fs-folder-count)' }}
                      className="tabular-nums shrink-0 text-[#2563EB] dark:text-[#60A5FA] font-semibold"
                    >
                      {unread}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {/* Quick Font Size & Theme Bar */}
      <div className="px-3 pt-2.5 pb-1 border-t border-[#E5E7EB] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-[#F1F5F9] p-0.5 rounded-lg">
          <button
            type="button"
            disabled={fontIdx <= 0}
            onClick={() => fontIdx > 0 && onChangeFontSizeQuick(FONT_LEVELS[fontIdx - 1])}
            aria-label="Decrease font size"
            className="h-7 px-2.5 rounded-md text-xs font-semibold text-[#334155] hover:bg-white disabled:opacity-35 transition-colors cursor-pointer"
          >
            A-
          </button>
          <button
            type="button"
            disabled={fontIdx >= FONT_LEVELS.length - 1}
            onClick={() =>
              fontIdx < FONT_LEVELS.length - 1 && onChangeFontSizeQuick(FONT_LEVELS[fontIdx + 1])
            }
            aria-label="Increase font size"
            className="h-7 px-2.5 rounded-md text-sm font-semibold text-[#334155] hover:bg-white disabled:opacity-35 transition-colors cursor-pointer"
          >
            A+
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleThemeQuick}
          title={isDark ? t.themeLight : t.themeDark}
          aria-label={isDark ? t.themeLight : t.themeDark}
          className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F1F5F9] text-xs font-medium text-[#334155] transition-colors flex items-center gap-1.5 cursor-pointer"
        >
          {isDark ? <Sun className="w-3.5 h-3.5 text-[#F59E0B]" /> : <Moon className="w-3.5 h-3.5 text-[#475569]" />}
          <span>{isDark ? t.themeLight : t.themeDark}</span>
        </button>
      </div>

      {/* Account & Server Controls Footer */}
      <div className="p-3 pt-2 space-y-2 shrink-0">
        <div className="px-2 py-1">
          <div className="text-xs font-semibold text-[#0F172A] truncate" title={config.email}>
            {config.username || config.email}
          </div>
          <div className="text-xs tabular-nums text-[#64748B] truncate mt-0.5">
            {config.email}
          </div>
        </div>

        <PWAInstallButton variant="sidebar" />

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              onCloseMobile();
            }}
            className="flex-1 h-9 px-2.5 rounded-lg text-xs font-medium text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span>{t.settings}</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            title={t.logoutTitle}
            className="h-9 px-2.5 rounded-lg text-xs font-medium text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>{t.logout}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Static Rail */}
      <aside className="hidden lg:block h-full">{sidebarContent}</aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0F172A]/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
});
