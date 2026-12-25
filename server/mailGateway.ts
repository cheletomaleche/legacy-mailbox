import nodemailer from 'nodemailer';
import type SMTPConnection from 'nodemailer/lib/smtp-connection/index.js';
import { simpleParser } from 'mailparser';
import type { AddressObject, ParsedMail } from 'mailparser';
import type {
  ConnectionTestResult,
  MailAddress,
  MailAttachmentMeta,
  MailDetail,
  MailLoginPayload,
  MailSummary,
  SendMailPayload,
} from '../src/types/mail.ts';
import { createNtlmType1Base64, createNtlmType3Base64 } from './ntlm.ts';
import { Pop3Client } from './pop3Client.ts';
import {
  assertSafeMailHost,
  sanitizeDownloadFilename,
  sanitizeEmailHtml,
  type CachedAttachment,
} from './security.ts';

const INLINE_RETR_THRESHOLD_BYTES = 180 * 1024; // Fetch full RETR directly for messages <= 180KB

function extractAddresses(obj: AddressObject | AddressObject[] | undefined): MailAddress[] {
  if (!obj) return [];
  const list = Array.isArray(obj) ? obj : [obj];
  const result: MailAddress[] = [];
  for (const item of list) {
    for (const v of item.value || []) {
      if (v.address || v.name) {
        result.push({
          name: (v.name || '').trim(),
          address: (v.address || '').trim(),
        });
      }
    }
  }
  return result;
}

function buildSnippet(parsed: ParsedMail): string {
  const source =
    (parsed.text || '').trim() ||
    (typeof parsed.html === 'string'
      ? parsed.html
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
      : '');
  return source.replace(/\s+/g, ' ').trim().slice(0, 140) || '（無預覽內容）';
}

function formatFriendlyNetworkError(err: unknown, protocol: 'POP3' | 'SMTP', port: number): {
  message: string;
  hint?: string;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes('auth') ||
    lower.includes('invalid') ||
    lower.includes('535') ||
    lower.includes('login') ||
    lower.includes('logon') ||
    lower.includes('password')
  ) {
    return {
      message: `${protocol} 帳號或密碼驗證失敗（${raw}）`,
      hint: '請確認 AD 登入帳號（例如 alice，不需加 @example.com）與密碼，並確認「安全密碼驗證 (SPA)」已勾選。',
    };
  }
  if (lower.includes('econnrefused')) {
    return {
      message: `${protocol} 伺服器拒絕連線（連接埠 ${port}）`,
      hint: '請檢查主機名稱與連接埠是否正確（example.com 預設 POP3:110、SMTP:587）。',
    };
  }
  if (lower.includes('etimedout') || lower.includes('逾時') || lower.includes('timeout')) {
    const port25Hint =
      protocol === 'SMTP' && port === 25
        ? '雲端環境預設封鎖對外 25 埠，請改用 587 埠並啟用安全密碼驗證（SPA / NTLM）。'
        : '請確認目標伺服器允許外部連線，或嘗試調整連接埠與加密方式。';
    return {
      message: `${protocol} 連線逾時（連接埠 ${port}）`,
      hint: port25Hint,
    };
  }
  if (lower.includes('enotfound') || lower.includes('解析')) {
    return {
      message: `找不到 ${protocol} 伺服器主機（${raw}）`,
      hint: '請確認主機名稱拼字是否正確（例如 example.com）。',
    };
  }
  if (lower.includes('certificate') || lower.includes('ssl') || lower.includes('tls') || lower.includes('wrong version') || lower.includes('unsupported protocol')) {
    return {
      message: `${protocol} TLS/SSL 加密交握失敗（${raw}）`,
      hint: 'Exchange 2010 建議使用「無加密 + 安全密碼驗證（SPA）」連線至 110 / 587 埠。',
    };
  }
  return { message: `${protocol} 錯誤：${raw}` };
}

