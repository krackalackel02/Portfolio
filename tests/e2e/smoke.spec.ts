import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { VERSION_LABEL_RE } from '../../src/lib/version';

test.describe('home', () => {
  test('returns 200 and renders the main heading and version', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle('Paul Kallarackel — portfolio coming soon');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Paul Kallarackel — portfolio coming soon');
    await expect(page.getByTestId('app-version')).toHaveText(VERSION_LABEL_RE);
  });

  test('has no horizontal overflow', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('has no serious or critical axe violations', async ({ page }) => {
    await page.goto('/');
    const { violations } = await new AxeBuilder({ page }).analyze();
    const blocking = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(blocking.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
