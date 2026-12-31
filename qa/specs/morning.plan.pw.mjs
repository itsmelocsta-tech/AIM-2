import { test, expect } from '@playwright/test';
test('morning plan recovers after failure, saves generated work without undefined fields, and retains completed work on reload', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/aim/plan', async route => {
    attempts++;
    const body = route.request().postDataJSON();
    expect(body.type).toBe('morning');
    expect(body.dayNotes).toContain('Write one paragraph');
    if (attempts === 1) return route.fulfill({ status:503, json:{ code:'AI_UNAVAILABLE' } });
    await route.fulfill({ json:{
      theme:'Finish a paragraph', mindsetReminder:'One step at a time',
      topThreePriorityTasks:[{ task:'Write a paragraph', description:'Open the draft and save a paragraph.', category:'Personal', timeEstimate:'15m', impact:'High' }],
      timeBlocks:[{ time:'10:00 - 10:15', title:'Write a paragraph', details:'Write and save the paragraph.' }]
    }});
  });
  await page.goto('/qa/plan-harness/?morning');
  await page.getByRole('button',{name:'Regenerate daily plan',exact:true}).click();
  await page.locator('textarea').first().fill('Write one paragraph');
  const make = page.getByRole('button',{name:'Regenerate my plan',exact:true});
  await make.click();
  await expect(page.getByLabel('Plan notification')).toContainText('Your existing plan is unchanged');
  await expect(page.getByLabel('Saved plan state')).not.toContainText('Finish a sketch');
  await expect(page.getByLabel('Saved plan state')).toContainText('Send the draft');
  await expect(page.getByLabel('Saved plan state')).not.toContainText('Write a paragraph');
  await expect(page.locator('textarea').first()).toHaveValue('Write one paragraph');
  await page.getByRole('button',{name:'Regenerate my plan',exact:true}).click();
  await expect(page.getByLabel('Plan notification')).toContainText('Today’s plan is ready');
  await expect(page.getByLabel('Saved plan state')).toContainText('Write a paragraph');
  await expect(page.getByLabel('Saved plan state')).toContainText('"completed":true');
  await page.reload();
  await expect(page.getByLabel('Saved plan state')).toContainText('Write a paragraph');
  await expect(page.getByLabel('Saved plan state')).toContainText('Send the draft');
});

test('empty daily plan automatically offers the saved unfinished milestone without an AI request', async ({page}) => {
  let requests=0;
  await page.route('**/api/aim/plan', route => {requests++; return route.abort();});
  await page.goto('/qa/plan-harness/?morning&empty');
  await expect(page.getByLabel('Saved plan state')).toContainText('Finish a sketch');
  await expect(page.getByText('Work on Finish my art book: Finish a sketch').first()).toBeVisible();
  expect(requests).toBe(0);
});
test('rejected request does not create a fallback task or alter saved work', async ({page}) => {
  await page.route('**/api/aim/plan', route => route.fulfill({status:422,json:{code:'AI_CONTENT_BLOCKED'}}));
  await page.goto('/qa/plan-harness/?morning');
  await page.getByRole('button',{name:'Regenerate daily plan',exact:true}).click();
  await page.getByRole('button',{name:'Regenerate my plan',exact:true}).click();
  await expect(page.getByLabel('Plan notification')).toContainText('could not safely process');
  await expect(page.getByLabel('Saved plan state')).toContainText('Send the draft');
  await expect(page.getByLabel('Saved plan state')).not.toContainText('Finish a sketch');
});

test('the unfinished action appears first and reading task text does not mark it done', async ({page}) => {
  await page.route('**/api/aim/plan', route => route.fulfill({status:503,json:{code:'AI_UNAVAILABLE'}}));
  await page.goto('/qa/plan-harness/?morning');
  await page.getByRole('button',{name:'Regenerate daily plan',exact:true}).click();
  await page.getByRole('button',{name:'Regenerate my plan',exact:true}).click();
  const section=page.getByRole('region',{name:'Here’s what we’re doing today'});
  const tasks=section.locator('article');
  await expect(tasks.first()).toContainText('Your next move');
  await expect(tasks.first()).toContainText('Finish a sketch');
  await expect(tasks.last()).toContainText('Send the draft');
  const toggle=tasks.first().getByRole('checkbox');
  await tasks.first().getByText('Your next move',{exact:true}).click();
  await expect(toggle).toHaveAttribute('aria-checked','false');
  await toggle.click();
  await expect(section.getByRole('checkbox',{name:/Finish a sketch.*done/})).toHaveAttribute('aria-checked','true');
});

test('regeneration lets the user exclude a previously generated priority and retains completed work', async ({page}) => {
  let attempts = 0;
  await page.route('**/api/aim/plan', async route => {
    attempts++;
    const notes = route.request().postDataJSON().dayNotes;
    if (attempts === 2) {
      expect(notes).toContain('Leave these priorities out today');
      expect(notes).toContain('Go to the library');
      expect(notes).toContain('No travel today');
    }
    await route.fulfill({json:{theme:'Finish the draft',mindsetReminder:'One action',
      topThreePriorityTasks:[{task:attempts === 1?'Go to the library':'Draft a page at home',
        description:'1. Open your draft.\n2. Write one paragraph.\n3. Save the paragraph; if internet is unavailable use a local editor.',
        category:'Personal',timeEstimate:'15m',impact:'High'}],timeBlocks:[]}});
  });
  await page.goto('/qa/plan-harness/?morning');
  const open=page.getByRole('button',{name:'Regenerate daily plan',exact:true});
  await open.click();
  await page.getByRole('button',{name:'Regenerate my plan',exact:true}).click();
  await expect(page.getByLabel('Saved plan state')).toContainText('Go to the library');
  await open.click();
  await expect(page.getByRole('checkbox',{name:'Go to the library',exact:true})).not.toBeChecked();
  await page.locator('textarea').first().fill('No travel today');
  await page.getByRole('button',{name:'Regenerate my plan',exact:true}).click();
  await expect(page.getByLabel('Saved plan state')).toContainText('Draft a page at home');
  await expect(page.getByLabel('Saved plan state')).not.toContainText('Go to the library');
  await expect(page.getByLabel('Saved plan state')).toContainText('Send the draft');
});
