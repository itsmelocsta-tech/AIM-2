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