import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (!secret) return;
  const preview = new URL(process.env.AIM_PREVIEW_URL);
  if (preview.protocol !== 'https:' || !/^aim-2-[a-z0-9]+-itsmelocsta-5904\.vercel\.app$/.test(preview.hostname)) {
    throw new Error('BLOCKED: refuse automation access for an unverified preview origin.');
  }
  // Exchange the existing Actions secret for a host-scoped cookie. Never attach
  // a secret to browser-wide headers or follow a credential-bearing redirect.
  try {
    const response = await page.request.get(new URL('/', preview.origin).href, {
      headers: { 'x-vercel-protection-bypass': secret, 'x-vercel-set-bypass-cookie': 'true' },
      maxRedirects: 0,
    });
    if (response.status() >= 400) throw new Error('access rejected');
  } catch {
    // Playwright request errors may contain secret headers; publish only this.
    throw new Error('BLOCKED: authorized preview access could not be established.');
  }
});

async function requireAim(page) {
  const response = await page.goto('/');
  const protectedPage = /vercel\.com\/(?:login|sso)/.test(page.url()) || [401,403].includes(response?.status());
  if (protectedPage) throw new Error('BLOCKED: Vercel deployment protection requires authorized runner access; protection was preserved.');
  if (await page.getByText(/Log in to Vercel|Authentication Required/i).count()) {
    throw new Error('BLOCKED: Vercel sign-in wall prevents live AIM tests.');
  }
  return response;
}

