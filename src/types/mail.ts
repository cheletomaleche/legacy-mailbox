export type SecurityMode = 'NONE' | 'STARTTLS' | 'SSL';

export type IncomingProtocol = 'POP3' | 'IMAP';

export type ImapFolderRole =
  | 'inbox'
  | 'sent'
  | 'drafts'
  | 'trash'
  | 'junk'
  | 'archive'
  | 'all'
  | 'custom';

export interface ImapFolderInfo {
  name: string;
  displayName: string;
  delimiter: string;
  role: ImapFolderRole;
  selectable: boolean;
  totalCount?: number;
  unreadCount?: number;
}

export interface MailServerConfig {
  username: string;
  email: string;
  incomingProtocol: IncomingProtocol;
  pop3Host: string;
  pop3Port: number;
  pop3Security: SecurityMode;
  pop3UseSpa: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SecurityMode;
  smtpAuth: boolean;
  smtpUseSpa: boolean;
  trustSelfSigned: boolean;
  allowLegacyTls: boolean;
  imapReadOnly: boolean;
  fetchLimit: number;
}

export interface MailLoginPayload extends MailServerConfig {
  password: string;
}

export interface MailAddress {
  name: string;
  address: string;
}

export interface MailAttachmentMeta {
  index: number;
  filename: string;
  contentType: string;
  size: number;
  isInline?: boolean;
}

export interface MailSummary {
  uid: string;
  msgNum: number;
  from: MailAddress;
  to: MailAddress[];
  cc: MailAddress[];
  subject: string;
  dateIso: string;
  snippet: string;
  size: number;
  hasAttachments: boolean;
  attachmentCount: number;
  isPartial: boolean;
  messageId?: string;
  folder?: string;
  isSeen?: boolean;
  isFlagged?: boolean;
}

export interface MailDetail extends MailSummary {
  textBody: string;
  sanitizedHtml: string | null;
  attachments: MailAttachmentMeta[];
  replyTo?: MailAddress;
  references?: string[];
}

export type OutboxSendStatus = 'sending' | 'sent' | 'failed';

export interface SentMailRecord {
  id: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  dateIso: string;
  attachmentNames: string[];
  messageId?: string;
  status?: OutboxSendStatus;
  errorMessage?: string;
  retryPayload?: SendMailPayload;
  retryMode?: 'new' | 'reply' | 'replyAll' | 'forward';
}

export interface DraftMailRecord {
  id: string;
  mode: 'new' | 'reply' | 'replyAll' | 'forward';
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  inReplyTo?: string;
  references?: string[];
  updatedAt: string;
}

export interface ComposeAttachmentPayload {
  filename: string;
  contentType: string;
  base64Content: string;
  size: number;
}

export interface SendMailPayload {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: ComposeAttachmentPayload[];
}

export interface ProtocolCheckResult {
  ok: boolean;
  message: string;
  messageCount?: number;
  hint?: string;
}

export interface ConnectionTestResult {
  pop3: ProtocolCheckResult;
  smtp: ProtocolCheckResult;
}

export const DEFAULT_MAIL_DOMAIN = 'example.com';

export const DEFAULT_MAIL_CONFIG: MailServerConfig = {
  username: '',
  email: '',
  incomingProtocol: 'IMAP',
  pop3Host: '',
  pop3Port: 993,
  pop3Security: 'SSL',
  pop3UseSpa: false,
  smtpHost: '',
  smtpPort: 465,
  smtpSecurity: 'SSL',
  smtpAuth: true,
  smtpUseSpa: false,
  trustSelfSigned: false,
  allowLegacyTls: false,
  imapReadOnly: false,
  fetchLimit: 30,
};
