// Tiketti #80: Menneiden kierrosten selaus ja arviointi
//
// Historia-välilehdellä oli tähän asti vain omat vetosi. Tämä lisää sen
// rinnalle sen mitä MALLI teki: kierros kerrallaan, ottelu kerrallaan, ja
// jokaisen liputetun kohteen kohdalla arvio siitä meninkö pieleen vai
// kävikö huono tuuri.
//
// Data tulee `public/data/reviews.json`:ista, jonka cron rakentaa
// kerroinhistoriasta ja ESPN:n maaliaikajanasta.
//
// SE MITÄ TÄMÄ NÄYTTÄÄ, JA SE MITÄ SE EI VÄITÄ:
//
// Verdikti "EI KOSKAAN voitolla" tarkoittaa että kohde ei ollut voimassa
// oleva lopputulos yhtenäkään minuuttina. Se on havainto, ei tuomio siitä
// että voitto olisi ollut mahdoton — jalkapallossa 0–3 on käännetty. Mutta
// se erottaa kaksi asiaa jotka osumatarkkuudessa näyttävät samalta:
//
//   "johti 83 min ja kaatui"     → analyysi oli järkevä, tulos oli varianssia
//   "ei ollut voitolla kertaakaan" → analyysi oli väärässä ottelusta
//
// Ensimmäinen ei vaadi toimenpiteitä. Toinen on merkki siitä että mallissa
// on jotain vialla.

import { esc, pct, sportMode } from './snapshot.js';

let state = { files: {}, loading: false, error: null, openRound: null, chosen: null, shown: 10 };

const SOURCES = { hockey: { label: 'Liiga', url: 'data/liiga-reviews.json' }, football: { label: 'Jalkapallo', url: 'data/reviews.json' } };

function visibleSports() {
  const mode = sportMode();
  return mode === 'both' ? ['hockey', 'football'] : [mode];
}
function currentSport() {
  const keys = visibleSports();
  return keys.includes(state.chosen) ? state.chosen : keys[0];
}

/** Liigan arvioissa on samat tiedot eri nimillä (src/publish/liiga-reviews.ts) */
export function fromLiiga(round) {
  const s = round.summary;
  return {
    date: round.date,
    summary: {
      matches: s.matches,
      model_correct: s.modelCorrect,
      market_correct: s.marketCorrect,
      picks: s.picks,
      picks_won: s.picksWon,
      staked: s.staked,
      profit: s.profit,
      roi: s.roi ?? null,
      never_leading: round.matches.filter((m) => m.pick?.verdict === 'ei_koskaan_voitolla').length,
    },
    matches: round.matches.map((m) => ({
      league: 'Liiga',
      home: m.home,
      away: m.away,
      score: m.wentToOvertime ? `${m.finalScore} ja` : m.finalScore,
      outcome: m.outcome,
      model: m.model,
      implied: m.market,
      model_correct: m.modelCorrect,
      market_correct: m.marketCorrect,
      goals: m.goals,
      length: 65,
      pick: m.pick,
      model_extra: m.modelExtra,
    })),
  };
}

const VERDICT = {
  osui: { label: 'osui', color: 'var(--c-success)', icon: '✓' },
  kaatui_lopussa: {
    label: 'johti loppuun asti, kaatui',
    color: 'var(--c-warning)',
    icon: '≈',
    note: 'Analyysi osui ottelun kulkuun — lopputulos oli varianssia.',
  },
  oli_voitolla: {
    label: 'oli voitolla',
    color: 'var(--c-warning)',
    icon: '≈',
    note: 'Kohde oli välillä voimassa oleva tulos.',
  },
  ei_koskaan_voitolla: {
    label: 'EI kertaakaan voitolla',
    color: 'var(--c-danger)',
    icon: '✗',
    note: 'Kohde ei ollut voimassa oleva tulos yhtenäkään minuuttina — tämä on analyysivirhe, ei epäonnea.',
  },
  ei_tietoa: {
    label: 'ei aikajanaa',
    color: 'var(--c-text-muted)',
    icon: '?',
    note: 'Maaliaikajanaa ei saatu, joten kohteen kulkua ei voi arvioida.',
  },
};

const SIDE = { home: '1', draw: 'X', away: '2' };

export async function load() {
  const key = currentSport();
  if (state.loading || state.files[key]) {
    render();
    return state.files[key];
  }
  state.loading = true;
  state.error = null;
  render();
  try {
    const res = await fetch(SOURCES[key].url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.rounds)) throw new Error('rikkinäinen rakenne');
    state.files[key] = key === 'hockey' ? { ...data, rounds: data.rounds.map(fromLiiga) } : data;
    state.openRound = state.files[key].rounds[0]?.date ?? null;
  } catch (err) {
    state.error = err.message;
  }
  state.loading = false;
  render();
  return state.files[key];
}

