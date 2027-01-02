// Tiketti #33: Mittarinäkymä
//
// Kaksi periaatetta ohjaa tätä näkymää:
//
//   1. Yksikään luku ei esiinny ilman vertailukohtaa. "Brier 0.58" on
//      tulkitsematon; "malli 0.58, markkina 0.61, arvaus 0.67" kertoo jotain.
//
//   2. Kun otos on liian pieni, se sanotaan ISOLLA eikä pienellä alaviitteellä.
//      Kolmen ottelun tarkkuusluku näyttää mittarilta muttei ole mittari, ja
//      siihen luottaminen on pahempaa kuin ei mittaria lainkaan.
//
// Simuloidut tulokset esitetään erikseen ja aina merkittynä. Ne eivät koskaan
// summaudu oikeiden tulosten kanssa.

import { esc, pct, num, relativeAge, sportMode } from './snapshot.js';
import { isVisible } from './football-prefs.js';

const SIM_RESULTS_KEY = 'bt_sim_results';

let metrics = null;
let loadError = null;

export async function load(url = 'data/metrics.json') {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      loadError = `Mittaritiedostoa ei löytynyt (HTTP ${res.status}). Aja \`npm run metrics\`.`;
      return null;
    }
    metrics = await res.json();
    loadError = null;
    return metrics;
  } catch (err) {
    loadError = `Mittarien lataus epäonnistui: ${err.message}`;
    return null;
  }
}

/** Lajin valinta: sekoitettu luku ei kertoisi kummastakaan */
let chosen = null;
export function choose(key) {
  chosen = key;
  render();
}
export function get() {
  return metrics;
}

/** Vertailurivi: malli ja markkina rinnakkain, parempi lihavoituna */
function comparisonRow(label, model, market, options = {}) {
  const { lowerIsBetter = false, format = (v) => num(v, 3) } = options;
  const cell = (v, other) => {
    if (v === null) return '<span>—</span>';
    const better = other !== null && (lowerIsBetter ? v < other : v > other);
    return better ? `<b>${format(v)}</b>` : `<span>${format(v)}</span>`;
  };
  return `<span>${esc(label)}</span>${cell(model, market)}${cell(market, model)}`;
}

/**
 * Osumatarkkuuden ero ja sen satunnaisvaihtelu. 54 % vastaan 52 % näyttää
 * voitolta, mutta sadalla ottelulla sama ero syntyy arvalla — se sanotaan ääneen.
 */
function verdict(m) {
  const n = m.sample.matched;
  if (!m.sample.sufficient) {
    return `<p class="neg"><b>Otos on liian pieni: ${n} / ${m.sample.minimum} ottelua.</b></p><p class="hint">Luvut ovat kohinaa. Älä tee päätöksiä niiden perusteella.</p>`;
  }
  const diff = m.accuracy.model.rate - m.accuracy.market.rate;
  // Vain eri mieltä olevat ottelut voivat erottaa kaksi ennustajaa toisistaan
  const d = m.disagreement;
  const noise = d ? (2 * Math.sqrt(d.model_only + d.market_only)) / n : Infinity;
  const text =
    Math.abs(diff) < noise
      ? 'Malli ja markkina ovat käytännössä tasoissa'
      : diff > 0
        ? 'Malli on osunut markkinaa paremmin'
        : 'Markkina on osunut mallia paremmin';
  return `<p><b>${text}.</b></p><p class="hint">${n} ratkennutta ottelua. ${d ? `Vain malli osui ${d.model_only} kertaa ja vain markkina ${d.market_only} kertaa, muissa ne olivat samaa mieltä.` : ''}</p>`;
}

/** Liputetut kohteet edgen mukaan: lupaus, markkinan arvio ja toteuma rinnakkain */
function edgeSection(buckets) {
  const label = (b) => (b.to === null ? `yli ${(b.from * 100).toFixed(0)} %` : `${(b.from * 100).toFixed(0)}–${(b.to * 100).toFixed(0)} %`);
  const rows = buckets
    .map((b) => `<tr><td>${label(b)}</td><td>${b.count}</td><td>${pct(b.model, 0)}</td><td>${pct(b.market, 0)}</td><td><b>${pct(b.hit, 0)}</b></td><td class="${b.roi >= 0 ? 'pos' : 'neg'}">${b.roi >= 0 ? '+' : ''}${(b.roi * 100).toFixed(0)} %</td></tr>`)
    .join('');
  const n = buckets.reduce((s, b) => s + b.count, 0);
  return `<div class="scroll-x" tabindex="0" role="region" aria-label="Liputetut kohteet edgen mukaan"><table class="data plain"><thead><tr><th>Edge</th><th>Kohteita</th><th>Malli lupasi</th><th>Markkina arvioi</th><th>Osui</th><th>ROI</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint" style="margin-top:8px">Jos osumat ovat lähempänä mallin lupausta kuin markkinan arviota, malli on löytänyt jotain. ${n < 300 ? `${n} kohdetta on vielä vähän: muutama osuma siirtää lukuja paljon.` : ''}</p>`;
}

