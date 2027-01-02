// Joukkuetaulukko (tiketti #45): Liiga ja Valioliiga samassa näkymässä.
//
// Aiemmin lajeilla oli kaksi samannimistä välilehteä, ja jääkiekon puoli luki
// viime kauden demoa. Nyt molemmat ovat oikeaa dataa samassa muodossa
// (src/publish/football-teams.ts) ja liiga valitaan näkymän sisältä.

import { esc, sportMode } from './snapshot.js';

const LEAGUES = {
  hockey: { label: 'Liiga', url: 'data/liiga-teams.json' },
  football: { label: 'Valioliiga', url: 'data/football-teams.json' },
};

const files = {};
const errors = {};
let chosen = null;

export async function load() {
  await Promise.all(
    Object.entries(LEAGUES).map(async ([key, { url }]) => {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        files[key] = await res.json();
        delete errors[key];
      } catch (err) {
        errors[key] = err.message;
      }
    })
  );
  return files;
}

function form(value) {
  if (!value) return '—';
  const label = { W: 'V', D: 'T', L: 'H' };
  const name = { W: 'voitto', D: 'tasapeli', L: 'häviö' };
  return `<span class="form">${value.split('').map((r) => `<i class="${r}" title="${name[r] ?? ''}">${label[r] ?? esc(r)}</i>`).join('')}</span>`;
}

/** Elo. Lähtötaso himmeänä: se ei ole mitattu luku vaan pelkkä oletus. */
function elo(t) {
  if (t.elo == null) return '—';
  if (t.elo_provisional) return `<span class="hint" title="Kauden lähtötaso, ei vielä pelattuja otteluita">${t.elo}</span>`;
  const ch = t.elo_change ?? 0;
  return `<b>${t.elo}</b> <span class="${ch > 0 ? 'pos' : ch < 0 ? 'neg' : 'hint'}" title="Muutos kauden alusta">${ch > 0 ? '+' : ch < 0 ? '−' : ''}${Math.abs(ch)}</span>`;
}

function season(file) {
  const y = Number(file.season);
  if (!y) return esc(file.season);
  // Liiga nimeää kauden päättymisvuodella, jalkapallo alkamisvuodella
  return file.league === 'Liiga' ? `${y - 1}–${String(y).slice(2)}` : `${y}–${String(y + 1).slice(2)}`;
}

export function render(containerId = 'teams-list') {
  const el = document.getElementById(containerId);
  if (!el) return;
  const mode = sportMode();
  const keys = mode === 'both' ? ['hockey', 'football'] : [mode];
  const key = keys.includes(chosen) ? chosen : keys[0];
  const file = files[key];
  const nav =
    keys.length > 1
      ? `<div class="seg" role="group" aria-label="Sarja" style="max-width:340px;margin:0 4px 12px">${keys
          .map((k) => `<button class="btn${k === key ? ' btn-primary' : ''}" aria-pressed="${k === key}" onclick="window.BTS.choose('${k}')">${LEAGUES[k].label}</button>`)
          .join('')}</div>`
      : '';

  if (!file) {
    const why = errors[key] ? `Taulukkoa ei saatu (${esc(errors[key])}). Se päivittyy seuraavassa ajastetussa haussa.` : 'Ladataan taulukkoa…';
    el.innerHTML = `${nav}<div class="empty">${why}</div>`;
    return;
  }

  const rows = file.teams
    .map(
      (t) => `<tr><td>${t.rank ?? '—'}</td><td>${esc(t.team.name)}</td><td>${t.played}</td><td><b>${t.points}</b></td><td>${elo(t)}</td><td>${form(t.form)}</td>
        <td>${t.won}–${t.draw}–${t.lost}</td><td>${t.gf}–${t.ga}</td><td>${t.attack.toFixed(2)}</td><td>${t.defense.toFixed(2)}</td></tr>`
    )
    .join('');
  const draw = key === 'hockey' ? ' Tasapeli tarkoittaa jatkoajalle mennyttä ottelua.' : '';
  el.innerHTML = `${nav}<div class="card"><div class="row"><h3>${esc(file.league)} ${season(file)}</h3><span class="hint">${esc(file.source)}</span></div>
    <div class="scroll-x" tabindex="0" role="region" aria-label="Sarjataulukko, vieritä sivusuunnassa"><table class="data">
      <thead><tr><th>#</th><th>Joukkue</th><th>O</th><th>P</th><th>Elo</th><th>Vire</th><th>V–T–H</th><th>Maalit</th><th>Hyökk.</th><th>Puol.</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p class="hint" style="margin-top:10px">Elo alkaa 1500:sta, perässä muutos kauden alusta. Hyökkäys ja puolustus: 1,00 on sarjan keskitaso, puolustuksessa pienempi on parempi.${draw}</p></div>`;
}

export function choose(key) {
  chosen = key;
  render();
}

window.BTS = { load, render, choose };
