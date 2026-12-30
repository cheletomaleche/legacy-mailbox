import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  ConnectionTestResult,
  ImapFolderInfo,
  MailDetail,
  MailLoginPayload,
  MailServerConfig,
  MailSummary,
  SendMailPayload,
} from '../types/mail';

export interface NativePushConfig {
  enabled: boolean;
  intervalMinutes: number;
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
  locale: string;
  lastCheckAt: number;
  lastError: string;
  hasPermission: boolean;
  hasSavedCredentials: boolean;
  permissionDenied?: boolean;
}

export interface NativePushCheckResult {
  ok?: boolean;
  skipped?: boolean;
  reason?: string;
  baselineInitialized?: boolean;
  newCount?: number;
  totalCount?: number;
  checkedAt?: number;
}

export interface SavedAccountInfo {
  accountId: string;
  email: string;
  username: string;
  host: string;
  incomingProtocol: 'POP3' | 'IMAP' | string;
  isActive: boolean;
}

export interface LegacyMailNativePlugin {
  testConnection(payload: MailLoginPayload): Promise<ConnectionTestResult>;
  login(
    payload: MailLoginPayload & { remember?: boolean }
  ): Promise<{
    token: string;
    config: MailServerConfig;
    messageCount: number;
    accounts?: SavedAccountInfo[];
  }>;
  restoreSession(): Promise<{
    restored: boolean;
    token?: string;
    config?: MailServerConfig;
    accounts?: SavedAccountInfo[];
  }>;
  listSavedAccounts(): Promise<{ accounts: SavedAccountInfo[] }>;
  switchAccount(options: { accountId: string }): Promise<{
    token: string;
    config: MailServerConfig;
    accounts: SavedAccountInfo[];
  }>;
  removeAccount(options: { accountId: string }): Promise<{
    ok: boolean;
    accounts: SavedAccountInfo[];
    nextSession?: { token: string; config: MailServerConfig };
  }>;
  logout(options: { token: string; accountId?: string }): Promise<{
    ok: boolean;
    accounts?: SavedAccountInfo[];
    nextSession?: { token: string; config: MailServerConfig };
  }>;
  updateSettings(
    options: MailServerConfig & { token: string; password?: string }
  ): Promise<{
    config: MailServerConfig;
    messageCount: number;
    accounts?: SavedAccountInfo[];
  }>;
  fetchFolders(options: { token: string }): Promise<{
    folders: ImapFolderInfo[];
  }>;
  fetchInbox(options: {
    token: string;
    folder?: string;
    limit?: number;
    beforeMsgNum?: number;
    beforeUid?: string;
    skipUids?: string[];
  }): Promise<{
    messages: MailSummary[];
    unchangedUids?: Array<{ uid: string; msgNum: number }>;
    syncedFlags?: Array<{ uid: string; isSeen: boolean; isFlagged: boolean }>;
    folder?: string;
    totalCount: number;
    hasMore: boolean;
    remainingCount: number;
    fetchedAt: string;
  }>;
  fetchMessageDetail(options: {
    token: string;
    folder?: string;
    msgNum: number;
    uid: string;
  }): Promise<{ message: MailDetail }>;
  getAttachment(options: {
    token: string;
    folder?: string;
    msgNum: number;
    uid: string;
    index: number;
  }): Promise<{ filename: string; contentType: string; base64: string }>;
  downloadAttachment(options: {
    token: string;
    folder?: string;
    msgNum: number;
    uid: string;
    index: number;
    filename: string;
  }): Promise<{ ok: boolean; filename: string; location: string }>;
  imapSetFlags(options: {
    token: string;
    folder: string;
    uids: string[];
    seen?: boolean;
    flagged?: boolean;
  }): Promise<{ ok: boolean; skippedReadOnly?: boolean; count?: number }>;
  imapMoveMessages(options: {
    token: string;
    sourceFolder: string;
    targetFolder: string;
    uids: string[];
  }): Promise<{ ok: boolean; skippedReadOnly?: boolean; count?: number }>;
  imapDeleteMessages(options: {
    token: string;
    folder: string;
    uids: string[];
  }): Promise<{ ok: boolean; skippedReadOnly?: boolean; count?: number }>;
  sendMail(
    options: SendMailPayload & { token: string }
  ): Promise<{
    ok: boolean;
    messageId: string;
    sentAt: string;
    to: string[];
    cc: string[];
    bcc: string[];
  }>;
  getPushConfig(): Promise<NativePushConfig>;
  setPushConfig(options: {
    token?: string;
    enabled: boolean;
    intervalMinutes: number;
    quietHoursEnabled: boolean;
    quietStartHour: number;
    quietEndHour: number;
    locale: string;
  }): Promise<NativePushConfig>;
  checkPushNow(options: { token?: string; locale: string }): Promise<NativePushCheckResult>;
  openBatteryOptimizationSettings(): Promise<void>;
  setSystemBarStyle(options: { isDark: boolean }): Promise<void>;
  consumePendingShortcut(): Promise<{ action: HomeShortcutAction | null }>;
  canPinHomeShortcuts(): Promise<{ supported: boolean }>;
  pinHomeShortcut(options: {
    action: HomeShortcutAction;
    label?: string;
  }): Promise<{ ok: boolean; supported: boolean }>;
  getAppInfo(): Promise<{
    versionName: string;
    versionCode: number;
    packageName: string;
  }>;
  minimizeApp(): Promise<void>;
  openExternalUrl(options: { url: string }): Promise<{ ok: boolean }>;
}

export type HomeShortcutAction = 'compose' | 'inbox' | 'starred' | 'search';

export const LegacyMailNative = registerPlugin<LegacyMailNativePlugin>('LegacyMail');

export function isNativeMailApp(): boolean {
  return Capacitor.isNativePlatform();
}
