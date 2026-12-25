import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchInbox,
  fetchMessageDetail,
  sendMail,
  testMailConnections,
  verifyPop3Login,
} from './server/mailGateway.ts';
import {
  createSession,
  deleteSession,
  getSession,
  sanitizeDownloadFilename,
  setCachedMessage,
  toPublicConfig,
  validateLoginPayload,
  type MailSession,
} from './server/security.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

interface AuthedRequest extends Request {
  mailSession?: MailSession;
}

function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const session = getSession(token);
  if (!session) {
    res.status(401).json({ error: '登入工作階段已失效，請重新登入 Legacy MailBox' });
    return;
  }
  req.mailSession = session;
  next();
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '18mb' }));

  // ==================== Health Check ====================

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'legacy-mailbox' });
  });

  // ==================== Auth & Server Connection Routes ====================

  app.post('/api/auth/test', async (req: Request, res: Response) => {
    try {
      const creds = validateLoginPayload(req.body);
      const result = await testMailConnections(creds);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : '連線測試失敗';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const creds = validateLoginPayload(req.body);
      const { messageCount } = await verifyPop3Login(creds);
      const session = createSession(creds);
      res.json({
        token: session.token,
        config: toPublicConfig(session.credentials),
        messageCount,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '登入驗證失敗';
      res.status(401).json({ error: message });
    }
  });

  app.get('/api/auth/session', requireAuth, (req: AuthedRequest, res: Response) => {
    const session = req.mailSession!;
    res.json({ config: toPublicConfig(session.credentials) });
  });

  app.put('/api/auth/settings', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const session = req.mailSession!;
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const merged = validateLoginPayload({
        ...session.credentials,
        ...body,
        password:
          typeof body.password === 'string' && body.password.length > 0
            ? body.password
            : session.credentials.password,
      });

      const { messageCount } = await verifyPop3Login(merged);
      session.credentials = merged;
      session.messageCache.clear();
      res.json({
        config: toPublicConfig(session.credentials),
        messageCount,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '更新伺服器設定失敗';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      deleteSession(token);
    }
    res.json({ ok: true });
  });

  // ==================== Mail Operations Routes ====================

  app.get('/api/mail/inbox', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const session = req.mailSession!;
      const limitParam = req.query.limit ? Number(req.query.limit) : session.credentials.fetchLimit;
      const beforeMsgNumParam = req.query.beforeMsgNum ? Number(req.query.beforeMsgNum) : undefined;
      const beforeUidParam =
        typeof req.query.beforeUid === 'string' && req.query.beforeUid.trim()
          ? req.query.beforeUid.trim()
          : undefined;

      const { messages, fullEntries, totalCount, hasMore, remainingCount } = await fetchInbox(
        session.credentials,
        {
          limit: Number.isFinite(limitParam) ? limitParam : session.credentials.fetchLimit,
          beforeMsgNum:
            typeof beforeMsgNumParam === 'number' && Number.isInteger(beforeMsgNumParam) && beforeMsgNumParam > 0
              ? beforeMsgNumParam
              : undefined,
          beforeUid: beforeUidParam,
        }
      );

      for (const entry of fullEntries) {
        setCachedMessage(session, entry.key, {
          detail: entry.detail,
          attachments: entry.attachments,
          cachedAt: Date.now(),
        });
      }

      res.json({
        messages,
        totalCount,
        hasMore,
        remainingCount,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '收取郵件失敗';
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/mail/message/:msgNum', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const session = req.mailSession!;
      const msgNum = Number.parseInt(String(req.params.msgNum), 10);
      if (!Number.isInteger(msgNum) || msgNum < 1) {
        res.status(400).json({ error: '郵件編號無效' });
        return;
      }
      const uid = typeof req.query.uid === 'string' ? req.query.uid : undefined;
      const cacheKey = `${msgNum}:${uid || ''}`;

      if (uid && session.messageCache.has(cacheKey)) {
        const cached = session.messageCache.get(cacheKey)!;
        res.json({ message: cached.detail });
        return;
      }

      const { detail, attachments } = await fetchMessageDetail(session.credentials, msgNum, uid);
      setCachedMessage(session, `${detail.msgNum}:${detail.uid}`, {
        detail,
        attachments,
        cachedAt: Date.now(),
      });

      res.json({ message: detail });
    } catch (err) {
      const message = err instanceof Error ? err.message : '讀取郵件內容失敗';
      res.status(502).json({ error: message });
    }
  });

  app.get(
    '/api/mail/message/:msgNum/attachment/:index',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const session = req.mailSession!;
        const msgNum = Number.parseInt(String(req.params.msgNum), 10);
        const attIndex = Number.parseInt(String(req.params.index), 10);
        const uid = typeof req.query.uid === 'string' ? req.query.uid : undefined;

        if (!Number.isInteger(msgNum) || msgNum < 1 || !Number.isInteger(attIndex) || attIndex < 0) {
          res.status(400).json({ error: '附件參數無效' });
          return;
        }

        const cacheKey = `${msgNum}:${uid || ''}`;
        let cached = uid ? session.messageCache.get(cacheKey) : undefined;

        if (!cached) {
          const { detail, attachments } = await fetchMessageDetail(session.credentials, msgNum, uid);
          cached = { detail, attachments, cachedAt: Date.now() };
          setCachedMessage(session, `${detail.msgNum}:${detail.uid}`, cached);
        }

        const attachment = cached.attachments[attIndex];
        if (!attachment) {
          res.status(404).json({ error: '找不到指定的附件' });
          return;
        }

        const safeName = sanitizeDownloadFilename(attachment.filename);
        res.setHeader('Content-Type', attachment.contentType || 'application/octet-stream');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${safeName.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
        );
        res.send(attachment.content);
      } catch (err) {
        const message = err instanceof Error ? err.message : '下載附件失敗';
        res.status(502).json({ error: message });
      }
    }
  );

  app.post('/api/mail/send', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const session = req.mailSession!;
      const result = await sendMail(session.credentials, req.body);
      res.json({ ok: true, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : '寄送郵件失敗';
      res.status(400).json({ error: message });
    }
  });

  // ==================== Frontend Serving (Vite Dev / Production Static) ====================

  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Legacy MailBox gateway running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Legacy MailBox server:', err);
  process.exit(1);
});
