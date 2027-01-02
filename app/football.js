// Tiketti #30: Jalkapallonäkymän liitos demoon
//
// Tämä moduuli ei koske jääkiekkokoodiin. Yhteys kulkee kahden kapean rajapinnan
// kautta, jotka on dokumentoitu demo.html:ssä:
//
//   window.BT  — demon tarjoamat toiminnot (kassa, vetolappu, toast)
//   window.BTF — tämän moduulin tarjoamat toiminnot (renderöinti, vedonasetus)
//
// Näin jääkiekkodemo ja sen 23 E2E-testiä toimivat ennallaan, ja jalkapallopuoli
// on alusta asti moduuleissa eikä kasvata demo.html:ää.

import {
  loadSnapshot,
  esc,
  SIDE_LABELS,
  getDataSource,
  setDataSource,
  getMockRound,
  setMockRound,
  getMockRoundCount,
} from './snapshot.js';
import { initCards, setSnapshot, renderAllCards, renderPlacedBets, toggleSection, rememberBooks, findMatch, matchIndex, getSnapshot, setDayFilter, getDayFilter, addFactorFromForm, removeFactorById, clearFactorsFor, toggleContextFor, enableAllContextFor, fetchDay } from './football-cards.js';
import * as calc from './football-calc.js';
import * as tracker from './football-tracker.js';
import * as metrics from './football-metrics.js';
import { DISPLAY_OPTIONS, getPrefs, togglePref, resetPrefs } from './football-prefs.js';
import * as teamsTable from './football-teams.js';
import * as liveView from './football-live.js';
import './hockey-live.js'; // rekisteroi window.BTHV — jaakiekon live-seuranta (Liiga.fi)
import * as playedToday from './football-results.js';
import './football-review.js'; // rekisteroi window.BTA
import * as timeline from './football-timeline.js'; // rekisteroi window.BTL2
import * as serverArchive from './football-server-archive.js'; // rekisteroi window.BTSA
import { settleFromLiveData } from './football-settle.js'; // rekisteroi window.BTST
import './football-rounds.js'; // rekisteroi window.BTRV
import { archiveSnapshot } from './football-archive.js';
import './football-chase.js'; // rekisteröi window.BTC — ei tarvitse suoraa viittausta täältä
import './football-llm.js'; // rekisteröi window.BTL (tiketti #38)

/** Vedonasetuksen ponnahdus — sama vuo kuin jääkiekkopuolella */
function openBetPopup(matchId, side, odds, bookmaker) {
  const match = findMatch(matchId);
  if (!match) return;

  const index = matchIndex(matchId);
  const el = document.getElementById(`fbetpop-${index}`);
  if (!el) return;

  // Sama kerroin uudelleen klikattuna sulkee
  if (el.style.display === 'block' && el.dataset.side === side && el.dataset.book === bookmaker) {
    el.style.display = 'none';
    return;
  }

  const bankroll = window.BT.getBankroll();
  const sideLabel = side === 'home' ? match.home.name : side === 'away' ? match.away.name : 'Tasapeli';
  const edge = match.analysis.edges.find((e) => e.side === side);

  // Panossuositus esitäytetään vain jos malli oikeasti suosittelee vetoa
  const suggested = edge && edge.stake_suggestion > 0 ? edge.stake_suggestion : 10;
  const edgeNote = edge
    ? edge.stake_suggestion > 0
      ? `<p>Malli ehdottaa panokseksi <b>${edge.stake_suggestion.toFixed(2)} €</b> (neljännes-Kelly, edge ${(edge.edge * 100).toFixed(1)} %).</p>`
      : `<p>Malli ei ehdota panosta tälle kohteelle (edge ${(edge.edge * 100).toFixed(1)} %).</p>`
    : '';

  el.dataset.side = side;
  el.dataset.book = bookmaker;
  el.style.display = 'block';
  const quick = [5, 10, 25].map((v) => [`${v} €`, v]);
  if (edge?.stake_suggestion > 0) quick.push(['Kelly', edge.stake_suggestion]);
  el.innerHTML = `<div class="stake">
    <div class="row"><b>${SIDE_LABELS[side]} ${esc(sideLabel)}</b><span class="tnum">${odds.toFixed(2)}, ${esc(bookmaker)}</span></div>
    ${edgeNote ? `<div class="hint">${edgeNote}</div>` : ''}
    <div class="stake-amounts">${quick.map(([label, v]) => `<button class="btn btn-sm" onclick="event.stopPropagation();window.BTF.setStake(${index},${v})">${label}</button>`).join('')}</div>
    <div class="stake-go">
      <input type="number" inputmode="decimal" id="fstake-${index}" value="${suggested.toFixed(2)}" min="0.01" step="0.01" max="${bankroll.toFixed(2)}" aria-label="Panos euroina">
      <span>€</span>
      <button class="btn btn-success" onclick="event.stopPropagation();window.BTF.confirmBet('${esc(matchId)}','${side}',${odds},'${esc(bookmaker)}')">Lyö veto</button>
    </div>
  </div>`;
}

