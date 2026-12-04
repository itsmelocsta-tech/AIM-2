import { test, expect } from '@playwright/test';

test('Today shows the saved next action and lets the user explore the whole plan silently', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/qa/dashboard-harness/');
  await expect(page.locator('.aim-fractal-shell')).toHaveCSS('background-color', 'rgb(20, 14, 32)');
  expect(await page.locator('.aim-fractal-shell').evaluate(shell => getComputedStyle(shell, '::before').backgroundImage)).toContain('aim-today-fractal.jpg');
  const guide = page.getByRole('region', { name: 'Today’s plan guide' });
  await expect(guide.getByRole('heading', { level: 1 })).toHaveCount(0);
  await guide.getByRole('button', { name: 'Read guide' }).click();
  await expect(guide.getByRole('heading', { level: 1 })).toBeFocused();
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
  await page.getByRole('button', { name: 'Back to Today' }).click();
  await guide.getByRole('button', { name: 'Read guide' }).click();
  await guide.getByRole('button', { name: 'Priorities' }).click();
  await expect(guide.getByText('2 of 2 complete')).toBeVisible();
  await guide.getByRole('button', { name: 'Focus' }).click();
  await expect(guide.getByRole('heading', { name: 'You finished today’s priorities.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Today opens the full plan immediately and takes the keyboard to the exact next task', async ({ page }, testInfo) => {
  await page.goto('/qa/dashboard-harness/');
  const guide = page.getByRole('region', { name: 'Today’s plan guide' });
  await guide.getByRole('button', { name: 'Open today’s plan' }).click();
  await expect(page.getByRole('heading', { name: 'Your daily plan' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Today' }).click();
  await guide.getByRole('button', { name: 'Read guide' }).click();
  await testInfo.attach('today-open-this-task.png', { body: await guide.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  await guide.getByRole('button', { name: 'Open this task' }).focus();
  await page.keyboard.press('Enter');
  const task = page.getByRole('checkbox', { name: 'Draft the opening page, not done', exact: true });
  await expect(task).toBeFocused();
  await expect(task).toBeInViewport();
  await expect(task).toHaveAttribute('aria-checked', 'false');
  await testInfo.attach('planner-focused-task.png', { body: await task.screenshot(), contentType: 'image/png' });
});

test('the real audio starts the motion and advances chapters only while playing', async ({ page }) => {
  let releaseAudio;
  const blockedAudio = new Promise(resolve => { releaseAudio = resolve; });
  await page.route('**/brand/aim-today-guide.wav', async route => {
    await blockedAudio;
    await route.continue();
  });
  await page.goto('/qa/dashboard-harness/');
  const guide = page.getByRole('region', { name: 'Today’s plan guide' });
  const audio = guide.locator('audio');
  const clock = () => audio.evaluate(track => track.currentTime);
  await expect(guide.getByRole('heading', { level: 1 })).toHaveCount(0);
  await guide.getByRole('button', { name: 'Start narrated plan' }).click();
  await expect(guide.getByRole('status')).toHaveText('Getting the voice ready…');
  await expect(guide.getByRole('heading', { level: 1 })).toHaveCount(0);
  releaseAudio();
  await expect(guide.getByRole('heading', { name: /Your next move/ })).toBeVisible();
  await expect(guide.locator('h1 > span')).toHaveCSS('animation-name', 'today-write');
  await expect.poll(clock).toBeGreaterThan(0);
  await guide.getByRole('button', { name: 'Pause guide' }).click();
  expect(await audio.evaluate(track => track.paused)).toBe(true);
  await audio.evaluate(track => { track.currentTime = 5.2; });
  await expect(guide.getByRole('button', { name: 'Focus' })).toHaveAttribute('aria-pressed', 'true');
  await guide.getByRole('button', { name: 'Resume guide' }).click();
  await expect(guide.getByRole('button', { name: 'Your time' })).toHaveAttribute('aria-pressed', 'true');
  expect(await clock()).toBeGreaterThanOrEqual(5.58);
  await expect(guide.locator('.today-guide-card')).toHaveCSS('animation-name', 'today-rise');
  const player = await audio.elementHandle();
  await page.getByRole('button', { name: 'Atmosphere', exact: true }).click();
  await expect(guide).toHaveCount(0);
  expect(await player.evaluate(track => track.paused)).toBe(true);
});

test('the plan can be read when the narration file fails', async ({ page }) => {
  await page.route('**/brand/aim-today-guide.wav', route => route.abort());
  await page.goto('/qa/dashboard-harness/');
  const guide = page.getByRole('region', { name: 'Today’s plan guide' });
  await guide.getByRole('button', { name: 'Start narrated plan' }).click();
  await expect(guide.getByRole('button', { name: 'Try voice again' })).toBeVisible();
  await guide.getByRole('button', { name: 'Read guide' }).click();
  await expect(guide.getByRole('heading', { name: 'Draft the opening page' })).toBeVisible();
});
