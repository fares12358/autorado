// The same checks run on the memory store always, and on MongoDB when MONGODB_TEST_URI is set (use a throwaway database).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/store/memory.js';
import { DuplicateKeyError } from '../src/store/schema.js';
import { encryptJson, decryptJson, loadKeyRing } from '../src/lib/secrets.js';

const targets = [['memory', async () => createMemoryStore()]];
if (process.env.MONGODB_TEST_URI) {
  targets.push(['mongo', async () => {
    const { createMongoStore } = await import('../src/store/mongo.js');
    const s = await createMongoStore({ uri: process.env.MONGODB_TEST_URI, dbName: 'autorado_test_' + Date.now() });
    return s;
  }]);
}

for (const [name, open] of targets) {
  test(`store contract (${name})`, async () => {
    const s = await open();
    const a = await s.insert('users', { email: 'a@x.com', n: 1, at: new Date('2026-01-01') });
    await s.insert('users', { email: 'b@x.com', n: 2, at: new Date('2026-02-01') });
    assert.ok(a.id);
    await assert.rejects(s.insert('users', { email: 'a@x.com' }), DuplicateKeyError);
    assert.equal((await s.findOne('users', { id: a.id })).email, 'a@x.com');
    assert.equal(await s.findOne('users', { email: 'zzz' }), null);
    assert.deepEqual((await s.find('users', { n: { $gt: 1 } })).map((u) => u.email), ['b@x.com']);
    assert.deepEqual((await s.find('users', { id: { $in: [a.id] } })).length, 1);
    assert.deepEqual((await s.find('users', { at: { $lt: new Date('2026-01-15') } })).length, 1);
    assert.deepEqual((await s.find('users', {}, { sort: { n: -1 }, limit: 1 })).map((u) => u.n), [2]);
    assert.equal(await s.count('users', {}), 2);
    // compare-and-set: only one of two racing updates wins
    assert.equal(await s.update('users', { id: a.id, n: 1 }, { n: 5 }), 1);
    assert.equal(await s.update('users', { id: a.id, n: 1 }, { n: 6 }), 0);
    assert.equal((await s.findOne('users', { id: a.id })).n, 5);
    await assert.rejects(s.update('users', { id: a.id }, { email: 'b@x.com' }), DuplicateKeyError);
    assert.equal(await s.delete('users', { email: 'b@x.com' }), 1);
    assert.equal(await s.count('users'), 1);
    await s.close();
  });
}

test('credentials envelope: round trip, tamper and wrong key fail, no plaintext', () => {
  const ring = loadKeyRing({ credentialsKey: Buffer.alloc(32, 1).toString('base64') });
  const enc = encryptJson(ring, { clientId: 'id-1', clientSecret: 'sec-1' });
  assert.equal(JSON.stringify(enc).includes('sec-1'), false);
  assert.deepEqual(decryptJson(ring, enc), { clientId: 'id-1', clientSecret: 'sec-1' });
  const other = loadKeyRing({ credentialsKey: Buffer.alloc(32, 2).toString('base64') });
  assert.throws(() => decryptJson(other, enc));
  // Flip one bit of each part (iv, tag, ciphertext) of both boxes. Always a real change, so it must always fail.
  for (const box of ['body', 'wrapped']) {
    for (const part of ['iv', 'tag', 'ct']) {
      const tampered = structuredClone(enc);
      const bytes = Buffer.from(tampered[box][part], 'base64');
      bytes[0] ^= 1;
      tampered[box][part] = bytes.toString('base64');
      assert.throws(() => decryptJson(ring, tampered), undefined, `${box}.${part} changed`);
    }
  }
  assert.notEqual(JSON.stringify(encryptJson(ring, { a: 1 })), JSON.stringify(encryptJson(ring, { a: 1 }))); // fresh keys and IVs
  assert.throws(() => loadKeyRing({ credentialsKey: 'c2hvcnQ=' }));
});

test('find/findOne with fields returns only those fields (and the id); dotted paths work', async () => {
  const { createMemoryStore } = await import('../src/store/memory.js');
  const s = createMemoryStore();
  await s.insert('things', { userId: 'u', big: 'x'.repeat(50), value: { mode: 'live', other: 1 } });
  const [row] = await s.find('things', {}, { fields: ['userId', 'value.mode'] });
  assert.deepEqual(Object.keys(row).sort(), ['id', 'userId', 'value']);
  assert.deepEqual(row.value, { mode: 'live' });
  const one = await s.findOne('things', { userId: 'u' }, { fields: ['userId'] });
  assert.equal(one.big, undefined);
});
