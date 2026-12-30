/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import type {
  DraftMailRecord,
  ImapFolderInfo,
  MailDetail,
  MailServerConfig,
  MailSummary,
  SendMailPayload,
  SentMailRecord,
} from './types/mail';
import {
  clearInboxCache,
  consumePendingNativeShortcut,
  downloadAttachmentFile,
  fetchImapFolders,
  fetchInboxMessages,
  fetchMessageDetail,
  imapDeleteMessages,
  imapMoveMessages,
  imapSetFlags,
  listSavedAccounts,
  loadDrafts,
  loadInboxCache,
  loadLocalFlags,
  loadSavedServerPrefs,
  loadSentMessages,
  logoutMailServer,
  minimizeNativeApp,
  removeSavedAccount,
  restoreNativeSession,
  saveDrafts,
  saveInboxCache,
  saveLocalFlags,
  saveSentMessages,
  sendMailMessage,
  setNativeSystemBarStyle,
  switchSavedAccount,
} from './lib/api';
import { isNativeMailApp, type HomeShortcutAction, type SavedAccountInfo } from './lib/nativeMail';
import {
  loadContacts,
  mergeContactsFromAddresses,
  mergeContactsFromInbox,
  removeContact,
  saveContacts,
  upsertManualContact,
  type SavedContact,
} from './lib/contacts';
import { formatAddressFull, formatFullDateTime } from './lib/format';
import { getTranslations, I18nContext } from './lib/i18n';
import {
  applyPreferencesToDom,
  getReaderBodyFontPx,
  loadAppPreferences,
  resolveIsDark,
  saveAppPreferences,
  type AppPreferences,
} from './lib/preferences';
import { SignInPortal } from './components/SignInPortal';
import { MailSidebar, type MailFolder } from './components/MailSidebar';
import { MailListPane, type InboxFilter } from './components/MailListPane';
import { MailReaderPane } from './components/MailReaderPane';
import { ContactsPane } from './components/ContactsPane';
import { ComposeDrawer, type ComposeDraftInit } from './components/ComposeDrawer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';

interface ToastNotice {
  id: number;
  tone: 'success' | 'error';
  text: string;
}

function mergeInboxMessages(existing: MailSummary[], incoming: MailSummary[]): MailSummary[] {
  const map = new Map<string, MailSummary>();
  for (const m of existing) {
    map.set(m.uid, m);
  }
  for (const m of incoming) {
    map.set(m.uid, m);
  }
  return Array.from(map.values()).sort((a, b) => {
    if (b.msgNum !== a.msgNum) return b.msgNum - a.msgNum;
    return b.dateIso.localeCompare(a.dateIso);
  });
}

