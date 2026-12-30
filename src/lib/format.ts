import type { MailAddress, MailSummary } from '../types/mail';

export function formatListDate(dateIso: string, yesterdayLabel = '昨天'): string {
  const date = new Date(dateIso);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const targetTime = date.getTime();

  const pad = (n: number) => String(n).padStart(2, '0');

  if (targetTime >= startOfToday) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  if (targetTime >= startOfYesterday) {
    return yesterdayLabel;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
  }
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

export interface DateSectionGroup<T> {
  key: string;
  label: string;
  isToday: boolean;
  items: T[];
}

const WEEKDAYS_ZH = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function describeDateSection(
  dateIso: string,
  locale: 'zh-TW' | 'en' | 'es',
  now: Date
): { key: string; label: string; isToday: boolean } {
  const date = new Date(dateIso);
  if (Number.isNaN(date.getTime())) {
    return {
      key: 'unknown',
      label: locale === 'en' ? 'Earlier' : locale === 'es' ? 'Anteriores' : '更早',
      isToday: false,
    };
  }

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfItemDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfItemDay) / (24 * 60 * 60 * 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  const mmdd = `${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
  const ddmm = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;

  if (diffDays <= 0) {
    const label =
      locale === 'en'
        ? `Today · ${mmdd}`
        : locale === 'es'
          ? `Hoy · ${ddmm}`
          : `今天 · ${mmdd}`;
    return { key: 'today', label, isToday: true };
  }

  if (diffDays === 1) {
    const label =
      locale === 'en'
        ? `Yesterday · ${mmdd}`
        : locale === 'es'
          ? `Ayer · ${ddmm}`
          : `昨天 · ${mmdd}`;
    return { key: 'yesterday', label, isToday: false };
  }

  if (diffDays < 7) {
    const wd = date.getDay();
    const label =
      locale === 'en'
        ? `${WEEKDAYS_EN[wd]}, ${MONTHS_EN[date.getMonth()]} ${date.getDate()}`
        : locale === 'es'
          ? `${WEEKDAYS_ES[wd]}, ${date.getDate()} ${MONTHS_ES[date.getMonth()]}`
          : `${mmdd}（${WEEKDAYS_ZH[wd]}）`;
    return { key: `day-${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`, label, isToday: false };
  }

  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()) {
    const label =
      locale === 'en'
        ? 'Earlier this month'
        : locale === 'es'
          ? 'Este mes'
          : '本月較早';
    return { key: `month-${date.getFullYear()}-${date.getMonth()}-earlier`, label, isToday: false };
  }

  const label =
    locale === 'en'
      ? `${MONTHS_EN[date.getMonth()]} ${date.getFullYear()}`
      : locale === 'es'
        ? `${MONTHS_ES[date.getMonth()]} ${date.getFullYear()}`
        : `${date.getFullYear()} 年 ${date.getMonth() + 1} 月`;
  return { key: `month-${date.getFullYear()}-${date.getMonth()}`, label, isToday: false };
}

export function groupItemsByDateSection<T>(
  items: T[],
  getDateIso: (item: T) => string,
  locale: 'zh-TW' | 'en' | 'es'
): DateSectionGroup<T>[] {
  if (items.length === 0) return [];
  const now = new Date();
  const groups: DateSectionGroup<T>[] = [];
  const byKey = new Map<string, DateSectionGroup<T>>();

  for (const item of items) {
    const meta = describeDateSection(getDateIso(item), locale, now);
    let group = byKey.get(meta.key);
    if (!group) {
      group = { key: meta.key, label: meta.label, isToday: meta.isToday, items: [] };
      byKey.set(meta.key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

export function formatFullDateTime(dateIso: string): string {
  const date = new Date(dateIso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatAddressLabel(addr: MailAddress, unknownLabel = '未知寄件者'): string {
  if (addr.name && addr.name.toLowerCase() !== addr.address.toLowerCase()) {
    return addr.name;
  }
  return addr.address || unknownLabel;
}

export function formatAddressFull(addr: MailAddress, unknownLabel = '未知'): string {
  if (addr.name && addr.address && addr.name.toLowerCase() !== addr.address.toLowerCase()) {
    return `${addr.name} <${addr.address}>`;
  }
  return addr.address || addr.name || unknownLabel;
}

export function getInitials(addr: MailAddress): string {
  const label = (addr.name || addr.address || '?').trim();
  if (!label) return '?';
  // If starts with CJK character, use first character
  if (/[\u4e00-\u9fff]/.test(label[0])) {
    return label[0];
  }
  const parts = label.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return label.slice(0, 2).toUpperCase();
}

const AVATAR_TONES = [
  'bg-[#EFF4FF] text-[#1D4ED8] dark:bg-[#1E3A8A]/60 dark:text-[#93C5FD]',
  'bg-[#F1F5F9] text-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]',
  'bg-[#ECFDF5] text-[#047857] dark:bg-[#064E3B]/60 dark:text-[#6EE7B7]',
  'bg-[#FEF3C7] text-[#B45309] dark:bg-[#78350F]/60 dark:text-[#FCD34D]',
  'bg-[#F3E8FF] text-[#6D28D9] dark:bg-[#4C1D95]/60 dark:text-[#C4B5FD]',
  'bg-[#FFF1F2] text-[#BE123C] dark:bg-[#881337]/60 dark:text-[#FDA4AF]',
];

export function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

const THREAD_PREFIX_RE = /^(?:(?:re|fwd|fw|rv|r|aw|sv|答覆|回覆|轉寄|回复|转发)(?:\[\d+\])?\s*[:：]\s*)+/i;

export function normalizeThreadSubject(subject: string): string {
  const cleaned = (subject || '').trim().replace(THREAD_PREFIX_RE, '').trim().replace(/\s+/g, ' ');
  return cleaned.toLowerCase();
}

export interface MailThreadGroup {
  threadKey: string;
  latest: MailSummary;
  messages: MailSummary[];
  participants: string[];
  unreadCount: number;
  hasAttachments: boolean;
  hasStarred: boolean;
}

export function groupMessagesBySubjectThread(
  messages: MailSummary[],
  readSet: Set<string>,
  starredSet: Set<string>,
  unknownSenderLabel: string
): MailThreadGroup[] {
  if (messages.length === 0) return [];
  const groups: MailThreadGroup[] = [];
  const byKey = new Map<string, MailThreadGroup>();

  for (const msg of messages) {
    const norm = normalizeThreadSubject(msg.subject);
    const key = norm ? `subj:${norm}` : `uid:${msg.uid}`;
    let group = byKey.get(key);
    const senderLabel = formatAddressLabel(msg.from, unknownSenderLabel);
    const isUnread = !readSet.has(msg.uid);
    const isStarred = starredSet.has(msg.uid);

    if (!group) {
      group = {
        threadKey: key,
        latest: msg,
        messages: [msg],
        participants: [senderLabel],
        unreadCount: isUnread ? 1 : 0,
        hasAttachments: Boolean(msg.hasAttachments),
        hasStarred: isStarred,
      };
      byKey.set(key, group);
      groups.push(group);
    } else {
      group.messages.push(msg);
      if (!group.participants.includes(senderLabel)) {
        group.participants.push(senderLabel);
      }
      if (isUnread) group.unreadCount += 1;
      if (msg.hasAttachments) group.hasAttachments = true;
      if (isStarred) group.hasStarred = true;
    }
  }

  return groups;
}
