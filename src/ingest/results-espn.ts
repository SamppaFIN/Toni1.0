// Tiketti #57: Kauden ottelutulokset ESPN:stä — Elo-laskentaa varten
//
// MIKSI ESPN EIKÄ football-data.org:
// Molemmat antaisivat Valioliigan tulokset, mutta ESPN ei vaadi avainta.
// Se tarkoittaa että tämä on ajettavissa ja testattavissa paikallisesti ilman
// salaisuuksia — ja Elo on juuri se luku jonka pitää olla tarkistettavissa
// käsin. football-data.org jää tunnuslukujen (sarjataulukko) lähteeksi.
//
// Sama SeasonMatch-muoto kuin results-veikkausliiga.ts:llä, jotta
// season-elo.ts saa molemmilta identtisen syötteen eikä tiedä eroa.
//
// REHELLINEN VARAUS: ESPN:n rajapinta on dokumentoimaton (ks. myös
// public/app/football-espn.js). Se voi muuttua ilman varoitusta, joten haku on
// virheenkäsittelyn takana ja Elo jää silloin pois — se on lisätieto, ei ehto
// analyysille.

import { pathToFileURL } from 'node:url';
import { SeasonMatch } from './results-veikkausliiga.js';
import { MarketSide } from '../types-football.js';
import { cached } from './cache.js';
import { LEAGUES } from '../leagues.js';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';

/** The Odds APIn sarjatunniste → ESPN:n sarjakoodi */
/**
 * The Odds APIn sarjatunniste -> ESPN:n sarjakoodi.
 *
 * JOHDETTU sarjarekisterista (src/leagues.ts) eika yllapidetta erikseen:
 * aiemmin sama lista oli kolmessa tiedostossa ja paasi hajaantumaan hiljaa.
 */
export const ESPN_LEAGUE_CODES: Record<string, string> = Object.fromEntries(
  LEAGUES.filter((l) => l.espn).map((l) => [l.sportKey, l.espn as string])
);

export function hasEspnResults(sportKey: string): boolean {
  return sportKey in ESPN_LEAGUE_CODES;
}

interface EspnCompetitor {
  homeAway?: string;
  score?: string | number | null;
  team?: { displayName?: string };
}

interface EspnEvent {
  date?: string;
  status?: { type?: { state?: string } };
  competitions?: Array<{ competitors?: EspnCompetitor[] }>;
}

