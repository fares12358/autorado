import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/store/memory.js';
import { recordLimitEvent, listLimitEvents } from '../src/services/limits.js';

export function limitsTest() {
  test('limit events are stored and listed newest first, per user', async () => {
    const s = createMemoryStore();
    await recordLimitEvent(s, { userId: 'u1', section: 'boost', endpoint: 'POST /api/boostingOffers', status: 429, waitedS: 60 });
    await new Promise((r) => setTimeout(r, 5));
    await recordLimitEvent(s, { userId: 'u2', section: 'chat', endpoint: 'GET /x', status: 403 });
    await recordLimitEvent(s, { userId: 'u1', section: 'items', endpoint: 'PUT /y', status: 429 });
    const mine = await listLimitEvents(s, { userId: 'u1' });
    assert.equal(mine.length, 2);
    assert.equal(mine[0].section, 'items');
    assert.equal((await listLimitEvents(s)).length, 3);
  });
}