export default function App() {
  // Appearance & language preferences (theme, font size, locale)
  const [appPrefs, setAppPrefs] = useState<AppPreferences>(() => loadAppPreferences());
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark(appPrefs.theme));

  const updateAppPrefs = useCallback((patch: Partial<AppPreferences>) => {
    setAppPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveAppPreferences(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const dark = applyPreferencesToDom(appPrefs);
    setIsDark(dark);
    void setNativeSystemBarStyle(dark);

    if (appPrefs.theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemThemeChange = () => {
      const nextDark = applyPreferencesToDom(appPrefs);
      setIsDark(nextDark);
      void setNativeSystemBarStyle(nextDark);
    };
    mq.addEventListener('change', onSystemThemeChange);
    return () => mq.removeEventListener('change', onSystemThemeChange);
  }, [appPrefs]);

  const t = useMemo(() => getTranslations(appPrefs.locale), [appPrefs.locale]);
  const i18nValue = useMemo(() => ({ locale: appPrefs.locale, t }), [appPrefs.locale, t]);

  // Authentication & active server config
  const [token, setToken] = useState<string | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(() => isNativeMailApp());
  const [serverConfig, setServerConfig] = useState<MailServerConfig>(() => loadSavedServerPrefs());

  // Mailbox data
  const [messages, setMessages] = useState<MailSummary[]>([]);
  const messagesRef = useRef<MailSummary[]>([]);
  messagesRef.current = messages;
  const [imapFolders, setImapFolders] = useState<ImapFolderInfo[]>([]);
  const [folderMessages, setFolderMessages] = useState<Record<string, MailSummary[]>>({});
  const folderMessagesRef = useRef<Record<string, MailSummary[]>>({});
  folderMessagesRef.current = folderMessages;
  const [totalServerCount, setTotalServerCount] = useState<number | null>(null);
  const [hasMoreServerMessages, setHasMoreServerMessages] = useState(false);
  const [remainingServerCount, setRemainingServerCount] = useState(0);
  const [detailCache, setDetailCache] = useState<Record<string, MailDetail>>({});
  const detailCacheRef = useRef<Record<string, MailDetail>>({});
  detailCacheRef.current = detailCache;
  const [sentMessages, setSentMessages] = useState<SentMailRecord[]>([]);

  // Local UI flags, drafts & contacts
  const [readUids, setReadUids] = useState<string[]>([]);
  const [starredUids, setStarredUids] = useState<string[]>([]);
  const [deletedUids, setDeletedUids] = useState<string[]>([]);
  const [purgedUids, setPurgedUids] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<DraftMailRecord[]>([]);
  const [contacts, setContacts] = useState<SavedContact[]>([]);

  // Navigation & selection
  const [activeFolder, setActiveFolder] = useState<MailFolder>('inbox');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [selectedSentId, setSelectedSentId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [isPreparingBatchForward, setIsPreparingBatchForward] = useState(false);
  const [focusSearchSignal, setFocusSearchSignal] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Loading & error states
  const [isInboxLoading, setIsInboxLoading] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [lastSyncedAtIso, setLastSyncedAtIso] = useState<string | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [downloadingAttIdx, setDownloadingAttIdx] = useState<number | null>(null);

  // Modals & toast
  const [composeDraft, setComposeDraft] = useState<ComposeDraftInit | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const isImapMode = isNativeMailApp() && serverConfig.incomingProtocol === 'IMAP';
  const isImapWritable = isImapMode && !serverConfig.imapReadOnly;

  const imapSentFolderName = useMemo(
    () => (isImapMode ? imapFolders.find((f) => f.role === 'sent')?.name ?? null : null),
    [isImapMode, imapFolders]
  );
  const imapTrashFolderName = useMemo(
    () => (isImapMode ? imapFolders.find((f) => f.role === 'trash')?.name ?? null : null),
    [isImapMode, imapFolders]
  );

  const resolveImapFolderName = useCallback(
    (folder: MailFolder): string | null => {
      if (!isImapMode) return null;
      if (folder === 'inbox' || folder === 'starred') return 'INBOX';
      if (folder === 'sent') return imapSentFolderName;
      if (folder === 'trash') return !serverConfig.imapReadOnly ? imapTrashFolderName : null;
      if (folder.startsWith('imap:')) return folder.slice(5);
      return null;
    },
    [isImapMode, imapSentFolderName, imapTrashFolderName, serverConfig.imapReadOnly]
  );

  const activeImapFolderName = useMemo(
    () => resolveImapFolderName(activeFolder),
    [resolveImapFolderName, activeFolder]
  );

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, tone, text });
    setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 4200);
  }, []);

  const readSet = useMemo(() => new Set(readUids), [readUids]);
  const starredSet = useMemo(() => new Set(starredUids), [starredUids]);
  const deletedSet = useMemo(() => new Set(deletedUids), [deletedUids]);
  const purgedSet = useMemo(() => new Set(purgedUids), [purgedUids]);
  const readSetRef = useRef(readSet);
  readSetRef.current = readSet;
  const starredSetRef = useRef(starredSet);
  starredSetRef.current = starredSet;

  const accountKey = serverConfig.email || serverConfig.username;

  const loadImapFoldersSafe = useCallback(async (activeToken: string) => {
    try {
      const folders = await fetchImapFolders(activeToken);
      setImapFolders(folders);
    } catch {
      // Non-fatal: keep default folder list
    }
  }, []);

  const applyImapServerFlags = useCallback(
    (
      msgs: MailSummary[],
      syncedFlags?: Array<{ uid: string; isSeen: boolean; isFlagged: boolean }>
    ) => {
      const seenAdd = new Set<string>();
      const seenRemove = new Set<string>();
      const flagAdd = new Set<string>();
      const flagRemove = new Set<string>();

      for (const m of msgs) {
        if (typeof m.isSeen === 'boolean') {
          if (m.isSeen) seenAdd.add(m.uid);
          else seenRemove.add(m.uid);
        }
        if (typeof m.isFlagged === 'boolean') {
          if (m.isFlagged) flagAdd.add(m.uid);
          else flagRemove.add(m.uid);
        }
      }
      if (Array.isArray(syncedFlags)) {
        for (const f of syncedFlags) {
          if (f.isSeen) {
            seenAdd.add(f.uid);
            seenRemove.delete(f.uid);
          } else {
            seenRemove.add(f.uid);
            seenAdd.delete(f.uid);
          }
          if (f.isFlagged) {
            flagAdd.add(f.uid);
            flagRemove.delete(f.uid);
          } else {
            flagRemove.add(f.uid);
            flagAdd.delete(f.uid);
          }
        }
      }

      if (seenAdd.size > 0 || seenRemove.size > 0) {
        setReadUids((prev) => {
          const next = new Set(prev);
          seenAdd.forEach((u) => next.add(u));
          seenRemove.forEach((u) => next.delete(u));
          return Array.from(next);
        });
      }
      if (flagAdd.size > 0 || flagRemove.size > 0) {
        setStarredUids((prev) => {
          const next = new Set(prev);
          flagAdd.forEach((u) => next.add(u));
          flagRemove.forEach((u) => next.delete(u));
          return Array.from(next);
        });
      }
    },
    []
  );

  // Debounced storage persistence prevents synchronous main-thread jank on every tap
  useEffect(() => {
    if (!token || !accountKey) return;
    const timer = window.setTimeout(() => {
      saveLocalFlags(accountKey, { readUids, starredUids, deletedUids, purgedUids });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [token, accountKey, readUids, starredUids, deletedUids, purgedUids]);

  useEffect(() => {
    if (!token || !accountKey) return;
    const timer = window.setTimeout(() => {
      saveDrafts(accountKey, drafts);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [token, accountKey, drafts]);

  useEffect(() => {
    if (!token || !accountKey) return;
    const timer = window.setTimeout(() => {
      saveSentMessages(accountKey, sentMessages);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [token, accountKey, sentMessages]);

  useEffect(() => {
    if (!token || !accountKey) return;
    const timer = window.setTimeout(() => {
      saveContacts(accountKey, contacts);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [token, accountKey, contacts]);

  useEffect(() => {
    if (!token || !accountKey || messages.length === 0) return;
    const timer = window.setTimeout(() => {
      saveInboxCache(accountKey, {
        messages,
        totalServerCount,
        hasMoreServerMessages,
        remainingServerCount,
        lastSyncedAtIso,
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [
    token,
    accountKey,
    messages,
    totalServerCount,
    hasMoreServerMessages,
    remainingServerCount,
    lastSyncedAtIso,
  ]);

  const tRef = useRef(t);
  tRef.current = t;

  const syncInbox = useCallback(
    async (
      activeToken: string,
      selfEmail: string,
      limit?: number,
      silent = false,
      mode: 'replace' | 'merge' = 'replace',
      targetFolder?: string
    ) => {
      const isSecondaryFolder = Boolean(targetFolder && targetFolder !== 'INBOX');
      setIsInboxLoading(true);
      setInboxError(null);
      setLoadMoreError(null);
      try {
        const prev = isSecondaryFolder
          ? folderMessagesRef.current[targetFolder!] || []
          : messagesRef.current;
        const skipUids =
          mode === 'merge' && prev.length > 0 ? prev.map((m) => m.uid) : undefined;
        const res = await fetchInboxMessages(activeToken, {
          folder: targetFolder,
          limit,
          skipUids,
        });

        let addedCount = res.messages.length;
        let finalLoadedCount = res.messages.length;
        let nextList: MailSummary[];
        if (mode === 'merge') {
          const prevMap = new Map(prev.map((m) => [m.uid, m]));
          addedCount = res.messages.filter((m) => !prevMap.has(m.uid)).length;

          // Refresh msgNum for cached summaries that were skipped by the native incremental check
          const refreshedUnchanged: MailSummary[] = [];
          if (Array.isArray(res.unchangedUids)) {
            for (const entry of res.unchangedUids) {
              const cached = prevMap.get(entry.uid);
              if (cached) {
                refreshedUnchanged.push(
                  cached.msgNum === entry.msgNum ? cached : { ...cached, msgNum: entry.msgNum }
                );
              }
            }
          }

          nextList = mergeInboxMessages(prev, [...res.messages, ...refreshedUnchanged]);
          finalLoadedCount = nextList.length;
          const oldestMsgNum = nextList.reduce(
            (min, m) => (m.msgNum < min ? m.msgNum : min),
            Number.POSITIVE_INFINITY
          );
          const approxRemaining = Math.max(
            0,
            Math.min(
              res.totalCount - nextList.length,
              Number.isFinite(oldestMsgNum) ? oldestMsgNum - 1 : res.remainingCount
            )
          );
          setRemainingServerCount(approxRemaining);
          setHasMoreServerMessages(approxRemaining > 0);
        } else {
          nextList = res.messages;
          setHasMoreServerMessages(res.hasMore);
          setRemainingServerCount(res.remainingCount);
        }

        if (isSecondaryFolder) {
          setFolderMessages((map) => ({ ...map, [targetFolder!]: nextList }));
        } else {
          setMessages(nextList);
        }

        applyImapServerFlags(res.messages, res.syncedFlags);

        setTotalServerCount(res.totalCount);
        if (res.messages.length > 0) {
          setContacts((prevContacts) => mergeContactsFromInbox(prevContacts, res.messages, selfEmail));
        }
        setLastSyncedAtIso(res.fetchedAt);

        if (!silent) {
          const tr = tRef.current;
          if (mode === 'merge') {
            showToast(
              addedCount > 0
                ? tr.toastSyncedNew(addedCount, finalLoadedCount, res.totalCount)
                : tr.toastInboxUpToDate(res.totalCount)
            );
          } else {
            showToast(tr.toastSyncedLatest(res.messages.length, res.totalCount));
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Sync failed';
        setInboxError(msg);
        if (msg.includes('工作階段已失效')) {
          setToken(null);
        }
      } finally {
        setIsInboxLoading(false);
      }
    },
    [showToast, applyImapServerFlags]
  );

  const lastSyncedLabel = useMemo(() => {
    if (!lastSyncedAtIso) return null;
    const d = new Date(lastSyncedAtIso);
    if (Number.isNaN(d.getTime())) return null;
    const pad = (n: number) => String(n).padStart(2, '0');
    return t.updatedAt(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
  }, [lastSyncedAtIso, t]);

  const handleLoadMoreOlder = useCallback(async () => {
    if (!token || isLoadingMore || isInboxLoading || !hasMoreServerMessages) return;
    const isSecondaryFolder = Boolean(activeImapFolderName && activeImapFolderName !== 'INBOX');
    const sourceList = isSecondaryFolder
      ? folderMessagesRef.current[activeImapFolderName!] || []
      : messages;
    const oldest = sourceList.reduce<MailSummary | null>(
      (acc, cur) => (!acc || cur.msgNum < acc.msgNum ? cur : acc),
      null
    );
    if (!oldest) return;

    setIsLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await fetchInboxMessages(token, {
        folder: activeImapFolderName ?? undefined,
        limit: 50,
        beforeMsgNum: oldest.msgNum,
        beforeUid: oldest.uid,
      });

      if (isSecondaryFolder) {
        setFolderMessages((prev) => ({
          ...prev,
          [activeImapFolderName!]: mergeInboxMessages(
            prev[activeImapFolderName!] || [],
            res.messages
          ),
        }));
      } else {
        setMessages((prev) => mergeInboxMessages(prev, res.messages));
      }
      applyImapServerFlags(res.messages, res.syncedFlags);
      setTotalServerCount(res.totalCount);
      setHasMoreServerMessages(res.hasMore);
      setRemainingServerCount(res.remainingCount);
      if (res.messages.length > 0) {
        setContacts((prev) => mergeContactsFromInbox(prev, res.messages, serverConfig.email));
      }

      if (res.messages.length > 0) {
        showToast(
          res.remainingCount > 0
            ? t.toastLoadedOlderMore(res.messages.length, res.remainingCount)
            : t.toastLoadedOlderDone(res.messages.length)
        );
      } else {
        showToast(t.toastAllServerLoaded);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Load failed';
      setLoadMoreError(msg);
      if (msg.includes('工作階段已失效')) {
        setToken(null);
      }
    } finally {
      setIsLoadingMore(false);
    }
  }, [
    token,
    isLoadingMore,
    isInboxLoading,
    hasMoreServerMessages,
    activeImapFolderName,
    messages,
    serverConfig.email,
    showToast,
    applyImapServerFlags,
    t,
  ]);

  const [savedAccounts, setSavedAccounts] = useState<SavedAccountInfo[]>([]);

  const handleAuthenticated = useCallback(
    (
      newToken: string,
      verifiedConfig: MailServerConfig,
      messageCount: number,
      accounts?: SavedAccountInfo[]
    ) => {
      const key = verifiedConfig.email || verifiedConfig.username;
      setToken(newToken);
      setServerConfig(verifiedConfig);
      if (Array.isArray(accounts)) {
        setSavedAccounts(accounts);
      } else if (isNativeMailApp()) {
        void listSavedAccounts().then(setSavedAccounts);
      }
      setTotalServerCount(messageCount);
      setLoadMoreError(null);
      setDetailCache({});
      setImapFolders([]);
      setFolderMessages({});
      setSelectedUid(null);
      setSelectedSentId(null);
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      setActiveFolder('inbox');
      setSearchQuery('');
      setFilter('all');

      const flags = loadLocalFlags(key);
      setReadUids(flags.readUids);
      setStarredUids(flags.starredUids);
      setDeletedUids(flags.deletedUids);
      setPurgedUids(flags.purgedUids ?? []);
      setDrafts(loadDrafts(key));
      setSentMessages(loadSentMessages(key));
      setContacts(loadContacts(key));

      if (isNativeMailApp() && verifiedConfig.incomingProtocol === 'IMAP') {
        void loadImapFoldersSafe(newToken);
      }

      const cached = loadInboxCache(key);
      if (cached && cached.messages.length > 0) {
        messagesRef.current = cached.messages;
        setMessages(cached.messages);
        setHasMoreServerMessages(cached.hasMoreServerMessages);
        setRemainingServerCount(cached.remainingServerCount);
        setLastSyncedAtIso(cached.lastSyncedAtIso);
        void syncInbox(newToken, verifiedConfig.email, verifiedConfig.fetchLimit, true, 'merge');
      } else {
        messagesRef.current = [];
        setMessages([]);
        setHasMoreServerMessages(false);
        setRemainingServerCount(0);
        void syncInbox(newToken, verifiedConfig.email, verifiedConfig.fetchLimit, true, 'replace');
      }
    },
    [syncInbox, loadImapFoldersSafe]
  );

  const handleSwitchAccount = useCallback(
    async (accountId: string) => {
      try {
        const res = await switchSavedAccount(accountId);
        handleAuthenticated(res.token, res.config, 0, res.accounts);
        showToast(tRef.current.accountSwitchedToast(res.config.email || res.config.username));
      } catch (err) {
        showToast(err instanceof Error ? err.message : tRef.current.errLoginFailed, 'error');
      }
    },
    [handleAuthenticated, showToast]
  );

  const handleRemoveAccount = useCallback(
    async (accountId: string) => {
      try {
        const res = await removeSavedAccount(accountId);
        setSavedAccounts(res.accounts);
        showToast(tRef.current.accountRemovedToast);
        if (res.nextSession) {
          const currentId = `${serverConfig.email.trim().toLowerCase()}|${serverConfig.pop3Host.trim().toLowerCase()}`;
          if (currentId === accountId.toLowerCase()) {
            handleAuthenticated(res.nextSession.token, res.nextSession.config, 0, res.accounts);
          }
        } else if (res.accounts.length === 0) {
          setToken(null);
          messagesRef.current = [];
          setMessages([]);
          setImapFolders([]);
          setFolderMessages({});
          setDetailCache({});
          setSettingsTab(null);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : tRef.current.errLoginFailed, 'error');
      }
    },
    [serverConfig.email, serverConfig.pop3Host, handleAuthenticated, showToast]
  );

  const handleLogout = useCallback(async () => {
    if (accountKey) {
      clearInboxCache(accountKey);
    }
    let nextRes:
      | {
          accounts?: SavedAccountInfo[];
          nextSession?: { token: string; config: MailServerConfig };
        }
      | void = undefined;
    if (token) {
      nextRes = await logoutMailServer(token);
    }
    if (nextRes && nextRes.nextSession) {
      handleAuthenticated(
        nextRes.nextSession.token,
        nextRes.nextSession.config,
        0,
        nextRes.accounts
      );
      showToast(tRef.current.accountSwitchedToast(nextRes.nextSession.config.email));
      return;
    }
    setSavedAccounts([]);
    setToken(null);
    messagesRef.current = [];
    setMessages([]);
    setImapFolders([]);
    setFolderMessages({});
    setHasMoreServerMessages(false);
    setRemainingServerCount(0);
    setLoadMoreError(null);
    setDetailCache({});
    setSentMessages([]);
    setDrafts([]);
    setDeletedUids([]);
    setPurgedUids([]);
    setSelectedUid(null);
    setSelectedSentId(null);
    setSelectedIds(new Set());
    setComposeDraft(null);
    setSettingsTab(null);
  }, [accountKey, token, handleAuthenticated, showToast]);

  const detailCacheKey = (folder: string | undefined, uid: string) =>
    folder ? `${folder}::${uid}` : uid;

  const loadDetailForMessage = useCallback(
    async (msg: MailSummary) => {
      if (!token) return;
      const folder = msg.folder || activeImapFolderName || undefined;
      const cacheKey = detailCacheKey(folder, msg.uid);
      if (detailCacheRef.current[cacheKey]) {
        setDetailError(null);
        return;
      }
      setIsDetailLoading(true);
      setDetailError(null);
      try {
        const { message } = await fetchMessageDetail(token, msg.msgNum, msg.uid, folder);
        setDetailCache((prev) => ({ ...prev, [cacheKey]: message }));
      } catch (err) {
        setDetailError(err instanceof Error ? err.message : 'Failed to load message');
      } finally {
        setIsDetailLoading(false);
      }
    },
    [token, activeImapFolderName]
  );

  const handleSelectMessage = useCallback(
    (msg: MailSummary) => {
      setSelectedSentId(null);
      setSelectedUid(msg.uid);
      if (!readSetRef.current.has(msg.uid)) {
        setReadUids((prev) => (prev.includes(msg.uid) ? prev : [...prev, msg.uid]));
      }
      void loadDetailForMessage(msg);
    },
    [loadDetailForMessage]
  );

  const handleSelectSent = useCallback((sent: SentMailRecord) => {
    setSelectedUid(null);
    setSelectedSentId(sent.id);
  }, []);

  const handleToggleStar = useCallback(
    (uid: string) => {
      const nextFlagged = !starredSetRef.current.has(uid);
      setStarredUids((prev) =>
        prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
      );
      if (token && isImapWritable && activeImapFolderName) {
        void imapSetFlags(token, activeImapFolderName, [uid], { flagged: nextFlagged }).catch(
          () => {
            showToast(tRef.current.imapSyncFailedToast, 'error');
          }
        );
      }
    },
    [token, isImapWritable, activeImapFolderName, showToast]
  );

  const handleToggleRead = useCallback(
    (uid: string) => {
      const nextSeen = !readSetRef.current.has(uid);
      setReadUids((prev) =>
        prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
      );
      if (token && isImapWritable && activeImapFolderName) {
        void imapSetFlags(token, activeImapFolderName, [uid], { seen: nextSeen }).catch(() => {
          showToast(tRef.current.imapSyncFailedToast, 'error');
        });
      }
    },
    [token, isImapWritable, activeImapFolderName, showToast]
  );

  const removeUidFromActiveFolder = useCallback(
    (uids: Set<string>, folderName: string) => {
      if (folderName === 'INBOX') {
        setMessages((prev) => prev.filter((m) => !uids.has(m.uid)));
      } else {
        setFolderMessages((prev) => ({
          ...prev,
          [folderName]: (prev[folderName] || []).filter((m) => !uids.has(m.uid)),
        }));
      }
    },
    []
  );

  const handleDeleteMessageLocal = useCallback(
    (uid: string) => {
      if (token && isImapWritable && activeImapFolderName) {
        const uidSet = new Set([uid]);
        if (activeFolder === 'trash' && imapTrashFolderName) {
          removeUidFromActiveFolder(uidSet, imapTrashFolderName);
          setSelectedUid((curr) => (curr === uid ? null : curr));
          showToast(tRef.current.toastBatchPurged(1));
          void imapDeleteMessages(token, imapTrashFolderName, [uid]).catch(() => {
            showToast(tRef.current.imapSyncFailedToast, 'error');
          });
          return;
        }
        if (imapTrashFolderName && activeImapFolderName !== imapTrashFolderName) {
          removeUidFromActiveFolder(uidSet, activeImapFolderName);
          setSelectedUid((curr) => (curr === uid ? null : curr));
          showToast(tRef.current.toastMovedToLocalTrash);
          void imapMoveMessages(token, activeImapFolderName, imapTrashFolderName, [uid]).catch(
            () => {
              showToast(tRef.current.imapSyncFailedToast, 'error');
            }
          );
          return;
        }
      }
      setDeletedUids((prev) => (prev.includes(uid) ? prev : [...prev, uid]));
      setSelectedUid((curr) => (curr === uid ? null : curr));
      showToast(tRef.current.toastMovedToLocalTrash);
    },
    [
      token,
      isImapWritable,
      activeImapFolderName,
      activeFolder,
      imapTrashFolderName,
      removeUidFromActiveFolder,
      showToast,
    ]
  );

  const handleRestoreMessageLocal = useCallback(
    (uid: string) => {
      if (token && isImapWritable && activeFolder === 'trash' && imapTrashFolderName) {
        removeUidFromActiveFolder(new Set([uid]), imapTrashFolderName);
        setSelectedUid((curr) => (curr === uid ? null : curr));
        showToast(tRef.current.toastRestoredToInbox);
        void imapMoveMessages(token, imapTrashFolderName, 'INBOX', [uid]).catch(() => {
          showToast(tRef.current.imapSyncFailedToast, 'error');
        });
        return;
      }
      setDeletedUids((prev) => prev.filter((id) => id !== uid));
      setSelectedUid((curr) => (curr === uid ? null : curr));
      showToast(tRef.current.toastRestoredToInbox);
    },
    [token, isImapWritable, activeFolder, imapTrashFolderName, removeUidFromActiveFolder, showToast]
  );

  const handleRestoreAllTrash = useCallback(() => {
    if (token && isImapWritable && activeFolder === 'trash' && imapTrashFolderName) {
      const trashList = folderMessagesRef.current[imapTrashFolderName] || [];
      const uids = trashList.map((m) => m.uid);
      if (uids.length > 0) {
        setFolderMessages((prev) => ({ ...prev, [imapTrashFolderName]: [] }));
        setSelectedUid(null);
        showToast(tRef.current.toastRestoredAll);
        void imapMoveMessages(token, imapTrashFolderName, 'INBOX', uids).catch(() => {
          showToast(tRef.current.imapSyncFailedToast, 'error');
        });
        return;
      }
    }
    setDeletedUids([]);
    setSelectedUid(null);
    showToast(tRef.current.toastRestoredAll);
  }, [token, isImapWritable, activeFolder, imapTrashFolderName, showToast]);

  const handleSaveDraft = useCallback(
    (draft: DraftMailRecord) => {
      setDrafts((prev) => [draft, ...prev.filter((d) => d.id !== draft.id)].slice(0, 50));
      setComposeDraft(null);
      showToast(tRef.current.toastDraftSaved);
    },
    [showToast]
  );

  const handleOpenDraft = useCallback((draft: DraftMailRecord) => {
    setComposeDraft({
      draftId: draft.id,
      mode: draft.mode,
      to: draft.to,
      cc: draft.cc,
      bcc: draft.bcc,
      subject: draft.subject,
      body: draft.body,
      inReplyTo: draft.inReplyTo,
      references: draft.references,
    });
  }, []);

  const handleDeleteDraft = useCallback(
    (draftId: string) => {
      setDrafts((prev) => prev.filter((d) => d.id !== draftId));
      showToast(tRef.current.toastDraftDeleted);
    },
    [showToast]
  );

  const handleDownloadAttachment = useCallback(
    async (detail: MailDetail, index: number, filename: string) => {
      if (!token) return;
      setDownloadingAttIdx(index);
      try {
        const savedLocation = await downloadAttachmentFile(
          token,
          detail.msgNum,
          detail.uid,
          index,
          filename,
          detail.folder || activeImapFolderName || undefined
        );
        showToast(
          savedLocation
            ? tRef.current.toastSavedToDownloads(filename)
            : tRef.current.toastDownloadedAtt(filename)
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : tRef.current.toastDownloadFailed, 'error');
      } finally {
        setDownloadingAttIdx(null);
      }
    },
    [token, activeImapFolderName, showToast]
  );

  const openNewCompose = useCallback((prefillTo = '') => {
    setComposeDraft({
      mode: 'new',
      to: prefillTo,
      cc: '',
      subject: '',
      body: '',
    });
  }, []);

  const handleReply = useCallback(
    (detail: MailDetail, replyAll: boolean) => {
      const tr = tRef.current;
      const replyTarget = detail.replyTo?.address || detail.from.address;
      const myEmail = serverConfig.email.toLowerCase();
      const ccRecipients = replyAll
        ? [...detail.to, ...detail.cc]
            .map((a) => a.address)
            .filter(
              (addr) =>
                addr &&
                addr.toLowerCase() !== myEmail &&
                addr.toLowerCase() !== replyTarget.toLowerCase()
            )
        : [];
      const seenCc = new Set<string>();
      const dedupCc: string[] = [];
      for (const addr of ccRecipients) {
        const lower = addr.toLowerCase();
        if (!seenCc.has(lower)) {
          seenCc.add(lower);
          dedupCc.push(addr);
        }
      }
      const subject = /^re:/i.test(detail.subject) ? detail.subject : `Re: ${detail.subject}`;
      const quoteHeader = `\n\n${tr.quoteOriginalHeader}\n${tr.quoteFromLabel}${formatAddressFull(detail.from)}\n${tr.quoteTimeLabel}${formatFullDateTime(detail.dateIso)}\n${tr.quoteSubjectLabel}${detail.subject}\n\n`;
      const quotedBody = detail.textBody ? `${quoteHeader}${detail.textBody}` : quoteHeader;

      setComposeDraft({
        mode: replyAll ? 'replyAll' : 'reply',
        to: replyTarget,
        cc: dedupCc.join(', '),
        subject,
        body: quotedBody,
        inReplyTo: detail.messageId,
        references: detail.messageId
          ? [...(detail.references || []), detail.messageId]
          : detail.references,
      });
    },
    [serverConfig.email]
  );

  const handleForward = useCallback((detail: MailDetail) => {
    const tr = tRef.current;
    const subject = /^fwd?:/i.test(detail.subject) ? detail.subject : `Fwd: ${detail.subject}`;
    const quoteHeader = `\n\n${tr.quoteForwardHeader}\n${tr.quoteFromLabel}${formatAddressFull(detail.from)}\n${tr.quoteTimeLabel}${formatFullDateTime(detail.dateIso)}\n${tr.quoteSubjectLabel}${detail.subject}\n\n`;
    setComposeDraft({
      mode: 'forward',
      to: '',
      cc: '',
      subject,
      body: `${quoteHeader}${detail.textBody || ''}`,
    });
  }, []);

  // Keyboard shortcuts: Escape closes settings modal or exits multi-select
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (settingsTab) {
        setSettingsTab(null);
      } else if (isSelectionMode || selectedIds.size > 0) {
        setSelectedIds(new Set());
        setIsSelectionMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsTab, isSelectionMode, selectedIds.size]);

  // Auto-restore encrypted Android Keystore session on standalone APK launch
  // Hydrates locally cached inbox immediately (<30ms) while syncing only new UIDs in background
  useEffect(() => {
    if (!isNativeMailApp()) return;
    let cancelled = false;
    const restore = async () => {
      try {
        const res = await restoreNativeSession();
        if (cancelled) return;
        if (res.restored && res.token && res.config) {
          const verifiedConfig = res.config;
          const key = verifiedConfig.email || verifiedConfig.username;
          setToken(res.token);
          setServerConfig(verifiedConfig);
          if (Array.isArray(res.accounts)) {
            setSavedAccounts(res.accounts);
          }
          const flags = loadLocalFlags(key);
          setReadUids(flags.readUids);
          setStarredUids(flags.starredUids);
          setDeletedUids(flags.deletedUids);
          setPurgedUids(flags.purgedUids ?? []);
          setSelectedIds(new Set());
          setIsSelectionMode(false);
          setDrafts(loadDrafts(key));
          setSentMessages(loadSentMessages(key));
          setContacts(loadContacts(key));

          if (verifiedConfig.incomingProtocol === 'IMAP') {
            void loadImapFoldersSafe(res.token);
          }

          const cached = loadInboxCache(key);
          if (cached && cached.messages.length > 0) {
            messagesRef.current = cached.messages;
            setMessages(cached.messages);
            setTotalServerCount(cached.totalServerCount);
            setHasMoreServerMessages(cached.hasMoreServerMessages);
            setRemainingServerCount(cached.remainingServerCount);
            setLastSyncedAtIso(cached.lastSyncedAtIso);
            void syncInbox(res.token, verifiedConfig.email, verifiedConfig.fetchLimit, true, 'merge');
          } else {
            void syncInbox(res.token, verifiedConfig.email, verifiedConfig.fetchLimit, true, 'replace');
          }
        }
      } finally {
        if (!cancelled) {
          setIsRestoringSession(false);
        }
      }
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, [syncInbox, loadImapFoldersSafe]);

  // Refresh inbox when user taps a background new-mail notification
  useEffect(() => {
    if (!isNativeMailApp() || !token) return;
    const onNotificationRefresh = () => {
      setActiveFolder('inbox');
      setSelectedUid(null);
      setSelectedSentId(null);
      setSelectedIds(new Set());
      void syncInbox(
        token,
        serverConfig.email,
        serverConfig.fetchLimit,
        false,
        messagesRef.current.length > 0 ? 'merge' : 'replace'
      );
    };
    window.addEventListener('legacymailbox:refresh-inbox', onNotificationRefresh);
    return () => window.removeEventListener('legacymailbox:refresh-inbox', onNotificationRefresh);
  }, [token, serverConfig.email, serverConfig.fetchLimit, syncInbox]);

  // Gmail-style Android app-icon / pinned home screen shortcuts (cold & warm launch)
  const applyHomeShortcut = useCallback(
    (action: HomeShortcutAction) => {
      setSettingsTab(null);
      setMobileMenuOpen(false);
      setSelectedIds(new Set());
      if (action === 'compose') {
        openNewCompose();
        return;
      }
      if (action === 'inbox') {
        setActiveFolder('inbox');
        setSelectedUid(null);
        setSelectedSentId(null);
        setFilter('all');
        if (token) {
          void syncInbox(
            token,
            serverConfig.email,
            serverConfig.fetchLimit,
            false,
            messagesRef.current.length > 0 ? 'merge' : 'replace'
          );
        }
        return;
      }
      if (action === 'starred') {
        setActiveFolder('starred');
        setSelectedUid(null);
        setSelectedSentId(null);
        setFilter('all');
        return;
      }
      if (action === 'search') {
        setActiveFolder('inbox');
        setSelectedUid(null);
        setSelectedSentId(null);
        setFilter('all');
        setFocusSearchSignal((n) => n + 1);
      }
    },
    [token, serverConfig.email, serverConfig.fetchLimit, syncInbox, openNewCompose]
  );

  useEffect(() => {
    if (!isNativeMailApp() || !token) return;
    let cancelled = false;
    void consumePendingNativeShortcut().then((action) => {
      if (!cancelled && action) {
        applyHomeShortcut(action);
      }
    });
    const onShortcut = (ev: Event) => {
      const action = (ev as CustomEvent<{ action?: HomeShortcutAction }>).detail?.action;
      if (action) {
        void consumePendingNativeShortcut();
        applyHomeShortcut(action);
      }
    };
    window.addEventListener('legacymailbox:shortcut', onShortcut);
    return () => {
      cancelled = true;
      window.removeEventListener('legacymailbox:shortcut', onShortcut);
    };
  }, [token, applyHomeShortcut]);

  // Natural Android hardware/gesture Back button navigation
  useEffect(() => {
    if (!isNativeMailApp()) return;
    const onAndroidBack = () => {
      if (settingsTab) {
        setSettingsTab(null);
        return;
      }
      if (composeDraft) {
        setComposeDraft(null);
        return;
      }
      if (mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }
      if (isSelectionMode || selectedIds.size > 0) {
        setSelectedIds(new Set());
        setIsSelectionMode(false);
        return;
      }
      if (selectedUid || selectedSentId) {
        setSelectedUid(null);
        setSelectedSentId(null);
        return;
      }
      if (activeFolder !== 'inbox') {
        setActiveFolder('inbox');
        return;
      }
      void minimizeNativeApp();
    };
    window.addEventListener('legacymailbox:android-back', onAndroidBack);
    return () => window.removeEventListener('legacymailbox:android-back', onAndroidBack);
  }, [
    settingsTab,
    composeDraft,
    mobileMenuOpen,
    isSelectionMode,
    selectedIds.size,
    selectedUid,
    selectedSentId,
    activeFolder,
  ]);

  // Filtered lists & counts
  const unreadCount = useMemo(
    () =>
      messages.filter((m) => !purgedSet.has(m.uid) && !deletedSet.has(m.uid) && !readSet.has(m.uid))
        .length,
    [messages, purgedSet, deletedSet, readSet]
  );

  const starredCount = useMemo(
    () =>
      messages.filter(
        (m) => !purgedSet.has(m.uid) && !deletedSet.has(m.uid) && starredSet.has(m.uid)
      ).length,
    [messages, purgedSet, deletedSet, starredSet]
  );

  const useImapServerSent = Boolean(isImapMode && imapSentFolderName);
  const useImapServerTrash = Boolean(isImapWritable && imapTrashFolderName);

  const trashCount = useMemo(() => {
    if (useImapServerTrash && imapTrashFolderName) {
      const serverTrash = folderMessages[imapTrashFolderName];
      if (serverTrash) return serverTrash.length;
      const folderMeta = imapFolders.find((f) => f.name === imapTrashFolderName);
      return folderMeta?.totalCount ?? 0;
    }
    return messages.filter((m) => !purgedSet.has(m.uid) && deletedSet.has(m.uid)).length;
  }, [useImapServerTrash, imapTrashFolderName, folderMessages, imapFolders, messages, purgedSet, deletedSet]);

  const sentDisplayCount = useMemo(() => {
    if (useImapServerSent && imapSentFolderName) {
      const serverSent = folderMessages[imapSentFolderName];
      if (serverSent) return serverSent.length;
      const folderMeta = imapFolders.find((f) => f.name === imapSentFolderName);
      return folderMeta?.totalCount ?? sentMessages.length;
    }
    return sentMessages.length;
  }, [useImapServerSent, imapSentFolderName, folderMessages, imapFolders, sentMessages.length]);

  const activeFolderSourceMessages = useMemo(() => {
    if (activeImapFolderName && activeImapFolderName !== 'INBOX') {
      return folderMessages[activeImapFolderName] || [];
    }
    return messages;
  }, [activeImapFolderName, folderMessages, messages]);

  const visibleMessages = useMemo(() => {
    let base: MailSummary[] = [];
    if (activeImapFolderName && activeImapFolderName !== 'INBOX') {
      base = folderMessages[activeImapFolderName] || [];
    } else if (activeFolder === 'inbox') {
      base = messages.filter((m) => !purgedSet.has(m.uid) && !deletedSet.has(m.uid));
    } else if (activeFolder === 'starred') {
      base = messages.filter(
        (m) => !purgedSet.has(m.uid) && !deletedSet.has(m.uid) && starredSet.has(m.uid)
      );
    } else if (activeFolder === 'trash') {
      base = messages.filter((m) => !purgedSet.has(m.uid) && deletedSet.has(m.uid));
    }

    if (activeFolder !== 'trash') {
      if (filter === 'unread') {
        base = base.filter((m) => !readSet.has(m.uid));
      } else if (filter === 'attachments') {
        base = base.filter((m) => m.hasAttachments);
      }
    }

    const q = deferredSearchQuery.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (m) =>
          m.subject.toLowerCase().includes(q) ||
          m.from.name.toLowerCase().includes(q) ||
          m.from.address.toLowerCase().includes(q) ||
          m.snippet.toLowerCase().includes(q)
      );
    }
    return base;
  }, [
    activeFolder,
    activeImapFolderName,
    folderMessages,
    messages,
    purgedSet,
    deletedSet,
    starredSet,
    readSet,
    filter,
    deferredSearchQuery,
  ]);

  const visibleDrafts = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q) return drafts;
    return drafts.filter(
      (d) =>
        d.subject.toLowerCase().includes(q) ||
        d.to.toLowerCase().includes(q) ||
        d.cc.toLowerCase().includes(q) ||
        d.body.toLowerCase().includes(q)
    );
  }, [drafts, deferredSearchQuery]);

  const visibleSentMessages = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q) return sentMessages;
    return sentMessages.filter(
      (s) =>
        s.subject.toLowerCase().includes(q) ||
        s.to.some((addr) => addr.toLowerCase().includes(q)) ||
        s.body.toLowerCase().includes(q)
    );
  }, [sentMessages, deferredSearchQuery]);

  const selectedSummary = useMemo(
    () => activeFolderSourceMessages.find((m) => m.uid === selectedUid) || null,
    [activeFolderSourceMessages, selectedUid]
  );

  const selectedDetail = selectedSummary
    ? detailCache[
        detailCacheKey(selectedSummary.folder || activeImapFolderName || undefined, selectedSummary.uid)
      ] || null
    : null;

  const selectedSent = useMemo(
    () => sentMessages.find((s) => s.id === selectedSentId) || null,
    [sentMessages, selectedSentId]
  );

  const activeFolderDisplayTitle = useMemo(() => {
    if (activeFolder.startsWith('imap:')) {
      const rawName = activeFolder.slice(5);
      return imapFolders.find((f) => f.name === rawName)?.displayName || rawName;
    }
    return undefined;
  }, [activeFolder, imapFolders]);

  const readerBodyFontPx = getReaderBodyFontPx(appPrefs.fontSize);

  const handleToggleThemeQuick = useCallback(() => {
    updateAppPrefs({ theme: isDark ? 'light' : 'dark' });
  }, [isDark, updateAppPrefs]);

  const handleChangeFontSizeQuick = useCallback(
    (next: AppPreferences['fontSize']) => {
      updateAppPrefs({ fontSize: next });
    },
    [updateAppPrefs]
  );

  const handleCloseMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  const handleOpenMobileMenu = useCallback(() => setMobileMenuOpen(true), []);
  const handleSelectFolder = useCallback(
    (folder: MailFolder) => {
      setActiveFolder(folder);
      setSelectedUid(null);
      setSelectedSentId(null);
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      setFilter('all');

      if (token && isImapMode) {
        const target = resolveImapFolderName(folder);
        if (target && target !== 'INBOX') {
          const existing = folderMessagesRef.current[target] || [];
          void syncInbox(
            token,
            serverConfig.email,
            serverConfig.fetchLimit,
            true,
            existing.length > 0 ? 'merge' : 'replace',
            target
          );
        }
      }
    },
    [token, isImapMode, resolveImapFolderName, syncInbox, serverConfig.email, serverConfig.fetchLimit]
  );
  const handleOpenComposeBlank = useCallback(() => openNewCompose(), [openNewCompose]);
  const handleOpenAppearanceSettings = useCallback(() => setSettingsTab('appearance'), []);
  const handleOpenServerSettings = useCallback(() => setSettingsTab('server'), []);
  const handleBackMobile = useCallback(() => {
    setSelectedUid(null);
    setSelectedSentId(null);
  }, []);
  const handleRefreshInbox = useCallback(() => {
    if (!token) return;
    const targetFolder = activeImapFolderName || undefined;
    const isSecondary = Boolean(targetFolder && targetFolder !== 'INBOX');
    const existing = isSecondary
      ? folderMessagesRef.current[targetFolder!] || []
      : messagesRef.current;
    if (isImapMode) {
      void loadImapFoldersSafe(token);
    }
    void syncInbox(
      token,
      serverConfig.email,
      serverConfig.fetchLimit,
      false,
      existing.length > 0 ? 'merge' : 'replace',
      targetFolder
    );
  }, [
    token,
    activeImapFolderName,
    isImapMode,
    loadImapFoldersSafe,
    serverConfig.email,
    serverConfig.fetchLimit,
    syncInbox,
  ]);
  const handleRetryDetail = useCallback(() => {
    if (selectedSummary) void loadDetailForMessage(selectedSummary);
  }, [selectedSummary, loadDetailForMessage]);

  // Background Outbox Send Queue: closes compose immediately, places email in Sent with live status
  const outboxSendingCount = useMemo(
    () => sentMessages.filter((s) => s.status === 'sending').length,
    [sentMessages]
  );
  const outboxFailedCount = useMemo(
    () => sentMessages.filter((s) => s.status === 'failed').length,
    [sentMessages]
  );

  const executeBackgroundSend = useCallback(
    (activeToken: string, recordId: string, payload: SendMailPayload) => {
      void sendMailMessage(activeToken, payload)
        .then((res) => {
          setSentMessages((prev) =>
            prev.map((item) =>
              item.id === recordId
                ? {
                    ...item,
                    to: res.to.length > 0 ? res.to : item.to,
                    cc: res.cc,
                    bcc: res.bcc,
                    dateIso: res.sentAt || item.dateIso,
                    messageId: res.messageId,
                    status: 'sent',
                    errorMessage: undefined,
                    retryPayload: undefined,
                  }
                : item
            )
          );
          const sentAddrs = [...res.to, ...res.cc, ...res.bcc].map((address) => ({
            name: '',
            address,
          }));
          if (sentAddrs.length > 0) {
            setContacts((prev) =>
              mergeContactsFromAddresses(prev, sentAddrs, serverConfig.email, 3)
            );
          }
          showToast(tRef.current.toastSentSuccess((res.to.length > 0 ? res.to : [payload.to]).join(', ')));
        })
        .catch((err) => {
          const reason = err instanceof Error ? err.message : tRef.current.errSmtpFailed;
          setSentMessages((prev) =>
            prev.map((item) =>
              item.id === recordId
                ? {
                    ...item,
                    status: 'failed',
                    errorMessage: reason,
                    retryPayload: payload,
                  }
                : item
            )
          );
          showToast(tRef.current.toastSendFailedBackground(payload.subject, reason), 'error');
        });
    },
    [serverConfig.email, showToast]
  );

  const handleQueueSend = useCallback(
    (
      payload: SendMailPayload,
      meta: { mode: ComposeDraftInit['mode']; draftId?: string; retrySentId?: string }
    ) => {
      if (!token) return;
      const splitAddrs = (raw?: string) =>
        (raw || '')
          .split(/[,;，；\s]+/)
          .map((s) => s.trim())
          .filter(Boolean);

      const recordId = meta.retrySentId || `outbox-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const queuedRecord: SentMailRecord = {
        id: recordId,
        to: splitAddrs(payload.to),
        cc: splitAddrs(payload.cc),
        bcc: splitAddrs(payload.bcc),
        subject: payload.subject,
        body: payload.body,
        dateIso: new Date().toISOString(),
        attachmentNames: (payload.attachments || []).map((a) => a.filename),
        status: 'sending',
        errorMessage: undefined,
        retryPayload: payload,
        retryMode: meta.mode,
      };

      setSentMessages((prev) => [queuedRecord, ...prev.filter((s) => s.id !== recordId)].slice(0, 100));
      if (meta.draftId) {
        setDrafts((prev) => prev.filter((d) => d.id !== meta.draftId));
      }
      setComposeDraft(null);
      showToast(tRef.current.toastQueuedForSend);

      executeBackgroundSend(token, recordId, payload);
    },
    [token, executeBackgroundSend, showToast]
  );

  const handleRetrySent = useCallback(
    (sent: SentMailRecord) => {
      if (!token) return;
      const payload: SendMailPayload = sent.retryPayload || {
        to: sent.to.join(', '),
        cc: sent.cc.length > 0 ? sent.cc.join(', ') : undefined,
        bcc: sent.bcc.length > 0 ? sent.bcc.join(', ') : undefined,
        subject: sent.subject,
        body: sent.body,
      };
      setSentMessages((prev) =>
        prev.map((item) =>
          item.id === sent.id
            ? { ...item, status: 'sending', errorMessage: undefined, dateIso: new Date().toISOString() }
            : item
        )
      );
      showToast(tRef.current.toastQueuedForSend);
      executeBackgroundSend(token, sent.id, payload);
    },
    [token, executeBackgroundSend, showToast]
  );

  const handleEditFailedSent = useCallback((sent: SentMailRecord) => {
    setComposeDraft({
      retrySentId: sent.id,
      mode: sent.retryMode || 'new',
      to: sent.retryPayload?.to || sent.to.join(', '),
      cc: sent.retryPayload?.cc || sent.cc.join(', '),
      bcc: sent.retryPayload?.bcc ?? sent.bcc.join(', '),
      subject: sent.subject,
      body: sent.body,
      inReplyTo: sent.retryPayload?.inReplyTo,
      references: sent.retryPayload?.references,
      attachments: sent.retryPayload?.attachments,
    });
  }, []);

  // Multi-select handlers across all folders (inbox / starred / trash / drafts / sent / imap:*)
  const handleEnterSelectionMode = useCallback(() => {
    setIsSelectionMode(true);
  }, []);

  const handleToggleSelectItem = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleToggleSelectGroup = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = ids.every((id) => next.has(id));
      if (allSelected) {
        for (const id of ids) next.delete(id);
      } else {
        for (const id of ids) next.add(id);
      }
      return next;
    });
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectedIds((prev) => (prev.size === 0 ? prev : new Set()));
    setIsSelectionMode(false);
  }, []);

  const handleToggleSelectAllVisible = useCallback(() => {
    const ids =
      activeFolder === 'drafts'
        ? visibleDrafts.map((d) => d.id)
        : activeFolder === 'sent' && !useImapServerSent
          ? visibleSentMessages.map((s) => s.id)
          : visibleMessages.map((m) => m.uid);
    if (ids.length === 0) return;
    setSelectedIds((prev) => {
      const allSelected = ids.every((id) => prev.has(id));
      return allSelected ? new Set() : new Set(ids);
    });
  }, [activeFolder, useImapServerSent, visibleDrafts, visibleSentMessages, visibleMessages]);

  const handleBatchMarkRead = useCallback(
    (seen: boolean) => {
      if (activeFolder === 'drafts' || (activeFolder === 'sent' && !useImapServerSent)) {
        return;
      }
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      setIsSelectionMode(false);
      setSelectedIds(new Set());
      setReadUids((prev) =>
        seen
          ? Array.from(new Set([...prev, ...ids]))
          : prev.filter((uid) => !idSet.has(uid))
      );
      showToast(
        seen
          ? tRef.current.toastBatchMarkedRead(ids.length)
          : tRef.current.toastBatchMarkedUnread(ids.length)
      );
      if (token && isImapWritable && activeImapFolderName) {
        void imapSetFlags(token, activeImapFolderName, ids, { seen }).catch(() => {
          showToast(tRef.current.imapSyncFailedToast, 'error');
        });
      }
    },
    [
      activeFolder,
      useImapServerSent,
      selectedIds,
      token,
      isImapWritable,
      activeImapFolderName,
      showToast,
    ]
  );

  const handleToggleGroupBySubject = useCallback(() => {
    updateAppPrefs({ groupBySubject: !appPrefs.groupBySubject });
  }, [updateAppPrefs, appPrefs.groupBySubject]);

  const handleBatchDelete = useCallback(() => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setIsSelectionMode(false);

    if (activeFolder === 'drafts') {
      setDrafts((prev) => prev.filter((d) => !idSet.has(d.id)));
      setSelectedIds(new Set());
      showToast(tRef.current.toastBatchDraftsDeleted(ids.length));
      return;
    }
    if (activeFolder === 'sent' && !useImapServerSent) {
      setSentMessages((prev) => prev.filter((s) => !idSet.has(s.id)));
      setSelectedSentId((curr) => (curr && idSet.has(curr) ? null : curr));
      setSelectedIds(new Set());
      showToast(tRef.current.toastBatchSentDeleted(ids.length));
      return;
    }

    if (token && isImapWritable && activeImapFolderName) {
      if (activeFolder === 'trash' && imapTrashFolderName) {
        removeUidFromActiveFolder(idSet, imapTrashFolderName);
        setSelectedUid((curr) => (curr && idSet.has(curr) ? null : curr));
        setSelectedIds(new Set());
        showToast(tRef.current.toastBatchPurged(ids.length));
        void imapDeleteMessages(token, imapTrashFolderName, ids).catch(() => {
          showToast(tRef.current.imapSyncFailedToast, 'error');
        });
        return;
      }
      if (imapTrashFolderName && activeImapFolderName !== imapTrashFolderName) {
        removeUidFromActiveFolder(idSet, activeImapFolderName);
        setSelectedUid((curr) => (curr && idSet.has(curr) ? null : curr));
        setSelectedIds(new Set());
        showToast(tRef.current.toastBatchDeleted(ids.length));
        void imapMoveMessages(token, activeImapFolderName, imapTrashFolderName, ids).catch(() => {
          showToast(tRef.current.imapSyncFailedToast, 'error');
        });
        return;
      }
    }

    if (activeFolder === 'trash') {
      // Permanently hide locally only (POP3 remains strictly read-only)
      setPurgedUids((prev) => Array.from(new Set([...prev, ...ids])));
      setDeletedUids((prev) => prev.filter((uid) => !idSet.has(uid)));
      setSelectedUid((curr) => (curr && idSet.has(curr) ? null : curr));
      setSelectedIds(new Set());
      showToast(tRef.current.toastBatchPurged(ids.length));
      return;
    }
    setDeletedUids((prev) => Array.from(new Set([...prev, ...ids])));
    setSelectedUid((curr) => (curr && idSet.has(curr) ? null : curr));
    setSelectedIds(new Set());
    showToast(tRef.current.toastBatchDeleted(ids.length));
  }, [
    activeFolder,
    useImapServerSent,
    selectedIds,
    token,
    isImapWritable,
    activeImapFolderName,
    imapTrashFolderName,
    removeUidFromActiveFolder,
    showToast,
  ]);

  const handleBatchRestore = useCallback(() => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setIsSelectionMode(false);
    if (token && isImapWritable && activeFolder === 'trash' && imapTrashFolderName) {
      removeUidFromActiveFolder(idSet, imapTrashFolderName);
      setSelectedUid((curr) => (curr && idSet.has(curr) ? null : curr));
      setSelectedIds(new Set());
      showToast(tRef.current.toastBatchRestored(ids.length));
      void imapMoveMessages(token, imapTrashFolderName, 'INBOX', ids).catch(() => {
        showToast(tRef.current.imapSyncFailedToast, 'error');
      });
      return;
    }
    setDeletedUids((prev) => prev.filter((uid) => !idSet.has(uid)));
    setSelectedUid((curr) => (curr && idSet.has(curr) ? null : curr));
    setSelectedIds(new Set());
    showToast(tRef.current.toastBatchRestored(ids.length));
  }, [
    selectedIds,
    token,
    isImapWritable,
    activeFolder,
    imapTrashFolderName,
    removeUidFromActiveFolder,
    showToast,
  ]);

  const handleBatchForward = useCallback(async () => {
    if (selectedIds.size === 0 || isPreparingBatchForward) return;
    const tr = tRef.current;

    if (activeFolder === 'drafts') {
      const picked = visibleDrafts.filter((d) => selectedIds.has(d.id));
      if (picked.length === 0) return;
      const firstTitle = picked[0].subject || tr.noSubject;
      const baseSubject = /^fwd?:/i.test(firstTitle) ? firstTitle : `Fwd: ${firstTitle}`;
      const subject = picked.length === 1 ? baseSubject : `${baseSubject} (+${picked.length - 1})`;
      const body = picked
        .map(
          (d) =>
            `\n\n${tr.quoteForwardHeader}\n${tr.quoteFromLabel}${serverConfig.email}\n${tr.quoteTimeLabel}${formatFullDateTime(d.updatedAt)}\n${tr.quoteSubjectLabel}${d.subject || tr.noSubject}\n\n${d.body || ''}`
        )
        .join('\n');
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      setComposeDraft({ mode: 'forward', to: '', cc: '', subject, body });
      return;
    }

    if (activeFolder === 'sent' && !useImapServerSent) {
      const picked = visibleSentMessages.filter((s) => selectedIds.has(s.id));
      if (picked.length === 0) return;
      const firstTitle = picked[0].subject || tr.noSubject;
      const baseSubject = /^fwd?:/i.test(firstTitle) ? firstTitle : `Fwd: ${firstTitle}`;
      const subject = picked.length === 1 ? baseSubject : `${baseSubject} (+${picked.length - 1})`;
      const body = picked
        .map(
          (s) =>
            `\n\n${tr.quoteForwardHeader}\n${tr.quoteFromLabel}${serverConfig.email}\n${tr.toLabel}${s.to.join(', ')}\n${tr.quoteTimeLabel}${formatFullDateTime(s.dateIso)}\n${tr.quoteSubjectLabel}${s.subject || tr.noSubject}\n\n${s.body || ''}`
        )
        .join('\n');
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      setComposeDraft({ mode: 'forward', to: '', cc: '', subject, body });
      return;
    }

    if (!token) return;
    const picked = visibleMessages.filter((m) => selectedIds.has(m.uid));
    if (picked.length === 0) return;

    setIsPreparingBatchForward(true);
    try {
      const resolved: MailDetail[] = [];
      const fetchedMap: Record<string, MailDetail> = {};
      for (const msg of picked) {
        const folder = msg.folder || activeImapFolderName || undefined;
        const cacheKey = detailCacheKey(folder, msg.uid);
        const cached = detailCacheRef.current[cacheKey];
        if (cached) {
          resolved.push(cached);
        } else {
          const { message } = await fetchMessageDetail(token, msg.msgNum, msg.uid, folder);
          fetchedMap[cacheKey] = message;
          resolved.push(message);
        }
      }
      if (Object.keys(fetchedMap).length > 0) {
        setDetailCache((prev) => ({ ...prev, ...fetchedMap }));
      }
      if (resolved.length === 1) {
        setSelectedIds(new Set());
        setIsSelectionMode(false);
        handleForward(resolved[0]);
        return;
      }
      const firstTitle = resolved[0].subject || tr.noSubject;
      const baseSubject = /^fwd?:/i.test(firstTitle) ? firstTitle : `Fwd: ${firstTitle}`;
      const subject = `${baseSubject} (+${resolved.length - 1})`;
      const body = resolved
        .map(
          (d) =>
            `\n\n${tr.quoteForwardHeader}\n${tr.quoteFromLabel}${formatAddressFull(d.from)}\n${tr.quoteTimeLabel}${formatFullDateTime(d.dateIso)}\n${tr.quoteSubjectLabel}${d.subject || tr.noSubject}\n\n${d.textBody || d.snippet || ''}`
        )
        .join('\n');
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      setComposeDraft({ mode: 'forward', to: '', cc: '', subject, body });
    } catch {
      showToast(tr.forwardBatchFailed, 'error');
    } finally {
      setIsPreparingBatchForward(false);
    }
  }, [
    selectedIds,
    isPreparingBatchForward,
    activeFolder,
    useImapServerSent,
    activeImapFolderName,
    visibleDrafts,
    visibleSentMessages,
    visibleMessages,
    serverConfig.email,
    token,
    handleForward,
    showToast,
  ]);

  return (
    <I18nContext.Provider value={i18nValue}>
      {isRestoringSession ? (
        <div className="h-screen w-screen flex flex-col items-center justify-center bg-[#F8F9FB] text-[#0F172A] gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F172A] dark:bg-[#2563EB] text-white flex items-center justify-center font-display font-bold text-sm">
            OTO
          </div>
          <p className="text-xs text-[#64748B]">{t.restoringSession}</p>
        </div>
      ) : !token ? (
        <>
          <SignInPortal
            initialConfig={serverConfig}
            prefs={appPrefs}
            isDark={isDark}
            onChangePrefs={updateAppPrefs}
            onAuthenticated={handleAuthenticated}
          />
          <OfflineIndicator />
        </>
      ) : (
        <div className="h-screen w-screen overflow-hidden flex bg-[#F8F9FB] text-[#0F172A]">
          {/* Left Navigation Rail */}
          <MailSidebar
            config={serverConfig}
            savedAccounts={savedAccounts}
            activeFolder={activeFolder}
            imapFolders={imapFolders}
            unreadCount={unreadCount}
            starredCount={starredCount}
            draftsCount={drafts.length}
            sentCount={sentDisplayCount}
            outboxSendingCount={outboxSendingCount}
            outboxFailedCount={outboxFailedCount}
            trashCount={trashCount}
            contactsCount={contacts.length}
            mobileOpen={mobileMenuOpen}
            isDark={isDark}
            fontSize={appPrefs.fontSize}
            onToggleThemeQuick={handleToggleThemeQuick}
            onChangeFontSizeQuick={handleChangeFontSizeQuick}
            onCloseMobile={handleCloseMobileMenu}
            onSelectFolder={handleSelectFolder}
            onCompose={handleOpenComposeBlank}
            onOpenSettings={handleOpenAppearanceSettings}
            onOpenAddAccount={() => setSettingsTab('accounts')}
            onSwitchAccount={(accId) => void handleSwitchAccount(accId)}
            onLogout={handleLogout}
          />

          {activeFolder === 'contacts' ? (
            <ContactsPane
              contacts={contacts}
              onOpenMobileMenu={handleOpenMobileMenu}
              onComposeTo={openNewCompose}
              onAddContact={(email, name, note) => {
                setContacts((prev) => upsertManualContact(prev, email, name, note));
                showToast(t.toastContactSaved(name || email));
              }}
              onDeleteContact={(email) => {
                setContacts((prev) => removeContact(prev, email));
                showToast(t.toastContactRemoved(email));
              }}
            />
          ) : (
            <>
              {/* Middle Message List */}
              <MailListPane
                folder={activeFolder}
                folderDisplayTitle={activeFolderDisplayTitle}
                useServerSentList={useImapServerSent}
                showServerPagination={
                  activeFolder === 'inbox' ||
                  activeFolder.startsWith('imap:') ||
                  (activeFolder === 'sent' && useImapServerSent) ||
                  (activeFolder === 'trash' && useImapServerTrash)
                }
                messages={visibleMessages}
                drafts={visibleDrafts}
                sentMessages={visibleSentMessages}
                loadedTotalCount={activeFolderSourceMessages.length}
                totalServerCount={totalServerCount}
                hasMoreServerMessages={hasMoreServerMessages}
                remainingServerCount={remainingServerCount}
                isLoadingMore={isLoadingMore}
                loadMoreError={loadMoreError}
                selectedUid={selectedUid}
                selectedSentId={selectedSentId}
                selectedIds={selectedIds}
                isSelectionMode={isSelectionMode}
                isPreparingBatchForward={isPreparingBatchForward}
                focusSearchSignal={focusSearchSignal}
                readSet={readSet}
                starredSet={starredSet}
                searchQuery={searchQuery}
                filter={filter}
                isLoading={isInboxLoading}
                errorMessage={inboxError}
                lastSyncedLabel={lastSyncedLabel}
                hasSelection={Boolean(selectedSummary || selectedSent)}
                onOpenMobileMenu={handleOpenMobileMenu}
                onSearchChange={setSearchQuery}
                onFilterChange={setFilter}
                onRefresh={handleRefreshInbox}
                onLoadMore={handleLoadMoreOlder}
                onSelectMessage={handleSelectMessage}
                onSelectSent={handleSelectSent}
                onRetrySent={handleRetrySent}
                onEditFailedSent={handleEditFailedSent}
                onOpenDraft={handleOpenDraft}
                onDeleteDraft={handleDeleteDraft}
                onToggleStar={handleToggleStar}
                onDeleteMessageLocal={handleDeleteMessageLocal}
                onRestoreMessageLocal={handleRestoreMessageLocal}
                onRestoreAllTrash={handleRestoreAllTrash}
                onEnterSelectionMode={handleEnterSelectionMode}
                onToggleSelectItem={handleToggleSelectItem}
                onToggleSelectGroup={handleToggleSelectGroup}
                onToggleSelectAllVisible={handleToggleSelectAllVisible}
                onClearSelection={handleClearSelection}
                onBatchMarkRead={handleBatchMarkRead}
                onBatchForward={handleBatchForward}
                onBatchDelete={handleBatchDelete}
                onBatchRestore={handleBatchRestore}
                groupBySubject={appPrefs.groupBySubject}
                onToggleGroupBySubject={handleToggleGroupBySubject}
                onOpenSettings={handleOpenServerSettings}
              />

              {/* Right Reading Pane */}
              <MailReaderPane
                token={token}
                selectedSummary={selectedSummary}
                detail={selectedDetail}
                selectedSent={selectedSent}
                isLoadingDetail={isDetailLoading}
                detailError={detailError}
                isStarred={selectedSummary ? starredSet.has(selectedSummary.uid) : false}
                isRead={selectedSummary ? readSet.has(selectedSummary.uid) : true}
                isDeletedLocal={
                  selectedSummary
                    ? activeFolder === 'trash' || deletedSet.has(selectedSummary.uid)
                    : false
                }
                downloadingIndex={downloadingAttIdx}
                isDark={isDark}
                readerBodyFontPx={readerBodyFontPx}
                onBackMobile={handleBackMobile}
                onRetryDetail={handleRetryDetail}
                onReply={handleReply}
                onForward={handleForward}
                onToggleStar={handleToggleStar}
                onToggleRead={handleToggleRead}
                onDeleteLocal={handleDeleteMessageLocal}
                onRestoreLocal={handleRestoreMessageLocal}
                onDownloadAttachment={handleDownloadAttachment}
                onRetrySent={handleRetrySent}
                onEditFailedSent={handleEditFailedSent}
                onOpenSettings={handleOpenServerSettings}
              />
            </>
          )}

          {/* Compose Drawer */}
          {composeDraft && (
            <ComposeDrawer
              config={serverConfig}
              contacts={contacts}
              initialDraft={composeDraft}
              onClose={() => setComposeDraft(null)}
              onSaveDraft={handleSaveDraft}
              onQueueSend={handleQueueSend}
              onOpenSettings={() => setSettingsTab('server')}
            />
          )}

          {/* Preferences, Optional Push & Server Settings Modal */}
          {settingsTab && (
            <SettingsModal
              token={token}
              config={serverConfig}
              initialTab={settingsTab}
              prefs={appPrefs}
              savedAccounts={savedAccounts}
              onChangePrefs={updateAppPrefs}
              onClose={() => setSettingsTab(null)}
              onUpdated={(nextConfig, count) => {
                setServerConfig(nextConfig);
                setTotalServerCount(count);
                setDetailCache({});
                setFolderMessages({});
                setActiveFolder('inbox');
                if (isNativeMailApp() && nextConfig.incomingProtocol === 'IMAP') {
                  void loadImapFoldersSafe(token);
                } else {
                  setImapFolders([]);
                }
                void syncInbox(token, nextConfig.email, nextConfig.fetchLimit, true, 'replace');
              }}
              onSwitchAccount={handleSwitchAccount}
              onRemoveAccount={handleRemoveAccount}
              onAccountAdded={handleAuthenticated}
              onToast={showToast}
            />
          )}

          {/* Subtle Floating Toast */}
          {toast && (
            <div
              role="status"
              aria-live="polite"
              className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl border shadow-lg text-xs font-medium flex items-center gap-2.5 ${
                toast.tone === 'error'
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                  : 'bg-white border-[#E5E7EB] text-[#0F172A]'
              }`}
            >
              {toast.tone === 'error' ? (
                <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
              )}
              <span className="leading-snug">{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label={t.closeNotification}
                className="p-0.5 text-[#94A3B8] hover:text-[#475569] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <OfflineIndicator />
        </div>
      )}
    </I18nContext.Provider>
  );
}
