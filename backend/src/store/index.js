import { createMemoryStore } from './memory.js';

export async function openStore(cfg) {
  if (cfg.mongoUri) {
    const { createMongoStore } = await import('./mongo.js');
    return createMongoStore({ uri: cfg.mongoUri, dbName: cfg.mongoDb });
  }
  if (cfg.production) throw new Error('MONGODB_URI is required in production');
  console.warn('[store] MONGODB_URI not set: using the in-memory store (data is lost on restart)');
  return createMemoryStore();
}
