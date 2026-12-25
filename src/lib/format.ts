import type { MailAddress } from '../types/mail';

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