function clvSection(clv) {
  if (!clv.summary.count) {
    return `<div style="font-size:var(--t-sm);color:var(--c-text-muted);padding:7px;background:var(--c-sunken);border-radius:6px;line-height:1.55">
      CLV:tä ei ole vielä laskettavissa. Se vaatii että sama ottelu on havaittu vähintään
      kahdesti (avaus- ja sulkeutumislinja) <b>ja</b> että malli oli liputtanut siitä kohteen.
      Tällä hetkellä value-lippuja ei ole syntynyt — markkina on ollut tiukka.
      <br><br>
      <b>Tämä on tärkein yksittäinen mittari, kun se alkaa täyttyä.</b> CLV vertaa saatua hintaa
      markkinan lopulliseen reiluun hintaan, eikä se tarvitse ottelutuloksia lainkaan: kymmenen
      ottelun tulokset ovat kohinaa, mutta kymmenen ottelun CLV kertoo jo osuuko malli
      hinnoitteluvirheisiin. Systemaattisesti positiivinen CLV → tuotto seuraa perässä.
      Negatiivinen → voitollinen jakso oli tuuria.
    </div>`;
  }

  const avg = clv.summary.average;
  const color = avg > 0 ? 'var(--c-success)' : 'var(--c-danger)';

  return `<div style="padding:7px;background:var(--c-sunken);border-radius:6px">
    <div class="row" style="font-size:var(--t-sm)">
      <span>Keskimääräinen CLV</span>
      <b style="color:${color}">${avg >= 0 ? '+' : ''}${(avg * 100).toFixed(2)} %</b>
    </div>
    <div class="row" style="font-size:var(--t-sm);color:var(--c-text-muted);margin-top:2px">
      <span>Voitti sulkeutumislinjan</span><span>${pct(clv.summary.beatRate, 0)} (${clv.summary.count} valintaa)</span>
    </div>
    <div style="font-size:var(--t-xs);color:var(--c-text-muted);margin-top:5px;line-height:1.55">
      CLV vertaa saatua hintaa markkinan lopulliseen reiluun hintaan. <b>Tämä on tärkein
      yksittäinen mittari</b>, koska se ei tarvitse ottelutuloksia: kymmenen ottelun tulokset
      ovat kohinaa, mutta kymmenen ottelun CLV kertoo jo osuuko malli hinnoitteluvirheisiin.
      Systemaattisesti positiivinen CLV → tuotto seuraa perässä. Negatiivinen → voitollinen
      jakso oli tuuria.
    </div>
  </div>`;
}

function calibrationSection(buckets) {
  const withData = buckets.filter((b) => b.count > 0);
  if (!withData.length) {
    return `<div style="font-size:var(--t-sm);color:var(--c-text-muted)">Ei vielä havaintoja.</div>`;
  }

  return `<div>
    <div style="font-size:var(--t-xs);color:var(--c-text-muted);margin-bottom:4px">
      Kun malli sanoo 70 %, tapahtuuko se oikeasti 70 % ajasta?
    </div>
    ${withData
      .map((b) => {
        const gap = b.observed - b.predicted;
        const width = Math.round(b.predicted * 100);
        const obsWidth = Math.round(b.observed * 100);
        return `<div style="margin:4px 0">
          <div class="row" style="font-size:var(--t-xs);color:var(--c-text-muted)">
            <span>${(b.from * 100).toFixed(0)}–${(b.to * 100).toFixed(0)} %</span>
            <span>ennustettu ${pct(b.predicted, 0)} · toteutui ${pct(b.observed, 0)} <span style="color:${Math.abs(gap) < 0.1 ? 'var(--c-success)' : 'var(--c-warning)'}">${gap >= 0 ? '+' : ''}${(gap * 100).toFixed(0)} pp</span> · n=${b.count}</span>
          </div>
          <div style="display:flex;gap:2px;height:5px;margin-top:2px">
            <div style="width:${width}%;background:var(--c-accent);border-radius:2px" title="ennustettu"></div>
          </div>
          <div style="display:flex;gap:2px;height:5px;margin-top:1px">
            <div style="width:${obsWidth}%;background:var(--c-success);border-radius:2px" title="toteutui"></div>
          </div>
        </div>`;
      })
      .join('')}
  </div>`;
}