test('Open my AIM keeps the Today fractal through welcome and sign-in', async ({ page }, testInfo) => {
  await page.goto('/dashboard-preview?view=today');
  const artwork = shell => getComputedStyle(shell.querySelector('.aim-lunar-photo')).backgroundImage;
  const shell = page.locator('.aim-lunar-theme');
  const todayArt = await shell.evaluate(artwork);
  expect(todayArt).toContain('aim-today-fractal.jpg');
  const moonSign = await shell.getAttribute('data-moon-sign');
  await page.getByRole('link', { name: 'Open my AIM' }).click();
  await expect(page).toHaveURL(new URL('/', process.env.AIM_PREVIEW_URL).href);
  await expect(page.getByRole('heading', { name: 'Good day. I'm AIM.' })).toBeVisible();
  expect(await shell.evaluate(artwork)).toBe(todayArt);
  await expect(shell).toHaveAttribute('data-moon-sign', moonSign);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await testInfo.attach('fractal-welcome-phone.png', { body: await page.screenshot(), contentType: 'image/png' });
  await page.getByRole('button', { name: 'Get started', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'AIM Account & Security' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(await shell.evaluate(artwork)).toBe(todayArt);
  expect(await page.locator('.aim-signin-sheet').evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const email = page.getByLabel('Email Address', { exact: true });
  const password = page.getByLabel('Password', { exact: true });
  await page.locator('label').filter({ hasText: /^Email Address$/ }).tap();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute('autocomplete', 'username');
  await page.locator('label').filter({ hasText: /^Password$/ }).tap();
  await expect(password).toBeFocused();
  await expect(password).toHaveAttribute('autocomplete', 'current-password');
  await page.getByRole('button', { name: 'Create Account', exact: true }).tap();
  await expect(password).toHaveAttribute('autocomplete', 'new-password');
  await page.getByRole('button', { name: 'Sign In', exact: true, pressed: false }).tap();
  await expect(password).toHaveAttribute('autocomplete', 'current-password');
  await testInfo.attach('fractal-signin-phone.png', { body: await page.screenshot(), contentType: 'image/png' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await testInfo.attach('fractal-signin-desktop.png', { body: await page.screenshot(), contentType: 'image/png' });
  await page.getByRole('button', { name: 'Close' }).click();
  await testInfo.attach('fractal-welcome-desktop.png', { body: await page.screenshot(), contentType: 'image/png' });
});

test('lunar art and colors update across public routes on phone and desktop', async ({ page }, testInfo) => {
  await page.clock.install({ time: new Date('2024-04-08T18:21:00Z') });
  for (const path of ['/privacy', '/terms', '/dashboard-preview']) {
    await page.goto(path);
    const shell = page.locator('.aim-lunar-theme');
    await expect(shell).toHaveAttribute('data-moon-sign', 'Aries');
    await expect(shell).toHaveAttribute('data-moon-phase', 'New Moon');
    await expect(page.locator('.aim-lunar-photo')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  const before = await page.locator('.aim-lunar-theme').getAttribute('style');
  await page.clock.setSystemTime(new Date('2024-03-25T07:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.aim-lunar-theme')).toHaveAttribute('data-moon-sign', 'Libra');
  expect(await page.locator('.aim-lunar-theme').getAttribute('style')).not.toBe(before);
  await testInfo.attach('lunar-phone.png', { body: await page.screenshot(), contentType: 'image/png' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await testInfo.attach('lunar-desktop.png', { body: await page.screenshot(), contentType: 'image/png' });
});

test('deployed API is healthy and rejects unauthenticated Premium operations', async ({ page }) => {
  await requireAim(page);
  const request = page.request;
  const health = await request.get('/api/health');
  expect(health.status(), 'Deployed /api/health status').toBe(200);
  expect((await health.json()).status).toBe('ok');
  for (const route of ['monetize', 'creative', 'life-update-analyze']) {
    const response = await request.post(`/api/aim/${route}`, { data: {} });
    expect(response.status(), `${route} must require Firebase authentication`).toBe(401);
  }
});

test('deployed Today plays the real narration and reveals each chapter over the artwork', async ({ page }, testInfo) => {
  await page.goto('/dashboard-preview?view=today');
  const guide = page.getByRole('region', { name: 'Today's plan guide' });
  const audio = guide.locator('audio');
  await expect(page.getByRole('button', { name: 'Crystal Lab', exact: true })).toHaveCount(0);
  await expect(guide.getByRole('heading', { level: 1 })).toHaveCount(0);
  const art = await page.request.get('/brand/aim-today-fractal.jpg');
  expect(art.ok()).toBe(true);
  expect(art.headers()['content-type']).toContain('image/jpeg');
  await guide.getByRole('button', { name: 'Start narrated plan' }).click();
  await expect(guide.getByRole('heading', { name: /Your next move/ })).toBeVisible();
  await expect.poll(() => audio.evaluate(track => track.currentTime)).toBeGreaterThan(0);
  await testInfo.attach('today-phone.png', {
    body: await guide.screenshot(), contentType: 'image/png',
  });
  await expect(guide.getByText('Quiet sketch time')).toBeVisible({ timeout: 9000 });
  expect(await audio.evaluate(track => track.currentTime)).toBeGreaterThanOrEqual(5.58);
  await expect(guide.getByText('1 of 2 complete')).toBeVisible({ timeout: 9000 });
  expect(await audio.evaluate(track => track.currentTime)).toBeGreaterThanOrEqual(11.285);
  await guide.getByRole('button', { name: 'Pause guide' }).click();
  expect(await audio.evaluate(track => track.paused)).toBe(true);
  await guide.getByRole('button', { name: 'Your time' }).click();
  await expect(guide.getByText('Quiet sketch time')).toBeVisible();
  await expect(guide.getByRole('heading', { name: /Make some/ })).toBeFocused();
  await expect(guide.getByRole('heading', { name: /Make some/ })).toBeInViewport({ ratio: 1 });
  await testInfo.attach('today-manual-phone.png', { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await guide.getByRole('button', { name: 'Focus' }).click();
  await guide.getByText('How to start').click();
  await expect(guide.getByText(/Make three quick thumbnails/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await testInfo.attach('today-desktop.png', {
    body: await guide.screenshot({ animations: 'disabled' }), contentType: 'image/png',
  });
});
