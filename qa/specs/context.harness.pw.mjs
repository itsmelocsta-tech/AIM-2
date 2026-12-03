import { test, expect } from '@playwright/test';

test('sections follow submitted topics, survive reload and stay separate across accounts', async ({ page }, testInfo) => {
  await page.goto('/qa/context-harness/');
  const nav = page.getByRole('navigation', { name: 'Your AIM sections' });
  await expect(nav.getByRole('button', { name: 'Wellness', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('button', { name: 'Relationships', exact: true })).toHaveCount(0);
  await expect(page.locator('#aim-coach-nav')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Atmosphere', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Crystal Lab', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Other account event' }).click();
  await expect(page.locator('#nav-tab-wellness')).toHaveCount(0);
  await page.getByText('More', { exact: true }).click();
  await page.locator('#nav-tab-chat').click();
  await page.getByLabel('Tell AIM').fill('My health and sleep need attention.');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByText('More', { exact: true }).click();
  await expect(page.locator('#nav-tab-wellness')).toBeVisible();
  await page.getByText('More', { exact: true }).click();
  await expect(page.locator('#coach-tab-health')).toBeVisible();
  await expect(page.locator('#nav-tab-chat')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#nav-tab-relationships')).toHaveCount(0);
  await page.getByLabel('Tell AIM').fill('I had an argument with my friend.');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.locator('#nav-tab-relationships')).toHaveCount(1);
  await expect(page.locator('#coach-tab-relationships')).toBeVisible();
  await expect(page.locator('#nav-tab-projects')).toHaveCount(0);
  await expect(page.locator('#coach-tab-spiritual')).toHaveCount(0);
  await page.reload();
  await page.getByText('More', { exact: true }).click();
  await expect(page.locator('#nav-tab-wellness')).toBeVisible();
  await page.getByText('More', { exact: true }).click();
  await expect(page.locator('#nav-tab-relationships')).toHaveCount(1);
  await testInfo.attach('revealed-sections', { body: await nav.screenshot(), contentType: 'image/png' });
  await page.getByRole('button', { name: 'Switch fixture account' }).click();
  await expect(page.locator('#nav-tab-wellness')).toHaveCount(0);
  await expect(page.locator('#nav-tab-relationships')).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch fixture account' }).click();
  await page.getByText('More', { exact: true }).click();
  await expect(page.locator('#nav-tab-wellness')).toBeVisible();
  await page.getByText('More', { exact: true }).click();
  await page.getByLabel('Tell AIM').fill('I want to try the fractal atmosphere.');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Atmosphere', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Crystal Lab', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('editing a check-in requires a fresh review before saving project changes', async ({ page }, testInfo) => {
  await page.route('**/src/services/authenticatedFetch.ts*', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'export class AuthenticationError extends Error {}; export const authenticatedFetch = (path, init) => fetch(path, init);',
  }));
  const requests = [];
  const finalWarning = 'Check this fictional project against your existing commitments.';
  await page.route('**/api/aim/context/check-in', route => {
    requests.push(route.request().postDataJSON().input);
    const hasConflict = requests.length > 1;
    return route.fulfill({ json: { hasConflict, conflicts: hasConflict ? [finalWarning] : [], detectedProjectChanges: [] } });
  });
  await page.goto('/qa/context-harness/');
  await page.getByRole('button', { name: 'Check-In', exact: true }).click();

  const screen = page.locator('#check-in-screen');
  const field = screen.getByRole('textbox', { name: 'What changed?' });
  const review = screen.getByRole('button', { name: 'Review update' });
  const save = screen.getByRole('button', { name: 'Save check-in' });
  const completed = 'I finished the Sketchbook';
  const blocked = 'I am stuck on the Sketchbook';
  await screen.getByRole('button', { name: 'I finished something' }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('I finished ');
  await field.fill(completed);
  await review.click();
  await expect(screen.getByText('completed', { exact: true })).toBeVisible();

  await field.fill(blocked);
  await expect(save).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Saved fixture check-in' })).toHaveCount(0);

  await review.click();
  await expect(screen.getByRole('heading', { name: 'Review your check-in' })).toBeFocused();
  await expect(screen.getByText('blocked', { exact: true })).toBeVisible();
  await expect(screen.getByText(finalWarning, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const reviewPanel = screen.getByRole('region', { name: 'Review your check-in' });
  await testInfo.attach('check-in-review', { body: await reviewPanel.screenshot(), contentType: 'image/png' });
  await screen.getByRole('button', { name: 'Edit update' }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(blocked);
  await expect(save).toHaveCount(0);

  await review.click();
  await save.click();
  const saved = page.getByRole('region', { name: 'Saved fixture check-in' });
  await expect(saved.getByText(blocked, { exact: false })).toBeVisible();
  await expect(saved.getByText('Sketchbook status: blocked')).toBeVisible();
  expect(requests).toEqual([completed, blocked, blocked]);
});