function blendSection(cal, current) {
  if (!cal.best) {
    return `<div style="font-size:var(--t-sm);color:var(--c-text-muted)">
      Blend-painon kalibrointi vaatii ratkenneita otteluita. Käytössä oleva paino: <b>${current}</b>.
    </div>`;
  }

  const differs = Math.abs(cal.best.weight - current) > 0.05;

  return `<div>
    <div class="row" style="font-size:var(--t-sm)">
      <span>Käytössä</span><b>${current}</b>
    </div>
    <div class="row" style="font-size:var(--t-sm)">
      <span>Data ehdottaa</span><b style="color:${differs ? 'var(--c-warning)' : 'var(--c-success)'}">${cal.best.weight}</b>
    </div>
    <div class="row" style="font-size:var(--t-sm);color:var(--c-text-muted)">
      <span>Brier ehdotetulla</span><span>${num(cal.best.brier, 3)}</span>
    </div>
    ${
      cal.sufficientSample
        ? differs
          ? `<div style="font-size:var(--t-sm);color:var(--c-warning);margin-top:4px">Ero on merkittävä. Painon voi säätää ympäristömuuttujalla <code>MODEL_BLEND_WEIGHT</code>.</div>`
          : `<div style="font-size:var(--t-sm);color:var(--c-success);margin-top:4px">Käytössä oleva paino on lähellä optimia.</div>`
        : `<div style="font-size:var(--t-sm);color:var(--c-danger);margin-top:4px">
            <b>Älä muuta painoa tämän perusteella.</b> Otos on liian pieni, ja pienellä otoksella
            viritetty paino on ylisovitettu — se selittää menneen eikä ennusta tulevaa.
          </div>`
    }
    <div style="font-size:var(--t-xs);color:var(--c-text-muted);margin-top:5px">
      Paino kertoo kuinka paljon oma maalimalli painaa markkinaa vasten. 0 = seuraa markkinaa,
      1 = luota pelkkään omaan malliin.
    </div>
  </div>`;
}

/** Simuloidut tulokset — omana osionaan, aina merkittynä */
function simulatedSection() {
  const sims = JSON.parse(localStorage.getItem(SIM_RESULTS_KEY) || '[]');
  const bets = JSON.parse(localStorage.getItem('bt_history') || '[]').filter((b) => b.simulated);

  if (!sims.length && !bets.length) {
    return `<div style="font-size:var(--t-sm);color:var(--c-text-muted)">
      Et ole vielä ajanut simulaatiota. Käynnistä se yllä olevalla napilla.
    </div>`;
  }

  const hits = sims.filter((s) => s.outcome === s.predicted).length;
  const staked = bets.reduce((s, b) => s + b.stake, 0);
  const returned = bets.reduce((s, b) => s + (b.won ? b.stake * b.odds : 0), 0);
  const roi = staked > 0 ? (returned - staked) / staked : 0;

  return `<div>
    <div class="row" style="font-size:var(--t-sm)"><span>Simuloituja otteluita</span><b>${sims.length}</b></div>
    ${sims.length ? `<div class="row" style="font-size:var(--t-sm)"><span>Malli osui</span><b>${hits} / ${sims.length} (${pct(hits / sims.length, 0)})</b></div>` : ''}
    ${
      bets.length
        ? `<div class="row" style="font-size:var(--t-sm)"><span>Simuloituja vetoja</span><b>${bets.length}</b></div>
           <div class="row" style="font-size:var(--t-sm)"><span>Simuloitu ROI</span><b style="color:${roi >= 0 ? 'var(--c-success)' : 'var(--c-danger)'}">${roi >= 0 ? '+' : ''}${(roi * 100).toFixed(1)} %</b></div>`
        : ''
    }
    <div style="margin-top:6px;padding:6px;border-radius:6px;background:color-mix(in srgb,var(--c-warning) 14%,transparent);font-size:var(--t-sm);line-height:1.5">
      <b>Nämä luvut eivät kerro mallin laadusta mitään.</b> Simulaatio arpoo tulokset mallin
      omista todennäköisyyksistä, joten se on määritelmällisesti "oikeassa" mallin kanssa.
      Vain oikeat lopputulokset yllä mittaavat mallia.
    </div>
  </div>`;
}

