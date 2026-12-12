import { test, expect } from '@playwright/test';

test('shared fractal survives navigation with loaded photo and translucent surfaces', async ({ page }, testInfo) => {
  await page.clock.install({ time: new Date('2024-04-08T18:21:00Z') });
  await page.goto('/qa/harness/lunar.html');
  const shell = page.locator('.aim-lunar-theme');
  await expect(shell).toHaveAttribute('data-moon-sign', 'Aries');
  await expect(shell).toHaveAttribute('data-moon-phase', 'New Moon');
  const photo = await page.request.get('/brand/aim-today-fractal.jpg');
  expect(photo.ok()).toBe(true);
  for (const view of ['Today', 'Planner', 'Settings']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    await expect(page.getByRole('heading', { name: view, exact: true })).toBeVisible();
    await expect(page.locator('.aim-lunar-photo')).toBeVisible();
    await expect(page.locator('.aim-lunar-pattern')).toHaveCSS('pointer-events', 'none');
    await page.getByRole('textbox').fill('One small step');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath('lunar-theme.png') });
});

test('refreshes phase, zodiac palette and image after resume, and honors reduced motion', async ({ page }) => {
  await page.clock.install({ time: new Date('2024-04-08T18:21:00Z') });
  await page.goto('/qa/harness/lunar.html');
  const first = await page.locator('.aim-lunar-theme').getAttribute('style');
  await page.clock.setSystemTime(new Date('2024-03-25T07:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.aim-lunar-theme')).toHaveAttribute('data-moon-sign', 'Libra');
  await expect(page.locator('.aim-lunar-theme')).toHaveAttribute('data-moon-phase', 'Full Moon');
  expect(await page.locator('.aim-lunar-theme').getAttribute('style')).not.toBe(first);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.aim-lunar-photo')).toHaveCSS('transition-duration', '0s');
  await page.clock.setSystemTime(new Date('2024-04-08T18:21:00Z'));
  await page.clock.runFor(5 * 60 * 1000);
  await expect(page.locator('.aim-lunar-theme')).toHaveAttribute('data-moon-sign', 'Aries');
});
