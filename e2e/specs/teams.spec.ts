// E2E: Joukkueet-näkymä jääkiekkotilassa. Aiemmin se luki viime kauden demoa.
import { test, expect } from '@playwright/test';
import { useHockey, resetState } from '../helpers.js';

test.describe('Joukkueet: Liiga', () => {
  test.beforeEach(async ({ page }) => {
    await useHockey(page);
    await resetState(page);
    await page.goto('/demo.html');
    await page.click('.tab[data-tab="teams"]');
    await expect(page.locator('#teams-list tbody tr').first()).toBeVisible({ timeout: 10000 });
  });

  test('koko sarja on taulukossa sijoitusjärjestyksessä', async ({ page }) => {
    const ranks = await page.locator('#teams-list tbody td:first-child').allTextContents();
    expect(ranks.length).toBeGreaterThanOrEqual(15);
    expect(ranks.map(Number)).toEqual(ranks.map((_, i) => i + 1));
  });

  test('Elo on mitattu luku jokaisella pelanneella joukkueella', async ({ page }) => {
    // REGRESSIO: "K-Espoo" ei täsmännyt tuloksiin ja jäi lähtötasolle 38 ottelun jälkeen
    await expect(page.locator('#teams-list th:has-text("Elo")')).toBeVisible();
    await expect(page.locator('#teams-list tbody [title*="lähtötaso"]')).toHaveCount(0);
  });

  test('kapealla ruudulla sivu ei veny', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
});
