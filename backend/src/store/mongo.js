// MongoDB (Atlas) store. Same interface as store/memory.js. `id` in the app is `_id` in the database.
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { UNIQUES, TTL, DuplicateKeyError } from './schema.js';
import { changed } from './changes.js';

const toDb = (f = {}) => {
  const { id, ...rest } = f;
  return id === undefined ? rest : { ...rest, _id: id };
};
// Projection for `fields: ['userId', 'value.mode']`. _id always comes along (it is the app's `id`).
const proj = (fields) => (fields ? Object.fromEntries(fields.map((f) => [f === 'id' ? '_id' : f, 1])) : undefined);
const fromDb = (d) => {
  if (!d) return null;
  const { _id, ...rest } = d;
  return { id: _id, ...rest };
};

export async function createMongoStore({ uri, dbName }) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const db = client.db(dbName);
  for (const [coll, list] of Object.entries(UNIQUES)) {
    for (const fields of list) {
      await db.collection(coll).createIndex(Object.fromEntries(fields.map((f) => [f, 1])), { unique: true });
    }
  }
  for (const [coll, field] of Object.entries(TTL)) {
    await db.collection(coll).createIndex({ [field]: 1 }, { expireAfterSeconds: 0 });
  }
  await db.collection('limitEvents').createIndex({ at: -1 });
  await db.collection('limitEvents').createIndex({ userId: 1, at: -1 });
  for (const c of ['bootLogs', 'botRuns', 'botErrors']) await db.collection(c).createIndex({ userId: 1, ts: -1 });
  await db.collection('pendingChats').createIndex({ userId: 1, nextCheckAt: 1 });

  const wrap = async (coll, fn) => {
    try {
      return await fn(db.collection(coll));
    } catch (e) {
      if (e?.code === 11000) throw new DuplicateKeyError(coll);
      throw e;
    }
  };
  return {
    kind: 'mongo',
    insert: (coll, doc) =>
      wrap(coll, async (c) => {
        const { id, ...rest } = doc;
        const _id = id || randomUUID();
        await c.insertOne({ _id, ...rest });
        changed(coll);
        return { id: _id, ...rest };
      }),
    findOne: (coll, filter = {}, { fields } = {}) => wrap(coll, async (c) => fromDb(await c.findOne(toDb(filter), fields ? { projection: proj(fields) } : undefined))),
    find: (coll, filter = {}, { sort, limit, skip = 0, fields } = {}) =>
      wrap(coll, async (c) => {
        let cur = c.find(toDb(filter), fields ? { projection: proj(fields) } : undefined);
        if (sort) cur = cur.sort(Object.fromEntries(Object.entries(sort).map(([k, v]) => [k === 'id' ? '_id' : k, v])));
        if (skip) cur = cur.skip(skip);
        if (limit) cur = cur.limit(limit);
        return (await cur.toArray()).map(fromDb);
      }),
    update: (coll, filter, set) => wrap(coll, async (c) => { const n = (await c.updateMany(toDb(filter), { $set: set })).matchedCount; if (n) changed(coll); return n; }),
    delete: (coll, filter) => wrap(coll, async (c) => { const n = (await c.deleteMany(toDb(filter))).deletedCount; if (n) changed(coll); return n; }),
    count: (coll, filter = {}) => wrap(coll, (c) => c.countDocuments(toDb(filter))),
    ping: async () => { await db.command({ ping: 1 }); }, // used only by the boost timing trace
    close: () => client.close(),
  };
}
