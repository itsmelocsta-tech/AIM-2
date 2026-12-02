import { test, expect } from '@playwright/test';

test('Today shows the saved next action and lets the user explore the whole plan silently', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/qa/dashboard-harness/');
  const guide = page.getByRole('region', { name: 'Today’s plan guide' });
  await expect(guide.getByRole('heading', { name: /Your next move,.*in focus\./ })).toBeVisible();
  await expect(guide.getByRole('heading', { name: 'Draft the opening page' })).toBeVisible();
  await expect(guide.locator('h1 > span')).toHaveCSS('animation-name', 'none');
  await expect(guide.getByRole('button', { name: 'Listen to guide' })).toBeVisible();
  await guide.screenshot({ path: testInfo.outputPath('today-focus.png') });
  await guide.getByText('How to start').click();
  await expect(guide.getByText('Write one paragraph before editing.')).toBeVisible();
  await guide.getByRole('button', { name: 'Next' }).click();
  await expect(guide.getByRole('button', { name: 'Your time' })).toHaveAttribute('aria-pressed', 'true');
  await guide.getByText('Quiet writing time').click();
  await expect(guide.getByText('Set aside 30 minutes.')).toBeVisible();
  await guide.getByRole('button', { name: 'Priorities' }).click();
  await expect(guide.getByText('1 of 2 complete')).toBeVisible();
  await guide.getByRole('button', { name: 'Open today’s plan' }).click();
  await expect(page.getByLabel('Navigation destination')).toHaveText('planner');
  await page.getByRole('button', { name: 'Complete fixture task' }).click();
  await expect(guide.getByText('2 of 2 complete')).toBeVisible();
  await guide.getByRole('button', { name: 'Focus' }).click();
  await expect(guide.getByRole('heading', { name: 'You finished today’s priorities.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('the voice guide follows natural speech, pauses and stops when leaving Today', async ({ page }) => {
  const spoken = [];
  // Stub the signed-in transport and audio events only. The production voice engine drives the guide.
  await page.route('**/src/services/authenticatedFetch.ts*', route => route.fulfill({
    contentType: 'application/javascript', body: 'export const authenticatedFetch = (path, init) => fetch(path, init);',
  }));
  await page.route('**/api/aim/voice/speak', async route => {
    spoken.push(route.request().postDataJSON().text);
    await route.fulfill({ json: { provider: 'gemini-tts', audioBase64: 'AAAA', mimeType: 'audio/wav' } });
  });
  await page.addInitScript(() => {
    window.guideAudio = [];
    window.Audio = class {
      paused = true;
      constructor() { window.guideAudio.push(this); }
      async play() { this.paused = false; this.onplay?.(); }
      pause() { this.paused = true; this.onpause?.(); }
      removeAttribute() {}
    };
  });
  await page.goto('/qa/dashboard-harness/');
  const guide = page.getByRole('region', { name: 'Today’s plan guide' });
  await expect(guide.getByRole('button', { name: 'Listen to guide' })).toBeVisible();
  expect(spoken).toHaveLength(0);
  await guide.getByRole('button', { name: 'Listen to guide' }).click();
  await expect(guide.getByRole('button', { name: 'Pause guide' })).toBeVisible();
  expect(spoken[0]).toContain('Draft the opening page');
  await guide.getByRole('button', { name: 'Pause guide' }).click();
  expect(await page.evaluate(() => window.guideAudio[0].paused)).toBe(true);
  await guide.getByRole('button', { name: 'Resume guide' }).click();
  await page.evaluate(() => window.guideAudio[0].onended());
  await expect(guide.getByRole('button', { name: 'Your time' })).toHaveAttribute('aria-pressed', 'true');
  await expect(guide.getByRole('button', { name: 'Pause guide' })).toBeVisible();
  expect(spoken[1]).toContain('schedule');
  await page.getByRole('button', { name: 'Atmosphere', exact: true }).click();
  await expect(guide).toHaveCount(0);
  expect(await page.evaluate(() => window.guideAudio[1].paused)).toBe(true);
  await page.evaluate(() => window.guideAudio[1].onended());
  expect(spoken).toHaveLength(2);
});
