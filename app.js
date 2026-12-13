/* BetLog — UI. All logic that needs checking lives in core.js. */
(function () {
  'use strict';
  const C = window.BetLogCore;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];

  /* ---------- formatting ---------- */
  const eurF = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
  const eur = v => eurF.format(v || 0);
  const signed = v => (v > 0 ? '+' : '') + eurF.format(v || 0);
  const dec = (v, d) => (v == null || !isFinite(v) ? '—' : v.toFixed(d == null ? 2 : d).replace('.', ','));
  const pct = (v, sign) => (v == null ? '—' : (sign && v > 0 ? '+' : '') + dec(v, 1) + '%');
  const cls = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const dateF = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtDate = d => { try { return dateF.format(new Date(d + 'T12:00:00')); } catch (e) { return d; } };
  const timeF = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const fmtTime = iso => { const d = new Date(iso); return isNaN(d) ? '' : timeF.format(d); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATUS_LBL = { pending: 'In corso', won: 'Vinta', lost: 'Persa', void: 'Annullata', cashout: 'Cashout' };

  /* ---------- storage ---------- */
  function load() {
    const raw = localStorage.getItem(C.KEY);
    if (!raw) return C.emptyState();
    try { return C.normalizeState(JSON.parse(raw)); }
    catch (e) {
      // Keep the unreadable data aside instead of overwriting it.
      localStorage.setItem(C.KEY + '-illeggibile-' + Date.now(), raw);
      setTimeout(() => toast('Dati salvati illeggibili: copiati a parte, si riparte da zero.', true), 300);
      return C.emptyState();
    }
  }
  let S = load();
  const set = S.settings;
  if (set.days == null) set.days = 0;
  if (set.bank == null) set.bank = '';
  if (set.brk == null) set.brk = 'sport';
  function save() {
    try { localStorage.setItem(C.KEY, JSON.stringify(S)); }
    catch (e) { toast('Impossibile salvare i dati in questo browser.', true); }
  }

  let toastT;
  function toast(msg, err) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
    clearTimeout(toastT); toastT = setTimeout(() => { t.className = 'toast'; }, err ? 5000 : 3200);
  }

  /* ---------- selections ---------- */
  const bankById = id => S.bankrolls.find(b => b.id === id);
  const selBanks = () => (set.bank && bankById(set.bank) ? [bankById(set.bank)] : S.bankrolls);
  function viewBets() {
    const ids = new Set(selBanks().map(b => b.id));
    const from = C.periodStart(set.days);
    return S.bets.filter(b => ids.has(b.bankrollId) && (!from || b.date >= from));
  }
  const balanceOf = id => C.bankrollBalance(bankById(id), S.bets);

  /* ---------- render ---------- */
  function render() {
    if (set.bank && !bankById(set.bank)) set.bank = '';
    $$('#filters .seg button').forEach(b => b.classList.toggle('on', +b.dataset.days === +set.days));
    const opts = S.bankrolls.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('');
    $('#fBank').innerHTML = `<option value="">Tutti i bankroll</option>` + opts;
    $('#fBank').value = set.bank;
    renderDash(); renderBets(); renderBanks(); renderTools(); renderLists();
  }

  function renderDash() {
    const none = !S.bankrolls.length;
    $('#dashEmpty').hidden = !none; $('#dashBody').hidden = none;
    if (none) return;
    const banks = selBanks();
    const startCap = banks.reduce((t, b) => t + b.start, 0);
    const balance = C.r2(banks.reduce((t, b) => t + C.bankrollBalance(b, S.bets), 0));
    const bets = viewBets();
    const st = C.computeStats(bets, startCap);
    const k = (label, value, sub, extra) => `<div class="kpi ${extra || ''}"><div class="k">${label}</div><div class="v">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
    $('#kpis').innerHTML =
      k('Saldo attuale', `<span class="${cls(balance - startCap)}">${eur(balance)}</span>`, `Budget iniziale ${eur(startCap)} · ${banks.length === 1 ? esc(banks[0].name) : banks.length + ' bankroll'}`, 'big') +
      k('Profitto', `<span class="${cls(st.profit)}">${signed(st.profit)}</span>`, `Puntato ${eur(st.staked)}`) +
      k('ROI', `<span class="${cls(st.roi)}">${pct(st.roi, true)}</span>`, 'sul budget iniziale') +
      k('Yield', `<span class="${cls(st.yield)}">${pct(st.yield, true)}</span>`, 'sul puntato') +
      k('Win rate', pct(st.winRate), `${st.won} ${st.won === 1 ? 'vinta' : 'vinte'} · ${st.lost} ${st.lost === 1 ? 'persa' : 'perse'}`) +
      k('Quota media', dec(st.avgOdds), 'scommesse chiuse') +
      k('Scommesse', st.n, `${st.pending} in corso`);
    renderChart(banks);
    renderBreakdown(bets);
  }

  function renderChart(banks) {
    const from = C.periodStart(set.days);
    const pts = C.balanceSeries(banks, S.bets, from);
    $('#chartRange').textContent = set.days ? `ultimi ${set.days} giorni` : 'da sempre';
    if (pts.length < 2) { $('#chart').innerHTML = '<div class="chart-empty">Nessuna scommessa chiusa nel periodo.</div>'; return; }
    const W = 600, H = 200, P = 10;
    const vals = pts.map(p => p.value);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (max === min) { max += 1; min -= 1; }
    const x = i => (i / (pts.length - 1)) * W;
    const y = v => P + (1 - (v - min) / (max - min)) * (H - 2 * P);
    const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
    const up = vals[vals.length - 1] >= vals[0];
    const col = up ? '#2dd4a7' : '#ff6b6b';
    const start = banks.reduce((t, b) => t + b.start, 0);
    const base = start >= min && start <= max ? `<line x1="0" x2="${W}" y1="${y(start)}" y2="${y(start)}" stroke="#8b98a8" stroke-dasharray="4 4" stroke-width="1" vector-effect="non-scaling-stroke" opacity=".5"/>` : '';
    $('#chart').innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Saldo da ${eur(vals[0])} a ${eur(vals[vals.length - 1])}">
        <defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
        ${base}
        <polygon points="0,${H} ${line} ${W},${H}" fill="url(#ga)"/>
        <polyline points="${line}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      </svg>
      <span class="lbl" style="top:0">${eur(max)}</span>
      <span class="lbl" style="bottom:22px">${eur(min)}</span>
      <div class="axis"><span>${fmtDate(pts[0].date)}</span><span>${pts.length - 1} chiuse · ora ${eur(vals[vals.length - 1])}</span><span>${fmtDate(pts[pts.length - 1].date)}</span></div>`;
  }

  function renderBreakdown(bets) {
    $$('#brkSeg button').forEach(b => b.classList.toggle('on', b.dataset.k === set.brk));
    const rows = C.groupBy(bets, b => b[set.brk]);
    if (!rows.length) { $('#breakdown').innerHTML = '<div class="chart-empty">Nessuna scommessa nel periodo.</div>'; return; }
    const top = Math.max(...rows.map(r => Math.abs(r.profit)), 1);
    $('#breakdown').innerHTML = `<table class="brk"><thead><tr><th>Voce</th><th>N</th><th class="hide-sm">Puntato</th><th>Profitto</th><th>Yield</th></tr></thead><tbody>` +
      rows.map(r => `<tr><td class="name" title="${esc(r.key)}">${esc(r.key)}</td><td>${r.n}</td><td class="hide-sm">${eur(r.staked)}</td>
        <td><span class="${cls(r.profit)}">${signed(r.profit)}</span><div class="bar ${r.profit < 0 ? 'neg' : ''}" style="width:${Math.round(Math.abs(r.profit) / top * 100)}%"></div></td>
        <td class="${cls(r.yield)}">${pct(r.yield, true)}</td></tr>`).join('') + '</tbody></table>';
  }

  function betCard(b) {
    const odds = C.betOdds(b), p = C.betProfit(b), multi = b.legs && b.legs.length;
    const ev = C.expectedValue(b);
    const where = set.bank ? '' : ` · ${esc((bankById(b.bankrollId) || {}).name)}`;
    const sel = multi
      ? `<ul class="bet-legs">${b.legs.map(l => `<li>${esc(l.event)} — ${esc(l.market)}: <b>${esc(l.selection)}</b> @ ${dec(+l.odds)}</li>`).join('')}</ul>`
      : `<div class="bet-sel">${b.player ? `<span class="player">${esc(b.player)}</span> · ` : ''}${esc(b.market)}${b.market && b.selection ? ': ' : ''}<b>${esc(b.selection)}</b></div>`;
    const result = b.status === 'pending'
      ? `<span class="profit muted">Vincita pot. ${eur((+b.stake || 0) * odds)}</span>`
      : `<span class="profit ${cls(p)}">${signed(p)}</span>`;
    return `<article class="bet ${b.status}" tabindex="0" data-id="${esc(b.id)}" aria-label="Modifica scommessa ${esc(multi ? 'multipla' : b.event)}">
      <div class="bet-top"><span>${fmtDate(b.date)}${b.sport ? ' · ' + esc(b.sport) : ''}${where}</span>
        <span>${b.prob != null ? '<span class="chip ai">AI</span> ' : ''}<span class="chip st-${b.status}">${STATUS_LBL[b.status]}</span></span></div>
      <div class="bet-ev">${multi ? `Multipla · ${b.legs.length} selezioni` : esc(b.event)}</div>
      ${sel}
      <div class="bet-foot"><span>@ <b>${dec(odds)}</b></span><span>Puntata ${eur(b.stake)}</span>
        ${b.bookmaker ? `<span class="muted">${esc(b.bookmaker)}</span>` : ''}
        ${b.tag ? `<span class="chip">${esc(b.tag)}</span>` : ''}
        ${b.prob != null ? `<span class="muted">Prob. ${pct(b.prob * 100)} · EV <b class="${cls(ev)}">${pct(ev * 100, true)}</b></span>` : ''}
        ${b.autoSettled ? `<span class="muted">${b.actual != null ? 'Fatto: <b>' + dec(b.actual) + '</b> · ' : ''}esito automatico</span>` : ''}
        ${result}</div>
      ${b.status === 'pending' ? `<div class="quick"><button type="button" class="w" data-set="won">✓ Vinta</button><button type="button" class="l" data-set="lost">✗ Persa</button><button type="button" class="x" data-set="void">Annullata</button></div>` : ''}
    </article>`;
  }

  function renderBets() {
    const list = viewBets().filter(b => !set.status || b.status === set.status).sort(C.chrono).reverse();
    $('#fStatus').value = set.status || '';
    $('#betList').innerHTML = list.length ? list.map(betCard).join('')
      : `<div class="empty"><p class="empty-title">Nessuna scommessa</p><p>${S.bankrolls.length ? 'Tocca + per aggiungerne una, o cambia i filtri.' : 'Crea prima un bankroll.'}</p></div>`;
  }

  function renderBanks() {
    $('#bankList').innerHTML = S.bankrolls.length ? S.bankrolls.map(b => {
      const bets = S.bets.filter(x => x.bankrollId === b.id);
      const st = C.computeStats(bets, b.start), bal = C.bankrollBalance(b, S.bets);
      return `<div class="bank"><div class="bank-top"><div><div class="bank-name">${esc(b.name)}</div><div class="bank-bal ${cls(bal - b.start)}">${eur(bal)}</div></div>
        <button class="btn btn-sm" type="button" data-edit-bank="${esc(b.id)}">Modifica</button></div>
        <div class="bank-meta"><span>Iniziale ${eur(b.start)}</span><span class="${cls(st.profit)}">Profitto ${signed(st.profit)}</span><span>ROI ${pct(st.roi, true)}</span><span>${st.n} scommesse (${st.pending} in corso)</span></div></div>`;
    }).join('') : `<div class="empty"><p class="empty-title">Nessun bankroll</p><p>Un bankroll è il budget che dedichi alle scommesse.</p><button class="btn btn-primary" type="button" data-action="new-bank">Crea bankroll</button></div>`;
  }

  function renderTools() {
    $('#stakeMode').value = set.stakeMode;
    const pctMode = set.stakeMode !== 'flat';
    $('#stakeValLbl').textContent = pctMode ? 'Percentuale (%)' : 'Importo (€)';
    if (document.activeElement !== $('#stakeVal')) $('#stakeVal').value = pctMode ? set.stakePct : set.stakeFlat;
    $('#stakePreview').innerHTML = S.bankrolls.length ? S.bankrolls.map(b => {
      const bal = balanceOf(b.id);
      return `<div><span>${esc(b.name)} <span class="muted">(saldo ${eur(bal)})</span></span><b>${eur(suggest(bal))}</b></div>`;
    }).join('') : '<span class="muted">Crea un bankroll per vedere la puntata suggerita.</span>';
    const sel = $('#importBank');
    sel.innerHTML = S.bankrolls.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('') || '<option value="">— nessun bankroll —</option>';
    sel.value = importBankId() || '';
    const li = set.lastImport;
    $('#importInfo').textContent = li ? `Ultima importazione ${fmtTime(li.at)}: giornata ${li.giornata}, ${li.added} nuovi su ${li.total} consigli.` : '';
  }

  function renderLists() {
    const uniq = (f, extra) => [...new Set((extra || []).concat(S.bets.map(f)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'));
    const fill = (id, vals) => { $(id).innerHTML = vals.map(v => `<option value="${esc(v)}">`).join(''); };
    fill('#dlSport', uniq(b => b.sport, ['Calcio', 'Tennis', 'Basket', 'NBA', 'Pallavolo', 'Ippica', 'Formula 1']));
    fill('#dlMarket', uniq(b => b.market, ['1X2', 'Doppia chance', 'Under/Over 2.5', 'Goal/No Goal', 'Handicap', 'Testa a testa']));
    fill('#dlBook', uniq(b => b.bookmaker));
    fill('#dlTag', uniq(b => b.tag));
  }

  const suggest = bal => C.suggestStake(bal, set.stakeMode, set.stakeMode === 'flat' ? set.stakeFlat : set.stakePct);
  const importBankId = () => (bankById(set.importBankroll) ? set.importBankroll : (S.bankrolls[0] || {}).id);

  /* ---------- navigation & filters ---------- */
  function show(view) {
    $$('.view').forEach(v => { v.hidden = v.id !== 'v-' + view; });
    $$('.tabs button').forEach(b => { b.classList.toggle('on', b.dataset.view === view); b.setAttribute('aria-current', b.dataset.view === view ? 'page' : 'false'); });
    $('#filters').hidden = view === 'banks' || view === 'tools';
    window.scrollTo(0, 0);
  }
  $$('.tabs button').forEach(b => b.addEventListener('click', () => show(b.dataset.view)));
  $$('#filters .seg button').forEach(b => b.addEventListener('click', () => { set.days = +b.dataset.days; save(); render(); }));
  $('#fBank').addEventListener('change', e => { set.bank = e.target.value; save(); render(); });
  $('#fStatus').addEventListener('change', e => { set.status = e.target.value; renderBets(); });
  $$('#brkSeg button').forEach(b => b.addEventListener('click', () => { set.brk = b.dataset.k; save(); renderBreakdown(viewBets()); }));
  $$('dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  document.addEventListener('click', e => { if (e.target.closest('[data-action="new-bank"]')) openBank(null); });

  /* ---------- bankroll dialog ---------- */
  let editBank = null;
  function openBank(id) {
    editBank = id ? bankById(id) : null;
    const f = $('#bankForm');
    f.reset(); $('#bankErr').textContent = '';
    $('#bankDlgTitle').textContent = editBank ? 'Modifica bankroll' : 'Nuovo bankroll';
    f.elements.name.value = editBank ? editBank.name : '';
    f.start.value = editBank ? editBank.start : '';
    $('#delBank').hidden = !editBank;
    $('#bankDlg').showModal();
  }
  $('#bankList').addEventListener('click', e => { const b = e.target.closest('[data-edit-bank]'); if (b) openBank(b.dataset.editBank); });
  $('#bankForm').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, name = f.elements.name.value.trim(), start = parseFloat(f.start.value);
    if (!name) return void ($('#bankErr').textContent = 'Inserisci un nome.');
    if (!(start >= 0)) return void ($('#bankErr').textContent = 'Inserisci un budget iniziale valido.');
    if (editBank) Object.assign(editBank, { name, start: C.r2(start) });
    else S.bankrolls.push({ id: C.uid(), name, start: C.r2(start), created: Date.now() });
    save(); render(); $('#bankDlg').close();
    toast(editBank ? 'Bankroll aggiornato' : 'Bankroll creato');
  });
  $('#delBank').addEventListener('click', () => {
    const n = S.bets.filter(b => b.bankrollId === editBank.id).length;
    if (!confirm(`Eliminare il bankroll "${editBank.name}"${n ? ` e le sue ${n} scommesse` : ''}? L'operazione non si può annullare.`)) return;
    S.bets.filter(b => b.bankrollId === editBank.id).forEach(b => C.deleteBet(S, b.id));
    S.bankrolls = S.bankrolls.filter(b => b !== editBank);
    save(); render(); $('#bankDlg').close(); toast('Bankroll eliminato');
  });

  /* ---------- bet dialog ---------- */
  const F = $('#betForm');
  let editBet = null, betType = 'single', legs = [];

  function openBet(id) {
    if (!S.bankrolls.length) { toast('Crea prima un bankroll.'); openBank(null); return; }
    editBet = id ? S.bets.find(b => b.id === id) : null;
    const b = editBet || {};
    F.reset(); $('#betErr').textContent = '';
    $('#betDlgTitle').textContent = editBet ? 'Modifica scommessa' : 'Nuova scommessa';
    F.bankrollId.innerHTML = S.bankrolls.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
    F.bankrollId.value = b.bankrollId || (bankById(set.bank) && set.bank) || (bankById(set.lastBank) && set.lastBank) || S.bankrolls[0].id;
    F.date.value = b.date || C.localISO();
    ['sport', 'event', 'market', 'selection', 'bookmaker', 'tag', 'note'].forEach(k => { F[k].value = b[k] || ''; });
    F.odds.value = b.odds || ''; F.stake.value = b.stake || '';
    F.status.value = b.status || 'pending'; F.cashout.value = b.cashout != null ? b.cashout : '';
    legs = (b.legs || []).map(l => Object.assign({}, l));
    setType(legs.length ? 'multi' : 'single');
    $('#delBet').hidden = !editBet;
    const ai = $('#aiInfo');
    ai.hidden = b.prob == null;
    if (b.prob != null) {
      const ev = C.expectedValue(b);
      ai.innerHTML = `<b>Consiglio AI</b>${b.player ? ' · ' + esc(b.player) : ''}<br>Probabilità modello <b>${pct(b.prob * 100)}</b> · Valore atteso <b class="${cls(ev)}">${pct(ev * 100, true)}</b>${b.tipoff ? ` · Palla a due ${fmtTime(b.tipoff)}` : ''}`;
    }
    update();
    $('#betDlg').showModal();
  }

  function setType(t) {
    betType = t;
    $$('#typeSeg button').forEach(b => b.classList.toggle('on', b.dataset.type === t));
    $('#singleFields').hidden = t !== 'single';
    $('#multiFields').hidden = t !== 'multi';
    if (t === 'multi') { while (legs.length < 2) legs.push({ event: '', market: '', selection: '', odds: '' }); renderLegs(); }
  }

  function renderLegs() {
    $('#legs').innerHTML = legs.map((l, i) => `<div class="leg">
      <div class="leg-head"><span>Selezione ${i + 1}</span>${legs.length > 2 ? `<button type="button" class="icon-btn" data-rm="${i}" aria-label="Rimuovi selezione ${i + 1}">✕</button>` : ''}</div>
      <label>Evento <input data-i="${i}" data-f="event" value="${esc(l.event)}" autocomplete="off"></label>
      <div class="row"><label>Mercato <input data-i="${i}" data-f="market" value="${esc(l.market)}" list="dlMarket" autocomplete="off"></label>
      <label>Selezione <input data-i="${i}" data-f="selection" value="${esc(l.selection)}" autocomplete="off"></label></div>
      <label>Quota <input data-i="${i}" data-f="odds" type="number" inputmode="decimal" min="1.01" step="0.01" value="${esc(l.odds)}"></label></div>`).join('');
  }

  // Reads the form into a bet-like object (without validation).
  function draft() {
    return {
      stake: parseFloat(F.stake.value) || 0, status: F.status.value, cashout: parseFloat(F.cashout.value) || 0,
      odds: parseFloat(F.odds.value) || 0, legs: betType === 'multi' ? legs.map(l => ({ odds: parseFloat(l.odds) || 1 })) : []
    };
  }

  function update() {
    const d = draft();
    $('#cashoutWrap').hidden = d.status !== 'cashout';
    if (betType === 'multi') $('#totOdds').textContent = legs.every(l => parseFloat(l.odds) > 1) ? dec(C.betOdds(d)) : '—';
    const pp = $('#profitPreview');
    if (!d.stake) pp.textContent = '';
    else if (d.status === 'pending') pp.innerHTML = `Vincita potenziale: <b>${eur(d.stake * C.betOdds(d))}</b>`;
    else { const p = C.betProfit(d); pp.innerHTML = `Profitto: <b class="${cls(p)}">${signed(p)}</b>`; }
    const bal = balanceOf(F.bankrollId.value);
    const s = suggest(bal);
    $('#helper').innerHTML = `<span>Suggerita: <b>${eur(s)}</b> ${set.stakeMode === 'flat' ? '(fissa)' : `(${dec(+set.stakePct, 1)}% di ${eur(bal)})`}</span><button type="button" class="btn" id="useStake">Usa</button>`;
  }

  F.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.f) legs[+t.dataset.i][t.dataset.f] = t.value;
    update();
  });
  F.addEventListener('change', update);
  F.addEventListener('click', e => {
    if (e.target.id === 'useStake') { F.stake.value = suggest(balanceOf(F.bankrollId.value)).toFixed(2); update(); }
    const rm = e.target.closest('[data-rm]');
    if (rm) { legs.splice(+rm.dataset.rm, 1); renderLegs(); update(); }
  });
  $$('#typeSeg button').forEach(b => b.addEventListener('click', () => { setType(b.dataset.type); update(); }));
  $('#addLeg').addEventListener('click', () => { legs.push({ event: '', market: '', selection: '', odds: '' }); renderLegs(); update(); });

  F.addEventListener('submit', e => {
    e.preventDefault();
    const err = m => { $('#betErr').textContent = m; };
    const d = draft();
    if (!F.date.value) return err('Inserisci la data.');
    if (!(d.stake > 0)) return err('Inserisci una puntata maggiore di zero.');
    const bet = {
      bankrollId: F.bankrollId.value, date: F.date.value, sport: F.sport.value.trim(), stake: C.r2(d.stake),
      bookmaker: F.bookmaker.value.trim(), tag: F.tag.value.trim(), note: F.note.value.trim(), status: d.status,
      cashout: d.status === 'cashout' ? C.r2(d.cashout) : null
    };
    if (d.status === 'cashout' && !(parseFloat(F.cashout.value) >= 0)) return err("Inserisci l'importo del cashout.");
    if (betType === 'multi') {
      if (legs.length < 2) return err('Una multipla ha almeno 2 selezioni.');
      if (legs.some(l => !(parseFloat(l.odds) > 1))) return err('Ogni selezione deve avere una quota maggiore di 1.');
      if (legs.some(l => !l.event.trim())) return err("Inserisci l'evento di ogni selezione.");
      bet.legs = legs.map(l => ({ event: l.event.trim(), market: l.market.trim(), selection: l.selection.trim(), odds: parseFloat(l.odds) }));
      bet.odds = C.betOdds(bet);
      Object.assign(bet, { event: `Multipla (${legs.length})`, market: 'Multipla', selection: '' });
    } else {
      if (!F.event.value.trim()) return err("Inserisci l'evento.");
      if (!(d.odds > 1)) return err('Inserisci una quota decimale maggiore di 1.');
      Object.assign(bet, { event: F.event.value.trim(), market: F.market.value.trim(), selection: F.selection.value.trim(), odds: d.odds, legs: [] });
    }
    if (editBet) Object.assign(editBet, bet); // keeps id, created, AI fields
    else S.bets.push(Object.assign({ id: C.uid(), created: Date.now() }, bet));
    set.lastBank = bet.bankrollId;
    save(); render(); $('#betDlg').close();
    toast(editBet ? 'Scommessa aggiornata' : 'Scommessa salvata');
  });

  $('#delBet').addEventListener('click', () => {
    const imp = C.isImported(editBet);
    if (!confirm('Eliminare questa scommessa?' + (imp ? ' Il consiglio AI non verrà più importato.' : ''))) return;
    C.deleteBet(S, editBet.id);
    save(); render(); $('#betDlg').close(); toast('Scommessa eliminata');
  });

  $('#fab').addEventListener('click', () => openBet(null));
  $('#betList').addEventListener('click', e => {
    const card = e.target.closest('.bet'); if (!card) return;
    const q = e.target.closest('[data-set]');
    if (q) {
      const b = S.bets.find(x => x.id === card.dataset.id);
      b.status = q.dataset.set; save(); render();
      toast(`Segnata come ${STATUS_LBL[b.status].toLowerCase()}`);
    } else openBet(card.dataset.id);
  });
  $('#betList').addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('bet')) { e.preventDefault(); openBet(e.target.dataset.id); }
  });

  /* ---------- tools ---------- */
  $('#stakeMode').addEventListener('change', e => { set.stakeMode = e.target.value; save(); renderTools(); });
  $('#stakeVal').addEventListener('input', e => {
    const v = parseFloat(e.target.value);
    if (!(v >= 0)) return;
    if (set.stakeMode === 'flat') set.stakeFlat = v; else set.stakePct = v;
    save(); renderTools();
  });
  $('#importBank').addEventListener('change', e => { set.importBankroll = e.target.value; save(); });

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $('#expJson').addEventListener('click', () => download(`betlog-backup-${C.localISO()}.json`, JSON.stringify(S, null, 2), 'application/json'));
  $('#expCsv').addEventListener('click', () => {
    if (!S.bets.length) return toast('Nessuna scommessa da esportare.');
    download(`betlog-scommesse-${C.localISO()}.csv`, C.toCSV(S), 'text/csv;charset=utf-8');
  });
  $('#impJsonBtn').addEventListener('click', () => $('#impJson').click());
  $('#impJson').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const next = C.normalizeState(JSON.parse(await file.text()));
      if (!confirm(`Sostituire i dati attuali (${S.bankrolls.length} bankroll, ${S.bets.length} scommesse) con quelli del file (${next.bankrolls.length} bankroll, ${next.bets.length} scommesse)?`)) return;
      S = next;
      rebindSettings(); save(); render(); toast('Backup importato');
    } catch (err) { toast('Importazione non riuscita: ' + err.message, true); }
  });
  function rebindSettings() {
    const s = S.settings;
    for (const k of Object.keys(set)) delete set[k];
    Object.assign(set, { days: 0, bank: '', brk: 'sport' }, s);
    S.settings = set;
  }
  $('#selfCheckBtn').addEventListener('click', () => {
    try { toast('Autoverifica: ' + window.BetLogSelfCheck()); } catch (err) { toast(err.message, true); }
  });

  /* ---------- Consigli AI ---------- */
  async function importAI(auto) {
    const bankId = importBankId();
    if (!bankId) { if (!auto) toast('Crea prima un bankroll in cui importare i consigli.', true); return; }
    const btns = [$('#aiBtn'), $('#aiBtn2')];
    btns.forEach(b => b.setAttribute('aria-busy', 'true'));
    try {
      const r = await fetch(C.FEED_URL, { cache: 'no-store' });
      if (!r.ok) throw new Error('risposta ' + r.status);
      const feed = await r.json();
      const res = C.importPicks(S, feed, bankId);
      set.lastImport = { at: new Date().toISOString(), giornata: feed.giornata, added: res.added, total: feed.picks.length };
      save(); render();
      if (res.added) toast(`Consigli AI: ${res.added} ${res.added === 1 ? 'nuova scommessa' : 'nuove scommesse'} in "${bankById(bankId).name}"`);
      else if (!auto) toast('Consigli AI: nessun nuovo consiglio da importare.');
    } catch (err) {
      toast('Consigli AI non disponibili' + (err instanceof TypeError ? ' (connessione assente?)' : ': ' + err.message) + '. Puoi continuare offline.', true);
    } finally { btns.forEach(b => b.removeAttribute('aria-busy')); }
  }
  // Marks won/lost/void on imported picks whose game is in MyNbaPrediction's box scores.
  async function settleAI() {
    if (!S.bets.some(b => C.isImported(b) && b.status === 'pending' && b.date <= C.localISO())) return;
    try {
      const r = await fetch(C.BOX_URL, { cache: 'no-store' });
      if (!r.ok) return;
      const res = C.settlePicks(S, await r.json());
      const n = res.won + res.lost + res.void;
      if (!n) return;
      save(); render();
      toast(`Consigli AI aggiornati: ${res.won} vinte, ${res.lost} perse${res.void ? `, ${res.void} annullate (non ha giocato)` : ''}`);
    } catch (err) { /* offline: retry next time the app opens */ }
  }
  $('#aiBtn').addEventListener('click', () => importAI(false).then(settleAI));
  $('#aiBtn2').addEventListener('click', () => importAI(false).then(settleAI));

  render();
  show('dash');
  importAI(true).then(settleAI);
})();
