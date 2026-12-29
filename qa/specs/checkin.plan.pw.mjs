import { test, expect } from '@playwright/test';
test('conversational check-in previews a goal-related task and applies only after confirmation', async ({page}) => {
  await page.route('**/api/aim/check-in-analyze', async route => {
    expect(route.request().postDataJSON().content).toContain('print');
    await route.fulfill({json:{understandingSummary:['You are ready to print a sample.'],importantLifeChange:'Ready to print',categories:['Creative work'],entities:[],urgency:'medium',affectedGoalIds:[],affectedTaskIds:[],affectedTimeBlockIds:[],affectedPlanIds:[],planImpact:'minor',proposedReroute:{explanation:'Add a concrete action',whatChanged:[],whatWasRemovedOrPaused:[],newTopPriority:'',nextSpecificAction:'Print a test page',suggestedPriorityTasks:[{id:'print',task:'Print a test page',description:'Open the artwork and print one test page.',category:'Creative Projects',timeEstimate:'15m',impact:'High',completed:false}],suggestedTimeBlocks:[],removedTaskIds:[],removedTimeBlockIds:[],updatedGoals:[],updatedProfileFields:{}}}});
  });
  await page.goto('/qa/plan-harness/?checkin=1');
  await expect(page.getByRole('heading',{name:"So what's up? Anything interesting today?"})).toBeVisible();
  await expect(page.getByText('Quick Actions',{exact:true})).toHaveCount(0);
  await page.getByRole('textbox',{name:'Your check-in'}).fill('I am ready to print a sample.');
  await page.getByRole('button',{name:'Check in',exact:true}).click();
  await expect(page.getByText('Added task: Print a test page')).toBeVisible();
  await page.locator('#btn-confirm-reroute').click();
  await expect(page.getByRole('heading',{name:'Your plan is updated'})).toBeVisible();
  await page.locator('#btn-view-updated-plan').click();
  await expect(page.getByRole('checkbox',{name:'Print a test page, not done'})).toBeVisible();
  await expect(page.getByRole('checkbox',{name:'Scan the completed artwork, not done'})).toBeVisible();
});
test('correcting an interpretation invalidates the old proposal and reviews the corrected input before saving', async ({page}) => {
  let requests = 0;
  await page.route('**/api/aim/check-in-analyze', async route => {
    const input = route.request().postDataJSON().content;
    requests++;
    const corrected = requests > 1;
    if (corrected) {
      expect(input).toContain('Email the publisher');
      expect(input).not.toContain('Print a test page');
    }
    const task = corrected ? 'Email the publisher' : 'Print a test page';
    if (requests === 2) return route.fulfill({status:503,json:{error:'Fictional retry'}});
    await route.fulfill({json:{understandingSummary:[task],importantLifeChange:task,categories:['Creative work'],entities:[],urgency:'medium',affectedGoalIds:[],affectedTaskIds:[],affectedTimeBlockIds:[],affectedPlanIds:[],planImpact:'minor',proposedReroute:{explanation:'Propose the reviewed action',whatChanged:[],whatWasRemovedOrPaused:[],newTopPriority:'',nextSpecificAction:task,suggestedPriorityTasks:[{id:corrected?'email':'print',task,description:'Take 15 minutes to complete the action.',category:'Creative Projects',timeEstimate:'15m',impact:'High',completed:false}],suggestedTimeBlocks:[],removedTaskIds:[],removedTimeBlockIds:[],updatedGoals:[],updatedProfileFields:{}}}});
  });
  await page.goto('/qa/plan-harness/?checkin=1');
  await page.getByRole('textbox',{name:'Your check-in'}).fill('Print a test page');
  await page.getByRole('button',{name:'Check in',exact:true}).click();
  await expect(page.getByText('Added task: Print a test page')).toBeVisible();
  await page.locator('#btn-edit-understanding').click();
  await page.getByRole('textbox',{name:'Corrected update'}).fill('Email the publisher');
  await expect(page.locator('#btn-confirm-reroute')).toHaveCount(0);
  await expect(page.locator('#btn-save-without-changing')).toHaveCount(0);
  await expect(page.getByText('Added task: Print a test page')).toHaveCount(0);
  await page.getByRole('button',{name:'Review corrected update'}).click();
  await expect(page.locator('#btn-retry-reroute')).toBeVisible();
  await page.locator('#btn-retry-reroute').click();
  await expect(page.getByText('Added task: Email the publisher')).toBeVisible();
  await expect(page.getByText('Added task: Print a test page')).toHaveCount(0);
  await page.locator('#btn-confirm-reroute').click();
  await page.locator('#btn-view-updated-plan').click();
  await expect(page.getByRole('checkbox',{name:'Email the publisher, not done'})).toBeVisible();
  await expect(page.getByRole('checkbox',{name:'Print a test page, not done'})).toHaveCount(0);
  await expect(page.getByRole('checkbox',{name:'Scan the completed artwork, not done'})).toBeVisible();
  expect(requests).toBe(3);
});
