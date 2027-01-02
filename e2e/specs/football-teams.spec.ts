// E2E: Valioliigan joukkuetaulukko (tiketti #45)
//
// public/data/football-teams.json ei ole committoitu (vaatii FOOTBALL_DATA_TOKENin
// oikeaan hakuun, ks. src/publish/football-teams.ts) — testi varmistaa siis
// välilehden näkyvyyden lajin mukaan ja hallitun virhetilan puuttuvalle datalle.
// Cron tuottaa oikean tiedoston tuotannossa.

import { test, expect } from '@playwright/test';
import { useFootball, useHockey, resetState } from '../helpers.js';

test.describe('Joukkuetaulukko (jalkapallo)', () => {
  test('välilehti näkyy jalkapallotilassa', async ({ page }) => {
    await useFootball(page);
    await resetState(page);
    await page.goto('/demo.html');
    await expect(page.locator('#round-games .card').first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.tab[data-tab="teams"]')).toBeVisible();
  });

  test('yksi välilehti, sarja valitaan näkymässä', async ({ page }) => {
    await resetState(page);
    await page.goto('/demo.html');
    await expect(page.locator('.tab[data-tab="teams"]')).toHaveCount(1);
    await page.click('.tab[data-tab="teams"]');
    await expect(page.locator('#teams-list h3')).toContainText('Liiga');
    await page.click('#teams-list button:has-text("Valioliiga")');
    await expect(page.locator('#teams-list h3')).toContainText('Valioliiga');
  });

  test('näyttää joukkuetaulukon tai kertoo hallitusti miksi ei', async ({ page }) => {
    await useFootball(page);
    await resetState(page);
    await page.goto('/demo.html');
    await expect(page.locator('#round-games .card').first()).toBeVisible({ timeout: 10000 });
    await page.click('.tab[data-tab="teams"]');

    // Tiedosto on cronin tuottama eikä committoitu (ks. src/publish/football-teams.ts),
    // joten molemmat tilat ovat kelvollisia — testi ei saa riippua siitä kumpi sattuu olemaan.
    const list = page.locator('#teams-list');
    await expect(list).not.toBeEmpty();
    const text = (await list.textContent()) ?? '';
    expect(
      /voimaluku|Valioliiga/.test(text) || text.includes('teams:football'),
      `odotettiin joukkuetaulukkoa tai ohjetta, saatiin: ${text.slice(0, 120)}`
    ).toBe(true);
  });

  test('kun taulukko on ladattu, se näyttää voimaluvut', async ({ page }) => {
    await useFootball(page);
    await resetState(page);
    await page.goto('/demo.html');
    await expect(page.locator('#round-games .card').first()).toBeVisible({ timeout: 10000 });
    await page.click('.tab[data-tab="teams"]');

    const list = page.locator('#teams-list');
    const text = (await list.textContent()) ?? '';
    test.skip(text.includes('teams:football'), 'football-teams.json puuttuu — cron ei ole vielä ajanut');

    await expect(list).toContainText('sarjan keskitaso');
    await expect(list).toContainText('Hyökk.');
    await expect(list.locator('.card').first()).toBeVisible();
  });
});
