import { expect, it } from 'vitest';
import { parseDailyPlanResponse, parseStartingPlanResponse, acceptsPlanText } from '../server/planResponse';
const morning = {
  theme: 'Finish the draft', mindsetReminder: 'One step at a time',
  topThreePriorityTasks: [{ task: 'Write a paragraph', description: 'Open the draft, write, and save.', category: 'Personal', timeEstimate: '15m', impact: 'High' }],
  timeBlocks: [{ time: '10:00 - 10:15', title: 'Write', details: 'Open the draft and write a paragraph.' }],
};
const starting = () => ({
  analysis: { coreGapSummary: 'You want to finish a book.', empoweringInsight: 'A small draft is useful.', hiddenStrengths: ['Writing'], primaryBottlenecks: ['Time'] },
  recommendedOptionId: 'option-1', recommendedReason: 'A short routine fits.',
  pathways: ['Start Small','Build a Routine','Make a Bigger Change'].map((title, index) => ({
    id: 'option-' + (index + 1), title, tagline: 'Take one step', pace: 'A few steps', focus: 'Writing',
    whyItFits: 'Fits your time', actionPlan48h: ['Write a paragraph'], first7DaysMilestones: ['Finish a page'],
    obstaclesNeutralized: ['Time'], projected30DayOutcome: 'Several pages',
  })),
  synthesizedProfile: { desiredIdentity: 'Writer', coreMission: 'Finish a book', primaryObstacle: 'Time', ninetyDayTrajectory: 'Draft pages', topSkills: ['Writing'], coreValues: ['Creativity'] },
  suggestedInitialGoals: [{ title: 'Finish a page', why: 'To start the book', category: 'Personal', milestones: ['Draft one paragraph'] }],
  suggestedTodayTasks: [{ task: 'Write a paragraph', category: 'Personal', timeEstimate: '15m', impact: 'High' }],
});
it('accepts actual structured morning and evening replies, including deliberate empty arrays', () => {
  expect(parseDailyPlanResponse(JSON.stringify(morning), true)).toEqual(morning);
  expect(parseDailyPlanResponse(JSON.stringify({ ...morning, topThreePriorityTasks: [], timeBlocks: [] }), true)).toMatchObject({ timeBlocks: [] });
  const evening = { summary:'Review today', closingThought:'Rest', winsAcknowledged:[], patternsIdentified:[], adjustmentsForTomorrow:[] };
  expect(parseDailyPlanResponse(JSON.stringify(evening), false)).toEqual(evening);
});
it('rejects malformed or partial daily output without exposing provider text', () => {
  for (const value of ['{secret fragment', '{}', JSON.stringify({ ...morning, source: 'fallback' }), JSON.stringify({ ...morning, topThreePriorityTasks: [{ task:'Write' }] }), JSON.stringify({ ...morning, topThreePriorityTasks: [], timeBlocks: morning.timeBlocks })]) {
    expect(acceptsPlanText(value, data => parseDailyPlanResponse(data, true))).toBe(false);
    expect(() => parseDailyPlanResponse(value, true)).toThrow('AI_INVALID_PLAN_SCHEMA');
  }
});
it('requires all three distinct choices and the fields consumed by onboarding and Firestore', () => {
  const plan = starting();
  expect(parseStartingPlanResponse(JSON.stringify(plan))).toEqual(plan);
  expect(acceptsPlanText(JSON.stringify({ ...plan, recommendedOptionId:'missing' }), parseStartingPlanResponse)).toBe(false);
  expect(acceptsPlanText(JSON.stringify({ ...plan, pathways: [plan.pathways[0]] }), parseStartingPlanResponse)).toBe(false);
  expect(acceptsPlanText(JSON.stringify({ ...plan, suggestedTodayTasks: [{ task: 'Write' }] }), parseStartingPlanResponse)).toBe(false);
  expect(acceptsPlanText(JSON.stringify({ ...plan, suggestedInitialGoals: [{ title:'Draft', milestones:[] }] }), parseStartingPlanResponse)).toBe(false);
});

it('requires specific numbered descriptions for newly generated starting tasks', () => {
  const plan = starting();
  expect(() => parseStartingPlanResponse(JSON.stringify(plan), true)).toThrow('AI_INVALID_PLAN_SCHEMA');
  plan.suggestedTodayTasks = plan.suggestedTodayTasks.map(t => ({...t,description:'1. Open the existing draft.\n2. Write one paragraph.\n3. Save the paragraph, or draft it offline if the connection fails.'}));
  expect(parseStartingPlanResponse(JSON.stringify(plan), true)).toEqual(plan);
});
