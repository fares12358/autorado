import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { limitsTest } from './limits.js';

test('production refuses to start with missing secrets', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /JWT_SECRET[\s\S]*CREDENTIALS_KEY[\s\S]*MONGODB_URI[\s\S]*SMTP/);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), CREDENTIALS_KEY: 'a', MONGODB_URI: 'm', SMTP_USER: 'u', SMTP_PASS: 'p', ELDORADO_MODE: 'fake' }), /fake/);
  const ok = loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), CREDENTIALS_KEY: 'a', MONGODB_URI: 'm', SMTP_USER: 'u', SMTP_PASS: 'p' });
  assert.equal(ok.cookieSecure, true);
});

test('dev defaults work without any env', () => {
  const c = loadConfig({});
  assert.equal(c.eldoradoMode, 'off');
  assert.equal(c.defaultTrialDays, 7);
});

limitsTest();
