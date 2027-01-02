// ESPN lakkasi hyväksymästä päivävälejä syyskuussa 2026, ja tulokset jäivät
// kirjautumatta 3,5 kuukautta ilman että yksikään testi tai ajo kaatui.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { espnMonths, fetchEspnEvents } from '../ingest/results-espn.js';

const d = (s: string) => new Date(`${s}T12:00:00Z`);

afterEach(() => vi.unstubAllGlobals());

describe('espnMonths', () => {
  it('kattaa vuodenvaihteen', () => {
    expect(espnMonths(d('2026-11-20'), d('2027-02-01'))).toEqual(['202611', '202612', '202701', '202702']);
  });
  it('kuun viimeinen päivä ei hyppää kuukauden yli', () => {
    expect(espnMonths(d('2027-01-31'), d('2027-03-01'))).toEqual(['202701', '202702', '202703']);
  });
});

describe('fetchEspnEvents', () => {
  const respond = (byMonth: Record<string, string[]>) =>
    vi.fn(async (url: string) => {
      const month = new URL(url).searchParams.get('dates')!;
      return { ok: month in byMonth, status: 400, statusText: 'Bad Request', json: async () => ({ events: (byMonth[month] ?? []).map((date) => ({ date })) }) };
    });

  it('REGRESSIO: hakee kuukausittain eikä koskaan päivävälillä', async () => {
    const f = respond({ '202612': ['2026-12-30T20:00Z'], '202701': ['2027-01-01T20:00Z'] });
    vi.stubGlobal('fetch', f);
    await fetchEspnEvents('eng.1', d('2026-12-10'), d('2027-01-02'));
    expect(f).toHaveBeenCalledTimes(2);
    for (const [url] of f.mock.calls) expect(new URL(url).searchParams.get('dates')).toMatch(/^\d{6}$/);
  });

  it('rajaa pois kuukauden ottelut jotka ovat aikavälin ulkopuolella', async () => {
    vi.stubGlobal('fetch', respond({ '202612': ['2026-12-01T20:00Z', '2026-12-10T00:30Z', '2026-12-31T20:00Z'] }));
    const out = await fetchEspnEvents('eng.1', d('2026-12-10'), d('2026-12-30'));
    expect(out.map((e) => e.date)).toEqual(['2026-12-10T00:30Z']);
  });

  it('yhden kuukauden puuttuminen kaataa haun — vajaa kausi antaisi väärän Elon', async () => {
    vi.stubGlobal('fetch', respond({ '202612': [] }));
    await expect(fetchEspnEvents('eng.1', d('2026-12-10'), d('2027-01-02'))).rejects.toThrow('400');
  });
});