function section(title, body) {
  return `<div class="card"><h3>${title}</h3>${body}</div>`;
}

export function render(containerId = 'metrics-content') {
  const el = document.getElementById(containerId);
  if (!el) return;

  if (loadError || !metrics) {
    el.innerHTML = `${section(
      'Mallin tarkkuus',
      `<div style="font-size:var(--t-sm);color:var(--c-text-muted)">${esc(loadError ?? 'Mittareita ei ole vielä laskettu.')}</div>
       <div style="font-size:var(--t-sm);color:var(--c-text-muted);margin-top:6px">
         Mittarit lasketaan komennolla <code style="color:var(--c-accent)">npm run metrics</code>,
         ja cron päivittää ne kahdesti vuorokaudessa.
       </div>`
    )}${section('Simuloitu (ei mittaa mallia)', simulatedSection())}`;
    return;
  }

  const mode = sportMode();
  const keys = metrics.by_sport ? (mode === 'both' ? ['hockey', 'football'] : [mode]) : ['all'];
  const key = keys.includes(chosen) ? chosen : keys[0];
  const m = key === 'all' ? metrics : metrics.by_sport[key];
  const nav =
    keys.length > 1
      ? `<div class="seg" role="group" aria-label="Laji" style="max-width:340px;margin-bottom:12px">${[['hockey', 'Liiga'], ['football', 'Jalkapallo']]
          .map(([k, label]) => `<button class="btn${k === key ? ' btn-primary' : ''}" aria-pressed="${k === key}" onclick="window.BTM.choose('${k}')">${label}</button>`)
          .join('')}</div>`
      : '';

  const line = (label, value, cls = '') => `<div class="row"><span>${label}</span><b class="tnum ${cls}">${value}</b></div>`;
  const signed = (v, d = 1) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(d)} %`;

  el.innerHTML =
    section(
      'Mallin tarkkuus oikeissa otteluissa',
      `${nav}${verdict(m)}
       <div class="cmp" style="margin-top:12px"><span>Mittari</span><span>Malli</span><span>Markkina</span>
         ${comparisonRow('Osumatarkkuus', m.accuracy.model.rate || null, m.accuracy.market.rate || null, { format: (v) => pct(v, 1) })}
         ${comparisonRow('Brier (pienempi parempi)', m.brier.model, m.brier.market, { lowerIsBetter: true })}
         ${comparisonRow('Log loss (pienempi parempi)', m.logLoss.model, m.logLoss.market, { lowerIsBetter: true })}
       </div>
       <p class="hint" style="margin-top:10px">Laskettu ${relativeAge(metrics.generated_at)}, ${m.sample.predictions} ottelua seurannassa. Ennuste luetaan ensimmäisestä havainnosta, ei sulkeutumislinjasta: muuten malli hyötyisi tiedosta, joka syntyi vasta ennusteen jälkeen.</p>`
    ) +
    `<div class="cols">${
      (m.edgeBuckets?.length ? section('Osuvatko liputetut kohteet', edgeSection(m.edgeBuckets)) : '') +
      section('Kalibrointi', calibrationSection(m.calibration)) +
      section('CLV: voitettiinko sulkeutumislinja', clvSection(m.clv)) +
      section(
        'Paperitulos liputetuista kohteista',
        m.paperRoi.bets
          ? `${line('Vetoja', m.paperRoi.bets)}${line('Osumia', `${m.paperRoi.wins} (${pct(m.paperRoi.hitRate, 0)})`)}${line('ROI', signed(m.paperRoi.roi), m.paperRoi.roi >= 0 ? 'pos' : 'neg')}
             <p class="hint" style="margin-top:6px">Yksi yksikkö jokaiseen liputettuun kohteeseen avaushinnalla. Ei oikeaa rahaa.</p>`
          : '<p class="hint">Liputettuja kohteita ei ole vielä ratkennut.</p>'
      ) +
      section('Mallin paino markkinaa vasten', blendSection(m.blendCalibration, m.currentBlendWeight)) +
      (isVisible('sim') ? section('Simuloitu (ei mittaa mallia)', simulatedSection()) : '')
    }</div>`;
}

window.BTM = { load, render, choose, get };
