// What a request type looks like (its price boxes, lanes, tests). Ported from the extension's options.js info(),
// so the website draws the same forms. It only reads the settings and the core form list; nothing here changes them.
import R from '../../core/src/rules.js';
import FM from '../../core/src/forms.js';

const REG = [['EUW', 'Europe West'], ['EUNE', 'Europe Nordic & East'], ['NA', 'North America'], ['LAN', 'Latin America North'], ['LAS', 'Latin America South'], ['BR', 'Brazil'], ['TR', 'Turkey'], ['RU', 'Russia'], ['OCE', 'Oceania'], ['APAC', 'Asia Pacific'], ['JP', 'Japan'], ['KR', 'Korea'], ['ME', 'Middle East']];
const same = (a) => a.map((x) => [x, x]);
const lanesOf = (steps, path) => {
  const out = [];
  steps.slice(0, -1).forEach((s, i) => {
    const t = s.replace(/ (IV|I{1,3}|\d)$/, ''); const nx = steps[i + 1];
    let l = out[out.length - 1];
    if (!l || l.name !== t) out.push(l = { name: t, cells: [] });
    l.cells.push({ p: path + '.' + s, name: s, cap: 'to ' + nx, i });
  });
  return out;
};

export function describeCategory(S, g, c) {
  const cat = S.games[g].categories[c];
  const f = FM.formOf(g, c);
  const P = 'games.' + g + '.categories.' + c + '.';
  const pr = P + 'pricing.';
  const d = { g, c, name: cat.name, game: S.games[g].name, old: cat.type !== 'form', unit: 'step', accept: [], test: [], enabled: !!cat.enabled, type: cat.type || null, P };
  const q = [['solo/duo', 'Ranked Solo/Duo'], ['flex', 'Ranked Flex']];
  const lol = () => { d.accept = [{ label: 'Region', list: 'filters.regions', add: 'pricing.regionAdd', opts: REG }, { label: 'Queue', list: 'filters.queues', opts: q }]; };
  if (cat.type === 'rankLadder') {
    d.kind = 'lanes'; d.lanes = lanesOf(R.RANKS, pr + 'divPrice'); d.unit = 'division'; lol();
    d.min = 'minSteps'; d.max = 'maxSteps'; d.per = 'hoursPerStep'; d.progress = ['pricing.lpDiscount', 'LP'];
    d.test = [['Current Rank', R.RANKS.slice(0, -1), 'Silver III'], ['Desired Rank', R.RANKS.slice(1), 'Gold II'], ['Current LP', 'num', 0], ['Region', REG.map((r) => r[1]), 'Europe West']];
    d.fixedTest = [['Queue', 'Ranked Solo/Duo']];
  } else if (cat.type === 'netWins') {
    d.kind = 'list'; d.unit = 'win'; d.rows = R.TIERS.map((t) => ({ p: pr + 'winPrice.' + t, name: t })); lol();
    d.min = 'minWins'; d.max = 'maxWins'; d.per = 'hoursPerWin';
    d.test = [['Current Rank', R.RANKS, 'Gold II'], ['Number of Wins', 'num', 5], ['Region', REG.map((r) => r[1]), 'Europe West']];
    d.fixedTest = [['Queue', 'Ranked Solo/Duo']];
  } else if (cat.type === 'levelLadder') {
    d.kind = 'range'; d.unit = 'level'; d.lo = 1; d.hi = 60; d.path = pr + 'levelPrice'; d.min = 'minSteps'; d.max = 'maxSteps'; d.per = 'hoursPerStep';
    d.accept = [{ label: 'Faction', list: 'filters.factions', add: 'pricing.factionAdd', opts: same(R.FACTIONS) }, { label: 'Realm', list: 'filters.realms', add: 'pricing.realmAdd', opts: same(R.REALMS) }];
    d.test = [['Current level', 'num', 1], ['Desired level', 'num', 60], ['Faction', R.FACTIONS, 'Horde'], ['Realm', R.REALMS, R.REALMS[0]]];
  } else if (cat.type === 'custom' || !f) {
    d.kind = 'fixed'; d.unit = 'job'; d.noDuo = true;
  } else {
    d.min = 'minUnits'; d.max = 'maxUnits'; d.per = 'hoursPerUnit'; d.canFlat = f.model !== 'fixed';
    d.accept = (f.extras || []).map((e) => ({ label: e.label, list: 'filters.extras.' + e.label, add: 'extraAdd.' + e.label, opts: same(e.options) }));
    if (f.model === 'ladder' && f.key) {
      d.kind = 'matrix'; d.unit = 'level';
      d.cols = Array.from({ length: f.steps.max - f.steps.min }, (_, i) => f.steps.min + i);
      d.rows = f.items.map((it) => ({ name: it, cells: d.cols.map((n) => pr + 'step.' + it + '.' + n) }));
      d.cols = d.cols.map((n) => n + ' to ' + (n + 1));
      d.test = [[f.key, f.items, f.items[1]], [f.from, 'num', f.steps.min], [f.to, 'num', f.steps.max]];
    } else if (f.model === 'ladder' && Array.isArray(f.steps)) {
      d.kind = 'lanes'; d.lanes = lanesOf(f.steps, pr + 'step');
      d.test = [[f.from, f.steps.slice(0, -1), f.steps[9]], [f.to, f.steps.slice(1), f.steps[13]]];
      if (f.progress) { d.progress = ['pricing.progressOff', f.progress.label.replace('Current ', '')]; d.test.push([f.progress.label, 'num', 0]); }
    } else if (f.model === 'ladder') {
      d.kind = 'range'; d.unit = /rank/i.test(f.from) ? 'rank' : 'level'; d.lo = f.steps.min; d.hi = f.steps.max; d.path = pr + 'step';
      d.test = [[f.from, 'num', d.lo], [f.to, 'num', Math.min(d.hi, d.lo + 29)]];
    } else if (f.model === 'table') {
      d.unit = f.qty ? f.qty.unit : 'item';
      if (f.key2) {
        d.kind = 'matrix'; d.cols = f.items2; d.rows = f.items.map((it) => ({ name: it, cells: f.items2.map((t) => pr + 'item.' + t + '.' + it) }));
      } else if (f.items.filter((x) => / I{1,3}$/.test(x)).length > 8) {
        d.kind = 'lanes'; d.pick = true; d.lanes = [];
        f.items.forEach((it) => {
          const t = it.replace(/ I{1,3}$/, ''); const l = d.lanes[d.lanes.length - 1];
          const x = { p: pr + 'item.' + it, name: it, cap: it === t ? 'No rank' : it.slice(t.length + 1) };
          if (l && l.name === t) l.cells.push(x); else d.lanes.push({ name: t, cells: [x] });
        });
      } else {
        d.kind = 'list'; d.rows = f.items.map((it) => ({ p: pr + 'item.' + it, name: it }));
      }
      d.test = [[f.key, f.items, f.items[0]]];
      if (f.key2) d.test.push([f.key2, f.items2, f.items2[0]]);
      if (f.qty) d.test.push([f.qty.label, 'num', f.qty.min]);
    } else if (f.model === 'skills' || f.model === 'rating') {
      d.kind = 'matrix'; d.unit = f.model === 'skills' ? 'skill point' : '100 rating';
      d.cols = f.bands.map((b) => b.join('-'));
      d.rows = f.items.map((it) => ({ name: it, cells: d.cols.map((b) => pr + 'band.' + it + '.' + b) }));
      d.cols = f.bands.map((b) => b.join(' to '));
      d.test = f.model === 'skills' ? [['Profession', f.items, f.items[0]], ['From skill', 'num', 1], ['To skill', 'num', 300]] : [[f.key, f.items, f.items[0]], [f.from, 'num', 1500], [f.to, 'num', 2000]];
    } else {
      d.kind = 'fixed'; d.unit = 'job'; d.noDuo = true;
    }
    d.accept.forEach((a) => d.test.push([a.label, a.opts.map((o) => o[0]), a.opts[0][0]]));
    if (f.noCompletion) d.noDuo = true;
  }
  d.flat = d.kind === 'fixed' || cat.priceMode === 'flat';
  if (!d.noDuo) d.test.push(['Completion Method', ['Solo', 'Duo'], 'Solo']);
  d.boxes = d.flat ? [P + 'fixedPrice']
    : d.kind === 'lanes' ? d.lanes.flatMap((l) => l.cells.map((x) => x.p))
    : d.kind === 'list' ? d.rows.map((r) => r.p)
    : d.kind === 'matrix' ? d.rows.flatMap((r) => r.cells)
    : Array.from({ length: d.hi - d.lo }, (_, i) => d.path + '.' + (d.lo + i));
  return d;
}

// Every enabled game and its request types, described. Games the user removed are left out.
export function describeAll(S) {
  const out = [];
  for (const [g, game] of Object.entries(S.games || {})) {
    if (!game.enabled) continue;
    for (const c of Object.keys(game.categories || {})) out.push(describeCategory(S, g, c));
  }
  return out;
}
