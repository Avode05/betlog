/* BetLog self-check. Node: `node selfcheck.js`. Browser console (app open): BetLogSelfCheck() */
(function (root) {
  function run(C) {
    let n = 0;
    const eq = (got, want, msg) => {
      n++;
      const ok = typeof want === 'number' ? Math.abs(got - want) < 1e-9 : JSON.stringify(got) === JSON.stringify(want);
      if (!ok) throw new Error('FALLITO: ' + msg + ' — atteso ' + JSON.stringify(want) + ', ottenuto ' + JSON.stringify(got));
    };

    // profit for every status
    const bet = (o) => Object.assign({ id: C.uid(), bankrollId: 'A', date: '2026-01-01', stake: 10, odds: 2.5, status: 'pending', legs: [] }, o);
    eq(C.betProfit(bet({ status: 'won' })), 15, 'vinta: 10 x (2,5-1)');
    eq(C.betProfit(bet({ status: 'lost' })), -10, 'persa');
    eq(C.betProfit(bet({ status: 'void' })), 0, 'annullata');
    eq(C.betProfit(bet({ status: 'pending' })), 0, 'in corso');
    eq(C.betProfit(bet({ status: 'cashout', cashout: 13.4 })), 3.4, 'cashout');
    // multiple: odds = product of legs
    const multi = bet({ status: 'won', legs: [{ odds: 1.5 }, { odds: 2 }, { odds: 1.8 }] });
    eq(C.betOdds(multi), 5.4, 'quota multipla = prodotto');
    eq(C.betProfit(multi), 44, 'profitto multipla');

    // balance, ROI, yield, win rate
    const state = C.emptyState();
    state.bankrolls.push({ id: 'A', name: 'Test', start: 200 });
    state.bets.push(bet({ status: 'won', odds: 2 }), bet({ status: 'lost' }), bet({ status: 'void' }), bet({ status: 'pending', stake: 50 }));
    eq(C.bankrollBalance(state.bankrolls[0], state.bets), 200, 'saldo: +10 -10, in corso esclusa');
    state.bets.push(bet({ status: 'won', odds: 3, stake: 20 }));
    const st = C.computeStats(state.bets, 200);
    eq(st.profit, 40, 'profitto totale');
    eq(st.staked, 40, 'puntato (escluse annullate e in corso)');
    eq(st.roi, 20, 'ROI = 40/200');
    eq(st.yield, 100, 'yield = 40/40');
    eq(st.winRate, 200 / 3, 'win rate 2/3');
    eq(st.n, 5, 'numero scommesse'); eq(st.pending, 1, 'in corso');
    eq(C.computeStats([], 0).roi, null, 'ROI senza capitale');
    const series = C.balanceSeries(state.bankrolls, state.bets, null);
    eq(series[series.length - 1].value, 240, 'ultimo punto del grafico = saldo');

    // stake helper
    eq(C.suggestStake(240, 'pct', 2), 5, '2% di 240 = 4,80 -> 5,00');
    eq(C.suggestStake(233, 'pct', 3), 7, '3% di 233 = 6,99 -> 7,00');
    eq(C.suggestStake(100, 'flat', 12), 12, 'puntata fissa');

    // pick import + dedup
    const feed = { giornata: '2026-12-12', picks: [
      { name: 'Mario Rossi', team: 'NY', opp: 'MIA', s: 'pr', X: 12.5, odd: 1.8, pr: 0.62, iso: '2026-12-13T01:30Z', pct: 8 },
      { name: 'Luca Bianchi', team: 'DEN', opp: 'UTAH', s: 'zz', X: 2.5, odd: 2.05, pr: 0.5, pct: 3 },
      { name: 'Mario Rossi', team: 'NY', opp: 'MIA', s: 'pr', X: 12.5, odd: 1.8, pr: 0.62, pct: 8 } // duplicate inside the feed
    ] };
    const s2 = C.emptyState();
    s2.bankrolls.push({ id: 'K', name: 'NBA', start: 233 });
    let r = C.importPicks(s2, feed, 'K');
    eq([r.added, r.skipped], [2, 1], 'prima importazione');
    const p = s2.bets[0];
    eq(p.id, 'mnp|2026-12-12|Mario Rossi|pr|12.5', 'id stabile');
    eq([p.sport, p.event, p.market, p.selection, p.odds, p.tag, p.status], ['NBA', 'NY vs MIA', 'Punti+Rimbalzi', 'Over 12.5', 1.8, 'Consigli AI', 'pending'], 'campi scommessa importata');
    eq(p.stake, 18.5, '8% di 233 = 18,64 -> 18,50');
    eq(s2.bets[1].market, 'zz', 'codice sconosciuto mostrato com\'è');
    eq(C.expectedValue(p), 0.62 * 1.8 - 1, 'valore atteso');
    r = C.importPicks(s2, feed, 'K');
    eq([r.added, s2.bets.length], [0, 2], 'seconda importazione: niente doppioni');
    C.deleteBet(s2, p.id);
    r = C.importPicks(s2, feed, 'K');
    eq([r.added, s2.bets.length, s2.deletedImports], [0, 1, [p.id]], 'scommessa eliminata non reimportata');
    const s3 = C.normalizeState(JSON.parse(JSON.stringify(s2)));
    eq(C.importPicks(s3, feed, 'K').added, 0, 'memoria eliminazioni sopravvive a esporta/importa');
    let threw = false; try { C.normalizeState({ foo: 1 }); } catch (e) { threw = true; }
    eq(threw, true, 'file JSON non valido rifiutato');

    // automatic results from box scores
    const s4 = C.emptyState();
    s4.bankrolls.push({ id: 'K', name: 'NBA', start: 100 });
    C.importPicks(s4, { giornata: '2026-12-12', picks: [
      { name: 'Mario Rossi', team: 'NY', opp: 'MIA', s: 'pr', X: 12.5, odd: 1.8, pct: 5 },  // 8+5 = 13 > 12.5 -> won
      { name: 'Luca Bianchi', team: 'NY', opp: 'MIA', s: 'ast', X: 3.5, odd: 1.8, pct: 5 }, // 3 -> lost
      { name: 'Assente', team: 'NY', opp: 'MIA', s: 'pts', X: 9.5, odd: 1.8, pct: 5 },      // not in box score -> void
      { name: 'Altro', team: 'DEN', opp: 'UTAH', s: 'pts', X: 9.5, odd: 1.8, pct: 5 }       // game not played yet -> pending
    ] }, 'K');
    const row = (name, pts, reb, ast) => [name, 'NY', 0, 0, pts, reb, ast, 0, 0, 0, 0, 0, 0];
    const cache = { games: {
      g1: { d: '20261212', tm: { NY: 1, MIA: 1 }, p: [row('Mario Rossi', 8, 5, 1), row('Luca Bianchi', 4, 2, 3)] },
      g2: { d: '20261213', tm: { NY: 1, BOS: 1 }, p: [row('Luca Bianchi', 0, 0, 9)] } // back-to-back: next day ignored
    } };
    eq(C.settlePicks(s4, cache), { won: 1, lost: 1, void: 1 }, 'esiti automatici');
    eq(s4.bets.map(b => b.status), ['won', 'lost', 'void', 'pending'], 'stati dopo gli esiti');
    eq([s4.bets[0].actual, s4.bets[1].actual], [13, 3], 'valore fatto salvato');
    eq(C.settlePicks(s4, cache), { won: 0, lost: 0, void: 0 }, 'già segnate: non si ritoccano');

    return n + ' controlli superati';
  }

  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    console.log(run(require('./core.js')));
  } else {
    root.BetLogSelfCheck = () => run(root.BetLogCore);
  }
})(this);
