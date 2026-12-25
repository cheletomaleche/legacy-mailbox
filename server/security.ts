import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import sanitizeHtml from 'sanitize-html';
import type { MailDetail, MailLoginPayload, MailServerConfig, SecurityMode } from '../src/types/mail.ts';

export interface CachedAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
}

export interface CachedMessageEntry {
  detail: MailDetail;
  attachments: CachedAttachment[];
  cachedAt: number;
}

export interface MailSession {
  token: string;
  credentials: MailLoginPayload;
  createdAt: number;
  lastActiveAt: number;
  messageCache: Map<string, CachedMessageEntry>;
}

const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours idle timeout
const MAX_CACHED_MESSAGES_PER_SESSION = 150;

const sessions = new Map<string, MailSession>();

// Periodic idle session cleanup
setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions.entries()) {
    if (now - session.lastActiveAt > SESSION_TTL_MS) {
      sessions.delete(token);
    }
  }
}, 10 * 60 * 1000).unref();

export function createSession(credentials: MailLoginPayload): MailSession {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const session: MailSession = {
    token,
    credentials: { ...credentials },
    createdAt: now,
    lastActiveAt: now,
    messageCache: new Map(),
  };
  sessions.set(token, session);
  return session;
}

export function getSession(token: string | undefined): MailSession | null {
  if (!token || token.length < 32) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() - session.lastActiveAt > SESSION_TTL_MS) {
    sessions.delete(token);
    return null;
  }
  session.lastActiveAt = Date.now();
  return session;
}

export function deleteSession(token: string): void {
  sessions.delete(token);
}

export function setCachedMessage(
  session: MailSession,
  key: string,
  entry: CachedMessageEntry
): void {
  if (session.messageCache.size >= MAX_CACHED_MESSAGES_PER_SESSION) {
    const oldestKey = session.messageCache.keys().next().value;
    if (oldestKey) session.messageCache.delete(oldestKey);
  }
  session.messageCache.set(key, entry);
}

export function toPublicConfig(creds: MailLoginPayload): MailServerConfig {
  return {
    username: creds.username,
    email: creds.email,
    incomingProtocol: creds.incomingProtocol,
    pop3Host: creds.pop3Host,
    pop3Port: creds.pop3Port,
    pop3Security: creds.pop3Security,
    pop3UseSpa: creds.pop3UseSpa,
    smtpHost: creds.smtpHost,
    smtpPort: creds.smtpPort,
    smtpSecurity: creds.smtpSecurity,
    smtpAuth: creds.smtpAuth,
    smtpUseSpa: creds.smtpUseSpa,
    trustSelfSigned: creds.trustSelfSigned,
    allowLegacyTls: creds.allowLegacyTls,
    imapReadOnly: creds.imapReadOnly,
    fetchLimit: creds.fetchLimit,
  };
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // Private 172.16.0.0/12
  if (a === 192 && b === 168) return true; // Private 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) return isBlockedIpv4(mapped);
  }
  if (
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb') ||
    normalized.startsWith('ff')
  ) {
    return true;
  }
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return isBlockedIpv4(ip);
  if (kind === 6) return isBlockedIpv6(ip);
  return true;
}

const HOSTNAME_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export async function assertSafeMailHost(rawHost: string): Promise<string> {
  const host = (rawHost || '').trim().toLowerCase();
  if (!host || host.length > 253) {
    throw new Error('請輸入有效的郵件伺服器主機名稱');
  }
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.includes('://') ||
    host.includes('/') ||
    /\s/.test(host)
  ) {
    throw new Error('不允許連線至本機或內部網段主機');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error('不允許連線至私有或本機 IP 位址');
    }
    return host;
  }

  if (!HOSTNAME_PATTERN.test(host)) {
    throw new Error(`主機名稱格式不正確：${host}`);
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      throw new Error(`無法解析郵件伺服器位址：${host}`);
    }
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        throw new Error('目標郵件伺服器解析為受限制的內部網路位址');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('受限制')) {
      throw err;
    }
    throw new Error(`無法解析伺服器主機 ${host}，請檢查主機名稱是否正確`);
  }

  return host;
}

const ALLOWED_WELL_KNOWN_MAIL_PORTS = new Set([25, 110, 143, 465, 587, 993, 995]);

