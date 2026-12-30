// Reads the seller's store name from Eldorado with the user's own client id and secret.
// Phase 1 keeps this behind an interface: no Eldorado call is made.
//   off  : refuses (default). The real client arrives in phase 2.
//   fake : dev only, store name = "store-<clientId>". A client id starting with "bad" fails like a wrong key.
import { HttpError } from '../lib/http.js';

export function createEldorado(cfg) {
  if (cfg.eldoradoMode === 'fake') {
    return {
      async readStoreName({ clientId }) {
        if (clientId.startsWith('bad')) throw new HttpError(401, 'eldorado_rejected', 'Eldorado rejected these keys');
        return `store-${clientId}`;
      },
    };
  }
  return {
    async readStoreName() {
      throw new HttpError(503, 'eldorado_disabled', 'Eldorado connection is not enabled yet');
    },
  };
}
