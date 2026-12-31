import { publicRouter } from './api/public.js';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { HttpError } from './lib/http.js';
import { authRouter } from './api/auth.js';
import { meRouter } from './api/me.js';
import { telegramHookRouter } from './api/telegramHook.js';
import { adminRouter } from './api/admin.js';

// ctx = { cfg, store, mailer, eldorado, ring }
export function createApp(ctx) {
  const app = express();
  app.set('trust proxy', ctx.cfg.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: ctx.cfg.siteOrigin, credentials: true }));
  app.use(['/api/me/settings', '/api/me/test'], express.json({ limit: '1mb' })); // settings files are bigger than other bodies
  app.use(['/api/me/importer/publish', '/api/me/importer/prepare', '/api/me/importer/image'], express.json({ limit: '25mb' })); // up to 3000 rows (about 8 MB); one picture of up to 2 MB
  app.use('/api/me/chat-image', express.json({ limit: '2.5mb' })); // a 1.5 MB picture is about 2 MB as base64
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api/telegram/webhook', telegramHookRouter(ctx)); // called by Telegram, so no cookie and no CSRF header; it checks its own secret

  // Cookie auth: browsers cannot send this custom header cross-site without CORS approval, so it blocks CSRF.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.get('x-requested-with') !== 'autorado') return res.status(403).json({ error: 'csrf' });
    next();
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/public', publicRouter());
  app.use('/api/auth', authRouter(ctx, 'user'));
  app.use('/api/me', meRouter(ctx));
  app.use('/api/admin/auth', authRouter(ctx, 'admin'));
  app.use('/api/admin', adminRouter(ctx));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad_json' });
    console.error('[error]', err); // never log request bodies: they can hold keys
    res.status(500).json({ error: 'server_error' });
  });
  return app;
}
