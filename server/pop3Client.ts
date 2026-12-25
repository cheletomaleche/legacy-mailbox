import net from 'node:net';
import tls from 'node:tls';
import type { SecurityMode } from '../src/types/mail.ts';
import { createNtlmType1Base64, createNtlmType3Base64 } from './ntlm.ts';

export interface Pop3Options {
  host: string;
  port: number;
  security: SecurityMode;
  trustSelfSigned: boolean;
  connectTimeoutMs?: number;
  commandTimeoutMs?: number;
}

const CRLF = Buffer.from('\r\n');
const MULTILINE_END = Buffer.from('\r\n.\r\n');
const EMPTY_MULTILINE_END = Buffer.from('.\r\n');

function unstuffDotLines(raw: Buffer): Buffer {
  // RFC 1939: Any line beginning with ".." has one leading dot removed.
  const chunks: Buffer[] = [];
  let offset = 0;

  while (offset < raw.length) {
    const lineEnd = raw.indexOf(CRLF, offset);
    const nextOffset = lineEnd === -1 ? raw.length : lineEnd + 2;
    if (
      offset + 1 < nextOffset &&
      raw[offset] === 0x2e &&
      raw[offset + 1] === 0x2e
    ) {
      chunks.push(raw.subarray(offset + 1, nextOffset));
    } else {
      chunks.push(raw.subarray(offset, nextOffset));
    }
    offset = nextOffset;
  }

  return Buffer.concat(chunks);
}

export class Pop3Client {
  private socket: net.Socket | tls.TLSSocket | null = null;
  private buffer: Buffer = Buffer.alloc(0);
  private pending: {
    multiline: boolean;
    resolve: (value: { statusLine: string; payload: Buffer }) => void;
    reject: (error: Error) => void;
    timer: NodeJS.Timeout;
  } | null = null;
  private readonly options: Pop3Options;

  constructor(options: Pop3Options) {
    this.options = options;
  }

  private attachSocketListeners(sock: net.Socket | tls.TLSSocket): void {
    sock.on('data', (chunk: Buffer) => {
      this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
      this.tryResolvePending();
    });

    sock.on('error', (err) => {
      if (this.pending) {
        const p = this.pending;
        this.pending = null;
        clearTimeout(p.timer);
        p.reject(err);
      }
    });

    sock.on('close', () => {
      if (this.pending) {
        const p = this.pending;
        this.pending = null;
        clearTimeout(p.timer);
        p.reject(new Error('POP3 伺服器意外中斷連線'));
      }
    });
  }

  private detachSocketListeners(sock: net.Socket | tls.TLSSocket): void {
    sock.removeAllListeners('data');
    sock.removeAllListeners('error');
    sock.removeAllListeners('close');
  }

  private tryResolvePending(): void {
    if (!this.pending) return;

    const firstLineEnd = this.buffer.indexOf(CRLF);
    if (firstLineEnd === -1) return;

    const statusLine = this.buffer.subarray(0, firstLineEnd).toString('utf8');
    const afterFirstLine = firstLineEnd + 2;

    // Negative responses are always single-line even for multiline commands
    if (!this.pending.multiline || statusLine.startsWith('-ERR')) {
      const p = this.pending;
      this.pending = null;
      clearTimeout(p.timer);
      this.buffer = this.buffer.subarray(afterFirstLine);
      if (statusLine.startsWith('-ERR')) {
        p.reject(new Error(statusLine.replace(/^-ERR\s*/i, '') || 'POP3 指令被伺服器拒絕'));
      } else {
        p.resolve({ statusLine, payload: Buffer.alloc(0) });
      }
      return;
    }

    // Multiline response: body starts at afterFirstLine
    const bodyRegion = this.buffer.subarray(afterFirstLine);

    if (bodyRegion.subarray(0, 3).equals(EMPTY_MULTILINE_END)) {
      const p = this.pending;
      this.pending = null;
      clearTimeout(p.timer);
      this.buffer = bodyRegion.subarray(3);
      p.resolve({ statusLine, payload: Buffer.alloc(0) });
      return;
    }

    const endMarker = bodyRegion.indexOf(MULTILINE_END);
    if (endMarker === -1) return;

    // Keep trailing CRLF on the final line before the dot terminator
    const rawBody = bodyRegion.subarray(0, endMarker + 2);
    const remaining = bodyRegion.subarray(endMarker + MULTILINE_END.length);

    const p = this.pending;
    this.pending = null;
    clearTimeout(p.timer);
    this.buffer = remaining;
    p.resolve({ statusLine, payload: unstuffDotLines(rawBody) });
  }

  private waitResponse(multiline: boolean): Promise<{ statusLine: string; payload: Buffer }> {
    const timeoutMs = this.options.commandTimeoutMs ?? 30000;
    return new Promise((resolve, reject) => {
      if (this.pending) {
        reject(new Error('POP3 同時只能執行一個指令'));
        return;
      }
      const timer = setTimeout(() => {
        if (this.pending) {
          this.pending = null;
          reject(new Error('POP3 伺服器回應逾時'));
        }
      }, timeoutMs);

      this.pending = { multiline, resolve, reject, timer };
      this.tryResolvePending();
    });
  }

  private async sendCommand(
    cmd: string,
    multiline = false
  ): Promise<{ statusLine: string; payload: Buffer }> {
    if (!this.socket || this.socket.destroyed) {
      throw new Error('POP3 連線尚未建立');
    }
    if (this.pending) {
      throw new Error('POP3 同時只能執行一個指令');
    }
    const responsePromise = this.waitResponse(multiline);
    this.socket.write(`${cmd}\r\n`);
    return responsePromise;
  }

