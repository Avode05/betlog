/* BetLog — pure logic (no DOM). Shared by the app (browser global BetLogCore) and the node self-check. */
(function (root) {
  'use strict';

  const KEY = 'betlog-v1';
  const FEED_URL = 'https://avode05.github.io/mynbaprediction/consigli-ai.json';
  const BOX_URL = 'https://avode05.github.io/mynbaprediction/defense-cache.json';
  const STATS = {
    pts: 'Punti', reb: 'Rimbalzi', ast: 'Assist', fg3: 'Triple',
    pra: 'Punti+Rimbalzi+Assist', pr: 'Punti+Rimbalzi', pa: 'Punti+Assist', ra: 'Rimbalzi+Assist',
    ftm: 'Tiri liberi segnati', fta: 'Tiri liberi tentati'
  };
  const STATUSES = ['pending', 'won', 'lost', 'void', 'cashout'];

  const r2 = v => Math.round(v * 100) / 100;
  const sum = a => a.reduce((t, v) => t + v, 0);
  const roundHalf = v => Math.max(0, Math.round(v * 2) / 2);
  const statLabel = s => STATS[s] || String(s);
  const uid = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function localISO(d) {
    d = d || new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function emptyState() {
    return {
      version: 1, bankrolls: [], bets: [], deletedImports: [],
      settings: { stakeMode: 'pct', stakePct: 2, stakeFlat: 10, importBankroll: null, lastImport: null }
    };
  }

  // Total odds: product of the legs for a multiple, else the bet's own odds.
  function betOdds(b) {
    if (b.legs && b.legs.length) return b.legs.reduce((p, l) => p * (+l.odds || 1), 1);
    return +b.odds || 0;
  }

  function betProfit(b) {
    const s = +b.stake || 0;
    switch (b.status) {
      case 'won': return r2(s * (betOdds(b) - 1));
      case 'lost': return -s;
      case 'cashout': return r2((+b.cashout || 0) - s);
      default: return 0; // pending, void
    }
  }

  const isSettled = b => b.status !== 'pending';

  function bankrollBalance(br, bets) {
    return r2((+br.start || 0) + sum(bets.filter(b => b.bankrollId === br.id).map(betProfit)));
  }

  /* ROI   = profit / starting budget of the selected bankrolls.
     Yield = profit / money staked on settled, non-void bets.
     Win rate = won / (won + lost): void, cashout and pending excluded. */
  function computeStats(bets, startCapital) {
    const settled = bets.filter(isSettled);
    const counted = settled.filter(b => b.status !== 'void');
    const profit = r2(sum(settled.map(betProfit)));
    const staked = r2(sum(counted.map(b => +b.stake || 0)));
    const won = settled.filter(b => b.status === 'won').length;
    const lost = settled.filter(b => b.status === 'lost').length;
    return {
      n: bets.length,
      pending: bets.length - settled.length,
      settled: settled.length,
      profit, staked, won, lost,
      roi: startCapital > 0 ? profit / startCapital * 100 : null,
      yield: staked > 0 ? profit / staked * 100 : null,
      winRate: won + lost ? won / (won + lost) * 100 : null,
      avgOdds: counted.length ? sum(counted.map(betOdds)) / counted.length : null
    };
  }

  function groupBy(bets, keyFn) {
    const m = new Map();
    for (const b of bets) {
      const k = (keyFn(b) || '').trim() || '—';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(b);
    }
    return [...m].map(([key, list]) => {
      const st = computeStats(list, 0);
      return { key, n: list.length, staked: st.staked, profit: st.profit, yield: st.yield };
    }).sort((a, b) => b.n - a.n || b.profit - a.profit);
  }

  // Bets ordered by date, then by creation time.
  const chrono = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.created || 0) - (b.created || 0));

  // Balance points over time for the given bankrolls; from = 'YYYY-MM-DD' or null (all).
  function balanceSeries(bankrolls, bets, from) {
    const ids = new Set(bankrolls.map(b => b.id));
    const settled = bets.filter(b => ids.has(b.bankrollId) && isSettled(b)).sort(chrono);
    let v = sum(bankrolls.map(b => +b.start || 0));
    const before = from ? settled.filter(b => b.date < from) : [];
    v = r2(v + sum(before.map(betProfit)));
    const inside = from ? settled.filter(b => b.date >= from) : settled;
    const pts = [{ date: from || (inside[0] ? inside[0].date : localISO()), value: v }];
    for (const b of inside) { v = r2(v + betProfit(b)); pts.push({ date: b.date, value: v }); }
    return pts;
  }

  function periodStart(days, today) {
    if (!days) return null;
    const d = today ? new Date(today + 'T12:00:00') : new Date();
    d.setDate(d.getDate() - (days - 1));
    return localISO(d);
  }

  function suggestStake(balance, mode, value) {
    return mode === 'flat' ? Math.max(0, +value || 0) : roundHalf(balance * (+value || 0) / 100);
  }

  /* ---------- MyNbaPrediction picks ---------- */
  const pickId = (giornata, p) => `mnp|${giornata}|${p.name}|${p.s}|${p.X}`;
  const isImported = b => typeof b.id === 'string' && b.id.startsWith('mnp|');

  // Adds every new pick as a pending bet. Never re-adds a pick that exists or was deleted.
  function importPicks(state, feed, bankrollId) {
    if (!feed || typeof feed.giornata !== 'string' || !Array.isArray(feed.picks)) throw new Error('Formato dei consigli non valido');
    const br = state.bankrolls.find(b => b.id === bankrollId);
    if (!br) throw new Error('Bankroll non trovato');
    const balance = bankrollBalance(br, state.bets);
    const seen = new Set(state.bets.map(b => b.id).concat(state.deletedImports));
    const res = { added: 0, skipped: 0, invalid: 0 };
    for (const p of feed.picks) {
      if (!p || !p.name || !p.s || p.X == null || !(+p.odd > 1)) { res.invalid++; continue; }
      const id = pickId(feed.giornata, p);
      if (seen.has(id)) { res.skipped++; continue; }
      seen.add(id);
      state.bets.push({
        id, bankrollId, date: feed.giornata, sport: 'NBA',
        event: `${p.team} vs ${p.opp}`, market: statLabel(p.s), selection: `Over ${p.X}`,
        odds: +p.odd, stake: roundHalf(balance * (+p.pct || 0) / 100),
        bookmaker: '', tag: 'Consigli AI', note: '', status: 'pending', cashout: null, legs: [],
        player: String(p.name), prob: p.pr == null ? null : +p.pr, tipoff: p.iso || null,
        created: Date.now() + res.added
      });
      res.added++;
    }
    return res;
  }

  function deleteBet(state, id) {
    state.bets = state.bets.filter(b => b.id !== id);
    if (id.startsWith('mnp|') && !state.deletedImports.includes(id)) state.deletedImports.push(id);
  }

  /* Settles pending imported picks from MyNbaPrediction box scores (defense-cache.json).
     Row: [name, team, ..., pts@4, reb@5, ast@6, fg3@7, ftm@11, fta@12]; g.d = US game day YYYYMMDD.
     Same rules as the app's experiment: only that day's game (back-to-back safe), player absent = void. */
  const BOX_I = { pts: 4, reb: 5, ast: 6, fg3: 7, ftm: 11, fta: 12 };
  const BOX_C = { pra: ['pts', 'reb', 'ast'], pr: ['pts', 'reb'], pa: ['pts', 'ast'], ra: ['reb', 'ast'] };
  const boxValue = (row, s) => BOX_I[s] !== undefined ? +row[BOX_I[s]] : BOX_C[s] ? sum(BOX_C[s].map(k => +row[BOX_I[k]])) : null;

  function settlePicks(state, cache) {
    const games = (cache && cache.games) || {}, byTeamDay = {};
    for (const g of Object.values(games)) for (const t of Object.keys(g.tm || {})) (byTeamDay[t + '|' + g.d] = byTeamDay[t + '|' + g.d] || []).push(g);
    const res = { won: 0, lost: 0, void: 0 };
    for (const b of state.bets) {
      if (!isImported(b) || b.status !== 'pending') continue;
      const [, day, name, s, X] = b.id.split('|'), team = String(b.event).split(' vs ')[0];
      const list = byTeamDay[team + '|' + day.replace(/-/g, '')];
      if (!list) continue; // game not in the box scores yet
      const row = list.flatMap(g => g.p || []).find(r => r[0] === name && r[1] === team);
      if (!row) { b.status = 'void'; b.autoSettled = true; res.void++; continue; }
      const v = boxValue(row, s);
      if (v == null || isNaN(v)) continue; // stat not in the box score: leave it to the user
      b.actual = v; b.status = v > +X ? 'won' : 'lost'; b.autoSettled = true; res[b.status]++;
    }
    return res;
  }

  const expectedValue = b => (b.prob == null ? null : b.prob * betOdds(b) - 1);

  /* ---------- data in / out ---------- */
  // Trust boundary: validates an imported/stored object and returns a clean state, or throws.
  function normalizeState(o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.bankrolls) || !Array.isArray(o.bets)) throw new Error('File non valido: mancano bankroll o scommesse');
    const s = emptyState();
    s.bankrolls = o.bankrolls.filter(b => b && b.id && b.name != null).map(b => ({ id: String(b.id), name: String(b.name), start: +b.start || 0, created: +b.created || 0 }));
    const ids = new Set(s.bankrolls.map(b => b.id));
    s.bets = o.bets.filter(b => b && b.id && ids.has(b.bankrollId) && STATUSES.includes(b.status)).map(b => Object.assign({}, b, {
      odds: +b.odds || 0, stake: +b.stake || 0, legs: Array.isArray(b.legs) ? b.legs : []
    }));
    s.deletedImports = Array.isArray(o.deletedImports) ? o.deletedImports.filter(x => typeof x === 'string') : [];
    Object.assign(s.settings, o.settings || {});
    return s;
  }

  function toCSV(state) {
    const name = Object.fromEntries(state.bankrolls.map(b => [b.id, b.name]));
    const num = v => (v == null || v === '' ? '' : String(Math.round(v * 1000) / 1000).replace('.', ','));
    const q = v => { v = v == null ? '' : String(v); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const head = ['id', 'bankroll', 'data', 'sport', 'evento', 'mercato', 'selezione', 'quota', 'puntata', 'bookmaker', 'tag', 'note', 'stato', 'cashout', 'profitto', 'probabilita'];
    const rows = state.bets.slice().sort(chrono).map(b => {
      const multi = b.legs && b.legs.length;
      return [b.id, name[b.bankrollId], b.date, b.sport,
        multi ? b.legs.map(l => l.event).join(' | ') : b.event,
        multi ? 'Multipla' : b.market,
        multi ? b.legs.map(l => l.selection).join(' | ') : b.selection,
        num(betOdds(b)), num(b.stake), b.bookmaker, b.tag, b.player ? (b.player + (b.note ? ' — ' + b.note : '')) : b.note,
        b.status, num(b.cashout), num(betProfit(b)), num(b.prob)].map(q).join(';');
    });
    return '﻿' + [head.join(';')].concat(rows).join('\r\n');
  }

  const api = {
    KEY, FEED_URL, BOX_URL, settlePicks, STATS, STATUSES, r2, roundHalf, statLabel, uid, localISO, emptyState,
    betOdds, betProfit, isSettled, bankrollBalance, computeStats, groupBy, chrono, balanceSeries,
    periodStart, suggestStake, pickId, isImported, importPicks, deleteBet, expectedValue, normalizeState, toCSV
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BetLogCore = api;
})(this);
