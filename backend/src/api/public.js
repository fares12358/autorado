// Public facts for the landing page (no login): the games we support, by area.
import { Router } from 'express';
import { ALL_GAMES } from '../services/games.js';

const SHOW = ['Fortnite', 'Genshin Impact', 'Roblox', 'Valorant', 'PUBG Mobile', 'Mobile Legends', 'Clash of Clans', 'Call of Duty', 'Diablo 4', 'Path of Exile 2', 'Rocket League', 'Apex Legends', 'Brawl Stars', 'Honor of Kings', 'EA Sports FC', 'Marvel Rivals', 'Delta Force', 'Blox Fruits', 'Adopt Me', 'Arc Raiders'];

export function publicRouter() {
  const r = Router();
  const area = (flag) => {
    const all = ALL_GAMES.filter((g) => g[flag]);
    const names = new Set(all.map((g) => g.name));
    return { count: all.length, names: SHOW.filter((n) => names.has(n)).slice(0, 14) };
  };
  r.get('/games', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=300');
    res.json({
      boost: ALL_GAMES.filter((g) => g.boost && g.bot).map((g) => g.name),
      items: area('items'),
      topups: area('topups'),
    });
  });
  return r;
}
