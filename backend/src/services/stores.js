// Eldorado store ownership and the Setup (credentials) flow.
// Rule: one store belongs to exactly one account. Same email + another store, or same store + another email,
// needs admin approval. An approved transfer takes the store (and its credentials) from the old account at once.
import { encryptJson } from '../lib/secrets.js';
import { logEvent, userBy } from './accountLog.js';
import { DuplicateKeyError } from '../store/schema.js';
import { HttpError, notFound } from '../lib/http.js';

const keyOf = (name) => name.trim().toLowerCase();

export async function credentialStatus(store, user) {
  const [mine, cred, claim] = await Promise.all([
    store.findOne('stores', { ownerUserId: user.id }),
    store.findOne('credentials', { userId: user.id }),
    store.findOne('storeClaims', { userId: user.id, status: 'pending' }),
  ]);
  return {
    store: mine ? { name: mine.name } : null,
    credentials: cred ? { status: cred.status, clientIdLast4: cred.clientIdLast4, savedAt: cred.savedAt } : null,
    pendingClaim: claim ? { id: claim.id, storeName: claim.storeName, kind: claim.kind, createdAt: claim.createdAt } : null,
  };
}

async function saveCredentials(store, userId, storeKey, enc, last4) {
  await store.delete('credentials', { userId });
  await store.insert('credentials', { userId, storeKey, enc, clientIdLast4: last4, status: 'ok', savedAt: new Date() });
}

// Returns { outcome: 'saved' | 'pending_approval', ... }. Never returns the keys.
export async function submitCredentials({ store, eldorado, ring }, user, { clientId, clientSecret }) {
  const name = (await eldorado.readStoreName({ clientId, clientSecret }))?.trim();
  if (!name) throw new HttpError(502, 'store_name_unreadable', 'Could not read the store name from Eldorado');
  const key = keyOf(name);
  const enc = encryptJson(ring, { clientId, clientSecret });
  const last4 = clientId.slice(-4);

  const [mine, theStore] = await Promise.all([store.findOne('stores', { ownerUserId: user.id }), store.findOne('stores', { key })]);

  if (theStore && theStore.ownerUserId === user.id) {
    await saveCredentials(store, user.id, key, enc, last4);
    await logEvent(store, { userId: user.id, action: 'store.keys', summary: `Eldorado keys saved for store ${theStore.name}`, by: userBy(user) });
    return { outcome: 'saved', storeName: theStore.name };
  }
  if (!theStore && !mine) {
    try {
      await store.insert('stores', { key, name, ownerUserId: user.id, createdAt: new Date() });
    } catch (e) {
      if (!(e instanceof DuplicateKeyError)) throw e;
      return submitCredentials({ store, eldorado, ring }, user, { clientId, clientSecret }); // lost a race: take the approval path
    }
    await saveCredentials(store, user.id, key, enc, last4);
    await logEvent(store, { userId: user.id, action: 'store.connected', summary: `Store ${name} connected with Eldorado keys`, by: userBy(user) });
    return { outcome: 'saved', storeName: name };
  }

  // Needs admin approval. The keys wait (encrypted) on the claim and are not used until approved.
  const kind = theStore ? 'store_taken' : 'second_store';
  const base = { kind, storeKey: key, storeName: name, currentStoreName: mine?.name ?? null, ownerUserId: theStore?.ownerUserId ?? null, enc, clientIdLast4: last4 };
  const open = await store.findOne('storeClaims', { userId: user.id, storeKey: key, status: 'pending' });
  if (open) await store.update('storeClaims', { id: open.id }, base);
  else await store.insert('storeClaims', { userId: user.id, status: 'pending', createdAt: new Date(), ...base });
  if (!open) await logEvent(store, { userId: user.id, action: 'store.claim.request', summary: `Asked for store ${name} (${kind === 'store_taken' ? 'used by another account' : 'second store'}), waiting for admin approval`, by: userBy(user) });
  return { outcome: 'pending_approval', storeName: name, kind };
}

export async function removeCredentials(store, user) {
  // The store stays with this account (so nobody else takes it without approval).
  return store.delete('credentials', { userId: user.id });
}

export async function approveClaim(store, claimId, adminId) {
  const claim = await store.findOne('storeClaims', { id: claimId });
  if (!claim) throw notFound();
  if (claim.status !== 'pending') throw new HttpError(409, 'claim_not_pending');
  const { userId, storeKey } = claim;

  // 1. the user's own different store is released
  const mine = await store.findOne('stores', { ownerUserId: userId });
  if (mine && mine.key !== storeKey) await store.delete('stores', { id: mine.id });

  // 2. the store moves to the user; the old owner loses it and its credentials at once
  const target = await store.findOne('stores', { key: storeKey });
  if (target && target.ownerUserId !== userId) {
    const moved = await store.update('stores', { id: target.id, ownerUserId: target.ownerUserId }, { ownerUserId: userId, name: claim.storeName });
    if (!moved) throw new HttpError(409, 'claim_changed', 'The store changed owner meanwhile, check again');
    await store.delete('credentials', { userId: target.ownerUserId });
  } else if (!target) {
    await store.insert('stores', { key: storeKey, name: claim.storeName, ownerUserId: userId, createdAt: new Date() });
  }

  // 3. the waiting keys become the active credentials
  await store.delete('credentials', { userId });
  await store.insert('credentials', { userId, storeKey, enc: claim.enc, clientIdLast4: claim.clientIdLast4, status: 'ok', savedAt: new Date() });
  await store.update('storeClaims', { id: claim.id }, { status: 'approved', enc: null, decidedBy: adminId, decidedAt: new Date() });
  return { previousOwnerId: target?.ownerUserId && target.ownerUserId !== userId ? target.ownerUserId : null };
}

export async function rejectClaim(store, claimId, adminId) {
  const claim = await store.findOne('storeClaims', { id: claimId });
  if (!claim) throw notFound();
  if (claim.status !== 'pending') throw new HttpError(409, 'claim_not_pending');
  await store.update('storeClaims', { id: claim.id }, { status: 'rejected', enc: null, decidedBy: adminId, decidedAt: new Date() });
}