/** Kausi on kymmeniä pelipäiviä: näytetään kymmenen kerrallaan */
export function more() {
  state.shown += 20;
  render();
}

export function choose(key) {
  state.chosen = key;
  state.openRound = state.files[key]?.rounds[0]?.date ?? null;
  return load();
}

export function toggleRound(date) {
  state.openRound = state.openRound === date ? null : date;
  render();
}

// ─── Renderöinti ──────────────────────────────────────────────────────────

function pickRow(p) {
  const v = VERDICT[p.verdict] ?? VERDICT.ei_tietoa;
  const minutes =
    p.verdict === 'ei_tietoa'
      ? ''
      : `<span style="color:var(--c-text-muted);font-size:var(--t-xs)">${p.minutes_leading} min voitolla</span>`;

  // stake 0 = Kelly pyöristi nollaan (harvinainen, esim. käsin syötetyn
  // kertoimen kirjoitusvirhe) — silloin mitään ei olisi oikeasti lyöty,
  // eikä "0,00 €" saa lukea samalta kuin "ei suositusta lainkaan"
  const result =
    p.stake > 0
      ? `<b style="font-variant-numeric:tabular-nums;color:${p.profit >= 0 ? 'var(--c-success)' : 'var(--c-danger)'}">
           ${p.profit >= 0 ? '+' : ''}${p.profit.toFixed(2)} €
         </b>`
      : `<span style="font-size:var(--t-xs);color:var(--c-text-muted)">panos pyöristyi nollaan</span>`;

  return `<div style="display:grid;grid-template-columns:auto 1fr auto;gap:7px;align-items:baseline;font-size:var(--t-sm);padding:3px 0">
    <b style="color:${v.color}">${v.icon}</b>
    <span>
      <b>${SIDE[p.side]}</b> @ ${p.odds.toFixed(2)}${p.book ? ` <span style="color:var(--c-text-muted);font-size:var(--t-xs)">${esc(p.book)}</span>` : ''}
      · edge ${(p.edge * 100).toFixed(1)} % · panos ${p.stake.toFixed(2)} €
      <br><span style="color:${v.color};font-size:var(--t-xs)">${esc(v.label)}</span> ${minutes}
    </span>
    ${result}
  </div>`;
}

/** Kertoimien laskemiseen otetut tekijät — puuttuva/tyhjä lista tarkoittaa
 * "ei tallennettuja tekijöitä", joten osio jätetään silloin kokonaan pois
 * (ei tyhjää laatikkoa väittämässä ettei mikään vaikuttanut). */
function factorsBlock(m) {
  const reasons = m.model_extra?.adjustments ?? [];
  if (!reasons.length) return '';
  return `<details><summary class="hint">Mistä mallin arvio syntyi</summary>
    <ul class="hint" style="padding:0 0 6px 18px">${reasons.map((r) => `<li>${esc(r.reason)}</li>`).join('')}</ul></details>`;
}

function goalStrip(goals, length = 95) {
  if (!goals?.length) return '';
  const marks = goals
    .map(
      (g) =>
        `<span title="${g.minute}. min" style="position:absolute;left:${Math.min(99, (g.minute / length) * 100)}%;${g.side === 'home' ? 'top:0' : 'bottom:0'};width:3px;height:50%;background:${g.side === 'home' ? 'var(--c-accent)' : 'var(--c-danger)'}"></span>`
    )
    .join('');
  const list = (side) => goals.filter((g) => g.side === side).map((g) => `${g.minute}'`).join(', ') || '–';
  return `<div aria-hidden="true" style="position:relative;height:14px;background:var(--c-sunken);border-radius:2px;margin:6px 0 3px">${marks}</div>
    <p class="hint">Maalit: koti ${list('home')}, vieras ${list('away')}</p>`;
}

function matchBlock(m) {
  const mark = (hit) => `<b class="${hit ? 'pos' : 'neg'}">${hit ? 'osui' : 'ohi'}</b>`;
  return `<div style="padding:10px 0;border-top:1px solid var(--c-line)">
    <div class="row" style="flex-wrap:nowrap"><strong>${esc(m.home)} – ${esc(m.away)}</strong><strong class="tnum">${esc(m.score)}</strong></div>
    <p class="hint">${esc(m.league)}. Malli ${mark(m.model_correct)} (${pct(m.model[m.outcome], 0)}), markkina ${mark(m.market_correct)} (${pct(m.implied[m.outcome], 0)})</p>
    ${goalStrip(m.goals, m.length)}
    ${m.pick ? pickRow(m.pick) : '<p class="hint">Ei liputettuja kohteita.</p>'}
    ${factorsBlock(m)}
  </div>`;
}

