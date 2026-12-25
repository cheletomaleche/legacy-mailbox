import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Paperclip,
  Save,
  Send,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ComposeAttachmentPayload,
  DraftMailRecord,
  MailServerConfig,
  SendMailPayload,
} from '../types/mail';
import type { SavedContact } from '../lib/contacts';
import { formatFileSize } from '../lib/format';
import { useI18n } from '../lib/i18n';

export interface ComposeDraftInit {
  draftId?: string;
  retrySentId?: string;
  mode: 'new' | 'reply' | 'replyAll' | 'forward';
  to: string;
  cc: string;
  bcc?: string;
  subject: string;
  body: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: ComposeAttachmentPayload[];
}

interface ComposeDrawerProps {
  config: MailServerConfig;
  contacts: SavedContact[];
  initialDraft: ComposeDraftInit;
  onClose: () => void;
  onSaveDraft: (draft: DraftMailRecord) => void;
  onQueueSend: (
    payload: SendMailPayload,
    meta: {
      mode: ComposeDraftInit['mode'];
      draftId?: string;
      retrySentId?: string;
    }
  ) => void;
  onOpenSettings: () => void;
}

const MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024; // 12MB total

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Unable to read file: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

interface RecipientAutocompleteInputProps {
  id: string;
  value: string;
  disabled?: boolean;
  placeholder: string;
  contacts: SavedContact[];
  onChange: (next: string) => void;
}