  async connect(): Promise<void> {
    const connectTimeoutMs = this.options.connectTimeoutMs ?? 15000;
    const { host, port, security, trustSelfSigned } = this.options;

    const sock = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
      const timer = setTimeout(() => {
        rawSock.destroy();
        reject(new Error(`連線至 POP3 伺服器 ${host}:${port} 逾時`));
      }, connectTimeoutMs);

      const onError = (err: Error) => {
        clearTimeout(timer);
        reject(err);
      };

      const rawSock: net.Socket | tls.TLSSocket =
        security === 'SSL'
          ? tls.connect(
              {
                host,
                port,
                servername: net.isIP(host) ? undefined : host,
                rejectUnauthorized: !trustSelfSigned,
              },
              () => {
                clearTimeout(timer);
                rawSock.off('error', onError);
                resolve(rawSock);
              }
            )
          : net.connect({ host, port }, () => {
              clearTimeout(timer);
              rawSock.off('error', onError);
              resolve(rawSock);
            });

      rawSock.once('error', onError);
    });

    this.socket = sock;
    this.buffer = Buffer.alloc(0);
    this.attachSocketListeners(sock);

    // Wait for server greeting (+OK ...)
    const greeting = await this.waitResponse(false);
    if (!greeting.statusLine.startsWith('+OK')) {
      throw new Error(`POP3 伺服器握手失敗：${greeting.statusLine}`);
    }

    if (security === 'STARTTLS') {
      await this.sendCommand('STLS', false);
      this.detachSocketListeners(sock);

      const tlsSock = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const timer = setTimeout(() => {
          upgraded.destroy();
          reject(new Error('POP3 STARTTLS 加密升級逾時'));
        }, connectTimeoutMs);

        const upgraded = tls.connect(
          {
            socket: sock,
            servername: net.isIP(host) ? undefined : host,
            rejectUnauthorized: !trustSelfSigned,
          },
          () => {
            clearTimeout(timer);
            resolve(upgraded);
          }
        );

        upgraded.once('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      this.socket = tlsSock;
      this.buffer = Buffer.alloc(0);
      this.attachSocketListeners(tlsSock);
    }
  }

  async login(user: string, pass: string, useSpa = false): Promise<void> {
    if (/[\r\n]/.test(user) || /[\r\n]/.test(pass)) {
      throw new Error('帳號或密碼包含不合法的換行字元');
    }
    if (useSpa) {
      const step1 = await this.sendCommand('AUTH NTLM', false);
      if (!step1.statusLine.startsWith('+')) {
        throw new Error(`POP3 伺服器不支援安全密碼驗證（SPA / NTLM）：${step1.statusLine}`);
      }
      const type1 = createNtlmType1Base64();
      const step2 = await this.sendCommand(type1, false);
      if (!step2.statusLine.startsWith('+')) {
        throw new Error(`POP3 NTLM 握手失敗：${step2.statusLine}`);
      }
      const type2B64 = step2.statusLine.replace(/^\+\s*/, '').trim();
      const type3 = createNtlmType3Base64(type2B64, user, pass);
      const step3 = await this.sendCommand(type3, false);
      if (!step3.statusLine.startsWith('+OK')) {
        throw new Error(step3.statusLine.replace(/^-ERR\s*/i, '') || 'POP3 安全密碼驗證（SPA）失敗');
      }
      return;
    }

    await this.sendCommand(`USER ${user}`, false);
    await this.sendCommand(`PASS ${pass}`, false);
  }

  async stat(): Promise<{ count: number; totalSize: number }> {
    const res = await this.sendCommand('STAT', false);
    const parts = res.statusLine.trim().split(/\s+/);
    const count = Number.parseInt(parts[1] || '0', 10) || 0;
    const totalSize = Number.parseInt(parts[2] || '0', 10) || 0;
    return { count, totalSize };
  }

  async list(): Promise<Map<number, number>> {
    const res = await this.sendCommand('LIST', true);
    const map = new Map<number, number>();
    const lines = res.payload.toString('utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const [numStr, sizeStr] = trimmed.split(/\s+/);
      const num = Number.parseInt(numStr, 10);
      const size = Number.parseInt(sizeStr, 10);
      if (!Number.isNaN(num)) {
        map.set(num, Number.isNaN(size) ? 0 : size);
      }
    }
    return map;
  }

  async uidl(): Promise<Map<number, string>> {
    try {
      const res = await this.sendCommand('UIDL', true);
      const map = new Map<number, string>();
      const lines = res.payload.toString('utf8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const spaceIdx = trimmed.indexOf(' ');
        if (spaceIdx === -1) continue;
        const num = Number.parseInt(trimmed.slice(0, spaceIdx), 10);
        const uid = trimmed.slice(spaceIdx + 1).trim();
        if (!Number.isNaN(num) && uid) {
          map.set(num, uid);
        }
      }
      return map;
    } catch {
      return new Map();
    }
  }

  async top(msgNum: number, lines = 35): Promise<Buffer> {
    const res = await this.sendCommand(`TOP ${msgNum} ${lines}`, true);
    return res.payload;
  }

  async retr(msgNum: number): Promise<Buffer> {
    const res = await this.sendCommand(`RETR ${msgNum}`, true);
    return res.payload;
  }

  async quit(): Promise<void> {
    if (!this.socket || this.socket.destroyed) return;
    try {
      await this.sendCommand('QUIT', false);
    } catch {
      // Ignore quit errors on already closing connections
    } finally {
      this.close();
    }
  }

  close(): void {
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      clearTimeout(p.timer);
      p.reject(new Error('POP3 連線已關閉'));
    }
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy();
    }
    this.socket = null;
  }
}
