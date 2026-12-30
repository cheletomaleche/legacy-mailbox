import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FileText,
  Forward,
  Inbox,
  Layers,
  Loader2,
  Mail,
  MailOpen,
  Menu,
  Minus,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { DraftMailRecord, MailSummary, SentMailRecord } from '../types/mail';
import {
  formatAddressLabel,
  formatListDate,
  groupItemsByDateSection,
  groupMessagesBySubjectThread,
  type MailThreadGroup,
} from '../lib/format';
import { useI18n } from '../lib/i18n';
import type { MailFolder } from './MailSidebar';

export type InboxFilter = 'all' | 'unread' | 'attachments';

const PULL_THRESHOLD_PX = 46;
const MAX_PULL_PX = 84;
const REFRESH_HOLD_PX = 52;
const LONG_PRESS_MS = 380;
const LONG_PRESS_MOVE_TOLERANCE_PX = 16;
const PULL_ACTIVATE_DY_PX = 12;

interface MailListPaneProps {
  folder: MailFolder;
  folderDisplayTitle?: string;
  useServerSentList?: boolean;
  showServerPagination?: boolean;
  messages: MailSummary[];
  drafts: DraftMailRecord[];
  sentMessages: SentMailRecord[];
  loadedTotalCount: number;
  totalServerCount: number | null;
  hasMoreServerMessages: boolean;
  remainingServerCount: number;
  isLoadingMore: boolean;
  loadMoreError: string | null;
  selectedUid: string | null;
  selectedSentId: string | null;
  selectedIds: Set<string>;
  isSelectionMode: boolean;
  isPreparingBatchForward: boolean;
  focusSearchSignal: number;
  readSet: Set<string>;
  starredSet: Set<string>;
  searchQuery: string;
  filter: InboxFilter;
  isLoading: boolean;
  errorMessage: string | null;
  lastSyncedLabel: string | null;
  hasSelection: boolean;
  groupBySubject: boolean;
  onToggleGroupBySubject: () => void;
  onOpenMobileMenu: () => void;
  onSearchChange: (q: string) => void;
  onFilterChange: (f: InboxFilter) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onSelectMessage: (msg: MailSummary) => void;
  onSelectSent: (sent: SentMailRecord) => void;
  onRetrySent: (sent: SentMailRecord) => void;
  onEditFailedSent: (sent: SentMailRecord) => void;
  onOpenDraft: (draft: DraftMailRecord) => void;
  onDeleteDraft: (draftId: string) => void;
  onToggleStar: (uid: string) => void;
  onDeleteMessageLocal: (uid: string) => void;
  onRestoreMessageLocal: (uid: string) => void;
  onRestoreAllTrash: () => void;
  onEnterSelectionMode: () => void;
  onToggleSelectItem: (id: string) => void;
  onToggleSelectGroup: (ids: string[]) => void;
  onToggleSelectAllVisible: () => void;
  onClearSelection: () => void;
  onBatchMarkRead: (seen: boolean) => void;
  onBatchForward: () => void;
  onBatchDelete: () => void;
  onBatchRestore: () => void;
  onOpenSettings: () => void;
}

