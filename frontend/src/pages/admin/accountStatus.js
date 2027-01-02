// How an account is shown in the admin: one status word, shared by the Users and Bots pages.
const DAY = 86_400_000;
export const SOON_DAYS = 7;

export const endOf = (u) => u.access.subscriptionEndsAt || u.access.trialEndsAt || null;
export const isPermanent = (u) => !!u.access.subscriptionEndsAt && new Date(u.access.subscriptionEndsAt).getFullYear() >= 2090;
export const daysToEnd = (u) => { const e = endOf(u); return e ? Math.ceil((new Date(e) - Date.now()) / DAY) : null; };

// pending (email not confirmed), off (blocked), expired, soon (ends within 7 days), active
export function statusOf(u) {
  if (u.status === 'pending') return 'pending';
  if (u.status === 'banned') return 'off';
  if (u.access.state === 'expired') return 'expired';
  const d = daysToEnd(u);
  if (!isPermanent(u) && d != null && d <= SOON_DAYS) return 'soon';
  return 'active';
}
export const STATUS = {
  pending: ['idle', 'Not confirmed'], off: ['err', 'Disabled'], expired: ['err', 'Expired'], soon: ['warn', 'Expiring soon'], active: ['ok', 'Active'],
};

// "12 days left", "ends today", "ended 3 days ago", "permanent"
export function endText(u) {
  if (isPermanent(u)) return 'Permanent';
  const d = daysToEnd(u);
  if (d == null) return 'No end date';
  if (d > 1) return `${d} days left`;
  if (d === 1) return '1 day left';
  if (d === 0) return 'Ends today';
  return `Ended ${-d} day${d === -1 ? '' : 's'} ago`;
}

export const AREAS = [['boost', 'Boost'], ['items', 'Items'], ['topups', 'Top-ups'], ['importer', 'Importer']];
