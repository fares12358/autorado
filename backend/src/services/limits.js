// Every 429 / 403 from Eldorado is written here. The worker (phase 4) calls recordLimitEvent;
// the admin Limits page and each user's Limits tab read it.
export async function recordLimitEvent(store, e) {
  return store.insert('limitEvents', {
    at: new Date(),
    userId: e.userId,
    section: e.section, // boost | chat | items | topups | importer
    endpoint: e.endpoint, // normalised, ids removed
    status: e.status, // 429 | 403
    retryAfter: e.retryAfter ?? null,
    waitedS: e.waitedS ?? null,
  });
}

export const listLimitEvents = (store, filter = {}, limit = 100) => store.find('limitEvents', filter, { sort: { at: -1 }, limit });