/** YYYYMMDD ESPN:n dates-parametrille */
function ymd(d: Date): string {
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Kauden alkupäivä. Syksy–kevät-sarjoissa kausi alkaa heinäkuussa, joten
 * heinäkuusta eteenpäin ollaan jo uudessa kaudessa — sama sääntö kuin
 * ingest/stats.ts:n seasonYearAutumnSpring.
 */
export function seasonStart(now: Date): Date {
  const year = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return new Date(Date.UTC(year, 6, 1)); // 1.7.
}

/** Puhdas jäsennys — testattavissa ilman verkkoa */
export function parseEspnResults(events: EspnEvent[]): SeasonMatch[] {
  const out: SeasonMatch[] = [];

  for (const e of events ?? []) {
    // Vain päättyneet: kesken oleva ottelu vääristäisi Elon, ja se korjaantuisi
    // vasta seuraavalla ajolla — hiljainen virhe on pahin laji.
    if (e.status?.type?.state !== 'post') continue;

    const comp = e.competitions?.[0];
    const home = comp?.competitors?.find((c) => c.homeAway === 'home');
    const away = comp?.competitors?.find((c) => c.homeAway === 'away');
    if (!home || !away) continue;

    const homeName = home.team?.displayName;
    const awayName = away.team?.displayName;
    if (!homeName || !awayName) continue;

    const hs = Number(home.score);
    const as = Number(away.score);
    if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;

    const outcome: MarketSide = hs > as ? 'home' : as > hs ? 'away' : 'draw';
    out.push({
      date: (e.date ?? '').slice(0, 10),
      home: homeName,
      away: awayName,
      homeScore: hs,
      awayScore: as,
      outcome,
    });
  }

  // Elo on järjestysherkkä: jokainen ottelu käyttää sitä edeltäviä lukuja
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Kuukaudet jotka aikaväli koskettaa, ESPN:n muodossa YYYYMM */
export function espnMonths(from: Date, to: Date): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  while (d <= to) {
    out.push(ymd(d).slice(0, 6));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

/**
 * Sarjan tapahtumat aikaväliltä, KUUKAUSI KERRALLAAN.
 *
 * ESPN lakkasi hyväksymästä päivävälejä (`dates=20260701-20270101`) syyskuun
 * 2026 puolivälissä: vastaus on 400 Bad Request. Koska vaihe ei saa kaataa
 * ajoa, tulokset, Elo ja kalenteri jäivät hiljaa päivittymättä kolme ja puoli
 * kuukautta. Kuukausi (`dates=202612`) ja yksittäinen päivä toimivat.
 *
 * Yhdenkin kuukauden puuttuminen heittää virheen: vajaa kausi tuottaisi väärän
 * Elon joka näyttäisi oikealta.
 */
export async function fetchEspnEvents<T extends { date?: string }>(leagueCode: string, from: Date, to: Date): Promise<T[]> {
  const pages = await Promise.all(
    espnMonths(from, to).map(async (month) => {
      const res = await fetch(`${BASE}/${leagueCode}/scoreboard?dates=${month}&limit=500`);
      if (!res.ok) throw new Error(`ESPN ${leagueCode} ${month}: ${res.status} ${res.statusText}`);
      return ((await res.json()) as { events?: T[] }).events ?? [];
    })
  );
  const first = ymd(from);
  const last = ymd(to);
  return pages.flat().filter((e) => {
    const day = (e.date ?? '').slice(0, 10).replaceAll('-', '');
    return day >= first && day <= last;
  });
}

/**
 * Kauden kaikki päättyneet ottelut. Välimuisti 1 h: tulokset muuttuvat vain
 * ottelupäivinä, eikä Elo tarvitse minuutin tarkkuutta.
 */
export async function fetchSeasonResultsEspn(sportKey: string, now = new Date()): Promise<SeasonMatch[]> {
  const code = ESPN_LEAGUE_CODES[sportKey];
  if (!code) throw new Error(`Ei ESPN-sarjakoodia: ${sportKey}`);

  const from = seasonStart(now);
  const key = `espn-results-${code}-${ymd(from)}-${ymd(now)}`;
  const events = await cached(key, () => fetchEspnEvents<EspnEvent>(code, from, now), 3600_000);
  return parseEspnResults(events);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sportKey = process.argv[2] || 'soccer_epl';
  fetchSeasonResultsEspn(sportKey)
    .then((matches) => {
      console.log(`${sportKey}: ${matches.length} pelattua ottelua\n`);
      for (const m of matches) {
        console.log(`  ${m.date}  ${m.home} ${m.homeScore}-${m.awayScore} ${m.away}  (${m.outcome})`);
      }
    })
    .catch((err) => {
      console.error('Haku epäonnistui:', err.message);
      process.exit(1);
    });
}

// ─── Keskinäiset kohtaamiset (tiketti #69) ────────────────────────────────
//
// `stats.h2h` on ollut tyhjä taulukko tiketistä #24 asti: sarjataulukko ei
// sisällä ottelukohtaisia tuloksia, eikä niille ollut lähdettä. ESPN antaa
// ne `seasonseries`-kentässä ilmaiseksi.
//
// H2H on tarkoituksella VAIN NÄYTTÖTIETOA eikä syötettä mallille. Kahden
// joukkueen aiemmat kohtaamiset ovat pieni ja vahvasti valikoitunut otos —
// samat seurat, eri kokoonpanot, eri vuodet. Poisson-malli saa voimansa koko
// sarjan datasta, mikä on tilastollisesti paljon vahvempi peruste. Historia
// näytetään koska katsoja haluaa nähdä sen, ei koska se ennustaa.

import { H2HResult } from '../types-football.js';

interface SeriesCompetitor {
  homeAway?: string;
  score?: string | number | null;
  team?: { displayName?: string };
}

interface SeriesEvent {
  date?: string;
  statusType?: { completed?: boolean };
  competitors?: SeriesCompetitor[];
}

/**
 * Poimi keskinäiset kohtaamiset ESPN:n summary-vastauksesta.
 *
 * `perspective` kertoo kumman joukkueen näkökulmasta `venue` merkitään —
 * kortti näyttää historian kotijoukkueen silmin, joten "kotona" tarkoittaa
 * että KYSEINEN joukkue oli kotona, ei että ottelu oli tässä stadionissa.
 */
export function parseH2H(data: unknown, perspective: string, limit = 5): H2HResult[] {
  const series = (data as { seasonseries?: Array<{ events?: SeriesEvent[] }> })?.seasonseries;
  if (!Array.isArray(series)) return [];

  const out: H2HResult[] = [];
  const wanted = normalizeForH2H(perspective);

  for (const block of series) {
    for (const e of block.events ?? []) {
      if (!e.statusType?.completed) continue;

      const home = e.competitors?.find((c) => c.homeAway === 'home');
      const away = e.competitors?.find((c) => c.homeAway === 'away');
      if (!home || !away) continue;

      const hs = Number(home.score);
      const as = Number(away.score);
      if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;

      const homeName = normalizeForH2H(home.team?.displayName ?? '');
      // Jos kumpikaan ei täsmää, näkökulmaa ei voi päätellä — ohitetaan
      // mieluummin kuin merkitään väärin päin.
      const awayName = normalizeForH2H(away.team?.displayName ?? '');
      if (wanted !== homeName && wanted !== awayName) continue;

      out.push({
        date: (e.date ?? '').slice(0, 10),
        score: `${hs}–${as}`,
        venue: wanted === homeName ? 'home' : 'away',
      });
    }
  }

  // Uusin ensin — vanha kohtaaminen kertoo vähemmän kuin tuore
  return out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

/** Kevyt normalisointi H2H-täsmäytykseen; sama periaate kuin normalizeClubName */
function normalizeForH2H(name: string): string {
  return String(name ?? '')
    .toLowerCase()
    .normalize('NFD')
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !['afc', 'fc', 'cf', 'sc', 'ac', 'if', 'ifk', 'club'].includes(t))
    .join('');
}

/** Hae yhden ottelun keskinäiset kohtaamiset. Virhe → tyhjä, ei kaadu. */
export async function fetchH2H(sportKey: string, eventId: string, perspective: string): Promise<H2HResult[]> {
  const code = ESPN_LEAGUE_CODES[sportKey];
  if (!code) return [];
  try {
    const res = await fetch(`${BASE}/${code}/summary?event=${encodeURIComponent(eventId)}`);
    if (!res.ok) return [];
    return parseH2H(await res.json(), perspective);
  } catch {
    return [];
  }
}
