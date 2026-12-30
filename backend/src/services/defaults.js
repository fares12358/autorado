// What a new account gets. Admin can change these in the admin area (settings.write).
export const BUILT_IN_DEFAULTS = {
  trialDays: 7,
  permissions: { boost: true, items: false, topups: false, importer: false, games: ['lol'] },
};

export async function getDefaults(store, cfg) {
  const row = await store.findOne('settings', { key: 'defaults' });
  return { ...BUILT_IN_DEFAULTS, trialDays: cfg.defaultTrialDays, ...(row?.value || {}) };
}

export async function saveDefaults(store, value) {
  const row = await store.findOne('settings', { key: 'defaults' });
  if (row) await store.update('settings', { id: row.id }, { value });
  else await store.insert('settings', { key: 'defaults', value });
}

// Trial or paid time left? subscriptionEndsAt null + trialEndsAt null means no access yet.
export function accessState(user, now = Date.now()) {
  const t = (d) => (d ? new Date(d).getTime() : 0);
  if (t(user.subscriptionEndsAt) > now) return 'subscribed';
  if (t(user.trialEndsAt) > now) return 'trial';
  return 'expired';
}