function setStake(index, amount) {
  const input = document.getElementById(`fstake-${index}`);
  if (input) input.value = Number(amount).toFixed(2);
}

function confirmBet(matchId, side, odds, bookmaker) {
  const match = findMatch(matchId);
  if (!match) return;

  const index = matchIndex(matchId);
  const stake = parseFloat(document.getElementById(`fstake-${index}`)?.value ?? '0');
  if (!stake || stake <= 0 || stake > window.BT.getBankroll()) {
    window.BT.toast('Virheellinen panos');
    return;
  }

  // practice: true → demon vetolappu näyttää manuaaliset ✅/❌-napit ja
  // jääkiekkosimulaatio ei koske näihin vetoihin. football: true erottaa
  // nämä harjoituskohteista, jotta tiketin 32 simulaatio löytää ne.
  window.BT.addBet({
    id: Date.now(),
    game_id: matchId,
    side,
    odds,
    stake,
    bookmaker,
    practice: true,
    football: true,
    home: match.home.name,
    away: match.away.name,
    league: match.league,
    kickoff: match.kickoff,
  });

  const popup = document.getElementById(`fbetpop-${index}`);
  if (popup) popup.style.display = 'none';

  renderPlacedBets();
  window.BT.toast(`Veto lyöty: ${side === 'draw' ? 'tasapeli' : side === 'home' ? match.home.name : match.away.name}, ${stake.toFixed(2)} € @ ${odds.toFixed(2)}`);
}

/** Lataa snapshot ja renderöi. Kutsutaan myös Admin-välilehden päivitysnapista. */
export async function reload() {
  // Tiketti #79: otteluohjelma rinnakkain snapshotin kanssa. Aikajana on
  // lisä eikä ehto — jos kalenteri ei lataudu, kortit renderöityvät kuten
  // ennen ja aikajanan tilalle tulee selitys.
  const [{ snapshot, error }] = await Promise.all([loadSnapshot(), timeline.load(), timeline.loadPreviews(), serverArchive.load()]);
  setSnapshot(snapshot, error);

  // Tiketti #60: talleta kertoimet ja mallin arvio ennen kuin ne katoavat.
  // Cron kirjoittaa today.json:in uusiksi ja pelatut ottelut putoavat siita
  // pois heti kun API lakkaa tarjoamasta niille kertoimia -- ilman arkistoa
  // jalkikateisarviointi olisi mahdotonta.
  if (snapshot) archiveSnapshot(snapshot);

  renderAllCards();
  // LLM-paneelin nappi kertoo otteluiden määrän — se vanhenee jos snapshot vaihtuu
  if (window.BTL) window.BTL.render();

  // Tiketti #91: ratkaise avoimet vedot oikeista tuloksista. Tehdaan VASTA
  // renderoinnin jalkeen, jottei hidas ratkaisu viivyta kortteja -- ja
  // hiljaa, koska tavallisesti ratkaistavaa ei ole. Ratkaisu kerrotaan
  // kayttajalle vain kun rahaa oikeasti liikkui.
  try {
    const { settled } = await settleFromLiveData();
    if (settled.length) {
      const voitot = settled.filter((b) => b.won).length;
      window.BT.toast(`Ratkesi ${settled.length} vetoa, ${voitot} osui`);
      renderPlacedBets();
    }
  } catch (err) {
    // Ratkaisun pettaminen ei saa estaa korttien nakymista
    console.warn('[Settle] vetoja ei voitu ratkaista:', err.message);
  }

  return { snapshot, error };
}

// ─── Harjoituskierrokset (tiketti #37) ───────────────────────────────────

/**
 * Siirry seuraavaan harjoituskierrokseen.
 *
 * Simulaatio nollataan, koska sen tulokset koskivat edellistä kierrosta.
 * Vetoja EI nollata: avoin veto edelliseltä kierrokselta jää vetolappuun,
 * ja tappioketju jatkuu kierroksen yli — se on koko harjoituksen pointti.
 */
async function nextMockRound() {
  const next = getMockRound() + 1;
  if (next >= getMockRoundCount()) return;
  setMockRound(next);
  if (window.BTT) window.BTT.reset();
  await reload();
  tracker.render();
  window.BT.toast(`Kierros ${next + 1} / ${getMockRoundCount()}`);
}

async function restartMockRounds() {
  setMockRound(0);
  if (window.BTT) window.BTT.reset();
  await reload();
  tracker.render();
  window.BT.toast('Harjoituskierrokset alusta');
}

/** Näyttöasetuksen vaihto (tiketti #39) — vaikuttaa vain renderöintiin */
function toggleDisplay(key) {
  togglePref(key);
  renderAllCards();
  if (typeof window.renderAdmin === 'function') window.renderAdmin();
}

