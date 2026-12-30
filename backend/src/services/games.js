// Every game the service knows, with the areas it belongs to (data/games.json, built from the old backend's lists and the bot's request forms).
//   boost    = Eldorado lists boosting requests for it     bot = the bot has its request forms and prices (it can really run)
//   items    = item offers exist for it                    topups = top-up offers exist for it     importer = the item importer supports it
// Edit data/games.json to add or rename a game. The admin picks which games each account may use; this file only says where a game belongs.
import { readFileSync } from 'node:fs';
import { gameAllowed } from './permissions.js';

export const ALL_GAMES = JSON.parse(readFileSync(new URL('../../data/games.json', import.meta.url), 'utf8'));
const slim = (g) => ({ id: g.id, name: g.name });

// The games an account may use in each area (what the admin allowed, narrowed to the games that belong to that area).
export function gamesOfUser(user) {
  const ok = (g) => gameAllowed(user, g.id);
  const area = (flag) => ALL_GAMES.filter((g) => g[flag] && ok(g)).map(slim);
  const importer = ALL_GAMES.filter((g) => g.importer && ok(g)).map(slim);
  return {
    boost: ALL_GAMES.filter((g) => g.boost && g.bot && ok(g)).map(slim),
    items: area('items'),
    topups: area('topups'),
    importer: { perDay: Math.min(1000, Math.max(1, Number(user.permissions?.importerPerDay) || 100)), games: importer },
    all: !!user.permissions?.games?.includes('*'),
  };
}
