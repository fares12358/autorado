// "Something was written in this collection." The stores call changed() after every insert, update and delete.
// Caches (the boost worker keeps a few rows in memory for a few seconds) listen and forget what changed, so they are never stale
// after a save in this process.
import { EventEmitter } from 'node:events';

export const changes = new EventEmitter();
changes.setMaxListeners(0);
export const changed = (coll) => { try { changes.emit('changed', coll); } catch { /* a listener must never break a write */ } };
