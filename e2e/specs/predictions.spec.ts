// E2E: Veto, simulaatio ja historia jääkiekkotilassa. Sama moottori kuin jalkapallolla.
import { test, expect, Page } from '@playwright/test';
import { useHockey, useLiigaFixture, useSimulation, resetState } from '../helpers.js';

async function placeBet(page: Page) {
  await page.locator('#round-games button.bk-odds').first().click();
  await page.click('button:has-text("Lyö veto")');
  await expect(page.locator('#slip-count')).toHaveText('1');
}

async function simulate(page: Page) {
  await page.click('.tab[data-tab="tracker"]');
  await page.click('#sim-btn');
  await expect(page.locator('#tracker-list')).toContainText('Kierrosraportti', { timeout: 30000 });
}

test.describe('Ennusteet ja simulaatio jääkiekkotilassa', () => {
  test.beforeEach(async ({ page }) => {
    await useLiigaFixture(page);
    await useHockey(page);
    await useSimulation(page);
    await resetState(page);
    await page.goto('/demo.html');
    await expect(page.locator('#round-games .match').first()).toBeVisible({ timeout: 10000 });
  });

  test('mallin ja markkinan ero piirtyy kentälle', async ({ page }) => {
    const rinks = page.locator('#round-games .match').first().locator('.rink.hockey');
    await expect(rinks).toHaveCount(3);
    for (const x of await rinks.evaluateAll((els) => els.map((e) => parseFloat((e as HTMLElement).style.getPropertyValue('--x'))))) {
      expect(x).toBeGreaterThanOrEqual(7);
      expect(x).toBeLessThanOrEqual(93);
    }
  });

  test('veto ratkeaa simulaatiossa ja siirtyy historiaan', async ({ page }) => {
    await placeBet(page);
    await simulate(page);
    await expect(page.locator('#slip-count')).toHaveText('');
    await page.click('.tab[data-tab="history"]');
    await expect(page.locator('#history-list .card')).toHaveCount(1);
  });

  test('Jahti tarjoaa tämän kierroksen otteluita, ei viime kauden', async ({ page }) => {
    await page.click('.tab[data-tab="chase"]');
    const options = await page.locator('#chase-content select option').allTextContents();
    const teams = await page.locator('#round-games .matchup strong > span:first-child').allTextContents();
    expect(options.length).toBeGreaterThan(0);
    for (const o of options) expect(teams.some((t) => o.includes(t)), o).toBe(true);
  });
});
