// Small helpers for the settings object, which is addressed by dotted paths like "games.17.categories.5.enabled".
export const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
export const has = (v) => v !== null && v !== undefined && v !== '';
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const money = (n) => '$' + (Math.round(n * 100) / 100).toFixed(Math.round(n * 100) % 100 ? 2 : 0);
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Returns a copy of o with the value written at the path (objects are created on the way).
export function put(o, p, v) {
  const next = clone(o);
  const keys = p.split('.');
  const last = keys.pop();
  const target = keys.reduce((a, k) => (a[k] = a[k] && typeof a[k] === 'object' ? a[k] : {}), next);
  target[last] = v;
  return next;
}

// Price state of one request type, from the server's description and the current (draft) settings.
export function priceState(d, S) {
  const empty = d.boxes.filter((p) => !has(get(S, p))).length;
  const enabled = !!get(S, d.P + 'enabled');
  const state = !enabled ? ['off', 'Off'] : !empty ? ['ready', 'Ready'] : empty === d.boxes.length ? ['need', d.flat ? 'Set a price' : 'Set prices'] : ['need', plural(empty, 'price') + ' missing'];
  const vals = d.boxes.map((p) => get(S, p)).filter(has).map(Number);
  return { empty, enabled, label: state[1], tone: state[0], lo: vals.length ? Math.min(...vals) : null, hi: vals.length ? Math.max(...vals) : null };
}
