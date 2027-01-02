// 1X2-kerroin koskee varsinaista peliaikaa. Liigan lukemassa on mukana
// jatkoajan maali, joten siitä päätelty tulos ratkaisi joka viidennen vedon väärin.

import { describe, it, expect } from 'vitest';
import { liigaToFixtures } from '../publish/fixtures.js';
import { liigaResultsToHistory, matchKey, HistoryIndex } from '../ingest/results-from-espn.js';
import { canonicalNames } from '../ingest/stats-liiga.js';
// @ts-expect-error — selainmoduuli ilman tyyppejä
import { findResult } from '../../public/app/football-settle.js';

const ID = 'icehockey_liiga:2026-12-30:TAP-ILV';
const game = (hg: number, ag: number, finishedType: string) => ({
  id: 1, start: '2026-12-30T16:30:00Z', started: true, ended: true, finishedType,
  homeTeam: { teamName: 'Tappara', goals: hg }, awayTeam: { teamName: 'Ilves', goals: ag },
});
const regular = game(5, 2, 'ENDED_DURING_REGULAR_GAME_TIME');
const overtime = game(3, 2, 'ENDED_DURING_EXTENDED_GAME_TIME');
const range = [new Date('2026-12-01'), new Date('2027-01-10')] as const;

describe('jatkoaika on 1X2-tasapeli', () => {
  it('kalenteri näyttää loppulukeman mutta kertoo vedon tuloksen', () => {
    const [f] = liigaToFixtures([overtime], ...range);
    expect(f).toMatchObject({ home_score: 3, away_score: 2, outcome: 'draw' });
    expect(liigaToFixtures([regular], ...range)[0].outcome).toBe('home');
  });

  it('veto ratkeaa kalenterista tasapelinä, ei kotivoittona', () => {
    const calendar = liigaToFixtures([overtime], ...range).map((f) => ({ ...f, match_id: ID }));
    expect(findResult(ID, { calendar })).toMatchObject({ outcome: 'draw', label: '3–2 (jatkoaika, 1X2: X)' });
  });

  it('pelaamaton ottelu ei saa tulosta', () => {
    expect(liigaToFixtures([{ ...regular, ended: false }], ...range)[0].outcome).toBeUndefined();
  });

  it('tuloksiin kirjataan varsinaisen peliajan lukema ja historian tunniste', () => {
    const index: HistoryIndex = { byKey: new Map([[matchKey('2026-12-30', 'Tappara', 'Ilves'), { id: ID, league: 'Liiga', kickoff: '2026-12-30T16:30:00.000Z', home: 'Tappara', away: 'Ilves' }]]) };
    const [r] = liigaResultsToHistory([overtime], index, 'nyt');
    expect(r).toMatchObject({ match_id: ID, home_score: 2, away_score: 2, outcome: 'draw' });
    expect(liigaResultsToHistory([{ ...overtime, start: '2026-12-29T16:30:00Z' }], index, 'nyt')).toHaveLength(0);
  });
});

describe('joukkueen nimi lähteessä', () => {
  it('REGRESSIO: K-Espoo on Kiekko-Espoo, muuten tilastot eivät löydä ottelua', () => {
    const [g] = canonicalNames([{ ...regular, awayTeam: { teamName: 'K-Espoo', goals: 1 } }]);
    expect(g.awayTeam?.teamName).toBe('Kiekko-Espoo');
    expect(g.homeTeam).toEqual(regular.homeTeam);
  });
});
