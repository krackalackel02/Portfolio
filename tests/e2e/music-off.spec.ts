import { expect, test } from '@playwright/test';
import { SPOTIFY_HOST_RE } from './support/spotify-stub';

// Music is switched off for now (features.music.enabled = false): the shipped site must render
// nothing music-related and never contact Spotify, whatever the visitor does.
test('with music off there is no player, no bottom strip and no Spotify request', async ({ page }) => {
  const spotify: string[] = [];
  await page.route(SPOTIFY_HOST_RE, (route) => {
    spotify.push(route.request().url());
    return route.abort();
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('heading', { level: 1 }).click();
  await page.keyboard.press('Enter');
  await page.evaluate(() => document.dispatchEvent(new WheelEvent('wheel', { bubbles: true })));
  await page.getByRole('banner').getByRole('link', { name: 'paul kallarackel' }).click();
  await expect(page.locator('[data-music-player]')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveClass(/pb-player/);
  expect(await page.content()).not.toMatch(/spotify/i);
  await expect.poll(() => spotify.length).toBe(0);
});
