// App version and updates. The build id is baked into the page; /version.json always holds the id of the build that is live now.
// When they differ, an update is waiting. A new service worker waits until the person presses Update (then the page reloads on the new build).
import { useSyncExternalStore } from 'react';

export const CURRENT = { version: typeof __APP_VERSION__ === 'undefined' ? 'dev' : __APP_VERSION__, build: typeof __APP_BUILD__ === 'undefined' ? 'dev' : __APP_BUILD__ };
const CHECK_EVERY_MS = 10 * 60 * 1000;
const TRIES_KEY = 'autorado-update-tries';

let state = { latest: null, checkedAt: 0, checking: false, updating: false, failed: false, canInstall: false, installed: false };
const subs = new Set();
const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
export const useUpdates = () => {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
  return { ...s, current: CURRENT, available: !!s.latest && CURRENT.build !== 'dev' && s.latest.build !== CURRENT.build };
};

export async function checkForUpdate() {
  if (state.checking) return;
  set({ checking: true });
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const j = await res.json();
      if (j && typeof j.build === 'string') {
        if (j.build === CURRENT.build) sessionStorage.removeItem(TRIES_KEY); // we are on the live build: the last update worked
        set({ latest: j, checkedAt: Date.now() });
        settleWaiting();
      }
    }
  } catch { /* offline or blocked: no notice, nothing is forced */ }
  set({ checking: false });
}

// Press Update: let the waiting service worker take over, then reload. Without a worker (or if it does not answer) just reload,
// pages are always loaded from the network first, so a plain reload gets the new build. If an update keeps failing, stop forcing it.
// Resolves with the new worker once it has finished installing (or null after 3 s / when there is none).
const installed = (reg) => new Promise((resolve) => {
  const w = reg.installing;
  if (!w) return resolve(null);
  const t = setTimeout(() => resolve(reg.waiting || null), 3000);
  w.addEventListener('statechange', () => { if (w.state === 'installed') { clearTimeout(t); resolve(reg.waiting || w); } });
});
// A worker left waiting while this page is already on the live build (the page was reloaded before it finished installing): let it take over quietly.
async function settleWaiting() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.waiting && state.latest && state.latest.build === CURRENT.build) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  } catch { /* ignore */ }
}

export async function applyUpdate() {
  const tries = Number(sessionStorage.getItem(TRIES_KEY) || 0) + 1;
  sessionStorage.setItem(TRIES_KEY, String(tries));
  if (tries > 2) { set({ failed: true, updating: false }); return; }
  set({ updating: true });
  let done = false;
  const go = () => { if (!done) { done = true; location.reload(); } };
  setTimeout(go, 4000);
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return go();
    navigator.serviceWorker.addEventListener('controllerchange', go, { once: true });
    await reg.update().catch(() => {});
    const w = reg.waiting || await installed(reg);
    if (w) w.postMessage({ type: 'SKIP_WAITING' });
    else go();
  } catch { go(); }
}
export const dismissFailure = () => set({ failed: false });

let deferredPrompt = null;
export async function installApp() {
  if (!deferredPrompt) return 'unavailable';
  deferredPrompt.prompt();
  const r = await deferredPrompt.userChoice.catch(() => ({}));
  deferredPrompt = null; set({ canInstall: false });
  return r.outcome || 'dismissed';
}
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

export function startUpdates() {
  if (typeof window === 'undefined') return;
  set({ installed: isStandalone() });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; set({ canInstall: true }); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; set({ canInstall: false, installed: true }); });
  // A page of an old build that asks for a file the new build removed: reload onto the new build instead of staying broken.
  window.addEventListener('vite:preloadError', (e) => { e.preventDefault(); if (!sessionStorage.getItem('autorado-preload-reload')) { sessionStorage.setItem('autorado-preload-reload', '1'); location.reload(); } });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  checkForUpdate();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });
  window.addEventListener('focus', checkForUpdate);
  setInterval(checkForUpdate, CHECK_EVERY_MS);
}
