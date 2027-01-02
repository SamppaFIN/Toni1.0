// Tiketti #45: Valioliigan joukkue- ja voimataulukko
//
// Jääkiekkopuolella on "Joukkueet"-välilehti joka listaa kaikki joukkueet Elon
// mukaan järjestettynä (ks. demo.html renderTeams()). Jalkapallopuolella ei ole
// vastaavaa — tämä tiedosto julkaisee sen datan.
//
// Ei uutta Elo-järjestelmää: jalkapallon live-putki laskee jo hyökkäys-/
// puolustusvoimat oikeasta datasta (strength.ts, Poisson-malliin). Tässä sama
// voima näytetään KOKO sarjalle taulukkona, ei vain päivän otteluiden joukkueille.
//
// Julkaistavat sarjat: Liiga (Liiga.fi) ja Valioliiga, ks. TEAM_TABLES.

import { pathToFileURL, fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { TeamRef } from '../types-football.js';
import { fetchStatsFor, LeagueStatsPair } from '../ingest/stats.js';
import { strengthForTeam, StrengthResult } from '../analyze/strength.js';
import { teamRef } from '../ingest/odds-football.js';
import { EloLookup, fetchEloMapFor, eloKeyFor, normalizeClubName } from './live-snapshot.js';
import { STARTING_ELO } from '../analyze/season-elo.js';

export const TEAMS_SCHEMA_VERSION = 1;

export interface FootballTeamRow {
  rank: number | null;
  team: TeamRef;
  played: number;
  won: number;
  draw: number;
  lost: number;
  gf: number;
  ga: number;
  points: number;
  form: string | null;
  /** 1.0 = sarjan keskitaso. Yli 1 = keskimääräistä parempi hyökkäys/puolustus. */
  attack: number;
  defense: number;
  basis: StrengthResult['basis'];
  /**
   * Kauden Elo (tiketti #58). null jos joukkue ei ole viela pelannut --
   * lahtotasoa 1500 EI naytata pelaamattomalle, koska se vaittaisi mitattua
   * tietoa siella missa sita ei ole.
   */
  elo: number | null;
  elo_change: number | null;
  elo_rank: number | null;
  /**
   * true kun luku on kauden LAHTOTASO eika mitattu (joukkue ei ole viela
   * pelannut). Sama lippu kuin TeamStats:ssa, jotta kortti ja taulukko
   * kertovat saman -- eri esitystapa samalle luvulle nayttaisi kahdelta
   * eri luvulta.
   */
  elo_provisional?: boolean;
}

export interface FootballTeamsFile {
  schema_version: number;
  generated_at: string;
  league: string;
  season: string;
  source: string;
  teams: FootballTeamRow[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Elo joukkueelle. Kokeillaan Veikkausliigan kasin yllapidettya karttaa ensin,
 * sitten yleista normalisointia -- sama kaksivaiheinen haku kuin
 * live-snapshot.ts:n toTeamStats():ssa, jotta kortti ja taulukko nayttavat
 * SAMAN luvun. Eri hakulogiikka tuottaisi eri Elon samalle joukkueelle.
 */
function eloFor(
  elo: EloLookup | null,
  name: string
): { elo: number | null; elo_change: number | null; elo_rank: number | null; elo_provisional?: boolean } {
  const hit = elo?.get(eloKeyFor(name)) ?? elo?.get(normalizeClubName(name)) ?? null;
  if (hit) return { elo: hit.elo, elo_change: hit.change, elo_rank: hit.rank };

  // Sarjalla on Elo mutta joukkue ei ole viela pelannut -> lahtotaso merkittyna.
  // Sama paatos kuin live-snapshot.ts:ssa, jotta kortti ja taulukko kertovat saman.
  if (elo?.size) return { elo: STARTING_ELO, elo_change: 0, elo_rank: null, elo_provisional: true };
  return { elo: null, elo_change: null, elo_rank: null };
}

/** Puhdas funktio — testattavissa ilman verkkoa */
export function buildTeamsFile(pair: LeagueStatsPair, elo: EloLookup | null = null, now = new Date()): FootballTeamsFile {
  const { current, previous } = pair;

  const teams: FootballTeamRow[] = current.teams
    .map((t): FootballTeamRow => {
      const result = strengthForTeam(t.name, current, previous);
      const strength = result?.strength ?? { attack: 1, defense: 1 };
      return {
        rank: t.rank,
        team: teamRef(t.name),
        played: t.played,
        won: t.won,
        draw: t.draw,
        lost: t.lost,
        gf: t.gf,
        ga: t.ga,
        points: t.points,
        form: t.form,
        attack: round2(strength.attack),
        defense: round2(strength.defense),
        basis: result?.basis ?? 'league-average',
        ...eloFor(elo, t.name),
      };
    })
    .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));

  if (!teams.length) throw new Error('Sarjataulukko on tyhjä — ei mitään julkaistavaa');

  return {
    schema_version: TEAMS_SCHEMA_VERSION,
    generated_at: now.toISOString(),
    league: current.league,
    season: current.season,
    source: current.source,
    teams,
  };
}

/** Sarjat joista taulukko julkaistaan, ja tiedosto johon se kirjoitetaan */
export const TEAM_TABLES = [
  { sportKey: 'icehockey_liiga', file: 'liiga-teams.json' },
  { sportKey: 'soccer_epl', file: 'football-teams.json' },
];

export function writeTeamsFile(publicDir: string, file: FootballTeamsFile, name = 'football-teams.json'): string {
  const dest = path.join(publicDir, 'data', name);
  writeFileSync(dest, JSON.stringify(file, null, 2), 'utf8');
  return dest;
}

/** Yksi sarja. Palauttaa false jos lähdettä ei saatu — toinen sarja haetaan silti. */
async function publishTable(publicDir: string, sportKey: string, name: string): Promise<boolean> {
  try {
    const pair = await fetchStatsFor(sportKey);
    if (!pair) {
      console.error(`[Joukkuetaulukko] ${sportKey}: tilastolähdettä ei saatu (FOOTBALL_DATA_TOKEN puuttuu tai haku epäonnistui) — ei julkaistu`);
      return false;
    }
    // Elo on lisatieto: jos sen lahde pettaa, taulukko julkaistaan ilman sita
    let elo: EloLookup | null = null;
    try {
      elo = await fetchEloMapFor(sportKey);
    } catch (err) {
      console.warn(`::warning::[Joukkuetaulukko] ${sportKey}: Elo-lukuja ei saatu: ${(err as Error).message}`);
    }
    const file = buildTeamsFile(pair, elo);
    const dest = writeTeamsFile(publicDir, file, name);
    console.log(`[Joukkuetaulukko] ${file.league} ${file.season}: ${file.teams.length} joukkuetta → ${dest}`);
    return true;
  } catch (err) {
    console.error(`::warning::[Joukkuetaulukko] ${sportKey}: haku epäonnistui: ${(err as Error).message}`);
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
  let ok = true;
  for (const t of TEAM_TABLES) ok = (await publishTable(publicDir, t.sportKey, t.file)) && ok;
  if (!ok) process.exitCode = 1;
}
