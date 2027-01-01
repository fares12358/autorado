// Reads and checks the environment once. Nothing else reads process.env.
const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const int = (v, d) => (v === undefined || v === '' ? d : Number.parseInt(v, 10));

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const cfg = {
    production,
    port: int(env.PORT, 4000),
    mongoUri: env.MONGODB_URI || '',
    mongoDb: env.MONGODB_DB || 'autorado',
    jwtSecret: env.JWT_SECRET || '',
    // Master key for stored Eldorado credentials: 32 bytes, base64. KEY_FILE wins (Docker secret).
    credentialsKey: env.CREDENTIALS_KEY || '',
    credentialsKeyFile: env.CREDENTIALS_KEY_FILE || '',
    siteOrigin: (env.SITE_ORIGIN || 'http://localhost:5173').replace(/\/$/, ''),
    cookieSecure: bool(env.COOKIE_SECURE, production),
    cookieDomain: env.COOKIE_DOMAIN || undefined,
    trustProxy: int(env.TRUST_PROXY, production ? 1 : 0),
    bcryptRounds: int(env.BCRYPT_ROUNDS, 12),
    authRateMax: int(env.AUTH_RATE_MAX, 20), // per IP per 15 min on auth endpoints
    accessMinutes: int(env.ACCESS_MINUTES, 15),
    refreshDays: int(env.REFRESH_DAYS, 30),
    defaultTrialDays: int(env.DEFAULT_TRIAL_DAYS, 7),
    eldoradoMode: env.ELDORADO_MODE || 'off', // off | fake (dev only) | real
    workerOn: bool(env.WORKER, false), // the boost engine runs only when this is on AND eldoradoMode is real
    boostTrace: bool(env.BOOST_TRACE, false), // measure how long each step of the boost bot takes (no behaviour change)
    eldoradoBase: env.ELDORADO_BASE || 'https://www.eldorado.gg',
    // One Telegram bot for the whole service. Users only enter their own chat id.
    telegramToken: (env.TELEGRAM_BOT_TOKEN || '').trim(),
    telegramBotName: (env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, ''),
    telegramWebhookSecret: (env.TELEGRAM_WEBHOOK_SECRET || '').trim(), // checked on the bot's webhook calls
    smtp: {
      host: env.SMTP_HOST || 'smtp.gmail.com',
      port: int(env.SMTP_PORT, 465),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.SMTP_FROM || env.SMTP_USER || '',
    },
  };
  const errors = [];
  if (!cfg.jwtSecret || cfg.jwtSecret.length < 32) {
    if (production) errors.push('JWT_SECRET must be at least 32 characters');
    else cfg.jwtSecret = 'dev-only-secret-dev-only-secret-dev-only';
  }
  if (!cfg.credentialsKey && !cfg.credentialsKeyFile) {
    if (production) errors.push('CREDENTIALS_KEY or CREDENTIALS_KEY_FILE is required');
    else cfg.credentialsKey = Buffer.alloc(32, 7).toString('base64'); // dev only, never used in production
  }
  if (production && !cfg.mongoUri) errors.push('MONGODB_URI is required');
  if (production && (!cfg.smtp.user || !cfg.smtp.pass)) errors.push('SMTP_USER and SMTP_PASS are required');
  if (production && cfg.eldoradoMode === 'fake') errors.push('ELDORADO_MODE=fake is not allowed in production');
  if (errors.length) throw new Error('Bad configuration:\n - ' + errors.join('\n - '));
  return cfg;
}