export const MailListPane = memo(function MailListPane({
  folder,
  folderDisplayTitle,
  useServerSentList = false,
  showServerPagination,
  messages,
  drafts,
  sentMessages,
  loadedTotalCount,
  totalServerCount,
  hasMoreServerMessages,
  remainingServerCount,
  isLoadingMore,
  loadMoreError,
  selectedUid,
  selectedSentId,
  selectedIds,
  isSelectionMode,
  isPreparingBatchForward,
  focusSearchSignal,
  readSet,
  starredSet,
  searchQuery,
  filter,
  isLoading,
  errorMessage,
  lastSyncedLabel,
  hasSelection,
  groupBySubject,
  onToggleGroupBySubject,
  onOpenMobileMenu,
  onSearchChange,
  onFilterChange,
  onRefresh,
  onLoadMore,
  onSelectMessage,
  onSelectSent,
  onRetrySent,
  onEditFailedSent,
  onOpenDraft,
  onDeleteDraft,
  onToggleStar,
  onDeleteMessageLocal,
  onRestoreMessageLocal,
  onRestoreAllTrash,
  onEnterSelectionMode,
  onToggleSelectItem,
  onToggleSelectGroup,
  onToggleSelectAllVisible,
  onClearSelection,
  onBatchMarkRead,
  onBatchForward,
  onBatchDelete,
  onBatchRestore,
  onOpenSettings,
}: MailListPaneProps) {
  const { t, locale } = useI18n();
  const isSelecting = isSelectionMode || selectedIds.size > 0;
  const isSelectingRef = useRef(isSelecting);
  isSelectingRef.current = isSelecting;

  const [expandedThreads, setExpandedThreads] = useState<Set<string>>(() => new Set());
  const toggleThreadExpanded = useCallback((threadKey: string) => {
    setExpandedThreads((prev) => {
      const next = new Set(prev);
      if (next.has(threadKey)) {
        next.delete(threadKey);
      } else {
        next.add(threadKey);
      }
      return next;
    });
  }, []);

  const draftGroups = useMemo(
    () => groupItemsByDateSection(drafts, (d) => d.updatedAt, locale),
    [drafts, locale]
  );
  const sentGroups = useMemo(
    () => groupItemsByDateSection(sentMessages, (s) => s.dateIso, locale),
    [sentMessages, locale]
  );
  const threadList = useMemo<MailThreadGroup[]>(() => {
    if (groupBySubject) {
      return groupMessagesBySubjectThread(messages, readSet, starredSet, t.unknownSender);
    }
    return messages.map((msg) => ({
      threadKey: `uid:${msg.uid}`,
      latest: msg,
      messages: [msg],
      participants: [formatAddressLabel(msg.from, t.unknownSender)],
      unreadCount: readSet.has(msg.uid) ? 0 : 1,
      hasAttachments: Boolean(msg.hasAttachments),
      hasStarred: starredSet.has(msg.uid),
    }));
  }, [groupBySubject, messages, readSet, starredSet, t.unknownSender]);

  const messageDateGroups = useMemo(
    () => groupItemsByDateSection(threadList, (g) => g.latest.dateIso, locale),
    [threadList, locale]
  );

  const renderDateSectionHeader = (label: string, count: number, isToday: boolean) => (
    <div
      className={`sticky top-0 z-10 px-4 py-1.5 flex items-center justify-between text-xs backdrop-blur-xs select-none border-b ${
        isToday
          ? 'bg-blue-50/95 text-blue-700 border-blue-200/80 dark:bg-[#172554]/95 dark:text-blue-300 dark:border-blue-900/80 font-semibold'
          : 'bg-slate-100/95 text-slate-600 border-slate-200/80 dark:bg-slate-900/95 dark:text-slate-400 dark:border-slate-800 font-medium'
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {isToday && (
          <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" />
        )}
        <span className="truncate">{label}</span>
      </div>
      <span className="tabular-nums opacity-75 shrink-0 ml-2">{count}</span>
    </div>
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (focusSearchSignal > 0) {
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
    }
  }, [focusSearchSignal]);

  // Unified Pointer + ContextMenu long-press multi-select (supports finger touch, stylus pen, and mouse;
  // deduplicates Android WebView's ~500ms contextmenu so it never double-toggles selection off)
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{
    x: number;
    y: number;
    itemId: string;
    pointerId: number;
  } | null>(null);
  const longPressFiredRef = useRef<{ itemId: string; at: number } | null>(null);
  const suppressClickRef = useRef<{ itemId: string; until: number } | null>(null);
  const [pressingId, setPressingId] = useState<string | null>(null);

  const cancelLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    setPressingId(null);
  }, []);

  const cancelLongPress = useCallback(() => {
    cancelLongPressTimer();
    longPressOriginRef.current = null;
  }, [cancelLongPressTimer]);

  useEffect(() => () => cancelLongPress(), [cancelLongPress]);

  const triggerLongPress = useCallback(
    (itemId: string, groupIds?: string[]) => {
      cancelLongPressTimer();
      const now = Date.now();
      const prev = longPressFiredRef.current;
      if (prev && prev.itemId === itemId && now - prev.at < 1500) {
        return;
      }
      longPressFiredRef.current = { itemId, at: now };
      suppressClickRef.current = { itemId, until: now + 1000 };
      try {
        navigator.vibrate?.(20);
      } catch {
        // Ignore unsupported vibrate
      }
      if (groupIds && groupIds.length > 1) {
        onToggleSelectGroup(groupIds);
      } else {
        onToggleSelectItem(itemId);
      }
    },
    [cancelLongPressTimer, onToggleSelectGroup, onToggleSelectItem]
  );

  const makeRowLongPressProps = (itemId: string, groupIds?: string[]) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (!e.isPrimary) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button')) return;
      cancelLongPressTimer();
      longPressFiredRef.current = null;
      longPressOriginRef.current = {
        x: e.clientX,
        y: e.clientY,
        itemId,
        pointerId: e.pointerId,
      };
      setPressingId(itemId);
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        triggerLongPress(itemId, groupIds);
      }, LONG_PRESS_MS);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const origin = longPressOriginRef.current;
      if (!origin || origin.pointerId !== e.pointerId) return;
      if (
        Math.abs(e.clientX - origin.x) > LONG_PRESS_MOVE_TOLERANCE_PX ||
        Math.abs(e.clientY - origin.y) > LONG_PRESS_MOVE_TOLERANCE_PX
      ) {
        cancelLongPress();
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const origin = longPressOriginRef.current;
      if (origin && origin.pointerId !== e.pointerId) return;
      cancelLongPressTimer();
      const fired = longPressFiredRef.current;
      if (fired && fired.itemId === itemId) {
        suppressClickRef.current = { itemId, until: Date.now() + 450 };
      }
      longPressOriginRef.current = null;
    },
    onPointerCancel: () => {
      cancelLongPressTimer();
      const fired = longPressFiredRef.current;
      if (fired && fired.itemId === itemId) {
        suppressClickRef.current = { itemId, until: Date.now() + 450 };
      }
      longPressOriginRef.current = null;
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const fired = longPressFiredRef.current;
      if (fired && fired.itemId === itemId && Date.now() - fired.at < 1500) {
        return;
      }
      triggerLongPress(itemId, groupIds);
    },
  });

  const handleRowActivate = (itemId: string, openAction: () => void, groupIds?: string[]) => {
    const suppressed = suppressClickRef.current;
    if (suppressed && suppressed.itemId === itemId && Date.now() < suppressed.until) {
      suppressClickRef.current = null;
      return;
    }
    suppressClickRef.current = null;
    if (isSelecting) {
      if (groupIds && groupIds.length > 1) {
        onToggleSelectGroup(groupIds);
      } else {
        onToggleSelectItem(itemId);
      }
      return;
    }
    openAction();
  };

  // Pull-to-refresh refs & phase (intercepts immediately on first downward touchmove so Android WebView never hijacks)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const listWrapRef = useRef<HTMLDivElement | null>(null);
  const pullIndicatorRef = useRef<HTMLDivElement | null>(null);
  const clearTransformTimerRef = useRef<number | null>(null);
  const safetyCollapseTimerRef = useRef<number | null>(null);
  const isLoadingRef = useRef(isLoading);
  isLoadingRef.current = isLoading;
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const pullPhaseRef = useRef<'idle' | 'pulling' | 'ready' | 'refreshing'>('idle');
  const [pullPhase, setPullPhase] = useState<'idle' | 'pulling' | 'ready' | 'refreshing'>('idle');

  const setPhase = useCallback((next: 'idle' | 'pulling' | 'ready' | 'refreshing') => {
    if (pullPhaseRef.current !== next) {
      pullPhaseRef.current = next;
      setPullPhase(next);
    }
  }, []);

  const applyPullVisual = useCallback((offsetPx: number, animate: boolean) => {
    if (clearTransformTimerRef.current !== null) {
      window.clearTimeout(clearTransformTimerRef.current);
      clearTransformTimerRef.current = null;
    }
    const wrap = listWrapRef.current;
    const indicator = pullIndicatorRef.current;
    if (wrap) {
      wrap.style.transition = animate ? 'transform 180ms ease-out' : 'none';
      wrap.style.transform = offsetPx > 0 ? `translate3d(0, ${offsetPx}px, 0)` : 'translate3d(0, 0, 0)';
      if (offsetPx === 0) {
        clearTransformTimerRef.current = window.setTimeout(() => {
          if (listWrapRef.current && pullPhaseRef.current === 'idle') {
            listWrapRef.current.style.transform = '';
            listWrapRef.current.style.transition = '';
          }
        }, 200);
      }
    }
    if (indicator) {
      indicator.style.transition = animate
        ? 'transform 180ms ease-out, opacity 180ms ease-out'
        : 'none';
      indicator.style.opacity = offsetPx > 0 ? String(Math.min(1, offsetPx / 28)) : '0';
      const indY = Math.min(offsetPx, REFRESH_HOLD_PX) - REFRESH_HOLD_PX;
      indicator.style.transform = `translate3d(0, ${indY}px, 0)`;
    }
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    let tracking = false;
    let activePull = false;
    let startY = 0;
    let startX = 0;
    let pullDist = 0;

    const onTouchStart = (e: TouchEvent) => {
      if (
        e.touches.length !== 1 ||
        isSelectingRef.current ||
        isLoadingRef.current ||
        pullPhaseRef.current === 'refreshing' ||
        el.scrollTop > 1
      ) {
        tracking = false;
        activePull = false;
        return;
      }
      tracking = true;
      activePull = false;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      pullDist = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1 || isSelectingRef.current) return;
      if (!activePull && el.scrollTop > 1) {
        tracking = false;
        return;
      }

      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;

      if (!activePull) {
        if (dy < -4) {
          tracking = false;
          return;
        }
        if (Math.abs(dx) > 12 && Math.abs(dx) > dy) {
          tracking = false;
          return;
        }
        // Require deliberate downward drag (> 12px) before engaging pull-to-refresh
        // so tiny finger micro-jitter during long-press never aborts multi-select
        if (dy > PULL_ACTIVATE_DY_PX && dy > Math.abs(dx) * 1.15 && el.scrollTop <= 1) {
          activePull = true;
          cancelLongPress();
        } else {
          return;
        }
      }

      const effectiveDy = dy - PULL_ACTIVATE_DY_PX;
      if (effectiveDy <= 0) {
        pullDist = 0;
        applyPullVisual(0, false);
        setPhase('idle');
        return;
      }

      if (e.cancelable) {
        e.preventDefault();
      }
      pullDist = Math.min(MAX_PULL_PX, Math.round(effectiveDy * 0.62));
      applyPullVisual(pullDist, false);
      setPhase(pullDist >= PULL_THRESHOLD_PX ? 'ready' : 'pulling');
    };

    const onTouchFinish = () => {
      if (!tracking) return;
      tracking = false;
      if (!activePull) return;
      activePull = false;

      if (pullDist >= PULL_THRESHOLD_PX && !isLoadingRef.current) {
        setPhase('refreshing');
        applyPullVisual(REFRESH_HOLD_PX, true);
        try {
          navigator.vibrate?.(12);
        } catch {
          // Ignore unsupported vibrate
        }
        onRefreshRef.current();
        if (safetyCollapseTimerRef.current !== null) {
          window.clearTimeout(safetyCollapseTimerRef.current);
        }
        safetyCollapseTimerRef.current = window.setTimeout(() => {
          if (!isLoadingRef.current && pullPhaseRef.current === 'refreshing') {
            setPhase('idle');
            applyPullVisual(0, true);
          }
        }, 500);
      } else {
        setPhase('idle');
        applyPullVisual(0, true);
      }
      pullDist = 0;
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchFinish, { passive: true });
    el.addEventListener('touchcancel', onTouchFinish, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchFinish);
      el.removeEventListener('touchcancel', onTouchFinish);
      if (clearTransformTimerRef.current !== null) {
        window.clearTimeout(clearTransformTimerRef.current);
      }
      if (safetyCollapseTimerRef.current !== null) {
        window.clearTimeout(safetyCollapseTimerRef.current);
      }
    };
  }, [applyPullVisual, setPhase, cancelLongPress]);

  useEffect(() => {
    if (!isLoading && pullPhaseRef.current === 'refreshing') {
      setPhase('idle');
      applyPullVisual(0, true);
    }
  }, [isLoading, applyPullVisual, setPhase]);

  const folderTitles: Record<string, string> = {
    inbox: t.folderInbox,
    starred: t.folderStarred,
    drafts: t.folderDrafts,
    sent: t.folderSent,
    trash: t.folderTrash,
    contacts: t.folderContacts,
  };
  const resolvedFolderTitle =
    folderDisplayTitle ||
    folderTitles[folder] ||
    (folder.startsWith('imap:') ? folder.slice(5) : folder);

  const isSentFolder = folder === 'sent' && !useServerSentList;
  const isDraftsFolder = folder === 'drafts';
  const isTrashFolder = folder === 'trash';
  const canPaginateServer =
    typeof showServerPagination === 'boolean' ? showServerPagination : folder === 'inbox';
  const listCount = isSentFolder
    ? sentMessages.length
    : isDraftsFolder
      ? drafts.length
      : messages.length;
  const allVisibleSelected = listCount > 0 && selectedIds.size >= listCount;
  const nextBatchSize = Math.min(50, Math.max(1, remainingServerCount || 50));

  const renderSelectBadge = (checked: boolean, partial = false) =>
    isSelecting ? (
      <span
        aria-hidden="true"
        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
          checked || partial
            ? 'bg-[#2563EB] border-[#2563EB] text-white'
            : 'border-[#CBD5E1] bg-white text-transparent'
        }`}
      >
        {partial && !checked ? (
          <Minus className="w-3 h-3 stroke-[3]" />
        ) : (
          <Check className="w-3 h-3 stroke-[3]" />
        )}
      </span>
    ) : null;

  return (
    <section
      aria-label={t.mailListAria}
      className={`${
        hasSelection ? 'hidden md:flex' : 'flex'
      } flex-col w-full md:w-[348px] xl:w-[380px] shrink-0 h-full bg-white border-r border-[#E5E7EB]`}
    >
      {/* Pane Header / Contextual Multi-Select Action Bar */}
      {isSelecting ? (
        <div className="h-14 px-2.5 border-b border-[#BFDBFE] bg-[#EFF4FF] flex items-center justify-between gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onClearSelection}
              aria-label={t.exitSelectionMode}
              title={t.exitSelectionMode}
              className="p-1.5 rounded-lg text-[#1D4ED8] hover:bg-white/70 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
            <span className="text-xs sm:text-sm font-bold text-[#1D4ED8] tabular-nums whitespace-nowrap">
              {t.selectedCount(selectedIds.size)}
            </span>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={onToggleSelectAllVisible}
              title={allVisibleSelected ? t.deselectAll : t.selectAll}
              className="h-8 px-2 rounded-lg border border-[#BFDBFE] bg-white hover:bg-[#F8F9FB] text-xs font-medium text-[#1D4ED8] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {allVisibleSelected ? (
                <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Square className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{allVisibleSelected ? t.deselectAll : t.selectAll}</span>
            </button>

            {!isDraftsFolder && !isSentFolder && (
              <>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => onBatchMarkRead(true)}
                  title={t.markRead}
                  className="h-8 px-2 rounded-lg border border-[#BFDBFE] bg-white hover:bg-[#F8F9FB] disabled:opacity-45 text-xs font-medium text-[#0F172A] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MailOpen className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                  <span>{t.batchMarkRead}</span>
                </button>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => onBatchMarkRead(false)}
                  title={t.markUnread}
                  className="h-8 px-2 rounded-lg border border-[#BFDBFE] bg-white hover:bg-[#F8F9FB] disabled:opacity-45 text-xs font-medium text-[#0F172A] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                  <span>{t.batchMarkUnread}</span>
                </button>
              </>
            )}

            <button
              type="button"
              disabled={selectedIds.size === 0 || isPreparingBatchForward}
              onClick={onBatchForward}
              title={t.batchForward}
              className="h-8 px-2 rounded-lg border border-[#BFDBFE] bg-white hover:bg-[#F8F9FB] disabled:opacity-45 text-xs font-medium text-[#0F172A] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPreparingBatchForward ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB] shrink-0" />
              ) : (
                <Forward className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
              )}
              <span>{t.batchForward}</span>
            </button>

            {isTrashFolder && (
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={onBatchRestore}
                title={t.batchRestore}
                className="h-8 px-2 rounded-lg border border-[#BFDBFE] bg-white hover:bg-[#F8F9FB] disabled:opacity-45 text-xs font-medium text-[#1D4ED8] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>{t.batchRestore}</span>
              </button>
            )}

            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={onBatchDelete}
              title={t.batchDelete}
              className="h-8 px-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-45 text-white text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>{t.batchDelete}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="h-14 px-3.5 border-b border-[#E5E7EB] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label={t.openFolderMenu}
              className="lg:hidden p-1.5 -ml-1 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1
              style={{ fontSize: 'var(--fs-list-header)' }}
              className="font-display font-bold text-[#0F172A] truncate whitespace-nowrap"
            >
              {resolvedFolderTitle}
            </h1>
            <span
              style={{ fontSize: 'var(--fs-folder-count)' }}
              className="tabular-nums text-[#64748B] shrink-0"
            >
              {listCount}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {listCount > 0 && (
              <button
                type="button"
                onClick={onEnterSelectionMode}
                title={t.multiSelect}
                aria-label={t.multiSelect}
                className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#EFF4FF] hover:border-[#BFDBFE] hover:text-[#1D4ED8] text-xs font-medium text-[#334155] transition-colors flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                <span>{t.multiSelect}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] disabled:opacity-60 text-xs font-medium text-[#334155] transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#2563EB]' : ''}`} />
              <span>{isLoading ? t.syncing : t.refreshInbox}</span>
            </button>
          </div>
        </div>
      )}

      {/* Search & Filter Controls */}
      <div className="p-3 border-b border-[#E5E7EB] space-y-2.5 bg-[#F8F9FB]/60 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={
              isSentFolder
                ? t.searchSentPlaceholder
                : isDraftsFolder
                  ? t.searchDraftsPlaceholder
                  : t.searchInboxPlaceholder
            }
            className="w-full h-9 pl-9 pr-8 rounded-lg border border-[#E5E7EB] bg-white text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label={t.clearSearch}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#94A3B8] hover:text-[#475569] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {!isSentFolder && !isDraftsFolder && !isTrashFolder && (
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 p-0.5 bg-[#E2E8F0]/60 rounded-lg overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: t.filterAll },
                  { id: 'unread', label: t.filterUnread },
                  { id: 'attachments', label: t.filterAttachments },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onFilterChange(tab.id)}
                  className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    filter === tab.id
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onToggleGroupBySubject}
                title={t.threadGroupTitle}
                aria-pressed={groupBySubject}
                className={`h-7 px-2 rounded-lg border text-xs font-medium flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                  groupBySubject
                    ? 'bg-[#EFF4FF] border-[#93C5FD] text-[#1D4ED8] dark:bg-[#1E3A8A]/50 dark:border-[#3B82F6] dark:text-[#93C5FD]'
                    : 'bg-white border-[#E5E7EB] text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>{t.threadGroupToggle}</span>
              </button>
              {lastSyncedLabel && (
                <span className="hidden sm:inline text-[11px] tabular-nums text-[#64748B] truncate max-w-[72px]">
                  {lastSyncedLabel}
                </span>
              )}
            </div>
          </div>
        )}

        {isTrashFolder && (
          <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
            <span className="truncate">{t.trashLocalOnlyBanner}</span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={onRestoreAllTrash}
                className="text-[#2563EB] dark:text-[#60A5FA] hover:underline font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.restoreAll}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Sync Error Notice */}
      {errorMessage && (
        <div className="p-3 border-b border-[#FECACA] bg-[#FEF2F2] text-xs text-[#991B1B] space-y-2 shrink-0">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMessage}</span>
          </div>
          <div className="flex items-center gap-3 pl-6">
            <button
              type="button"
              onClick={onRefresh}
              className="font-semibold text-[#B91C1C] hover:underline cursor-pointer"
            >
              {t.retrySync}
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="font-medium text-[#991B1B] hover:underline cursor-pointer"
            >
              {t.checkServerSettings}
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Message List with Pull-to-Refresh */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-hidden overscroll-y-none relative bg-[#F8F9FB]"
      >
        {/* Pull-to-Refresh Floating Pill Indicator */}
        <div
          ref={pullIndicatorRef}
          aria-live="polite"
          style={{
            height: `${REFRESH_HOLD_PX}px`,
            opacity: 0,
            transform: `translate3d(0, -${REFRESH_HOLD_PX}px, 0)`,
          }}
          className="absolute top-0 inset-x-0 z-20 pointer-events-none flex items-center justify-center select-none"
        >
          <div className="px-3.5 py-1.5 rounded-full bg-white border border-[#E5E7EB] shadow-sm flex items-center gap-2 text-xs font-medium text-[#334155]">
            {pullPhase === 'refreshing' ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
            ) : (
              <ArrowDown
                className={`w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0 transition-transform duration-150 ${
                  pullPhase === 'ready' ? 'rotate-180' : ''
                }`}
              />
            )}
            <span>
              {pullPhase === 'refreshing'
                ? t.syncing
                : pullPhase === 'ready'
                  ? t.releaseToSync
                  : t.pullToSync}
            </span>
          </div>
        </div>

        <div
          ref={listWrapRef}
          className="min-h-full flex flex-col bg-white"
        >
          {isLoading && listCount === 0 ? (
            <div className="divide-y divide-[#E5E7EB]/80">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="px-4 py-3.5 space-y-2 animate-pulse">
                  <div className="flex items-center justify-between gap-3">
                    <div className="h-3.5 w-32 bg-[#E2E8F0] dark:bg-[#1E293B] rounded" />
                    <div className="h-3 w-12 bg-[#E2E8F0] dark:bg-[#1E293B] rounded" />
                  </div>
                  <div className="h-4 w-5/6 bg-[#E2E8F0] dark:bg-[#1E293B] rounded" />
                  <div className="h-3 w-2/3 bg-[#F1F5F9] dark:bg-[#1E293B]/60 rounded" />
                </div>
              ))}
            </div>
          ) : isDraftsFolder ? (
            drafts.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <FileText className="w-8 h-8 text-[#CBD5E1] mb-3" />
                <p className="text-sm font-medium text-[#334155]">
                  {searchQuery ? t.noMatchingDrafts : t.noSavedDrafts}
                </p>
                <p className="text-xs text-[#64748B] mt-1 max-w-[240px] leading-relaxed">
                  {searchQuery ? t.tryClearKeyword : t.draftsEmptyHint}
                </p>
              </div>
            ) : (
              draftGroups.map((group) => (
                <section key={group.key}>
                  {renderDateSectionHeader(group.label, group.items.length, group.isToday)}
                  <div className="divide-y divide-[#E5E7EB]/80">
                    {group.items.map((draft) => {
                      const checked = selectedIds.has(draft.id);
                      const pressing = pressingId === draft.id;
                      return (
                        <div
                          key={draft.id}
                          role="button"
                          tabIndex={0}
                          {...makeRowLongPressProps(draft.id)}
                          onClick={() => handleRowActivate(draft.id, () => onOpenDraft(draft))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleRowActivate(draft.id, () => onOpenDraft(draft));
                            }
                          }}
                          className={`no-touch-callout group px-4 py-3.5 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB] flex items-start gap-3 ${
                            checked
                              ? 'bg-[#EFF4FF]'
                              : pressing
                                ? 'bg-[#EFF4FF]/70'
                                : 'hover:bg-[#F8F9FB]'
                          }`}
                        >
                          {renderSelectBadge(checked)}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span
                                style={{ fontSize: 'var(--fs-list-sender)' }}
                                className="font-medium text-[#0F172A] truncate"
                              >
                                <span className="text-[#D97706] font-semibold mr-1.5">{t.draftBadge}</span>
                                {draft.to || t.noRecipientYet}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-xs tabular-nums text-[#64748B]">
                                  {formatListDate(draft.updatedAt, t.yesterday)}
                                </span>
                                {!isSelecting && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onDeleteDraft(draft.id);
                                    }}
                                    title={t.deleteDraft}
                                    aria-label={t.deleteDraft}
                                    className="p-0.5 rounded text-[#94A3B8] opacity-0 group-hover:opacity-100 hover:text-[#DC2626] transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div
                              style={{ fontSize: 'var(--fs-list-subject)' }}
                              className="font-medium text-[#0F172A] truncate mb-0.5"
                            >
                              {draft.subject || t.noSubject}
                            </div>
                            <div
                              style={{ fontSize: 'var(--fs-list-snippet)' }}
                              className="text-[#64748B] truncate leading-relaxed"
                            >
                              {draft.body.replace(/\s+/g, ' ').trim() || t.draftNoBodyHint}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))
            )
          ) : isSentFolder ? (
            sentMessages.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <Send className="w-8 h-8 text-[#CBD5E1] mb-3" />
                <p className="text-sm font-medium text-[#334155]">{t.noSentYet}</p>
                <p className="text-xs text-[#64748B] mt-1 max-w-[240px] leading-relaxed">
                  {t.sentEmptyHint}
                </p>
              </div>
            ) : (
              sentGroups.map((group) => (
                <section key={group.key}>
                  {renderDateSectionHeader(group.label, group.items.length, group.isToday)}
                  <div className="divide-y divide-[#E5E7EB]/80">
                    {group.items.map((sent) => {
                      const active = selectedSentId === sent.id;
                      const checked = selectedIds.has(sent.id);
                      const pressing = pressingId === sent.id;
                      const isSendingOut = sent.status === 'sending';
                      const isFailedOut = sent.status === 'failed';
                      return (
                        <div
                          key={sent.id}
                          role="button"
                          tabIndex={0}
                          {...makeRowLongPressProps(sent.id)}
                          onClick={() => handleRowActivate(sent.id, () => onSelectSent(sent))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleRowActivate(sent.id, () => onSelectSent(sent));
                            }
                          }}
                          className={`no-touch-callout px-4 py-3.5 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB] flex items-start gap-3 ${
                            checked || active
                              ? 'bg-[#EFF4FF]'
                              : pressing
                                ? 'bg-[#EFF4FF]/70'
                                : isFailedOut
                                  ? 'bg-[#FEF2F2]/60 hover:bg-[#FEF2F2]'
                                  : 'hover:bg-[#F8F9FB]'
                          }`}
                        >
                          {renderSelectBadge(checked)}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span
                                style={{ fontSize: 'var(--fs-list-sender)' }}
                                className="font-medium text-[#0F172A] truncate"
                              >
                                {t.recipientPrefix}
                                {sent.to.join(', ')}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {isSendingOut && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#EFF4FF] text-[#1D4ED8] text-[11px] font-semibold">
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    <span>{t.outboxSending}</span>
                                  </span>
                                )}
                                {isFailedOut && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-[11px] font-semibold">
                                    <AlertCircle className="w-3 h-3" />
                                    <span>{t.outboxFailed}</span>
                                  </span>
                                )}
                                <span className="text-xs tabular-nums text-[#64748B]">
                                  {formatListDate(sent.dateIso, t.yesterday)}
                                </span>
                              </div>
                            </div>
                            <div
                              style={{ fontSize: 'var(--fs-list-subject)' }}
                              className="font-medium text-[#0F172A] truncate mb-0.5"
                            >
                              {sent.subject}
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span
                                style={{ fontSize: 'var(--fs-list-snippet)' }}
                                className={`truncate ${
                                  isFailedOut ? 'text-[#B91C1C]' : 'text-[#64748B]'
                                }`}
                              >
                                {isFailedOut && sent.errorMessage
                                  ? sent.errorMessage
                                  : sent.body.replace(/\s+/g, ' ').trim() || t.noBody}
                              </span>
                              {sent.attachmentNames.length > 0 && (
                                <Paperclip className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                              )}
                            </div>
                            {isFailedOut && !isSelecting && (
                              <div className="mt-2 flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onRetrySent(sent);
                                  }}
                                  className="h-7 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium cursor-pointer"
                                >
                                  {t.outboxRetry}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onEditFailedSent(sent);
                                  }}
                                  className="h-7 px-2.5 rounded-md border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#334155] text-xs font-medium cursor-pointer"
                                >
                                  {t.outboxEditAndRetry}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))
            )
          ) : messages.length === 0 && !(folder === 'sent' && sentMessages.some((s) => s.status === 'sending' || s.status === 'failed')) ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              {folder === 'starred' ? (
                <Star className="w-8 h-8 text-[#CBD5E1] mb-3" />
              ) : folder === 'trash' ? (
                <Trash2 className="w-8 h-8 text-[#CBD5E1] mb-3" />
              ) : (
                <Inbox className="w-8 h-8 text-[#CBD5E1] mb-3" />
              )}
              <p className="text-sm font-medium text-[#334155]">
                {searchQuery || filter !== 'all'
                  ? t.noMatchingMail
                  : folder === 'starred'
                    ? t.noStarredMail
                    : folder === 'trash'
                      ? t.trashEmpty
                      : t.inboxEmpty}
              </p>
              <p className="text-xs text-[#64748B] mt-1 max-w-[240px] leading-relaxed">
                {searchQuery || filter !== 'all'
                  ? t.tryClearFilter
                  : folder === 'inbox'
                    ? t.inboxEmptyHint
                    : folder === 'trash'
                      ? t.trashEmptyHint
                      : t.starredEmptyHint}
              </p>
            </div>
          ) : (
            <>
              {/* Active / Failed background outbox items pinned above IMAP server Sent list */}
              {folder === 'sent' &&
                useServerSentList &&
                sentMessages
                  .filter((s) => s.status === 'sending' || s.status === 'failed')
                  .map((sent) => {
                    const isSendingOut = sent.status === 'sending';
                    const isFailedOut = sent.status === 'failed';
                    return (
                      <div
                        key={sent.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectSent(sent)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectSent(sent);
                          }
                        }}
                        className={`px-4 py-3 cursor-pointer border-b border-[#E5E7EB] ${
                          isFailedOut ? 'bg-[#FEF2F2]/70' : 'bg-[#EFF4FF]/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-xs font-medium text-[#0F172A] truncate">
                            {t.recipientPrefix}
                            {sent.to.join(', ')}
                          </span>
                          {isSendingOut ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white text-[#1D4ED8] text-[11px] font-semibold shrink-0">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>{t.outboxSending}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white border border-[#FECACA] text-[#DC2626] text-[11px] font-semibold shrink-0">
                              <AlertCircle className="w-3 h-3" />
                              <span>{t.outboxFailed}</span>
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-medium text-[#0F172A] truncate">{sent.subject}</div>
                        {isFailedOut && (
                          <div className="mt-1.5 space-y-1.5">
                            {sent.errorMessage && (
                              <div className="text-xs text-[#B91C1C] truncate">{sent.errorMessage}</div>
                            )}
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRetrySent(sent);
                                }}
                                className="h-7 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium cursor-pointer"
                              >
                                {t.outboxRetry}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEditFailedSent(sent);
                                }}
                                className="h-7 px-2.5 rounded-md border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#334155] text-xs font-medium cursor-pointer"
                              >
                                {t.outboxEditAndRetry}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

              {messageDateGroups.map((group) => {
                const sectionMessageCount = group.items.reduce(
                  (acc, thread) => acc + thread.messages.length,
                  0
                );
                return (
                  <section key={group.key}>
                    {renderDateSectionHeader(group.label, sectionMessageCount, group.isToday)}
                    <div className="divide-y divide-[#E5E7EB]/80">
                      {group.items.map((thread) => {
                        if (thread.messages.length === 1) {
                          const msg = thread.latest;
                          const active = selectedUid === msg.uid;
                          const checked = selectedIds.has(msg.uid);
                          const pressing = pressingId === msg.uid;
                          const isRead = readSet.has(msg.uid);
                          const isStarred = starredSet.has(msg.uid);
                          return (
                            <div
                              key={msg.uid}
                              role="button"
                              tabIndex={0}
                              {...makeRowLongPressProps(msg.uid)}
                              onClick={() => handleRowActivate(msg.uid, () => onSelectMessage(msg))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleRowActivate(msg.uid, () => onSelectMessage(msg));
                                }
                              }}
                              className={`mail-row-opt no-touch-callout group px-4 py-3.5 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB] flex items-start gap-3 ${
                                checked || active
                                  ? 'bg-[#EFF4FF]'
                                  : pressing
                                    ? 'bg-[#EFF4FF]/70'
                                    : 'hover:bg-[#F8F9FB]'
                              }`}
                            >
                              {renderSelectBadge(checked)}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {!isRead && !isTrashFolder && (
                                      <span
                                        className="w-2 h-2 rounded-full bg-[#2563EB] dark:bg-[#60A5FA] shrink-0"
                                        aria-label={t.unreadAria}
                                      />
                                    )}
                                    <span
                                      style={{ fontSize: 'var(--fs-list-sender)' }}
                                      className={`truncate ${
                                        !isRead && !isTrashFolder
                                          ? 'font-semibold text-[#0F172A]'
                                          : 'font-medium text-[#334155]'
                                      }`}
                                    >
                                      {formatAddressLabel(msg.from, t.unknownSender)}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {msg.hasAttachments && (
                                      <Paperclip
                                        className="w-3.5 h-3.5 text-[#64748B]"
                                        aria-label={t.hasAttachmentAria}
                                      />
                                    )}
                                    <span
                                      className={`text-xs tabular-nums ${
                                        !isRead && !isTrashFolder
                                          ? 'text-[#2563EB] dark:text-[#60A5FA] font-medium'
                                          : 'text-[#64748B]'
                                      }`}
                                    >
                                      {formatListDate(msg.dateIso, t.yesterday)}
                                    </span>
                                    {!isSelecting && (
                                      isTrashFolder ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onRestoreMessageLocal(msg.uid);
                                          }}
                                          title={t.restoreToInbox}
                                          aria-label={t.restoreToInbox}
                                          className="p-0.5 rounded text-[#64748B] hover:text-[#2563EB] transition-colors cursor-pointer"
                                        >
                                          <RotateCcw className="w-3.5 h-3.5" />
                                        </button>
                                      ) : (
                                        <>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onToggleStar(msg.uid);
                                            }}
                                            aria-label={isStarred ? t.unstar : t.star}
                                            className={`p-0.5 rounded transition-colors cursor-pointer ${
                                              isStarred
                                                ? 'text-[#D97706]'
                                                : 'text-[#CBD5E1] opacity-0 group-hover:opacity-100 hover:text-[#64748B]'
                                            }`}
                                          >
                                            <Star className={`w-3.5 h-3.5 ${isStarred ? 'fill-current' : ''}`} />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onDeleteMessageLocal(msg.uid);
                                            }}
                                            title={t.deleteLocalTitle}
                                            aria-label={t.deleteLocalAria}
                                            className="p-0.5 rounded text-[#CBD5E1] opacity-0 group-hover:opacity-100 hover:text-[#DC2626] transition-colors cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </>
                                      )
                                    )}
                                  </div>
                                </div>

                                <div
                                  style={{ fontSize: 'var(--fs-list-subject)' }}
                                  className={`truncate mb-0.5 ${
                                    !isRead && !isTrashFolder
                                      ? 'font-semibold text-[#0F172A]'
                                      : 'font-normal text-[#1E293B]'
                                  }`}
                                >
                                  {msg.subject}
                                </div>

                                <div
                                  style={{ fontSize: 'var(--fs-list-snippet)' }}
                                  className="text-[#64748B] truncate leading-relaxed"
                                >
                                  {msg.snippet}
                                </div>
                              </div>
                            </div>
                          );
                        }

                        // Multi-message subject conversation thread
                        const threadUids = thread.messages.map((m) => m.uid);
                        const allChecked = threadUids.every((uid) => selectedIds.has(uid));
                        const someChecked = !allChecked && threadUids.some((uid) => selectedIds.has(uid));
                        const isExpanded = expandedThreads.has(thread.threadKey);
                        const hasUnread = thread.unreadCount > 0 && !isTrashFolder;
                        const containsActive = thread.messages.some((m) => m.uid === selectedUid);
                        const pressing = pressingId === thread.threadKey;
                        const participantsLabel =
                          thread.participants.length <= 2
                            ? thread.participants.join(', ')
                            : `${thread.participants.slice(0, 2).join(', ')} +${thread.participants.length - 2}`;

                        return (
                          <div key={thread.threadKey}>
                            <div
                              role="button"
                              tabIndex={0}
                              {...makeRowLongPressProps(thread.threadKey, threadUids)}
                              onClick={() =>
                                handleRowActivate(
                                  thread.threadKey,
                                  () => toggleThreadExpanded(thread.threadKey),
                                  threadUids
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleRowActivate(
                                    thread.threadKey,
                                    () => toggleThreadExpanded(thread.threadKey),
                                    threadUids
                                  );
                                }
                              }}
                              className={`mail-row-opt no-touch-callout group px-4 py-3.5 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB] flex items-start gap-3 ${
                                allChecked || someChecked || containsActive
                                  ? 'bg-[#EFF4FF]'
                                  : pressing
                                    ? 'bg-[#EFF4FF]/70'
                                    : 'hover:bg-[#F8F9FB]'
                              }`}
                            >
                              {renderSelectBadge(allChecked, someChecked)}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {hasUnread && (
                                      <span
                                        className="w-2 h-2 rounded-full bg-[#2563EB] dark:bg-[#60A5FA] shrink-0"
                                        aria-label={t.unreadAria}
                                      />
                                    )}
                                    <span
                                      style={{ fontSize: 'var(--fs-list-sender)' }}
                                      className={`truncate ${
                                        hasUnread
                                          ? 'font-semibold text-[#0F172A]'
                                          : 'font-medium text-[#334155]'
                                      }`}
                                    >
                                      {participantsLabel}
                                    </span>
                                    <span
                                      title={t.threadCountLabel(thread.messages.length)}
                                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${
                                        hasUnread
                                          ? 'bg-[#2563EB] text-white'
                                          : 'bg-[#E2E8F0] text-[#334155] dark:bg-[#334155] dark:text-[#E2E8F0]'
                                      }`}
                                    >
                                      {thread.messages.length}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {thread.hasAttachments && (
                                      <Paperclip
                                        className="w-3.5 h-3.5 text-[#64748B]"
                                        aria-label={t.hasAttachmentAria}
                                      />
                                    )}
                                    <span
                                      className={`text-xs tabular-nums ${
                                        hasUnread
                                          ? 'text-[#2563EB] dark:text-[#60A5FA] font-medium'
                                          : 'text-[#64748B]'
                                      }`}
                                    >
                                      {formatListDate(thread.latest.dateIso, t.yesterday)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleThreadExpanded(thread.threadKey);
                                      }}
                                      aria-label={isExpanded ? t.threadCollapseAria : t.threadExpandAria}
                                      title={isExpanded ? t.threadCollapseAria : t.threadExpandAria}
                                      className="p-0.5 rounded text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 transition-colors cursor-pointer"
                                    >
                                      {isExpanded ? (
                                        <ChevronDown className="w-4 h-4" />
                                      ) : (
                                        <ChevronRight className="w-4 h-4" />
                                      )}
                                    </button>
                                  </div>
                                </div>

                                <div
                                  style={{ fontSize: 'var(--fs-list-subject)' }}
                                  className={`truncate mb-0.5 ${
                                    hasUnread
                                      ? 'font-semibold text-[#0F172A]'
                                      : 'font-normal text-[#1E293B]'
                                  }`}
                                >
                                  {thread.latest.subject}
                                </div>

                                <div
                                  style={{ fontSize: 'var(--fs-list-snippet)' }}
                                  className="text-[#64748B] truncate leading-relaxed"
                                >
                                  {thread.latest.snippet}
                                </div>
                              </div>
                            </div>

                            {isExpanded && (
                              <div className="bg-[#F8F9FB]/80 dark:bg-[#0F172A]/40 border-t border-[#E5E7EB]/70 divide-y divide-[#E5E7EB]/60">
                                {thread.messages.map((reply) => {
                                  const replyActive = selectedUid === reply.uid;
                                  const replyChecked = selectedIds.has(reply.uid);
                                  const replyPressing = pressingId === reply.uid;
                                  const replyRead = readSet.has(reply.uid);
                                  const replyStarred = starredSet.has(reply.uid);
                                  return (
                                    <div
                                      key={reply.uid}
                                      role="button"
                                      tabIndex={0}
                                      {...makeRowLongPressProps(reply.uid)}
                                      onClick={() =>
                                        handleRowActivate(reply.uid, () => onSelectMessage(reply))
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          handleRowActivate(reply.uid, () => onSelectMessage(reply));
                                        }
                                      }}
                                      className={`mail-row-opt no-touch-callout group pl-7 pr-4 py-2.5 border-l-2 border-[#93C5FD] dark:border-[#3B82F6] cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB] flex items-start gap-2.5 ${
                                        replyChecked || replyActive
                                          ? 'bg-[#EFF4FF]'
                                          : replyPressing
                                            ? 'bg-[#EFF4FF]/70'
                                            : 'hover:bg-white/80 dark:hover:bg-[#1E293B]/50'
                                      }`}
                                    >
                                      {renderSelectBadge(replyChecked)}
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2 mb-0.5">
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            {!replyRead && !isTrashFolder && (
                                              <span
                                                className="w-1.5 h-1.5 rounded-full bg-[#2563EB] dark:bg-[#60A5FA] shrink-0"
                                                aria-label={t.unreadAria}
                                              />
                                            )}
                                            <span
                                              className={`text-xs truncate ${
                                                !replyRead && !isTrashFolder
                                                  ? 'font-semibold text-[#0F172A]'
                                                  : 'font-medium text-[#334155]'
                                              }`}
                                            >
                                              {formatAddressLabel(reply.from, t.unknownSender)}
                                            </span>
                                          </div>

                                          <div className="flex items-center gap-1 shrink-0">
                                            {reply.hasAttachments && (
                                              <Paperclip
                                                className="w-3 h-3 text-[#64748B]"
                                                aria-label={t.hasAttachmentAria}
                                              />
                                            )}
                                            <span
                                              className={`text-[11px] tabular-nums ${
                                                !replyRead && !isTrashFolder
                                                  ? 'text-[#2563EB] dark:text-[#60A5FA] font-medium'
                                                  : 'text-[#64748B]'
                                              }`}
                                            >
                                              {formatListDate(reply.dateIso, t.yesterday)}
                                            </span>
                                            {!isSelecting && !isTrashFolder && (
                                              <>
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    onToggleStar(reply.uid);
                                                  }}
                                                  aria-label={replyStarred ? t.unstar : t.star}
                                                  className={`p-0.5 rounded transition-colors cursor-pointer ${
                                                    replyStarred
                                                      ? 'text-[#D97706]'
                                                      : 'text-[#CBD5E1] opacity-0 group-hover:opacity-100 hover:text-[#64748B]'
                                                  }`}
                                                >
                                                  <Star
                                                    className={`w-3 h-3 ${replyStarred ? 'fill-current' : ''}`}
                                                  />
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    onDeleteMessageLocal(reply.uid);
                                                  }}
                                                  title={t.deleteLocalTitle}
                                                  aria-label={t.deleteLocalAria}
                                                  className="p-0.5 rounded text-[#CBD5E1] opacity-0 group-hover:opacity-100 hover:text-[#DC2626] transition-colors cursor-pointer"
                                                >
                                                  <Trash2 className="w-3 h-3" />
                                                </button>
                                              </>
                                            )}
                                          </div>
                                        </div>

                                        <div className="text-xs text-[#64748B] truncate leading-relaxed">
                                          {reply.snippet}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

            {/* Load Older Server Messages */}
            {canPaginateServer &&
              (hasMoreServerMessages || (totalServerCount !== null && totalServerCount > 0)) && (
                <div className="px-4 py-3.5 bg-[#F8F9FB]/60">
                  {loadMoreError && (
                    <div className="mb-2.5 px-3 py-2 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] flex items-center justify-between gap-2">
                      <span className="truncate">{loadMoreError}</span>
                      <button
                        type="button"
                        onClick={onLoadMore}
                        className="font-semibold text-[#B91C1C] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {t.retry}
                      </button>
                    </div>
                  )}

                  {hasMoreServerMessages ? (
                    <button
                      type="button"
                      disabled={isLoadingMore || isLoading}
                      onClick={onLoadMore}
                      className="w-full h-10 px-4 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#EFF4FF] hover:border-[#BFDBFE] hover:text-[#2563EB] disabled:opacity-60 text-xs font-medium text-[#334155] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {isLoadingMore ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB] shrink-0" />
                          <span className="whitespace-nowrap">{t.loadingOlder}</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                          <span className="whitespace-nowrap">
                            {t.loadOlderBatch(nextBatchSize)}
                          </span>
                          {remainingServerCount > 0 && (
                            <span className="tabular-nums text-[#64748B] whitespace-nowrap">
                              {t.remainingCount(remainingServerCount)}
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  ) : (
                    <p className="text-center text-xs text-[#64748B] tabular-nums py-1">
                      {t.allMessagesLoaded(totalServerCount ?? loadedTotalCount)}
                    </p>
                  )}
                </div>
              )}
          </>
        )}
        </div>
      </div>

      {/* Subtle Server Total Footer */}
      {!isSentFolder && !isDraftsFolder && totalServerCount !== null && (
        <div className="px-4 py-2 border-t border-[#E5E7EB] bg-[#F8F9FB] text-xs tabular-nums text-[#64748B] flex items-center justify-between gap-2 shrink-0">
          <span className="truncate">{t.loadedOfTotal(loadedTotalCount, totalServerCount)}</span>
          <span className="whitespace-nowrap shrink-0">{t.readOnlyNoDelete}</span>
        </div>
      )}
    </section>
  );
});
