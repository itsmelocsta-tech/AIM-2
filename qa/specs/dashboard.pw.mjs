import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (process.env.AIM_PREVIEW_URL && secret) {
    const preview = new URL(process.env.AIM_PREVIEW_URL);
    if (preview.protocol !== 'https:' || !/^aim-2-[a-z0-9]+-itsmelocsta-5904\.vercel\.app$/.test(preview.hostname)) throw new Error('BLOCKED: unverified preview origin.');
    try {
      const response = await page.request.get(preview.origin, { headers: { 'x-vercel-protection-bypass': secret, 'x-vercel-set-bypass-cookie': 'true' }, maxRedirects: 0 });
      if (response.status() >= 400) throw new Error('access rejected');
    } catch { throw new Error('BLOCKED: authorized preview access could not be established.'); }
  }
  const response = await page.goto('/dashboard-preview');
  if ([401, 403].includes(response?.status()) || /vercel\.com\/(?:login|sso)/.test(page.url())) throw new Error('BLOCKED: Vercel deployment protection requires authorized runner access.');
});

test('the dashboard preview opens Today and keeps lab controls internal', async ({ page }) => {
  const guide = page.getByRole('region', { name: 'Today’s plan guide' });
  await expect(guide.getByRole('button', { name: 'Start narrated plan' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Crystal Lab', exact: true })).toHaveCount(0);
  await expect(page.getByText('Your experiment', { exact: true })).toHaveCount(0);
  await expect(guide.getByRole('img', { name: 'AIM orbital arrow logo' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open my AIM' })).toHaveAttribute('href', '/');
  const response = await page.request.post('/api/optics/compare', { data: {} });
  expect(response.status()).toBe(404);
  const internal = await page.request.post('/api/aim/optics/compare', { data: {} });
  expect(internal.status()).toBe(401);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('My day preserves saved state and direct planner access', async ({ page }) => {
  test.skip(Boolean(process.env.AIM_PREVIEW_URL), 'Component fixture is local only.');
  await page.goto('/qa/dashboard-harness/');
  await page.getByText('More from Today', { exact: true }).click();
  const summary = page.getByLabel('Your saved day');
  await expect(summary).toContainText('1 / 2 complete');
  await page.getByRole('button', { name: 'Complete fixture task' }).click();
  await expect(summary).toContainText('2 / 2 complete');
  await page.getByRole('button', { name: 'Open today’s plan' }).click();
  await expect(page.getByLabel('Navigation destination')).toHaveText('planner');
  await page.getByRole('button', { name: 'Back to Today' }).click();
  await page.getByRole('button', { name: 'Atmosphere', exact: true }).click();
  await page.getByRole('button', { name: 'My day', exact: true }).click();
  await page.getByText('More from Today', { exact: true }).click();
  await expect(summary).toContainText('2 / 2 complete');
});
