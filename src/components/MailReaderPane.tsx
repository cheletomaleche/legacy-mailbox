import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  Download,
  Forward,
  Image as ImageIcon,
  Loader2,
  Mail,
  MailOpen,
  Moon,
  Paperclip,
  Reply,
  ReplyAll,
  RotateCcw,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { MailDetail, MailSummary, SentMailRecord } from '../types/mail';
import { fetchAttachmentBlob, openExternalUrl } from '../lib/api';
import { isNativeMailApp } from '../lib/nativeMail';
import {
  formatAddressFull,
  formatAddressLabel,
  formatFileSize,
  formatFullDateTime,
  getAvatarTone,
  getInitials,
} from '../lib/format';
import { useI18n } from '../lib/i18n';

const URL_SPLIT_REGEX = /(https?:\/\/[^\s<>"')\]}]+|mailto:[^\s<>"')\]}]+)/gi;

function renderLinkifiedText(text: string) {
  const parts = text.split(URL_SPLIT_REGEX);
  return parts.map((part, idx) => {
    if (/^(https?:\/\/|mailto:)/i.test(part)) {
      const cleaned = part.replace(/[.,;:!?]+$/, '');
      const trailing = part.slice(cleaned.length);
      return (
        <span key={idx}>
          <a
            href={cleaned}
            onClick={(e) => {
              e.preventDefault();
              void openExternalUrl(cleaned);
            }}
            className="text-[#2563EB] dark:text-[#60A5FA] underline break-all cursor-pointer"
          >
            {cleaned}
          </a>
          {trailing}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

interface MailReaderPaneProps {
  token: string;
  selectedSummary: MailSummary | null;
  detail: MailDetail | null;
  selectedSent: SentMailRecord | null;
  isLoadingDetail: boolean;
  detailError: string | null;
  isStarred: boolean;
  isRead: boolean;
  isDeletedLocal: boolean;
  downloadingIndex: number | null;
  isDark: boolean;
  readerBodyFontPx: number;
  onBackMobile: () => void;
  onRetryDetail: () => void;
  onReply: (detail: MailDetail, replyAll: boolean) => void;
  onForward: (detail: MailDetail) => void;
  onToggleStar: (uid: string) => void;
  onToggleRead: (uid: string) => void;
  onDeleteLocal: (uid: string) => void;
  onRestoreLocal: (uid: string) => void;
  onDownloadAttachment: (detail: MailDetail, index: number, filename: string) => void;
  onRetrySent?: (sent: SentMailRecord) => void;
  onEditFailedSent?: (sent: SentMailRecord) => void;
  onOpenSettings?: () => void;
}

const PREVIEWABLE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]);

function isPreviewableImage(contentType: string, filename: string): boolean {
  const mime = (contentType || '').toLowerCase().split(';')[0].trim();
  if (PREVIEWABLE_IMAGE_MIMES.has(mime)) return true;
  return /\.(png|jpe?g|gif|webp)$/i.test(filename);
}

function buildSandboxedHtmlDoc(
  sanitizedHtml: string,
  darkPaper: boolean,
  bodyFontPx: number,
  useLocalFontLink: boolean
): string {
  const bg = darkPaper ? '#0F172A' : '#FFFFFF';
  const fg = darkPaper ? '#E2E8F0' : '#1E293B';
  const link = darkPaper ? '#60A5FA' : '#2563EB';
  const quoteBorder = darkPaper ? '#334155' : '#E2E8F0';
  const quoteFg = darkPaper ? '#94A3B8' : '#64748B';
  const codeBg = darkPaper ? '#1E293B' : '#F8F9FB';
  const fontLinkTag = useLocalFontLink
    ? '<link rel="stylesheet" href="/fonts/cambria-latin.css" />'
    : '';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<base target="_blank" />
${fontLinkTag}
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: ${bg};
    color: ${fg};
    font-family: "CambriaLatin", "Cambria", "Caladea", "Noto Sans CJK TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: ${bodyFontPx}px;
    line-height: 1.72;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  a { color: ${link}; text-decoration: underline; }
  img { max-width: 100%; height: auto; display: inline-block; border-radius: 6px; }
  blockquote {
    margin: 12px 0;
    padding-left: 14px;
    border-left: 2px solid ${quoteBorder};
    color: ${quoteFg};
  }
  pre, code {
    font-family: "CambriaLatin", "Cambria", "Caladea", ui-monospace, monospace;
    font-size: ${Math.max(13, bodyFontPx - 1.5)}px;
    background: ${codeBg};
    border-radius: 4px;
  }
  pre { padding: 12px; overflow-x: auto; }
  table { max-width: 100%; border-collapse: collapse; }
  td, th { padding: 4px 6px; }
</style>
</head>
<body>${sanitizedHtml}</body>
</html>`;
}

export const MailReaderPane = memo(function MailReaderPane({
  token,
  selectedSummary,
  detail,
  selectedSent,
  isLoadingDetail,
  detailError,
  isStarred,
  isRead,
  isDeletedLocal,
  downloadingIndex,
  isDark,
  readerBodyFontPx,
  onBackMobile,
  onRetryDetail,
  onReply,
  onForward,
  onToggleStar,
  onToggleRead,
  onDeleteLocal,
  onRestoreLocal,
  onDownloadAttachment,
  onRetrySent,
  onEditFailedSent,
  onOpenSettings,
}: MailReaderPaneProps) {
  const { t } = useI18n();
  const isNative = isNativeMailApp();
  const [viewMode, setViewMode] = useState<'html' | 'text'>('html');
  const [forceLightPaper, setForceLightPaper] = useState(false);
  const [isAttachmentsExpanded, setIsAttachmentsExpanded] = useState(false);
  const [attachmentFilter, setAttachmentFilter] = useState<'all' | 'files' | 'inline'>('all');
  const [isImageGalleryExpanded, setIsImageGalleryExpanded] = useState(false);
  const [imagePreviewUrls, setImagePreviewUrls] = useState<Record<number, string>>({});
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    filename: string;
    index: number;
  } | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    setViewMode('html');
    setForceLightPaper(false);
    setIsAttachmentsExpanded(false);
    setAttachmentFilter('all');
    setIsImageGalleryExpanded(false);
    setLightboxImage(null);
  }, [selectedSummary?.uid]);

  const { standaloneAttachments, inlineAttachments, sortedAttachments } = useMemo(() => {
    if (!detail) {
      return { standaloneAttachments: [], inlineAttachments: [], sortedAttachments: [] };
    }
    const standalone = detail.attachments.filter((att) => !att.isInline);
    const inline = detail.attachments.filter((att) => Boolean(att.isInline));
    return {
      standaloneAttachments: standalone,
      inlineAttachments: inline,
      sortedAttachments: [...standalone, ...inline],
    };
  }, [detail]);

  const filteredAttachments = useMemo(() => {
    if (attachmentFilter === 'files') return standaloneAttachments;
    if (attachmentFilter === 'inline') return inlineAttachments;
    return sortedAttachments;
  }, [attachmentFilter, standaloneAttachments, inlineAttachments, sortedAttachments]);

  const standaloneImageAttachments = useMemo(() => {
    return standaloneAttachments.filter(
      (att) => isPreviewableImage(att.contentType, att.filename) && att.size <= 8 * 1024 * 1024
    );
  }, [standaloneAttachments]);

  useEffect(() => {
    if (!detail || !isImageGalleryExpanded || standaloneImageAttachments.length === 0) {
      setImagePreviewUrls({});
      return;
    }

    let cancelled = false;
    const createdUrls: string[] = [];

    const loadPreviews = async () => {
      const nextMap: Record<number, string> = {};
      for (const att of standaloneImageAttachments.slice(0, 12)) {
        try {
          const blob = await fetchAttachmentBlob(
            token,
            detail.msgNum,
            detail.uid,
            att.index,
            detail.folder
          );
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          createdUrls.push(url);
          nextMap[att.index] = url;
          setImagePreviewUrls((prev) => ({ ...prev, [att.index]: url }));
        } catch {
          // Ignore preview error; download button remains available
        }
      }
      if (!cancelled) {
        setImagePreviewUrls(nextMap);
      }
    };

    void loadPreviews();

    return () => {
      cancelled = true;
      for (const url of createdUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [token, detail, isImageGalleryExpanded, standaloneImageAttachments]);

  const useDarkPaper = isDark && !forceLightPaper;
  const iframeSrcDoc = useMemo(() => {
    if (!detail?.sanitizedHtml) return '';
    return buildSandboxedHtmlDoc(detail.sanitizedHtml, useDarkPaper, readerBodyFontPx, isNative);
  }, [detail?.sanitizedHtml, useDarkPaper, readerBodyFontPx, isNative]);

  // Render Sent Message Detail
  if (selectedSent) {
    return (
      <main className="flex-1 flex flex-col h-full bg-white min-w-0">
        <div className="h-14 px-5 border-b border-[#E5E7EB] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBackMobile}
              aria-label={t.backToList}
              className="md:hidden p-1.5 -ml-1 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-medium text-[#64748B]">{t.sentRecordTitle}</span>
          </div>
          <span className="text-xs tabular-nums text-[#64748B]">
            {formatFullDateTime(selectedSent.dateIso)}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-7 sm:px-10">
          <div className="max-w-3xl">
            {selectedSent.status === 'sending' && (
              <div className="mb-5 px-4 py-3 rounded-xl bg-[#EFF4FF] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-medium flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{t.toastQueuedForSend}</span>
              </div>
            )}

            {selectedSent.status === 'failed' && (
              <div className="mb-5 p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold">{t.outboxFailed}</div>
                    {selectedSent.errorMessage && (
                      <div className="leading-relaxed">{selectedSent.errorMessage}</div>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  {onRetrySent && (
                    <button
                      type="button"
                      onClick={() => onRetrySent(selectedSent)}
                      className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold cursor-pointer"
                    >
                      {t.outboxRetry}
                    </button>
                  )}
                  {onEditFailedSent && (
                    <button
                      type="button"
                      onClick={() => onEditFailedSent(selectedSent)}
                      className="h-8 px-3 rounded-lg border border-[#FECACA] bg-white hover:bg-[#F8F9FB] text-[#334155] font-medium cursor-pointer"
                    >
                      {t.outboxEditAndRetry}
                    </button>
                  )}
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="h-8 px-2.5 rounded-lg text-[#B91C1C] hover:underline font-semibold cursor-pointer"
                    >
                      {t.openSmtpSettings}
                    </button>
                  )}
                </div>
              </div>
            )}

            <h2
              style={{ fontSize: 'var(--fs-reader-title)' }}
              className="font-display font-bold text-[#0F172A] leading-snug text-balance"
            >
              {selectedSent.subject}
            </h2>

            <div className="mt-5 pb-5 border-b border-[#E5E7EB] space-y-1.5 text-xs text-[#475569]">
              <div>
                <span className="text-[#64748B] mr-2">{t.toLabel}</span>
                <span className="text-[#0F172A] font-medium">{selectedSent.to.join(', ')}</span>
              </div>
              {selectedSent.cc.length > 0 && (
                <div>
                  <span className="text-[#64748B] mr-2">{t.ccLabel}</span>
                  <span>{selectedSent.cc.join(', ')}</span>
                </div>
              )}
              {selectedSent.bcc.length > 0 && (
                <div>
                  <span className="text-[#64748B] mr-2">{t.bccLabel}</span>
                  <span>{selectedSent.bcc.join(', ')}</span>
                </div>
              )}
            </div>

            {selectedSent.attachmentNames.length > 0 && (
              <div className="mt-4 pb-4 border-b border-[#E5E7EB] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#475569]">
                <span className="flex items-center gap-1.5 font-medium text-[#0F172A]">
                  <Paperclip className="w-3.5 h-3.5 text-[#64748B]" />
                  {t.attachedFilesLabel}
                </span>
                <span>{selectedSent.attachmentNames.join(' · ')}</span>
              </div>
            )}

            <div
              style={{ fontSize: 'var(--fs-reader-body)' }}
              className="mt-6 whitespace-pre-wrap leading-[1.72] text-[#1E293B]"
            >
              {selectedSent.body ? renderLinkifiedText(selectedSent.body) : t.noBody}
            </div>
          </div>
        </div>
      </main>
    );
  }

  // Empty Reading Pane State (Desktop)
  if (!selectedSummary) {
    return (
      <main className="hidden md:flex flex-1 flex-col items-center justify-center h-full bg-white px-8 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#F8F9FB] border border-[#E5E7EB] flex items-center justify-center mb-4">
          <Mail className="w-5 h-5 text-[#94A3B8]" />
        </div>
        <h2 className="font-display text-base font-semibold text-[#0F172A]">
          {t.selectEmailPrompt}
        </h2>
        <p className="text-sm text-[#64748B] mt-1.5 max-w-xs leading-relaxed">
          {t.selectEmailHint}
        </p>
      </main>
    );
  }

  const displayMsg = detail || selectedSummary;
  const hasHtml = Boolean(detail?.sanitizedHtml);
  const effectiveMode = hasHtml && viewMode === 'html' ? 'html' : 'text';

  return (
    <main className="flex-1 flex flex-col h-full bg-white min-w-0">
      {/* Top Action Toolbar */}
      <div className="h-14 px-4 sm:px-6 border-b border-[#E5E7EB] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label={t.backToList}
            className="md:hidden p-2 -ml-1 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={!detail}
            onClick={() => detail && onReply(detail, false)}
            title={t.reply}
            aria-label={t.reply}
            className="h-8 px-2.5 sm:px-3 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] disabled:opacity-45 text-xs font-medium text-[#0F172A] transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Reply className="w-3.5 h-3.5 text-[#475569] shrink-0" />
            <span className="hidden sm:inline">{t.reply}</span>
          </button>

          <button
            type="button"
            disabled={!detail}
            onClick={() => detail && onReply(detail, true)}
            title={t.replyAll}
            aria-label={t.replyAll}
            className="flex h-8 px-2.5 sm:px-3 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] disabled:opacity-45 text-xs font-medium text-[#0F172A] transition-colors items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <ReplyAll className="w-3.5 h-3.5 text-[#475569] shrink-0" />
            <span className="hidden sm:inline">{t.replyAll}</span>
          </button>

          <button
            type="button"
            disabled={!detail}
            onClick={() => detail && onForward(detail)}
            title={t.forward}
            aria-label={t.forward}
            className="h-8 px-2.5 sm:px-3 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] disabled:opacity-45 text-xs font-medium text-[#0F172A] transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Forward className="w-3.5 h-3.5 text-[#475569] shrink-0" />
            <span className="hidden sm:inline">{t.forward}</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!isDeletedLocal && (
            <>
              <button
                type="button"
                onClick={() => onToggleStar(selectedSummary.uid)}
                title={isStarred ? t.unstar : t.star}
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  isStarred
                    ? 'text-[#D97706] bg-[#FEF3C7]/60'
                    : 'text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9]'
                }`}
              >
                <Star className={`w-4 h-4 ${isStarred ? 'fill-current' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => onToggleRead(selectedSummary.uid)}
                title={isRead ? t.markUnread : t.markRead}
                className="p-2 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
              >
                {isRead ? <Mail className="w-4 h-4" /> : <MailOpen className="w-4 h-4" />}
              </button>
            </>
          )}

          {isDeletedLocal ? (
            <button
              type="button"
              onClick={() => onRestoreLocal(selectedSummary.uid)}
              className="h-8 px-3 rounded-lg border border-[#BFDBFE] bg-[#EFF4FF] hover:bg-[#DBEAFE] text-xs font-medium text-[#1D4ED8] transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.restoreToInbox}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onDeleteLocal(selectedSummary.uid)}
              title={t.deleteLocalTitle}
              aria-label={t.deleteLocalAria}
              className="p-2 rounded-lg text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Local-Only Trash Protection Banner */}
      {isDeletedLocal && (
        <div className="px-5 py-2.5 bg-[#F8F9FB] border-b border-[#E5E7EB] text-xs text-[#475569] flex items-center justify-between gap-3 shrink-0">
          <span>{t.localTrashNotice}</span>
        </div>
      )}

      {/* Scrollable Email Content */}
      <div className="flex-1 overflow-y-auto px-5 py-6 sm:px-10 sm:py-8">
        <div className="max-w-3xl">
          {/* Subject */}
          <h2
            style={{ fontSize: 'var(--fs-reader-title)' }}
            className="font-display font-bold text-[#0F172A] leading-snug text-balance"
          >
            {displayMsg.subject}
          </h2>

          {/* Sender / Metadata Header */}
          <div className="mt-5 pb-5 border-b border-[#E5E7EB] flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-display font-semibold text-xs shrink-0 ${getAvatarTone(
                  displayMsg.from.address || displayMsg.from.name
                )}`}
              >
                {getInitials(displayMsg.from)}
              </div>

              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span
                    style={{ fontSize: 'var(--fs-list-subject)' }}
                    className="font-semibold text-[#0F172A]"
                  >
                    {formatAddressLabel(displayMsg.from, t.unknownSender)}
                  </span>
                  {displayMsg.from.address && (
                    <span className="text-xs text-[#64748B] break-all">
                      {displayMsg.from.address}
                    </span>
                  )}
                </div>

                {displayMsg.to.length > 0 && (
                  <div className="text-xs text-[#64748B] truncate">
                    {t.toLabel}: {displayMsg.to.map((a) => formatAddressFull(a)).join(', ')}
                  </div>
                )}

                {displayMsg.cc.length > 0 && (
                  <div className="text-xs text-[#64748B] truncate">
                    {t.ccLabel}: {displayMsg.cc.map((a) => formatAddressFull(a)).join(', ')}
                  </div>
                )}
              </div>
            </div>

            <div className="text-right shrink-0 space-y-1">
              <div className="text-xs tabular-nums text-[#64748B] whitespace-nowrap">
                {formatFullDateTime(displayMsg.dateIso)}
              </div>
              {displayMsg.size > 0 && (
                <div className="text-xs tabular-nums text-[#94A3B8]">
                  {formatFileSize(displayMsg.size)}
                </div>
              )}
            </div>
          </div>

          {/* Format Toggle & Collapsible Attachments Bar */}
          {detail && (hasHtml || detail.attachments.length > 0) && (
            <div className="py-3 border-b border-[#E5E7EB] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {detail.attachments.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setIsAttachmentsExpanded((prev) => !prev)}
                    aria-expanded={isAttachmentsExpanded}
                    className="group flex items-center gap-2 text-xs text-[#0F172A] hover:text-[#2563EB] transition-colors cursor-pointer py-1 -my-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30"
                  >
                    <Paperclip className="w-3.5 h-3.5 text-[#64748B] group-hover:text-[#2563EB] shrink-0 transition-colors" />
                    <span className="font-semibold tabular-nums whitespace-nowrap">
                      {t.attachmentCount(detail.attachments.length)}
                    </span>
                    {standaloneAttachments.length > 0 && inlineAttachments.length > 0 ? (
                      <span className="text-[#64748B] tabular-nums whitespace-nowrap">
                        {t.attachmentBreakdown(
                          standaloneAttachments.length,
                          inlineAttachments.length
                        )}
                      </span>
                    ) : inlineAttachments.length > 0 ? (
                      <span className="text-[#64748B] whitespace-nowrap">{t.allInlineImages}</span>
                    ) : null}
                    <span className="text-[#64748B] group-hover:text-[#2563EB] whitespace-nowrap transition-colors">
                      {isAttachmentsExpanded ? t.collapse : t.expand}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[#64748B] group-hover:text-[#2563EB] shrink-0 transition-transform duration-150 ${
                        isAttachmentsExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                ) : (
                  <span className="text-xs text-[#64748B]">{t.mailFormat}</span>
                )}

                <div className="flex items-center gap-1.5 shrink-0">
                  {hasHtml && isDark && effectiveMode === 'html' && (
                    <button
                      type="button"
                      onClick={() => setForceLightPaper((v) => !v)}
                      className="h-7 px-2.5 rounded-lg border border-[#E5E7EB] bg-white text-xs font-medium text-[#334155] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      {forceLightPaper ? (
                        <>
                          <Moon className="w-3 h-3" />
                          <span>{t.darkPaper}</span>
                        </>
                      ) : (
                        <>
                          <Sun className="w-3 h-3 text-[#F59E0B]" />
                          <span>{t.lightPaper}</span>
                        </>
                      )}
                    </button>
                  )}

                  {hasHtml && detail.textBody && (
                    <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] rounded-lg shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewMode('html')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          effectiveMode === 'html'
                            ? 'bg-white text-[#0F172A] shadow-xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {t.htmlView}
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('text')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          effectiveMode === 'text'
                            ? 'bg-white text-[#0F172A] shadow-xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {t.plainTextView}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Collapsible Downloadable Attachments Drawer */}
              {detail.attachments.length > 0 && isAttachmentsExpanded && (
                <div className="pt-1 space-y-2.5">
                  {standaloneAttachments.length > 0 && inlineAttachments.length > 0 && (
                    <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] rounded-lg w-fit">
                      {(
                        [
                          { id: 'all', label: t.tabAllAttachments(detail.attachments.length) },
                          { id: 'files', label: t.tabFilesOnly(standaloneAttachments.length) },
                          { id: 'inline', label: t.tabInlineOnly(inlineAttachments.length) },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAttachmentFilter(tab.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                            attachmentFilter === tab.id
                              ? 'bg-white text-[#0F172A] shadow-xs'
                              : 'text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="max-h-72 overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {filteredAttachments.map((att) => {
                      const isDownloading = downloadingIndex === att.index;
                      return (
                        <button
                          key={`${att.index}-${att.filename}`}
                          type="button"
                          disabled={isDownloading}
                          onClick={() => onDownloadAttachment(detail, att.index, att.filename)}
                          className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-[#E5E7EB] bg-[#F8F9FB] hover:bg-[#F1F5F9] text-left transition-colors cursor-pointer disabled:opacity-60"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[#0F172A] truncate">
                              {att.filename}
                            </div>
                            <div className="text-[11px] tabular-nums text-[#64748B] mt-0.5 flex items-center gap-1.5">
                              <span>{formatFileSize(att.size)}</span>
                              {att.isInline && <span>{t.inlineImageTag}</span>}
                            </div>
                          </div>
                          {isDownloading ? (
                            <Loader2 className="w-4 h-4 text-[#2563EB] animate-spin shrink-0" />
                          ) : (
                            <Download className="w-4 h-4 text-[#475569] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Body Area */}
          <div className="mt-6">
            {isLoadingDetail && !detail ? (
              <div className="space-y-3 py-4 animate-pulse">
                <div className="h-4 w-11/12 bg-[#F1F5F9] rounded" />
                <div className="h-4 w-5/6 bg-[#F1F5F9] rounded" />
                <div className="h-4 w-3/4 bg-[#F1F5F9] rounded" />
                <div className="h-4 w-2/3 bg-[#F1F5F9] rounded" />
              </div>
            ) : detailError && !detail ? (
              <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <span>{detailError}</span>
                </div>
                <button
                  type="button"
                  onClick={onRetryDetail}
                  className="ml-6 font-semibold text-[#B91C1C] hover:underline cursor-pointer"
                >
                  {t.reloadBody}
                </button>
              </div>
            ) : detail ? (
              effectiveMode === 'html' && detail.sanitizedHtml ? (
                <iframe
                  ref={iframeRef}
                  title="Email Content"
                  sandbox={
                    isNative
                      ? 'allow-same-origin allow-popups allow-popups-to-escape-sandbox'
                      : 'allow-popups allow-popups-to-escape-sandbox'
                  }
                  srcDoc={iframeSrcDoc}
                  onLoad={() => {
                    try {
                      const doc = iframeRef.current?.contentDocument;
                      if (!doc) return;
                      doc.addEventListener(
                        'click',
                        (ev) => {
                          const target = ev.target as HTMLElement | null;
                          const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
                          if (!anchor) return;
                          const href = anchor.getAttribute('href')?.trim() || '';
                          if (!href || href.startsWith('#')) return;
                          if (/^(https?:|mailto:|tel:)/i.test(href)) {
                            ev.preventDefault();
                            ev.stopPropagation();
                            void openExternalUrl(href);
                          }
                        },
                        true
                      );
                    } catch {
                      // Cross-origin sandbox on web falls back to target="_blank"
                    }
                  }}
                  style={{ backgroundColor: useDarkPaper ? '#0F172A' : '#FFFFFF' }}
                  className="w-full min-h-[420px] h-[60vh] border-0 rounded-lg"
                />
              ) : (
                <div
                  style={{ fontSize: 'var(--fs-reader-body)' }}
                  className="whitespace-pre-wrap leading-[1.72] text-[#1E293B] break-words"
                >
                  {detail.textBody
                    ? renderLinkifiedText(detail.textBody)
                    : detail.attachments.length > 0
                      ? t.noTextAttachmentsHint
                      : t.noTextBody}
                </div>
              )
            ) : null}
          </div>

          {/* Collapsible Standalone Image Attachment Gallery */}
          {detail && standaloneImageAttachments.length > 0 && (
            <div className="mt-8 pt-5 border-t border-[#E5E7EB] space-y-3">
              <button
                type="button"
                onClick={() => setIsImageGalleryExpanded((prev) => !prev)}
                aria-expanded={isImageGalleryExpanded}
                className="group w-full flex items-center justify-between gap-2 text-xs text-[#0F172A] hover:text-[#2563EB] transition-colors cursor-pointer py-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30"
              >
                <span className="flex items-center gap-2 font-semibold">
                  <ImageIcon className="w-4 h-4 text-[#64748B] group-hover:text-[#2563EB] shrink-0 transition-colors" />
                  <span className="whitespace-nowrap">{t.standaloneImageGallery}</span>
                  <span className="font-normal tabular-nums text-[#64748B] whitespace-nowrap">
                    {t.imageCount(standaloneImageAttachments.length)}
                  </span>
                </span>
                <span className="flex items-center gap-1 text-[#64748B] group-hover:text-[#2563EB] whitespace-nowrap shrink-0 transition-colors">
                  <span>{isImageGalleryExpanded ? t.collapsePreview : t.expandPreview}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      isImageGalleryExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              {isImageGalleryExpanded && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {standaloneImageAttachments.slice(0, 12).map((att) => {
                    const previewUrl = imagePreviewUrls[att.index];
                    return (
                      <div
                        key={`preview-${att.index}-${att.filename}`}
                        className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] overflow-hidden flex flex-col"
                      >
                        {previewUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImage({
                                url: previewUrl,
                                filename: att.filename,
                                index: att.index,
                              })
                            }
                            className="block w-full bg-white cursor-zoom-in overflow-hidden"
                          >
                            <img
                              src={previewUrl}
                              alt={att.filename}
                              referrerPolicy="no-referrer"
                              className="w-full max-h-72 object-contain bg-[#F8F9FB]"
                            />
                          </button>
                        ) : (
                          <div className="h-44 flex items-center justify-center text-xs text-[#64748B] gap-2">
                            <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
                            <span>{t.loadingImage}</span>
                          </div>
                        )}
                        <div className="px-3 py-2 border-t border-[#E5E7EB] flex items-center justify-between gap-2 text-xs">
                          <span className="text-[#334155] truncate">{att.filename}</span>
                          <button
                            type="button"
                            onClick={() => onDownloadAttachment(detail, att.index, att.filename)}
                            className="text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {t.download}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Always-Visible Bottom Quick Reply / Reply All / Forward Bar */}
      {detail && (
        <div
          style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))' }}
          className="shrink-0 px-3 sm:px-6 pt-2.5 border-t border-[#E5E7EB] bg-white flex items-center gap-2"
        >
          <button
            type="button"
            onClick={() => onReply(detail, false)}
            className="flex-1 min-w-0 h-10 px-2.5 sm:px-3.5 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] hover:bg-[#EFF4FF] hover:border-[#BFDBFE] text-xs font-medium text-[#0F172A] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Reply className="w-3.5 h-3.5 text-[#475569] shrink-0" />
            <span className="truncate">{t.reply}</span>
          </button>
          <button
            type="button"
            onClick={() => onReply(detail, true)}
            className="flex-1 min-w-0 h-10 px-2.5 sm:px-3.5 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] hover:bg-[#EFF4FF] hover:border-[#BFDBFE] text-xs font-medium text-[#0F172A] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ReplyAll className="w-3.5 h-3.5 text-[#475569] shrink-0" />
            <span className="truncate">{t.replyAll}</span>
          </button>
          <button
            type="button"
            onClick={() => onForward(detail)}
            className="flex-1 min-w-0 h-10 px-2.5 sm:px-3.5 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] hover:bg-[#EFF4FF] hover:border-[#BFDBFE] text-xs font-medium text-[#0F172A] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Forward className="w-3.5 h-3.5 text-[#475569] shrink-0" />
            <span className="truncate">{t.forward}</span>
          </button>
        </div>
      )}

      {/* Lightbox Image Zoom Modal */}
      {lightboxImage && detail && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/90 flex flex-col p-4 sm:p-6"
          onClick={() => setLightboxImage(null)}
        >
          <div className="flex items-center justify-between text-white pb-3 shrink-0">
            <span className="text-sm font-medium truncate">{lightboxImage.filename}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDownloadAttachment(detail, lightboxImage.index, lightboxImage.filename);
                }}
                className="h-8 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.downloadOriginal}</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label={t.closePreview}
                className="p-2 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div
            className="flex-1 flex items-center justify-center min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.filename}
              referrerPolicy="no-referrer"
              className="max-w-full max-h-full object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </main>
  );
});
