// What the browser may see about an account. Never hashes, never keys.
import { accessState } from '../services/defaults.js';
import { loadAdminAccess } from '../services/rbac.js';
import { credentialStatus } from '../services/stores.js';

export async function publicUser(store, u) {
  const st = await credentialStatus(store, u);
  return {
    id: u.id, email: u.email, language: u.language, status: u.status,
    permissions: u.permissions || null,
    access: { state: accessState(u), trialEndsAt: u.trialEndsAt || null, subscriptionEndsAt: u.subscriptionEndsAt || null },
    store: st.store, credentials: st.credentials, pendingClaim: st.pendingClaim,
  };
}

export async function publicAdmin(store, a) {
  const { role, permissions } = await loadAdminAccess(store, a);
  return { id: a.id, email: a.email, role: role?.name || null, sections: a.sections ?? null, permissions };
}

// Row shape for admin lists.
export function adminUserRow(u) {
  return {
    id: u.id, email: u.email, status: u.status, language: u.language, permissions: u.permissions || null,
    access: { state: accessState(u), trialEndsAt: u.trialEndsAt || null, subscriptionEndsAt: u.subscriptionEndsAt || null },
    createdAt: u.createdAt, note: u.note || '',
  };
}