async function smtpNtlmCustomAuth(ctx: SMTPConnection.CustomAuthenticationContext): Promise<boolean> {
  const user = ctx.auth.credentials.user || '';
  const pass = ctx.auth.credentials.pass || '';

  const type1 = createNtlmType1Base64();
  const cmd1 = await ctx.sendCommand(`AUTH NTLM ${type1}`);
  if (cmd1.status !== 334) {
    ctx.reject(new Error(cmd1.response || 'SMTP 伺服器不支援 NTLM 驗證'));
    return false;
  }

  const challengeB64 = (cmd1.text || '').trim();
  const type3 = createNtlmType3Base64(challengeB64, user, pass);
  const cmd2 = await ctx.sendCommand(type3);
  if (cmd2.status !== 235) {
    ctx.reject(new Error(cmd2.response || 'SMTP NTLM 帳號或密碼驗證失敗'));
    return false;
  }

  return true;
}

function createSmtpTransporter(creds: MailLoginPayload) {
  const useNtlm = creds.smtpAuth && creds.smtpUseSpa;
  return nodemailer.createTransport({
    host: creds.smtpHost,
    port: creds.smtpPort,
    secure: creds.smtpSecurity === 'SSL',
    requireTLS: creds.smtpSecurity === 'STARTTLS',
    ignoreTLS: creds.smtpSecurity === 'NONE',
    auth: creds.smtpAuth
      ? useNtlm
        ? {
            type: 'custom' as const,
            method: 'NTLM',
            user: creds.username,
            pass: creds.password,
          }
        : {
            user: creds.username,
            pass: creds.password,
          }
      : undefined,
    customAuth: useNtlm
      ? {
          NTLM: smtpNtlmCustomAuth,
        }
      : undefined,
    tls: {
      rejectUnauthorized: !creds.trustSelfSigned,
    },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
}

export async function verifyPop3Login(creds: MailLoginPayload): Promise<{ messageCount: number }> {
  await assertSafeMailHost(creds.pop3Host);
  const client = new Pop3Client({
    host: creds.pop3Host,
    port: creds.pop3Port,
    security: creds.pop3Security,
    trustSelfSigned: creds.trustSelfSigned,
  });

  try {
    await client.connect();
    await client.login(creds.username, creds.password, creds.pop3UseSpa);
    const { count } = await client.stat();
    return { messageCount: count };
  } catch (err) {
    const formatted = formatFriendlyNetworkError(err, 'POP3', creds.pop3Port);
    throw new Error(formatted.hint ? `${formatted.message} ${formatted.hint}` : formatted.message);
  } finally {
    await client.quit();
  }
}

export async function testMailConnections(creds: MailLoginPayload): Promise<ConnectionTestResult> {
  const result: ConnectionTestResult = {
    pop3: { ok: false, message: '' },
    smtp: { ok: false, message: '' },
  };

  // Test POP3
  try {
    await assertSafeMailHost(creds.pop3Host);
    const client = new Pop3Client({
      host: creds.pop3Host,
      port: creds.pop3Port,
      security: creds.pop3Security,
      trustSelfSigned: creds.trustSelfSigned,
    });
    try {
      await client.connect();
      await client.login(creds.username, creds.password, creds.pop3UseSpa);
      const { count } = await client.stat();
      result.pop3 = {
        ok: true,
        message: `連線成功（${creds.pop3UseSpa ? 'SPA/NTLM' : '標準驗證'}），收件匣共有 ${count} 封郵件`,
        messageCount: count,
      };
    } finally {
      await client.quit();
    }
  } catch (err) {
    const formatted = formatFriendlyNetworkError(err, 'POP3', creds.pop3Port);
    result.pop3 = {
      ok: false,
      message: formatted.message,
      hint: formatted.hint,
    };
  }

  // Test SMTP
  try {
    await assertSafeMailHost(creds.smtpHost);
    const transporter = createSmtpTransporter(creds);
    await transporter.verify();
    transporter.close();
    result.smtp = {
      ok: true,
      message: `SMTP 驗證成功（${creds.smtpHost}:${creds.smtpPort}${creds.smtpUseSpa ? ' · SPA/NTLM' : ''}）`,
    };
  } catch (err) {
    const formatted = formatFriendlyNetworkError(err, 'SMTP', creds.smtpPort);
    result.smtp = {
      ok: false,
      message: formatted.message,
      hint: formatted.hint,
    };
  }

  return result;
}

const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]);
const MAX_INLINE_CID_IMAGE_BYTES = 4 * 1024 * 1024;

