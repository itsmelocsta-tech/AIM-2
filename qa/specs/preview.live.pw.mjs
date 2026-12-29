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
  await expect(page.getByRole('heading', { name: 'Sign in to AIM' })).toBeVisible();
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

test('persistent artwork loads on entry and survives sign-in overlay and resume', async ({ page }, testInfo) => {
  await requireAim(page);
  const photo = page.locator('.aim-lunar-photo');
  await expect(photo).toHaveCount(1);
  await expect(photo).toHaveCSS('background-image', /aim-today-fractal\.jpg/);
  await photo.evaluate(async el => {
    const img = new Image();
    img.src = getComputedStyle(el).backgroundImage.split('"')[1];
    await img.decode();
  });
  const layer = await photo.elementHandle();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByRole('button', {name:'Get started'})).toBeVisible();
    const footer = await page.getByRole('contentinfo').boundingBox();
    const caption = await page.locator('.aim-lunar-caption').boundingBox();
    expect(caption.y).toBeGreaterThanOrEqual(footer.y + footer.height);
    await page.screenshot({path:testInfo.outputPath('moon-' + width + '.png')});
  }
  await page.getByRole('button', {name:'Get started'}).click();
  await expect(page.locator('.aim-signin-sheet')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  expect(await layer.evaluate(el => el.isConnected)).toBe(true);
});

test('account dialog has accessible labels, keyboard recovery and safe reset feedback (provider mocked)', async ({page}) => {
  await requireAim(page);
  const start=page.getByRole('button',{name:'Get started',exact:true});
  await start.click();
  const dialog=page.getByRole('dialog',{name:'Sign in to AIM'});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Email address')).toBeVisible();
  await expect(dialog.getByLabel('Password',{exact:true})).toHaveAttribute('autocomplete','current-password');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(start).toBeFocused();
  await start.click();
  await dialog.getByRole('button',{name:'Forgot password?'}).click();
  const reset=page.getByRole('dialog',{name:'Reset your password'});
  await expect(reset).toBeVisible();
  await expect(reset.getByLabel('Password',{exact:true})).toHaveCount(0);
  let requested=false;
  await page.route('**/v1/accounts:sendOobCode?*', async route=>{
    requested=true;
    expect(route.request().postDataJSON()).toMatchObject({requestType:'PASSWORD_RESET',email:'fictional-reset@example.invalid'});
    await route.fulfill({status:200,json:{email:'fictional-reset@example.invalid'},headers:{'access-control-allow-origin':'*'}});
  });
  await reset.getByLabel('Email address').fill('fictional-reset@example.invalid');
  await reset.getByRole('button',{name:'Send reset link'}).click();
  await expect(reset.getByRole('status')).toContainText('If an AIM account exists');
  expect(requested).toBe(true);
  await reset.getByRole('button',{name:'Back to sign in'}).click();
  await expect(dialog.getByLabel('Password',{exact:true})).toBeVisible();
});