export function assertSafeMailPort(rawPort: unknown, label: string): number {
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${label}連接埠無效`);
  }
  if (port < 1024 && !ALLOWED_WELL_KNOWN_MAIL_PORTS.has(port)) {
    throw new Error(`${label}僅支援標準郵件連接埠（25/110/465/587/995）或 1024 以上連接埠`);
  }
  return port;
}

export function assertSecurityMode(raw: unknown): SecurityMode {
  if (raw === 'NONE' || raw === 'STARTTLS' || raw === 'SSL') {
    return raw;
  }
  return 'NONE';
}

export function validateLoginPayload(body: unknown): MailLoginPayload {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const rawUsername = typeof b.username === 'string' ? b.username.trim() : '';
  const rawEmail = typeof b.email === 'string' ? b.email.trim() : '';
  const password = typeof b.password === 'string' ? b.password : '';

  const pop3Host = typeof b.pop3Host === 'string' && b.pop3Host.trim() ? b.pop3Host.trim() : 'example.com';
  const smtpHost = typeof b.smtpHost === 'string' && b.smtpHost.trim() ? b.smtpHost.trim() : 'example.com';

  // Accept bare username (e.g. alice), DOMAIN\user, or full email
  let username = rawUsername;
  let email = rawEmail;

  if (!username && email) {
    username = email.includes('@') ? email.split('@')[0] : email;
  }
  if (!username) {
    throw new Error('請輸入您的登入帳號（例如 alice）');
  }
  if (/[\r\n]/.test(username)) {
    throw new Error('帳號包含不合法字元');
  }
  if (!password) {
    throw new Error('請輸入信箱密碼');
  }

  // Derive sender email address if not explicitly supplied
  if (!email) {
    if (username.includes('@')) {
      email = username;
      // For Exchange SPA on example.com, short sAMAccountName is typically the local part
      const [localPart, domainPart] = username.split('@');
      if (domainPart?.toLowerCase() === pop3Host.toLowerCase()) {
        username = localPart;
      }
    } else {
      const bareUser = username.includes('\\') ? username.split('\\', 2)[1] : username;
      email = `${bareUser}@${pop3Host}`;
    }
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('寄件電子郵件格式不正確');
  }

  const incomingProtocol = b.incomingProtocol === 'IMAP' ? 'IMAP' : 'POP3';
  const pop3Port = assertSafeMailPort(b.pop3Port ?? 110, 'POP3 ');
  const smtpPort = assertSafeMailPort(b.smtpPort ?? 587, 'SMTP ');
  const pop3Security = assertSecurityMode(b.pop3Security);
  const smtpSecurity = assertSecurityMode(b.smtpSecurity);
  const pop3UseSpa = typeof b.pop3UseSpa === 'boolean' ? b.pop3UseSpa : true;
  const smtpAuth = typeof b.smtpAuth === 'boolean' ? b.smtpAuth : true;
  const smtpUseSpa = typeof b.smtpUseSpa === 'boolean' ? b.smtpUseSpa : true;
  const trustSelfSigned = typeof b.trustSelfSigned === 'boolean' ? b.trustSelfSigned : true;
  const allowLegacyTls = typeof b.allowLegacyTls === 'boolean' ? b.allowLegacyTls : false;
  const imapReadOnly = typeof b.imapReadOnly === 'boolean' ? b.imapReadOnly : false;
  const rawLimit = Number(b.fetchLimit ?? 30);
  const fetchLimit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(5, Math.round(rawLimit))) : 30;

  return {
    username,
    email,
    password,
    incomingProtocol,
    pop3Host,
    pop3Port,
    pop3Security,
    pop3UseSpa,
    smtpHost,
    smtpPort,
    smtpSecurity,
    smtpAuth,
    smtpUseSpa,
    trustSelfSigned,
    allowLegacyTls,
    imapReadOnly,
    fetchLimit,
  };
}

const MAX_EMAIL_HTML_CHARS = 500_000;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i;

export function sanitizeEmailHtml(rawHtml: string): string {
  const boundedHtml =
    rawHtml.length > MAX_EMAIL_HTML_CHARS ? rawHtml.slice(0, MAX_EMAIL_HTML_CHARS) : rawHtml;

  return sanitizeHtml(boundedHtml, {
    allowedTags: [
      'a',
      'abbr',
      'b',
      'blockquote',
      'br',
      'caption',
      'center',
      'code',
      'col',
      'colgroup',
      'dd',
      'del',
      'div',
      'dl',
      'dt',
      'em',
      'font',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'hr',
      'i',
      'img',
      'ins',
      'li',
      'ol',
      'p',
      'pre',
      'q',
      's',
      'small',
      'span',
      'strong',
      'sub',
      'sup',
      'table',
      'tbody',
      'td',
      'tfoot',
      'th',
      'thead',
      'tr',
      'u',
      'ul',
    ],
    allowedAttributes: {
      a: ['href', 'title'],
      img: ['src', 'alt', 'width', 'height', 'title'],
      td: ['colspan', 'rowspan', 'align', 'valign', 'width', 'bgcolor'],
      th: ['colspan', 'rowspan', 'align', 'valign', 'width', 'bgcolor'],
      table: ['width', 'cellpadding', 'cellspacing', 'border', 'align'],
      font: ['color', 'size'],
      '*': ['dir', 'lang'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: {
      img: ['http', 'https', 'cid', 'data'],
      a: ['http', 'https', 'mailto'],
    },
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      }),
      img: (tagName, attribs) => {
        const src = (attribs.src || '').trim();
        const isSafeData = src.startsWith('data:') ? SAFE_DATA_IMAGE_RE.test(src) : true;
        const nextAttribs: Record<string, string> = {
          ...attribs,
          referrerpolicy: 'no-referrer',
          loading: 'eager',
        };
        if (!isSafeData) {
          delete nextAttribs.src;
        }
        return {
          tagName,
          attribs: nextAttribs,
        };
      },
    },
  });
}

export function sanitizeDownloadFilename(name: string): string {
  const cleaned = (name || 'attachment')
    .replace(/[\r\n\0\\/:*?"<>|]/g, '_')
    .trim();
  return cleaned.slice(0, 180) || 'attachment';
}
