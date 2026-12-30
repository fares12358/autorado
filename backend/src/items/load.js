// Loads the extension's item/top-up bot (core/src/items-engine.js and items-bg.js, unchanged) into Node.
// Those files were written as browser scripts: they read the engine from a global "self" while loading. We set it for
// that moment only and take it away again, so nothing else on the server sees it.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let loaded = null;

export function loadItemsCode() {
  if (loaded) return loaded;
  const E = require('../../core/src/items-engine.js');
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'self'), prev = globalThis.self;
  globalThis.self = globalThis;
  globalThis.EldoItems = E;
  try {
    require('../../core/src/items-bg.js');
    loaded = { E, B: globalThis.EldoItemsBg };
  } finally {
    delete globalThis.EldoItems; delete globalThis.EldoItemsBg;
    if (had) globalThis.self = prev; else delete globalThis.self;
  }
  return loaded;
}