function RecipientAutocompleteInput({
  id,
  value,
  disabled,
  placeholder,
  contacts,
  onChange,
}: RecipientAutocompleteInputProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  const { prefix, token } = useMemo(() => {
    const lastSep = Math.max(value.lastIndexOf(','), value.lastIndexOf(';'), value.lastIndexOf('，'));
    if (lastSep === -1) {
      return { prefix: '', token: value.trim() };
    }
    return {
      prefix: value.slice(0, lastSep + 1).trimEnd() + ' ',
      token: value.slice(lastSep + 1).trim(),
    };
  }, [value]);

  const alreadyIncluded = useMemo(() => {
    return new Set(
      value
        .split(/[,;，；\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
  }, [value]);

  const suggestions = useMemo(() => {
    if (!isOpen || contacts.length === 0) return [];
    const q = token.toLowerCase();
    return contacts
      .filter((c) => {
        if (alreadyIncluded.has(c.email.toLowerCase()) && c.email.toLowerCase() !== q) {
          return false;
        }
        if (!q) return true;
        return (
          c.email.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          (c.note && c.note.toLowerCase().includes(q))
        );
      })
      .slice(0, 6);
  }, [isOpen, contacts, token, alreadyIncluded]);

  const selectSuggestion = (contact: SavedContact) => {
    const nextVal = `${prefix}${contact.email}, `;
    onChange(nextVal);
    setActiveIdx(0);
    setIsOpen(false);
  };

  return (
    <div className="relative flex-1 min-w-0">
      <input
        id={id}
        type="text"
        autoComplete="off"
        disabled={disabled}
        value={value}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setTimeout(() => setIsOpen(false), 140)}
        onChange={(e) => {
          onChange(e.target.value);
          setIsOpen(true);
          setActiveIdx(0);
        }}
        onKeyDown={(e) => {
          if (!isOpen || suggestions.length === 0) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIdx((i) => (i + 1) % suggestions.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            if (token.length > 0 && suggestions[activeIdx]) {
              e.preventDefault();
              selectSuggestion(suggestions[activeIdx]);
            }
          } else if (e.key === 'Escape') {
            setIsOpen(false);
          }
        }}
        placeholder={placeholder}
        className="w-full bg-transparent text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
      />

      {isOpen && suggestions.length > 0 && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full mt-2 z-30 bg-white border border-[#E5E7EB] rounded-xl shadow-lg py-1 max-h-56 overflow-y-auto"
        >
          {suggestions.map((contact, idx) => (
            <button
              key={contact.email}
              type="button"
              role="option"
              aria-selected={idx === activeIdx}
              onMouseDown={(e) => {
                e.preventDefault();
                selectSuggestion(contact);
              }}
              className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                idx === activeIdx ? 'bg-[#EFF4FF]' : 'hover:bg-[#F8F9FB]'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0F172A] truncate">
                  {contact.name || contact.email.split('@')[0]}
                </div>
                <div className="text-xs text-[#64748B] truncate">{contact.email}</div>
              </div>
              {contact.note && (
                <span className="text-[11px] text-[#64748B] shrink-0 max-w-[110px] truncate">
                  {contact.note}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ComposeDrawer({
  config,
  contacts,
  initialDraft,
  onClose,
  onSaveDraft,
  onQueueSend,
  onOpenSettings,
}: ComposeDrawerProps) {
  const { t } = useI18n();
  const modeTitles: Record<ComposeDraftInit['mode'], string> = {
    new: t.composeModeNew,
    reply: t.composeModeReply,
    replyAll: t.composeModeReplyAll,
    forward: t.composeModeForward,
  };

  const defaultBcc = initialDraft.bcc !== undefined ? initialDraft.bcc : config.email || '';
  const [to, setTo] = useState(initialDraft.to);
  const [cc, setCc] = useState(initialDraft.cc);
  const [bcc, setBcc] = useState(defaultBcc);
  const [showCc, setShowCc] = useState(Boolean(initialDraft.cc));
  const [subject, setSubject] = useState(initialDraft.subject);
  const [body, setBody] = useState(initialDraft.body);
  const [attachments, setAttachments] = useState<ComposeAttachmentPayload[]>(
    () => initialDraft.attachments || []
  );
  const isSending = false;
  const [confirmClose, setConfirmClose] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hasUnsentContent = Boolean(
    to.trim() || cc.trim() || subject.trim() || body.trim() || attachments.length > 0
  );

  const isDirty =
    to !== initialDraft.to ||
    cc !== initialDraft.cc ||
    bcc !== defaultBcc ||
    subject !== initialDraft.subject ||
    body !== initialDraft.body ||
    attachments.length > (initialDraft.attachments?.length ?? 0);

  const handleSaveAsDraft = () => {
    const draft: DraftMailRecord = {
      id: initialDraft.draftId || `draft-${Date.now()}`,
      mode: initialDraft.mode,
      to: to.trim(),
      cc: cc.trim(),
      bcc: bcc.trim(),
      subject: subject.trim(),
      body,
      inReplyTo: initialDraft.inReplyTo,
      references: initialDraft.references,
      updatedAt: new Date().toISOString(),
    };
    onSaveDraft(draft);
  };

  const handleRequestClose = () => {
    if (hasUnsentContent && (isDirty || !initialDraft.draftId)) {
      setConfirmClose(true);
      return;
    }
    onClose();
  };

  const totalAttachmentBytes = attachments.reduce((sum, item) => sum + item.size, 0);

  const handleAttachFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMessage(null);

    const added: ComposeAttachmentPayload[] = [];
    let runningTotal = totalAttachmentBytes;

    try {
      for (const file of Array.from(files)) {
        if (runningTotal + file.size > MAX_ATTACHMENT_BYTES) {
          setErrorMessage(t.errMaxAttachment);
          break;
        }
        const base64Content = await readFileAsBase64(file);
        added.push({
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          base64Content,
          size: file.size,
        });
        runningTotal += file.size;
      }
      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added]);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : t.errAttachFailed);
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const parseAddrs = (raw: string) =>
      raw
        .split(/[,;，；\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);

    const toList = parseAddrs(to);
    if (toList.length === 0) {
      setErrorMessage(t.errNeedRecipient);
      return;
    }
    const allAddrs = [...toList, ...parseAddrs(cc), ...parseAddrs(bcc)];
    const invalidAddr = allAddrs.find((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a));
    if (invalidAddr) {
      setErrorMessage(`Invalid email: ${invalidAddr}`);
      return;
    }

    onQueueSend(
      {
        to: toList.join(', '),
        cc: parseAddrs(cc).join(', ') || undefined,
        bcc: parseAddrs(bcc).join(', ') || undefined,
        subject: subject.trim() || t.noSubject,
        body,
        inReplyTo: initialDraft.inReplyTo,
        references: initialDraft.references,
        attachments: attachments.length > 0 ? attachments : undefined,
      },
      {
        mode: initialDraft.mode,
        draftId: initialDraft.draftId,
        retrySentId: initialDraft.retrySentId,
      }
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#0F172A]/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compose-modal-title"
    >
      <div className="bg-white border border-[#E5E7EB] sm:rounded-2xl rounded-t-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between gap-3 shrink-0 bg-[#F8F9FB]">
          <div className="min-w-0">
            <h2 id="compose-modal-title" className="font-display text-sm font-bold text-[#0F172A]">
              {modeTitles[initialDraft.mode]}
            </h2>
            <div className="text-xs tabular-nums text-[#64748B] truncate">
              {t.senderSummary(config.email, config.smtpHost, config.smtpPort)}
            </div>
          </div>

          <button
            type="button"
            onClick={handleRequestClose}
            aria-label={t.closeCompose}
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Unsent Draft Close Confirmation Bar */}
        {confirmClose && (
          <div className="px-5 py-3 bg-[#EFF4FF] border-b border-[#BFDBFE] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <span className="font-medium text-[#1E3A8A]">{t.unsentPrompt}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSaveAsDraft}
                className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                {t.saveDraftAndClose}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-lg border border-[#BFDBFE] bg-white hover:bg-[#FEF2F2] hover:text-[#DC2626] hover:border-[#FECACA] text-[#334155] font-medium transition-colors whitespace-nowrap cursor-pointer"
              >
                {t.discardDirectly}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                className="h-8 px-2.5 rounded-lg text-[#475569] hover:text-[#0F172A] font-medium whitespace-nowrap cursor-pointer"
              >
                {t.keepEditing}
              </button>
            </div>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
            {/* To Field */}
            <div className="flex items-center gap-3 border-b border-[#E5E7EB] pb-2.5">
              <label htmlFor="compose-to" className="text-xs font-medium text-[#64748B] w-14 shrink-0">
                {t.toLabel}
              </label>
              <RecipientAutocompleteInput
                id="compose-to"
                value={to}
                disabled={isSending}
                contacts={contacts}
                placeholder={t.toPlaceholder}
                onChange={setTo}
              />
              {!showCc && (
                <button
                  type="button"
                  onClick={() => setShowCc(true)}
                  className="text-xs text-[#64748B] hover:text-[#0F172A] whitespace-nowrap cursor-pointer"
                >
                  {t.addCc}
                </button>
              )}
            </div>

            {/* CC */}
            {showCc && (
              <div className="flex items-center gap-3 border-b border-[#E5E7EB] pb-2.5">
                <label htmlFor="compose-cc" className="text-xs font-medium text-[#64748B] w-14 shrink-0">
                  {t.ccLabel}
                </label>
                <RecipientAutocompleteInput
                  id="compose-cc"
                  value={cc}
                  disabled={isSending}
                  contacts={contacts}
                  placeholder={t.ccPlaceholder}
                  onChange={setCc}
                />
              </div>
            )}

            {/* BCC */}
            <div className="flex items-center gap-3 border-b border-[#E5E7EB] pb-2.5">
              <label htmlFor="compose-bcc" className="text-xs font-medium text-[#64748B] w-14 shrink-0">
                {t.bccLabel}
              </label>
              <RecipientAutocompleteInput
                id="compose-bcc"
                value={bcc}
                disabled={isSending}
                contacts={contacts}
                placeholder={t.bccPlaceholder}
                onChange={setBcc}
              />
              {bcc.trim() && (
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => setBcc('')}
                  title={t.clearBccTitle}
                  className="text-xs text-[#94A3B8] hover:text-[#475569] whitespace-nowrap cursor-pointer"
                >
                  {t.clear}
                </button>
              )}
            </div>

            {/* Subject */}
            <div className="flex items-center gap-3 border-b border-[#E5E7EB] pb-2.5">
              <label
                htmlFor="compose-subject"
                className="text-xs font-medium text-[#64748B] w-14 shrink-0"
              >
                {t.subjectLabel}
              </label>
              <input
                id="compose-subject"
                type="text"
                disabled={isSending}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t.subjectPlaceholder}
                className="flex-1 bg-transparent text-sm font-medium text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
              />
            </div>

            {/* Body */}
            <div className="pt-1">
              <textarea
                aria-label={t.bodyAria}
                disabled={isSending}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={11}
                placeholder={t.bodyPlaceholder}
                style={{ fontSize: 'var(--fs-compose-body)' }}
                className="w-full min-h-[220px] resize-y bg-transparent leading-[1.68] text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none"
              />
            </div>

            {/* Attached Files List */}
            {attachments.length > 0 && (
              <div className="pt-2 border-t border-[#E5E7EB] space-y-1.5">
                <div className="text-xs text-[#64748B] flex items-center justify-between">
                  <span>{t.attachedCountLabel(attachments.length)}</span>
                  <span className="tabular-nums">
                    {formatFileSize(totalAttachmentBytes)} / 12 MB
                  </span>
                </div>
                <div className="space-y-1.5">
                  {attachments.map((att, idx) => (
                    <div
                      key={`${att.filename}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F8F9FB] border border-[#E5E7EB] text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Paperclip className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                        <span className="text-[#0F172A] truncate">{att.filename}</span>
                        <span className="tabular-nums text-[#64748B] shrink-0">
                          {formatFileSize(att.size)}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => removeAttachment(idx)}
                        aria-label={t.removeAttachment(att.filename)}
                        className="p-1 text-[#64748B] hover:text-[#DC2626] rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Error Alert */}
            {errorMessage && (
              <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{errorMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="ml-6 inline-flex items-center gap-1 font-semibold text-[#B91C1C] hover:underline cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>{t.openSmtpSettings}</span>
                </button>
              </div>
            )}
          </div>

          {/* Footer Toolbar */}
          <div className="px-5 py-3.5 border-t border-[#E5E7EB] bg-[#F8F9FB] flex items-center justify-between gap-3 shrink-0">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={(e) => handleAttachFiles(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                disabled={isSending}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F1F5F9] text-xs font-medium text-[#334155] transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Paperclip className="w-3.5 h-3.5 text-[#64748B]" />
                <span>{t.attachFiles}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSending}
                onClick={handleSaveAsDraft}
                className="h-9 px-3.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#EFF4FF] hover:border-[#BFDBFE] hover:text-[#2563EB] text-xs font-medium text-[#334155] transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 shrink-0" />
                <span>{t.saveDraft}</span>
              </button>
              <button
                type="button"
                disabled={isSending}
                onClick={handleRequestClose}
                className="h-9 px-3.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F1F5F9] text-xs font-medium text-[#334155] transition-colors whitespace-nowrap cursor-pointer"
              >
                {t.discard}
              </button>
              <button
                type="submit"
                disabled={isSending}
                className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {isSending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t.sending}</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>{t.sendEmail}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
