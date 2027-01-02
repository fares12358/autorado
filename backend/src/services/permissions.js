// What an account may use. The admin sets these per account (new accounts get the defaults).
// permissions.games is the old shared list; per-area lists are described below. It is a list of Eldorado game ids ("17" = League of Legends); "*" means every game.
// "lol" is accepted as another name for 17, because the first defaults used it.
import { accessState } from './defaults.js';
import { bad, forbidden } from '../lib/http.js';

const ALIAS = { lol: '17' };

// Games are set per area: gamesBoost, gamesItems, gamesTopups, gamesImporter. An area without its own list uses the old shared `games` list.
export const AREA_KEY = { boost: 'gamesBoost', items: 'gamesItems', topups: 'gamesTopups', importer: 'gamesImporter' };
export function gameList(user, area) {
  const p = user.permissions || {};
  return (area && Array.isArray(p[AREA_KEY[area]]) ? p[AREA_KEY[area]] : p.games) || [];
}
export function gameAllowed(user, gameId, area = 'boost') {
  const list = gameList(user, area);
  return list.some((g) => g === '*' || (ALIAS[String(g).toLowerCase()] || String(g)) === String(gameId));
}
export const sectionAllowed = (user, key) => !!(user.permissions && user.permissions[key]);

// Live needs the Boosting permission and an account whose trial or subscription has not ended.
export function assertCanGoLive(user) {
  if (!sectionAllowed(user, 'boost')) throw forbidden('boost_not_allowed');
  if (accessState(user) === 'expired') throw forbidden('access_expired');
}
export function assertGameAllowed(user, gameId, area = 'boost') {
  if (!gameAllowed(user, gameId, area)) throw bad('game_not_allowed');
}
