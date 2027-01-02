// Per-user boost settings. The server holds the one true copy; the website only edits it.
// Shape and defaults come from core/ (the extension's own rules.js), so a settings file is the same on both sides.
import R from '../../core/src/rules.js';
import F from '../../core/src/forms.js';
import { bad } from '../lib/http.js';
import { markNeedBaseline } from './activity.js';
import { assertCanGoLive, assertGameAllowed, gameAllowed } from './permissions.js';

const MODES = ['off', 'live'];
const MAX_BYTES = 600_000;

// The chat now starts at once (waiting time 0 is the default; the extension's old default was 3 s). A row saved before this change and still
// holding exactly the old default 3 is moved to 0 once (chatDelayV2 marks that it was looked at); any other value the person chose is kept.
export async function loadSettings(store, userId) {
  const row = await store.findOne('userSettings', { userId });
  const settings = R.mergeSettings(row && row.value);
  if (!row) settings.chatDelaySeconds = 0;
  else if (!row.chatDelayV2) {
    if (row.value?.chatDelaySeconds === undefined || row.value.chatDelaySeconds === 3) settings.chatDelaySeconds = 0;
    await store.update('userSettings', { id: row.id }, { value: { ...row.value, chatDelaySeconds: settings.chatDelaySeconds }, chatDelayV2: true });
  }
  return { settings, updatedAt: row ? row.updatedAt : null };
}

// The check interval is 1 second to 5 minutes; 0, empty or text become the default of 5 (the worker never polls faster than every second).
export const clampPoll = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 ? Math.min(300, n) : n > 300 ? 300 : 5; };
async function write(store, userId, value) {
  value.pollSeconds = clampPoll(value.pollSeconds);
  const row = await store.findOne('userSettings', { userId });
  const updatedAt = new Date();
  if (row) await store.update('userSettings', { id: row.id }, { value, updatedAt });
  else await store.insert('userSettings', { userId, value, updatedAt, chatDelayV2: true });
  return { settings: value, updatedAt };
}

// Save from the Save bar. Mode and "prices reviewed" are set by their own calls, never by this one.
export async function saveSettings(store, userId, incoming) {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw bad('invalid_settings');
  if (JSON.stringify(incoming).length > MAX_BYTES) throw bad('settings_too_big');
  const { settings: current } = await loadSettings(store, userId);
  const next = R.mergeSettings(incoming);
  next.mode = current.mode;
  next.pricesReviewed = current.pricesReviewed;
  next.message = String(next.message).slice(0, 500);
  return write(store, userId, next);
}

export async function setMode(store, user, mode) {
  const userId = user.id;
  if (!MODES.includes(mode)) throw bad('invalid_mode');
  if (mode === 'live') assertCanGoLive(user);
  const { settings } = await loadSettings(store, userId);
  if (mode === 'live' && settings.mode !== 'live') await markNeedBaseline(store, userId); // requests that arrived while Off are not "new"
  settings.mode = mode;
  return write(store, userId, settings);
}

// The worker stops a user's bot by itself (an error, expired access, bad keys). Same effect as the Off switch.
export async function haltLive(store, userId) {
  const { settings } = await loadSettings(store, userId);
  if (settings.mode === 'off') return;
  settings.mode = 'off';
  await write(store, userId, settings);
}

export async function markPricesReviewed(store, userId) {
  const { settings } = await loadSettings(store, userId);
  settings.pricesReviewed = true;
  return write(store, userId, settings);
}

// Add a game with its request types (empty prices, so nothing is offered until the user sets them).
export async function addGame(store, user, { id, name, categories }) {
  const userId = user.id;
  const gid = String(id == null ? '' : id).trim();
  if (!/^\d{1,6}$/.test(gid)) throw bad('invalid_game');
  assertGameAllowed(user, gid);
  const cats = Array.isArray(categories) ? categories : [];
  if (cats.length > 40 || cats.some((c) => !c || !/^\d{1,6}$/.test(String(c.id)))) throw bad('invalid_game');
  const { settings } = await loadSettings(store, userId);
  R.addGame(settings, gid, String(name || '').slice(0, 80) || undefined, cats.map((c) => ({ id: String(c.id), name: String(c.name || '').slice(0, 80) })));
  return write(store, userId, settings);
}

export async function removeGame(store, userId, id) {
  const { settings } = await loadSettings(store, userId);
  const g = settings.games && settings.games[String(id)];
  if (!g) throw bad('invalid_game');
  g.enabled = false;
  return write(store, userId, settings);
}

// The games the website can offer in "Add a game": every game with its request types, from the extension's own form list.
export function catalog(user) {
  const out = [];
  for (const [id, g] of Object.entries(F.GAMES)) {
    out.push({ id, allowed: gameAllowed(user, id), name: g.name, categories: Object.entries(g.categories).map(([cid, c]) => ({ id: cid, name: c.name })) });
  }
  const lol = R.DEFAULT_SETTINGS.games['17'];
  if (lol && !out.some((g) => g.id === '17')) {
    out.push({ id: '17', allowed: gameAllowed(user, '17'), name: lol.name, categories: Object.entries(lol.categories).filter(([k]) => /^\d+$/.test(k)).map(([cid, c]) => ({ id: cid, name: c.name })) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// Backup: replace settings with an exported file (the website's own, or the Chrome extension's: same shape).
// The bot goes Off and prices must be reviewed again. Only the settings the bot knows are kept (anything else in the file,
// such as keys or tokens, is dropped). Games this account may not use, and games the bot has no request forms for, are left out and reported.
export async function importSettings(store, user, incoming) {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming) || (!incoming.games && !incoming.pricing && !incoming.message && !incoming.mode)) throw bad('not_settings_file');
  if (JSON.stringify(incoming).length > MAX_BYTES) throw bad('settings_too_big');
  const merged = R.mergeSettings(incoming);
  const next = {};
  for (const k of Object.keys(R.DEFAULT_SETTINGS)) next[k] = merged[k];
  const known = new Set(catalog(user).map((g) => g.id));
  const skipped = { notAllowed: [], unknown: [] };
  for (const [id, g] of Object.entries(next.games || {})) {
    const name = (g && g.name) || id;
    if (!known.has(String(id))) { skipped.unknown.push(name); delete next.games[id]; } else if (!gameAllowed(user, id)) { skipped.notAllowed.push(name); delete next.games[id]; }
  }
  next.mode = 'off';
  next.pricesReviewed = false;
  next.message = String(next.message).slice(0, 500);
  return { ...(await write(store, user.id, next)), skipped };
}

// Back to the defaults (games, prices, messages). The bot goes Off.
export async function resetSettings(store, user) {
  const next = R.mergeSettings(null);
  for (const id of Object.keys(next.games || {})) if (!gameAllowed(user, id)) delete next.games[id];
  next.mode = 'off';
  return write(store, user.id, next);
}
