import {
  DEFAULT_MAIL_CONFIG,
  type ConnectionTestResult,
  type DraftMailRecord,
  type ImapFolderInfo,
  type MailDetail,
  type MailLoginPayload,
  type MailServerConfig,
  type MailSummary,
  type SendMailPayload,
  type SentMailRecord,
} from '../types/mail';
import { isNativeMailApp, LegacyMailNative } from './nativeMail';

const SERVER_PREFS_KEY = 'legacymailbox.server_prefs.v3';
const MAILBOX_UI_STATE_PREFIX = 'legacymailbox.ui_state.v3.';
const MAILBOX_DRAFTS_PREFIX = 'legacymailbox.drafts.v1.';
const MAILBOX_SENT_PREFIX = 'legacymailbox.sent.v1.';
const MAILBOX_INBOX_CACHE_PREFIX = 'legacymailbox.inbox_cache.v1.';

export interface LocalMailboxFlags {
  readUids: string[];
  starredUids: string[];
  deletedUids: string[];
  purgedUids?: string[];
}

export interface CachedInboxSnapshot {
  messages: MailSummary[];
  totalServerCount: number | null;
  hasMoreServerMessages: boolean;
  remainingServerCount: number;
  lastSyncedAtIso: string | null;
}

export function loadInboxCache(accountKey: string): CachedInboxSnapshot | null {
  try {
    const raw = localStorage.getItem(`${MAILBOX_INBOX_CACHE_PREFIX}${accountKey.toLowerCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedInboxSnapshot>;
    if (!Array.isArray(parsed.messages)) return null;
    const valid = parsed.messages
      .filter((m): m is MailSummary => Boolean(m && typeof m.uid === 'string' && typeof m.msgNum === 'number'))
      .slice(0, 100);
    if (valid.length === 0) return null;
    return {
      messages: valid,
      totalServerCount: typeof parsed.totalServerCount === 'number' ? parsed.totalServerCount : null,
      hasMoreServerMessages: Boolean(parsed.hasMoreServerMessages),
      remainingServerCount: typeof parsed.remainingServerCount === 'number' ? parsed.remainingServerCount : 0,
      lastSyncedAtIso: typeof parsed.lastSyncedAtIso === 'string' ? parsed.lastSyncedAtIso : null,
    };
  } catch {
    return null;
  }
}

export function saveInboxCache(accountKey: string, snapshot: CachedInboxSnapshot): void {
  try {
    localStorage.setItem(
      `${MAILBOX_INBOX_CACHE_PREFIX}${accountKey.toLowerCase()}`,
      JSON.stringify({
        messages: snapshot.messages.slice(0, 100),
        totalServerCount: snapshot.totalServerCount,
        hasMoreServerMessages: snapshot.hasMoreServerMessages,
        remainingServerCount: snapshot.remainingServerCount,
        lastSyncedAtIso: snapshot.lastSyncedAtIso,
      })
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function clearInboxCache(accountKey: string): void {
  try {
    localStorage.removeItem(`${MAILBOX_INBOX_CACHE_PREFIX}${accountKey.toLowerCase()}`);
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedServerPrefs(): MailServerConfig {
  try {
    const raw = localStorage.getItem(SERVER_PREFS_KEY);
    if (!raw) return { ...DEFAULT_MAIL_CONFIG };
    const parsed = JSON.parse(raw) as Partial<MailServerConfig>;
    return {
      username: typeof parsed.username === 'string' ? parsed.username : DEFAULT_MAIL_CONFIG.username,
      email: typeof parsed.email === 'string' ? parsed.email : DEFAULT_MAIL_CONFIG.email,
      incomingProtocol:
        parsed.incomingProtocol === 'IMAP' || parsed.incomingProtocol === 'POP3'
          ? parsed.incomingProtocol
          : DEFAULT_MAIL_CONFIG.incomingProtocol,
      pop3Host: typeof parsed.pop3Host === 'string' && parsed.pop3Host ? parsed.pop3Host : DEFAULT_MAIL_CONFIG.pop3Host,
      pop3Port: typeof parsed.pop3Port === 'number' && parsed.pop3Port > 0 ? parsed.pop3Port : DEFAULT_MAIL_CONFIG.pop3Port,
      pop3Security:
        parsed.pop3Security === 'NONE' || parsed.pop3Security === 'STARTTLS' || parsed.pop3Security === 'SSL'
          ? parsed.pop3Security
          : DEFAULT_MAIL_CONFIG.pop3Security,
      pop3UseSpa: typeof parsed.pop3UseSpa === 'boolean' ? parsed.pop3UseSpa : DEFAULT_MAIL_CONFIG.pop3UseSpa,
      smtpHost: typeof parsed.smtpHost === 'string' && parsed.smtpHost ? parsed.smtpHost : DEFAULT_MAIL_CONFIG.smtpHost,
      smtpPort: typeof parsed.smtpPort === 'number' && parsed.smtpPort > 0 ? parsed.smtpPort : DEFAULT_MAIL_CONFIG.smtpPort,
      smtpSecurity:
        parsed.smtpSecurity === 'NONE' || parsed.smtpSecurity === 'STARTTLS' || parsed.smtpSecurity === 'SSL'
          ? parsed.smtpSecurity
          : DEFAULT_MAIL_CONFIG.smtpSecurity,
      smtpAuth: typeof parsed.smtpAuth === 'boolean' ? parsed.smtpAuth : DEFAULT_MAIL_CONFIG.smtpAuth,
      smtpUseSpa: typeof parsed.smtpUseSpa === 'boolean' ? parsed.smtpUseSpa : DEFAULT_MAIL_CONFIG.smtpUseSpa,
      trustSelfSigned:
        typeof parsed.trustSelfSigned === 'boolean'
          ? parsed.trustSelfSigned
          : DEFAULT_MAIL_CONFIG.trustSelfSigned,
      allowLegacyTls:
        typeof parsed.allowLegacyTls === 'boolean'
          ? parsed.allowLegacyTls
          : DEFAULT_MAIL_CONFIG.allowLegacyTls,
      imapReadOnly:
        typeof parsed.imapReadOnly === 'boolean'
          ? parsed.imapReadOnly
          : DEFAULT_MAIL_CONFIG.imapReadOnly,
      fetchLimit:
        typeof parsed.fetchLimit === 'number' && parsed.fetchLimit >= 5 && parsed.fetchLimit <= 50
          ? parsed.fetchLimit
          : DEFAULT_MAIL_CONFIG.fetchLimit,
    };
  } catch {
    return { ...DEFAULT_MAIL_CONFIG };
  }
}

export function saveServerPrefs(config: MailServerConfig): void {
  try {
    const safePrefs: MailServerConfig = {
      username: config.username,
      email: config.email,
      incomingProtocol: config.incomingProtocol,
      pop3Host: config.pop3Host,
      pop3Port: config.pop3Port,
      pop3Security: config.pop3Security,
      pop3UseSpa: config.pop3UseSpa,
      smtpHost: config.smtpHost,
      smtpPort: config.smtpPort,
      smtpSecurity: config.smtpSecurity,
      smtpAuth: config.smtpAuth,
      smtpUseSpa: config.smtpUseSpa,
      trustSelfSigned: config.trustSelfSigned,
      allowLegacyTls: config.allowLegacyTls,
      imapReadOnly: config.imapReadOnly,
      fetchLimit: config.fetchLimit,
    };
    localStorage.setItem(SERVER_PREFS_KEY, JSON.stringify(safePrefs));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadLocalFlags(accountKey: string): LocalMailboxFlags {
  try {
    const raw = localStorage.getItem(`${MAILBOX_UI_STATE_PREFIX}${accountKey.toLowerCase()}`);
    if (!raw) return { readUids: [], starredUids: [], deletedUids: [], purgedUids: [] };
    const parsed = JSON.parse(raw) as Partial<LocalMailboxFlags>;
    return {
      readUids: Array.isArray(parsed.readUids) ? parsed.readUids.slice(-2000) : [],
      starredUids: Array.isArray(parsed.starredUids) ? parsed.starredUids.slice(-2000) : [],
      deletedUids: Array.isArray(parsed.deletedUids) ? parsed.deletedUids.slice(-2000) : [],
      purgedUids: Array.isArray(parsed.purgedUids) ? parsed.purgedUids.slice(-2000) : [],
    };
  } catch {
    return { readUids: [], starredUids: [], deletedUids: [], purgedUids: [] };
  }
}

export function saveLocalFlags(accountKey: string, flags: LocalMailboxFlags): void {
  try {
    localStorage.setItem(
      `${MAILBOX_UI_STATE_PREFIX}${accountKey.toLowerCase()}`,
      JSON.stringify({
        readUids: flags.readUids.slice(-2000),
        starredUids: flags.starredUids.slice(-2000),
        deletedUids: flags.deletedUids.slice(-2000),
        purgedUids: (flags.purgedUids ?? []).slice(-2000),
      })
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function loadDrafts(accountKey: string): DraftMailRecord[] {
  try {
    const raw = localStorage.getItem(`${MAILBOX_DRAFTS_PREFIX}${accountKey.toLowerCase()}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is DraftMailRecord => Boolean(item && typeof item.id === 'string'))
      .slice(0, 50);
  } catch {
    return [];
  }
}