function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildParsedBodies(parsed: ParsedMail): {
  textBody: string;
  sanitizedHtml: string | null;
  matchedInlineIndexes: Set<number>;
} {
  const rawHtml = typeof parsed.html === 'string' && parsed.html.trim() ? parsed.html : null;
  const matchedInlineIndexes = new Set<number>();

  // Sanitize HTML first (bounded to 500KB markup), then substitute cid: inline raster images
  // so base64 image payloads are never truncated by the HTML size cap.
  let sanitizedHtml = rawHtml ? sanitizeEmailHtml(rawHtml) : null;

  if (sanitizedHtml && Array.isArray(parsed.attachments) && parsed.attachments.length > 0) {
    const cidMap = new Map<string, { dataUri: string; index: number }>();
    parsed.attachments.forEach((att, idx) => {
      const rawCid = (att.cid || att.contentId || '').replace(/^<|>$/g, '').trim();
      const mime = (att.contentType || '').toLowerCase().split(';')[0].trim();
      if (
        SAFE_INLINE_IMAGE_MIMES.has(mime) &&
        att.content &&
        att.content.length > 0 &&
        att.content.length <= MAX_INLINE_CID_IMAGE_BYTES
      ) {
        const entry = {
          dataUri: `data:${mime};base64,${att.content.toString('base64')}`,
          index: idx,
        };
        if (rawCid) {
          cidMap.set(rawCid.toLowerCase(), entry);
          const atIdx = rawCid.indexOf('@');
          if (atIdx > 0) {
            cidMap.set(rawCid.slice(0, atIdx).toLowerCase(), entry);
          }
        }
        if (att.filename) {
          cidMap.set(att.filename.trim().toLowerCase(), entry);
        }
      }
    });
    if (cidMap.size > 0) {
      sanitizedHtml = sanitizedHtml.replace(/cid:([^"'\s<>)]+)/gi, (fullMatch, cidRef: string) => {
        let decoded = cidRef.trim();
        try {
          decoded = decodeURIComponent(decoded);
        } catch {
          // keep original if malformed percent-encoding
        }
        const key = decoded.toLowerCase();
        const direct = cidMap.get(key);
        if (direct) {
          matchedInlineIndexes.add(direct.index);
          return direct.dataUri;
        }
        const atIdx = key.indexOf('@');
        if (atIdx > 0) {
          const prefixMatch = cidMap.get(key.slice(0, atIdx));
          if (prefixMatch) {
            matchedInlineIndexes.add(prefixMatch.index);
            return prefixMatch.dataUri;
          }
        }
        return fullMatch;
      });
    }
  }

  const parsedText = (parsed.text || '').trim();
  const textBody = parsedText || (rawHtml ? htmlToPlainText(rawHtml) : '');

  return {
    textBody,
    sanitizedHtml: sanitizedHtml && sanitizedHtml.trim() ? sanitizedHtml : null,
    matchedInlineIndexes,
  };
}

function buildAttachmentCollections(
  parsed: ParsedMail,
  matchedInlineIndexes: Set<number>
): {
  attachmentMetas: MailAttachmentMeta[];
  cachedAttachments: CachedAttachment[];
} {
  const parsedAttachments = parsed.attachments || [];
  const attachmentMetas: MailAttachmentMeta[] = [];
  const cachedAttachments: CachedAttachment[] = [];

  parsedAttachments.forEach((att, idx) => {
    const filename = sanitizeDownloadFilename(att.filename || `attachment-${idx + 1}`);
    const disposition = (att.contentDisposition || '').toLowerCase().trim();
    const isInline =
      matchedInlineIndexes.has(idx) ||
      Boolean(att.related) ||
      disposition === 'inline';

    attachmentMetas.push({
      index: idx,
      filename,
      contentType: att.contentType || 'application/octet-stream',
      size: att.size || att.content.length,
      isInline,
    });
    cachedAttachments.push({
      filename,
      contentType: att.contentType || 'application/octet-stream',
      content: att.content,
    });
  });

  return { attachmentMetas, cachedAttachments };
}

export interface FetchInboxOptions {
  limit?: number;
  beforeMsgNum?: number;
  beforeUid?: string;
}

export async function fetchInbox(
  creds: MailLoginPayload,
  options: FetchInboxOptions = {}
): Promise<{
  messages: MailSummary[];
  fullEntries: Array<{ key: string; detail: MailDetail; attachments: CachedAttachment[] }>;
  totalCount: number;
  hasMore: boolean;
  remainingCount: number;
}> {
  await assertSafeMailHost(creds.pop3Host);
  const limit = Math.min(50, Math.max(5, options.limit ?? creds.fetchLimit ?? 30));

  const client = new Pop3Client({
    host: creds.pop3Host,
    port: creds.pop3Port,
    security: creds.pop3Security,
    trustSelfSigned: creds.trustSelfSigned,
  });

  try {
    await client.connect();
    await client.login(creds.username, creds.password, creds.pop3UseSpa);
    const { count } = await client.stat();
    if (count === 0) {
      return { messages: [], fullEntries: [], totalCount: 0, hasMore: false, remainingCount: 0 };
    }

    // POP3 is strictly sequential — never overlap LIST and UIDL commands
    const sizeMap = await client.list();
    const uidlMap = await client.uidl();

    let endNum = count;
    const hasBeforeCursor =
      Boolean(options.beforeUid) ||
      (typeof options.beforeMsgNum === 'number' && Number.isFinite(options.beforeMsgNum) && options.beforeMsgNum > 0);

    if (hasBeforeCursor) {
      let anchorNum: number | null = null;
      if (options.beforeUid && uidlMap.size > 0) {
        for (const [num, uid] of uidlMap.entries()) {
          if (uid === options.beforeUid) {
            anchorNum = num;
            break;
          }
        }
      }
      if (anchorNum === null && typeof options.beforeMsgNum === 'number' && options.beforeMsgNum > 0) {
        anchorNum = Math.min(count + 1, Math.floor(options.beforeMsgNum));
      }
      endNum = anchorNum !== null ? Math.min(count, anchorNum - 1) : 0;
    }

    if (endNum < 1) {
      return {
        messages: [],
        fullEntries: [],
        totalCount: count,
        hasMore: false,
        remainingCount: 0,
      };
    }

    const startNum = Math.max(1, endNum - limit + 1);
    const messages: MailSummary[] = [];
    const fullEntries: Array<{ key: string; detail: MailDetail; attachments: CachedAttachment[] }> = [];

    for (let msgNum = endNum; msgNum >= startNum; msgNum--) {
      const size = sizeMap.get(msgNum) ?? 0;
      const uid = uidlMap.get(msgNum) || `msg-${msgNum}-${size}`;
      const fetchFullNow = size > 0 && size <= INLINE_RETR_THRESHOLD_BYTES;

      let rawBuf: Buffer;
      let isPartial = false;

      if (fetchFullNow) {
        rawBuf = await client.retr(msgNum);
      } else {
        try {
          rawBuf = await client.top(msgNum, 40);
          isPartial = true;
        } catch {
          rawBuf = await client.retr(msgNum);
          isPartial = false;
        }
      }

      const parsed = await simpleParser(rawBuf);
      const fromList = extractAddresses(parsed.from);
      const from: MailAddress = fromList[0] || { name: '', address: '未知寄件者' };
      const to = extractAddresses(parsed.to);
      const cc = extractAddresses(parsed.cc);
      const replyTo = extractAddresses(parsed.replyTo)[0];
      const subject = (parsed.subject || '').trim() || '（無主旨）';
      const dateIso = parsed.date ? parsed.date.toISOString() : new Date().toISOString();
      const snippet = buildSnippet(parsed);

      const contentTypeHeader = String(parsed.headers.get('content-type') || '').toLowerCase();
      const parsedAttachments = parsed.attachments || [];
      const likelyHasAttachments =
        parsedAttachments.length > 0 ||
        (isPartial && (contentTypeHeader.includes('multipart/mixed') || size > INLINE_RETR_THRESHOLD_BYTES));

      const summary: MailSummary = {
        uid,
        msgNum,
        from,
        to,
        cc,
        subject,
        dateIso,
        snippet,
        size,
        hasAttachments: likelyHasAttachments,
        attachmentCount: parsedAttachments.length,
        isPartial,
        messageId: parsed.messageId || undefined,
      };

      messages.push(summary);

      if (!isPartial) {
        const { textBody, sanitizedHtml, matchedInlineIndexes } = buildParsedBodies(parsed);
        const { attachmentMetas, cachedAttachments } = buildAttachmentCollections(
          parsed,
          matchedInlineIndexes
        );
        const references = Array.isArray(parsed.references)
          ? parsed.references
          : parsed.references
            ? [parsed.references]
            : undefined;

        fullEntries.push({
          key: `${msgNum}:${uid}`,
          detail: {
            ...summary,
            textBody,
            sanitizedHtml,
            attachments: attachmentMetas,
            replyTo,
            references,
          },
          attachments: cachedAttachments,
        });
      }
    }

    const remainingCount = Math.max(0, startNum - 1);
    const hasMore = remainingCount > 0;
    return { messages, fullEntries, totalCount: count, hasMore, remainingCount };
  } catch (err) {
    const formatted = formatFriendlyNetworkError(err, 'POP3', creds.pop3Port);
    throw new Error(formatted.hint ? `${formatted.message} ${formatted.hint}` : formatted.message);
  } finally {
    await client.quit();
  }
}

export async function fetchMessageDetail(
  creds: MailLoginPayload,
  msgNum: number,
  expectedUid?: string
): Promise<{ detail: MailDetail; attachments: CachedAttachment[] }> {
  await assertSafeMailHost(creds.pop3Host);

  const client = new Pop3Client({
    host: creds.pop3Host,
    port: creds.pop3Port,
    security: creds.pop3Security,
    trustSelfSigned: creds.trustSelfSigned,
  });

  try {
    await client.connect();
    await client.login(creds.username, creds.password, creds.pop3UseSpa);

    // POP3 is strictly sequential — never overlap LIST and UIDL commands
    const sizeMap = await client.list();
    const uidlMap = await client.uidl();
    let targetMsgNum = msgNum;

    if (expectedUid && uidlMap.size > 0) {
      if (uidlMap.get(msgNum) !== expectedUid) {
        for (const [num, uid] of uidlMap.entries()) {
          if (uid === expectedUid) {
            targetMsgNum = num;
            break;
          }
        }
      }
    }

    const rawBuf = await client.retr(targetMsgNum);
    const parsed = await simpleParser(rawBuf);
    const size = sizeMap.get(targetMsgNum) ?? rawBuf.length;
    const uid = uidlMap.get(targetMsgNum) || expectedUid || `msg-${targetMsgNum}-${size}`;

    const fromList = extractAddresses(parsed.from);
    const from: MailAddress = fromList[0] || { name: '', address: '未知寄件者' };
    const to = extractAddresses(parsed.to);
    const cc = extractAddresses(parsed.cc);
    const replyTo = extractAddresses(parsed.replyTo)[0];
    const subject = (parsed.subject || '').trim() || '（無主旨）';
    const dateIso = parsed.date ? parsed.date.toISOString() : new Date().toISOString();
    const snippet = buildSnippet(parsed);

    const { textBody, sanitizedHtml, matchedInlineIndexes } = buildParsedBodies(parsed);
    const { attachmentMetas, cachedAttachments } = buildAttachmentCollections(
      parsed,
      matchedInlineIndexes
    );
    const references = Array.isArray(parsed.references)
      ? parsed.references
      : parsed.references
        ? [parsed.references]
        : undefined;

    return {
      detail: {
        uid,
        msgNum: targetMsgNum,
        from,
        to,
        cc,
        subject,
        dateIso,
        snippet,
        size,
        hasAttachments: attachmentMetas.length > 0,
        attachmentCount: attachmentMetas.length,
        isPartial: false,
        messageId: parsed.messageId || undefined,
        textBody,
        sanitizedHtml,
        attachments: attachmentMetas,
        replyTo,
        references,
      },
      attachments: cachedAttachments,
    };
  } catch (err) {
    const formatted = formatFriendlyNetworkError(err, 'POP3', creds.pop3Port);
    throw new Error(formatted.hint ? `${formatted.message} ${formatted.hint}` : formatted.message);
  } finally {
    await client.quit();
  }
}

function parseRecipientList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;，；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const EMAIL_SIMPLE_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_TOTAL_ATTACHMENT_BYTES = 12 * 1024 * 1024; // 12MB

export async function sendMail(
  creds: MailLoginPayload,
  payload: SendMailPayload
): Promise<{
  messageId: string;
  sentAt: string;
  to: string[];
  cc: string[];
  bcc: string[];
}> {
  await assertSafeMailHost(creds.smtpHost);

  const to = parseRecipientList(payload.to);
  const cc = parseRecipientList(payload.cc);
  const bcc = parseRecipientList(payload.bcc);

  if (to.length === 0) {
    throw new Error('請至少填寫一位收件者');
  }

  for (const addr of [...to, ...cc, ...bcc]) {
    if (!EMAIL_SIMPLE_REGEX.test(addr)) {
      throw new Error(`電子郵件格式不正確：${addr}`);
    }
  }

  const subject = (payload.subject || '').trim() || '（無主旨）';
  const body = typeof payload.body === 'string' ? payload.body : '';

  const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];
  let totalBytes = 0;

  if (Array.isArray(payload.attachments)) {
    for (const att of payload.attachments) {
      if (!att || typeof att.base64Content !== 'string') continue;
      const buf = Buffer.from(att.base64Content, 'base64');
      totalBytes += buf.length;
      if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
        throw new Error('附件總大小不可超過 12 MB');
      }
      attachments.push({
        filename: sanitizeDownloadFilename(att.filename),
        content: buf,
        contentType: att.contentType || 'application/octet-stream',
      });
    }
  }

  const transporter = createSmtpTransporter(creds);
  try {
    const info = await transporter.sendMail({
      from: creds.email,
      to,
      cc: cc.length ? cc : undefined,
      bcc: bcc.length ? bcc : undefined,
      subject,
      text: body,
      inReplyTo: payload.inReplyTo || undefined,
      references: payload.references && payload.references.length ? payload.references : undefined,
      attachments: attachments.length ? attachments : undefined,
    });

    return {
      messageId: info.messageId || `sent-${Date.now()}`,
      sentAt: new Date().toISOString(),
      to,
      cc,
      bcc,
    };
  } catch (err) {
    const formatted = formatFriendlyNetworkError(err, 'SMTP', creds.smtpPort);
    throw new Error(formatted.hint ? `${formatted.message} ${formatted.hint}` : formatted.message);
  } finally {
    transporter.close();
  }
}