function resetDisplay() {
  resetPrefs();
  renderAllCards();
  if (typeof window.renderAdmin === 'function') window.renderAdmin();
  window.BT.toast('Näyttöasetukset palautettu');
}

/** Vaihda datalähde oikean ja harjoitusdatan välillä */
async function switchDataSource(source) {
  setDataSource(source);
  if (window.BTT) window.BTT.reset();
  await reload();
  tracker.render();
  if (window.BTC) window.BTC.render();
  // Admin-paneeli näyttää valitun lähteen ✓-merkillä, joten se pitää
  // renderöidä uudelleen — muuten nappi jää näyttämään vanhaa valintaa
  if (typeof window.renderAdmin === 'function') window.renderAdmin();
  window.BT.toast(source === 'mock' ? 'Harjoituskierrokset käytössä' : 'Oikeat kohteet käytössä');
}

// Julkinen rajapinta demo.html:lle ja onclick-käsittelijöille
window.BTF = {
  reload,
  renderAllCards,
  // Aikajanan valinta pyytaa uudelleenpiirron taman kautta
  renderAll: renderAllCards,
  renderPlacedBets,
  toggleSection,
  rememberBooks,
  setDayFilter,
  getDayFilter,
  fetchDay,
  addFactor: addFactorFromForm,
  removeFactor: removeFactorById,
  clearFactors: clearFactorsFor,
  toggleContext: toggleContextFor,
  enableAllContext: enableAllContextFor,
  setStake,
  confirmBet,
  openBetPopup,
  getSnapshot,
  nextMockRound,
  restartMockRounds,
  switchDataSource,
  getDataSource,
  toggleDisplay,
  resetDisplay,
  getPrefs,
  DISPLAY_OPTIONS,
  // Sama laskentamoduuli jota kortit kayttavat. Viety ulos jotta E2E-testi
  // voi lukea SAMAN luvun jonka kayttaja nakee -- DOM-tekstin jasentaminen
  // mittaisi muotoilua, ei laskentaa.
  calc,
};

// Demo.html kutsuu tätä kun jalkapallonäkymä on aktiivinen
window.BT_FOOTBALL_READY = true;

/** Alustus: liitä kontti ja lataa data */
export async function start(containerId = 'round-games') {
  const el = document.getElementById(containerId);
  if (!el) return;
  initCards(el);
  tracker.init();
  await reload();
  tracker.render();

  // Mittarit ovat oma tiedostonsa ja voivat puuttua (esim. ennen ensimmaista
  // metrics-ajoa) — lataus ei saa estaa muun nakyman toimintaa
  await metrics.load();
  metrics.render();

  // Tiketti #45: joukkuetaulukko on myös oma tiedostonsa, samasta syystä
  await teamsTable.load();
  teamsTable.render();

  // Tiketti #56: live-tilanne. Haku kaynnistyy vasta kun Seuranta-valilehti
  // avataan (switchTab -> BTV.activate) -- ei turhia kutsuja ESPN:aan
  // kayttajalle joka ei katso liveä.
  liveView.render();

  // Tiketti #59: tanaan pelatut. Haku on ESPN:sta eika kuluta kvoottaa.
  await playedToday.load();
  playedToday.render();
}

// Itsekäynnistys. Moduuli latautuu deferoituna eli inline-skriptin jälkeen,
// joten kontti on jo DOM:ssa. Lajilippu luetaan suoraan localStoragesta,
// jolloin moduuli ei riipu inline-skriptin latausjärjestyksestä.
//
// Oletus on 'football' — sama päätös kuin demo.html:n SPORT-lipussa.
// PIDÄ NÄMÄ SYNKASSA: jos demo.html olettaa jalkapalloa mutta tämä jääkiekkoa,
// moduuli ei käynnisty ja kierrosnäkymä jää tyhjäksi ilman virheilmoitusta.
// Admin-välilehden setSport() lataa sivun uudelleen, jolloin ehto arvioidaan
// uudestaan tuoreella bt_sport-arvolla.
// Tiketti #95: `football-*` on nykyaan MODERNI KORTTIPUTKI eika
// jalkapallomoduuli. Se renderoi molemmat lajit samasta snapshotista,
// joten se alustetaan AINA -- myos jaakiekkotilassa. Liiga on nyt
// snapshotissa oikeilla kertoimilla, ja sama kortti antaa jaakiekolle
// kaiken mita jalkapallolla on: toimistolinkit, tunnusluvut, edge,
// Kelly ja arkisto.
//
// Nimi on historiallinen. Uudelleennimeaminen olisi 19 tiedoston
// mekaaninen muutos ilman kayttajalle nakyvaa hyotya, joten se jaa
// omaksi siivouksekseen.
{
  start();
}