export function saveDrafts(accountKey: string, drafts: DraftMailRecord[]): void {
  try {
    localStorage.setItem(
      `${MAILBOX_DRAFTS_PREFIX}${accountKey.toLowerCase()}`,
      JSON.stringify(drafts.slice(0, 50))
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function loadSentMessages(accountKey: string): SentMailRecord[] {
  try {
    const raw = localStorage.getItem(`${MAILBOX_SENT_PREFIX}${accountKey.toLowerCase()}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SentMailRecord => Boolean(item && typeof item.id === 'string'))
      .slice(0, 100)
      .map((item) =>
        item.status === 'sending'
          ? { ...item, status: 'failed', errorMessage: item.errorMessage || 'Interrupted before send finished' }
          : item
      );
  } catch {
    return [];
  }
}

export function saveSentMessages(accountKey: string, items: SentMailRecord[]): void {
  try {
    const compact = items.slice(0, 100).map((item) => {
      if (!item.retryPayload) return item;
      // Omit heavy base64 attachments from localStorage to avoid quota exhaustion
      const { attachments: _omit, ...restPayload } = item.retryPayload;
      void _omit;
      return { ...item, retryPayload: restPayload };
    });
    localStorage.setItem(
      `${MAILBOX_SENT_PREFIX}${accountKey.toLowerCase()}`,
      JSON.stringify(compact)
    );
  } catch {
    // Ignore storage quota issues
  }
}

function base64ToBlob(base64: string, contentType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: contentType || 'application/octet-stream' });
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `請求失敗 (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export async function restoreNativeSession(): Promise<{
  restored: boolean;
  token?: string;
  config?: MailServerConfig;
  accounts?: import('./nativeMail').SavedAccountInfo[];
}> {
  if (!isNativeMailApp()) {
    return { restored: false, accounts: [] };
  }
  try {
    return await LegacyMailNative.restoreSession();
  } catch {
    return { restored: false, accounts: [] };
  }
}

export async function listSavedAccounts(): Promise<
  import('./nativeMail').SavedAccountInfo[]
> {
  if (!isNativeMailApp()) return [];
  try {
    const res = await LegacyMailNative.listSavedAccounts();
    return Array.isArray(res?.accounts) ? res.accounts : [];
  } catch {
    return [];
  }
}

export async function switchSavedAccount(accountId: string): Promise<{
  token: string;
  config: MailServerConfig;
  accounts: import('./nativeMail').SavedAccountInfo[];
}> {
  if (!isNativeMailApp()) {
    throw new Error('多帳號切換僅支援 Android 原生 App');
  }
  return LegacyMailNative.switchAccount({ accountId });
}

export async function removeSavedAccount(accountId: string): Promise<{
  ok: boolean;
  accounts: import('./nativeMail').SavedAccountInfo[];
  nextSession?: { token: string; config: MailServerConfig };
}> {
  if (!isNativeMailApp()) {
    return { ok: true, accounts: [] };
  }
  return LegacyMailNative.removeAccount({ accountId });
}

export async function minimizeNativeApp(): Promise<void> {
  if (isNativeMailApp()) {
    await LegacyMailNative.minimizeApp().catch(() => {});
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  const clean = url.trim();
  if (!clean) return;
  if (!/^(https?:|mailto:|tel:)/i.test(clean)) return;
  if (isNativeMailApp()) {
    try {
      await LegacyMailNative.openExternalUrl({ url: clean });
      return;
    } catch {
      // Fall through to window.open fallback
    }
  }
  window.open(clean, '_blank', 'noopener,noreferrer');
}

export async function getNativeAppInfo(): Promise<{
  versionName: string;
  versionCode: number;
  packageName: string;
} | null> {
  if (!isNativeMailApp()) return null;
  try {
    return await LegacyMailNative.getAppInfo();
  } catch {
    return null;
  }
}

export async function setNativeSystemBarStyle(isDark: boolean): Promise<void> {
  if (isNativeMailApp()) {
    await LegacyMailNative.setSystemBarStyle({ isDark }).catch(() => {});
  }
}

export async function getNativePushConfig() {
  if (!isNativeMailApp()) return null;
  return LegacyMailNative.getPushConfig();
}

export async function setNativePushConfig(options: {
  token?: string;
  enabled: boolean;
  intervalMinutes: number;
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
  locale: string;
}) {
  if (!isNativeMailApp()) return null;
  return LegacyMailNative.setPushConfig(options);
}

export async function checkNativePushNow(token: string | undefined, locale: string) {
  if (!isNativeMailApp()) return null;
  return LegacyMailNative.checkPushNow({ token, locale });
}

export async function openNativeBatterySettings(): Promise<void> {
  if (isNativeMailApp()) {
    await LegacyMailNative.openBatteryOptimizationSettings().catch(() => {});
  }
}

export async function consumePendingNativeShortcut(): Promise<
  'compose' | 'inbox' | 'starred' | 'search' | null
> {
  if (!isNativeMailApp()) return null;
  try {
    const res = await LegacyMailNative.consumePendingShortcut();
    return res?.action ?? null;
  } catch {
    return null;
  }
}

export async function canPinNativeHomeShortcuts(): Promise<boolean> {
  if (!isNativeMailApp()) return false;
  try {
    const res = await LegacyMailNative.canPinHomeShortcuts();
    return Boolean(res?.supported);
  } catch {
    return false;
  }
}

export async function pinNativeHomeShortcut(
  action: 'compose' | 'inbox' | 'starred' | 'search',
  label?: string
): Promise<{ ok: boolean; supported: boolean }> {
  if (!isNativeMailApp()) return { ok: false, supported: false };
  return LegacyMailNative.pinHomeShortcut({ action, label });
}

export async function testMailConnection(payload: MailLoginPayload): Promise<ConnectionTestResult> {
  if (isNativeMailApp()) {
    return LegacyMailNative.testConnection(payload);
  }
  const res = await fetch('/api/auth/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<ConnectionTestResult>(res);
}

export async function loginMailServer(
  payload: MailLoginPayload,
  remember = true
): Promise<{
  token: string;
  config: MailServerConfig;
  messageCount: number;
  accounts?: import('./nativeMail').SavedAccountInfo[];
}> {
  if (isNativeMailApp()) {
    return LegacyMailNative.login({ ...payload, remember });
  }
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function logoutMailServer(
  token: string,
  accountId?: string
): Promise<{
  ok?: boolean;
  accounts?: import('./nativeMail').SavedAccountInfo[];
  nextSession?: { token: string; config: MailServerConfig };
} | void> {
  if (isNativeMailApp()) {
    return LegacyMailNative.logout({ token, ...(accountId ? { accountId } : {}) }).catch(() => ({
      ok: true,
      accounts: [],
    }));
  }
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {});
}

export async function updateMailSettings(
  token: string,
  config: MailServerConfig,
  newPassword?: string
): Promise<{ config: MailServerConfig; messageCount: number }> {
  if (isNativeMailApp()) {
    return LegacyMailNative.updateSettings({
      ...config,
      token,
      ...(newPassword ? { password: newPassword } : {}),
    });
  }
  const res = await fetch('/api/auth/settings', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      ...config,
      ...(newPassword ? { password: newPassword } : {}),
    }),
  });
  return parseJsonResponse(res);
}

export interface FetchInboxParams {
  folder?: string;
  limit?: number;
  beforeMsgNum?: number;
  beforeUid?: string;
  skipUids?: string[];
}

export async function fetchImapFolders(token: string): Promise<ImapFolderInfo[]> {
  if (!isNativeMailApp()) {
    return [];
  }
  const res = await LegacyMailNative.fetchFolders({ token });
  return Array.isArray(res?.folders) ? res.folders : [];
}

export async function fetchInboxMessages(
  token: string,
  params: FetchInboxParams = {}
): Promise<{
  messages: MailSummary[];
  unchangedUids?: Array<{ uid: string; msgNum: number }>;
  syncedFlags?: Array<{ uid: string; isSeen: boolean; isFlagged: boolean }>;
  folder?: string;
  totalCount: number;
  hasMore: boolean;
  remainingCount: number;
  fetchedAt: string;
}> {
  if (isNativeMailApp()) {
    return LegacyMailNative.fetchInbox({
      token,
      folder: params.folder,
      limit: params.limit,
      beforeMsgNum: params.beforeMsgNum,
      beforeUid: params.beforeUid,
      skipUids: params.skipUids,
    });
  }
  const sp = new URLSearchParams();
  if (typeof params.limit === 'number' && Number.isFinite(params.limit)) {
    sp.set('limit', String(params.limit));
  }
  if (typeof params.beforeMsgNum === 'number' && Number.isFinite(params.beforeMsgNum)) {
    sp.set('beforeMsgNum', String(params.beforeMsgNum));
  }
  if (params.beforeUid) {
    sp.set('beforeUid', params.beforeUid);
  }
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  const res = await fetch(`/api/mail/inbox${qs}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse(res);
}

export async function fetchMessageDetail(
  token: string,
  msgNum: number,
  uid: string,
  folder?: string
): Promise<{ message: MailDetail }> {
  if (isNativeMailApp()) {
    return LegacyMailNative.fetchMessageDetail({ token, msgNum, uid, folder });
  }
  const res = await fetch(
    `/api/mail/message/${encodeURIComponent(msgNum)}?uid=${encodeURIComponent(uid)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  return parseJsonResponse(res);
}

export async function fetchAttachmentBlob(
  token: string,
  msgNum: number,
  uid: string,
  attIndex: number,
  folder?: string
): Promise<Blob> {
  if (isNativeMailApp()) {
    const res = await LegacyMailNative.getAttachment({ token, msgNum, uid, index: attIndex, folder });
    return base64ToBlob(res.base64, res.contentType);
  }
  const res = await fetch(
    `/api/mail/message/${encodeURIComponent(msgNum)}/attachment/${encodeURIComponent(attIndex)}?uid=${encodeURIComponent(uid)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new Error(typeof data.error === 'string' ? data.error : '載入附件失敗');
  }
  return res.blob();
}

export async function downloadAttachmentFile(
  token: string,
  msgNum: number,
  uid: string,
  attIndex: number,
  filename: string,
  folder?: string
): Promise<string | undefined> {
  if (isNativeMailApp()) {
    const res = await LegacyMailNative.downloadAttachment({
      token,
      folder,
      msgNum,
      uid,
      index: attIndex,
      filename,
    });
    return res.location;
  }
  const blob = await fetchAttachmentBlob(token, msgNum, uid, attIndex, folder);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return undefined;
}

export async function imapSetFlags(
  token: string,
  folder: string,
  uids: string[],
  flags: { seen?: boolean; flagged?: boolean }
): Promise<{ ok: boolean; skippedReadOnly?: boolean; count?: number }> {
  if (!isNativeMailApp() || uids.length === 0) {
    return { ok: true, skippedReadOnly: true };
  }
  return LegacyMailNative.imapSetFlags({
    token,
    folder,
    uids,
    ...(typeof flags.seen === 'boolean' ? { seen: flags.seen } : {}),
    ...(typeof flags.flagged === 'boolean' ? { flagged: flags.flagged } : {}),
  });
}

export async function imapMoveMessages(
  token: string,
  sourceFolder: string,
  targetFolder: string,
  uids: string[]
): Promise<{ ok: boolean; skippedReadOnly?: boolean; count?: number }> {
  if (!isNativeMailApp() || uids.length === 0 || !targetFolder) {
    return { ok: true, skippedReadOnly: true };
  }
  return LegacyMailNative.imapMoveMessages({
    token,
    sourceFolder,
    targetFolder,
    uids,
  });
}

export async function imapDeleteMessages(
  token: string,
  folder: string,
  uids: string[]
): Promise<{ ok: boolean; skippedReadOnly?: boolean; count?: number }> {
  if (!isNativeMailApp() || uids.length === 0) {
    return { ok: true, skippedReadOnly: true };
  }
  return LegacyMailNative.imapDeleteMessages({
    token,
    folder,
    uids,
  });
}

export async function sendMailMessage(
  token: string,
  payload: SendMailPayload
): Promise<{
  ok: boolean;
  messageId: string;
  sentAt: string;
  to: string[];
  cc: string[];
  bcc: string[];
}> {
  if (isNativeMailApp()) {
    return LegacyMailNative.sendMail({ ...payload, token });
  }
  const res = await fetch('/api/mail/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}
