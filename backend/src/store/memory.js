// In-memory store for tests and local dev. Same interface as the Mongo store (see store/mongo.js).
import { randomUUID } from 'node:crypto';
import { UNIQUES, DuplicateKeyError } from './schema.js';
import { changed } from './changes.js';

const val = (v) => (v instanceof Date ? v.getTime() : v);

function match(doc, filter) {
  return Object.entries(filter).every(([k, cond]) => {
    const v = doc[k];
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      return Object.entries(cond).every(([op, x]) => {
        if (op === '$in') return x.map(val).includes(val(v));
        if (op === '$ne') return val(v) !== val(x);
        if (v === undefined || v === null) return false;
        if (op === '$lt') return val(v) < val(x);
        if (op === '$lte') return val(v) <= val(x);
        if (op === '$gt') return val(v) > val(x);
        if (op === '$gte') return val(v) >= val(x);
        throw new Error('Unsupported operator ' + op);
      });
    }
    return val(v ?? null) === val(cond);
  });
}
const clone = (d) => structuredClone(d);
// Keeps only the wanted fields (dotted paths like 'value.mode' are fine). `id` is always kept. Same result as a Mongo projection.
function pick(doc, fields) {
  if (!fields) return clone(doc);
  const out = { id: doc.id };
  for (const f of fields) {
    const parts = f.split('.');
    let src = doc, dst = out;
    for (let i = 0; i < parts.length; i++) {
      if (src === null || typeof src !== 'object' || !(parts[i] in src)) break;
      if (i === parts.length - 1) dst[parts[i]] = structuredClone(src[parts[i]]);
      else { dst[parts[i]] = dst[parts[i]] && typeof dst[parts[i]] === 'object' ? dst[parts[i]] : {}; dst = dst[parts[i]]; src = src[parts[i]]; }
    }
  }
  return out;
}

export function createMemoryStore() {
  const data = new Map();
  const table = (c) => (data.has(c) ? data.get(c) : data.set(c, []).get(c));
  const clash = (coll, doc, skip) =>
    (UNIQUES[coll] || []).some((fields) =>
      table(coll).some((o) => o !== skip && fields.every((f) => val(o[f] ?? null) === val(doc[f] ?? null) && doc[f] !== undefined)),
    );

  return {
    kind: 'memory',
    async insert(coll, doc) {
      const d = clone({ ...doc, id: doc.id || randomUUID() });
      if (clash(coll, d)) throw new DuplicateKeyError(coll);
      table(coll).push(d);
      changed(coll);
      return clone(d);
    },
    async findOne(coll, filter = {}, { fields } = {}) {
      const d = table(coll).find((o) => match(o, filter));
      return d ? pick(d, fields) : null;
    },
    async find(coll, filter = {}, { sort, limit, skip = 0, fields } = {}) {
      let rows = table(coll).filter((o) => match(o, filter));
      if (sort) {
        const [[f, dir]] = Object.entries(sort);
        rows = [...rows].sort((a, b) => (val(a[f]) > val(b[f]) ? 1 : val(a[f]) < val(b[f]) ? -1 : 0) * dir);
      }
      rows = rows.slice(skip, limit ? skip + limit : undefined);
      return rows.map((d) => pick(d, fields));
    },
    // Sets fields on every match. Returns how many changed. A filter with a condition makes it a compare-and-set.
    async update(coll, filter, set) {
      const rows = table(coll).filter((o) => match(o, filter));
      for (const o of rows) {
        const next = { ...o, ...clone(set) };
        if (clash(coll, next, o)) throw new DuplicateKeyError(coll);
        Object.assign(o, next);
      }
      if (rows.length) changed(coll);
      return rows.length;
    },
    async delete(coll, filter) {
      const t = table(coll);
      const keep = t.filter((o) => !match(o, filter));
      const n = t.length - keep.length;
      data.set(coll, keep);
      if (n) changed(coll);
      return n;
    },
    async count(coll, filter = {}) {
      return table(coll).filter((o) => match(o, filter)).length;
    },
    async close() {},
  };
}
