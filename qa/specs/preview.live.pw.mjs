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

test('exact-head deployed AIM renders its public phone entry and account controls', async ({ page }, testInfo) => {
  await requireAim(page);
  await expect(page.getByRole('heading', { name: 'Good day. I’m AIM.' })).toBeVisible();
  await page.getByRole('button', { name: 'Get started', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'AIM Account & Security' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Only public UI: never capture a signed-in account, token, network trace, or storage state.
  await page.screenshot({ path: testInfo.outputPath('public-phone-entry.png') });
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

test('deployed Today sample reveals the artwork and interactive chapters on phone and desktop', async ({ page }, testInfo) => {
  await page.goto('/dashboard-preview?view=today');
  const guide = page.getByRole('region', { name: 'Today’s plan guide' });
  await expect(guide.getByRole('heading', { name: /Your next move/ })).toBeVisible();
  await expect(guide.getByText('Sample plan', { exact: false })).toBeVisible();
  const art = await page.request.get('/brand/aim-today-fractal.jpg');
  expect(art.ok()).toBe(true);
  expect(art.headers()['content-type']).toContain('image/jpeg');
  await testInfo.attach('today-phone.png', {
    body: await guide.screenshot({ animations: 'disabled' }), contentType: 'image/png',
  });
  await guide.getByText('How to start').click();
  await expect(guide.getByText(/Make three quick thumbnails/)).toBeVisible();
  await guide.getByRole('button', { name: 'Your time' }).click();
  await expect(guide.getByText('Quiet sketch time')).toBeVisible();
  await guide.getByRole('button', { name: 'Priorities' }).click();
  await expect(guide.getByText('1 of 2 complete')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await guide.getByRole('button', { name: 'Focus' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await testInfo.attach('today-desktop.png', {
    body: await guide.screenshot({ animations: 'disabled' }), contentType: 'image/png',
  });
});