function roundBlock(round) {
  const s = round.summary;
  const open = state.openRound === round.date;
  const d = new Date(`${round.date}T12:00:00`);
  const label = d.toLocaleDateString('fi-FI', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' });
  const picks = s.picks
    ? `Ehdotuksia ${s.picks}, osui ${s.picks_won}. Panostettu ${s.staked.toFixed(2)} €, tulos <b class="${s.profit >= 0 ? 'pos' : 'neg'}">${s.profit >= 0 ? '+' : ''}${s.profit.toFixed(2)} €</b>`
    : 'Ei panosehdotuksia.';
  return `<div class="card">
    <button class="round-toggle" aria-expanded="${open}" onclick="window.BTRV.toggleRound('${esc(round.date)}')">
      <strong>${esc(label)}</strong><span class="hint">${s.matches} ${s.matches === 1 ? 'ottelu' : 'ottelua'}</span></button>
    <p class="tnum">Malli ${s.model_correct}/${s.matches}, markkina ${s.market_correct}/${s.matches}</p>
    <p class="hint tnum">${picks}${s.never_leading ? ` ${s.never_leading} ehdotusta ei ollut voitolla minuuttiakaan.` : ''}</p>
    ${open ? `<div style="margin-top:8px">${round.matches.map(matchBlock).join('')}</div>` : ''}
  </div>`;
}

/** Koko historian yhteenveto — yksikään luku ei esiinny ilman vertailukohtaa */
function totals(rounds) {
  const sum = (f) => rounds.reduce((n, r) => n + f(r.summary), 0);
  const t = {
    matches: sum((s) => s.matches), model: sum((s) => s.model_correct), market: sum((s) => s.market_correct),
    picks: sum((s) => s.picks), won: sum((s) => s.picks_won), staked: sum((s) => s.staked), profit: sum((s) => s.profit), never: sum((s) => s.never_leading),
  };
  const roi = t.staked > 0 ? t.profit / t.staked : null;
  const line = (label, value, cls = '') => `<div class="row"><span>${label}</span><b class="tnum ${cls}">${value}</b></div>`;
  return `<div class="card"><h3>Menneet kierrokset</h3>
    ${switcher()}
    <p class="hint">${rounds.length} pelipäivää, ${t.matches} ottelua</p>
    ${t.matches < 20 ? `<p style="margin-top:6px"><b>Otos on liian pieni.</b> ${t.matches} ottelua, luotettavaan arvioon tarvitaan 20.</p>` : ''}
    <div style="display:grid;gap:4px;margin-top:10px">
      ${line('Malli osui', `${pct(t.model / t.matches, 1)}`)}
      ${line('Markkina osui', `${pct(t.market / t.matches, 1)}`)}
      ${t.picks ? line('Panosehdotukset', `${t.won}/${t.picks}`) + line('Panostettu yhteensä', `${t.staked.toFixed(2)} €`) + line('Tulos paperilla', `${t.profit >= 0 ? '+' : ''}${t.profit.toFixed(2)} € (${roi >= 0 ? '+' : ''}${(roi * 100).toFixed(1)} %)`, t.profit >= 0 ? 'pos' : 'neg') : ''}
      ${t.never ? line('Ei kertaakaan voitolla', t.never) : ''}
    </div>
    <p class="hint" style="margin-top:10px">Tulos kertoo, mitä olisi käynyt, jos jokaisen ottelun suurin ehdotus olisi lyöty ehdotetulla panoksella. Ei oikeaa rahaa. "Ei kertaakaan voitolla" erottaa arviointivirheen huonosta tuurista.</p>
  </div>`;
}

function switcher() {
  const keys = visibleSports();
  if (keys.length < 2) return '';
  return `<div class="seg" role="group" aria-label="Laji" style="max-width:340px;margin:8px 0">${keys
    .map((k) => `<button class="btn${k === currentSport() ? ' btn-primary' : ''}" aria-pressed="${k === currentSport()}" onclick="window.BTRV.choose('${k}')">${SOURCES[k].label}</button>`)
    .join('')}</div>`;
}

export function render(containerId = 'rounds-content') {
  const el = document.getElementById(containerId);
  if (!el) return;
  const rounds = state.files[currentSport()]?.rounds ?? [];
  if (rounds.length) {
    el.innerHTML = `${totals(rounds)}<div class="cols">${rounds.slice(0, state.shown).map(roundBlock).join('')}</div>${
      rounds.length > state.shown ? `<button class="btn btn-block" onclick="window.BTRV.more()">Näytä vanhempia (${rounds.length - state.shown})</button>` : ''
    }`;
    return;
  }
  const why = state.loading
    ? 'Ladataan kierroksia…'
    : state.error
      ? `Kierrosarvioita ei saatu (${esc(state.error)}).`
      : 'Yhtään kierrosta ei ole vielä ratkennut.';
  el.innerHTML = `<div class="card"><h3>Menneet kierrokset</h3>${switcher()}<p class="hint">${why}</p></div>`;
}

if (typeof window !== 'undefined') {
  window.BTRV = { load, render, toggleRound, choose, more };
}
