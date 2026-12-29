import { describe, expect, it } from 'vitest';
import { DEFAULT_DAILY_PLAN, DEFAULT_PROFILE } from '../src/services/storage';
import { buildPlanningContext, ensureNextAction, prepareTodayPlan } from '../src/services/nextActionPlanner';
import type { Goal, AIMProject, PriorityTask } from '../src/types';

const profile = {...DEFAULT_PROFILE, onboardingCompleted:true, coreMission:'Finish a book'};
const goal: Goal = {id:'book',title:'Finish a book',why:'Publish creative work',category:'Creative Projects',targetDate:'2027-01-31',currentProgress:10,obstacles:[],milestones:[{id:'1',title:'Write outline',completed:true},{id:'2',title:'Draft first page',completed:false}],status:'active',createdAt:'2026-12-01'};
const project: AIMProject = {id:'p',name:'Book draft',goal:'Complete draft',purpose:'Publish',status:'active',phase:'draft',priority:1,progress:5,whatChanged:'',lastCompletedAction:'Open draft',blockers:[],nextAction:'Revise opening',collaborators:[],lastUpdated:'2026-12-01',notes:'',category:'Creative Projects'};
const plan = {...DEFAULT_DAILY_PLAN,date:'2026-12-27',availableHours:0.25};
const context = {profile, goals:[goal],projects:[]};
describe('next action planning', () => {
  it('automatically starts a new day with a concrete unfinished milestone and usable steps', () => {
    const next = prepareTodayPlan(plan, context);
    expect(next.priorityTasks).toHaveLength(1);
    expect(next.priorityTasks[0]).toMatchObject({task:'Work on Finish a book: Draft first page',completed:false,timeEstimate:'15m'});
    expect(next.priorityTasks[0].description).toContain('3. Save your work');
    expect(next.timeBlocks).toEqual([]);
    expect(prepareTodayPlan(next,context)).toBe(next);
  });
  it('uses the highest-priority active project with its saved next action', () => {
    const next = ensureNextAction(plan,{...context,projects:[{...project,id:'paused',status:'paused',priority:0},project]});
    expect(next.priorityTasks[0].task).toContain('Revise opening');
    expect(next.priorityTasks[0].task).not.toContain('Open draft');
  });
  it('does not erase or reopen completed work or duplicate existing actions', () => {
    const next = ensureNextAction(plan, context);
    const completed = {...next,priorityTasks:next.priorityTasks.map(t=>({...t,completed:true}))};
    expect(ensureNextAction(completed,context)).toBe(completed);
    const manual: PriorityTask = {id:'manual',task:'Call my editor',category:'Personal',timeEstimate:'10m',impact:'High',completed:false};
    const existing = {...plan,priorityTasks:[manual]};
    expect(prepareTodayPlan(existing,context)).toBe(existing);
    expect(ensureNextAction(existing,context)).toBe(existing);
  });
  it('respects limited capacity and does not plan work for a zero-hour day or an incomplete onboarding', () => {
    const short = ensureNextAction({...plan,availableHours:0.05},context);
    expect(short.priorityTasks[0].timeEstimate).toBe('3m');
    const zero = {...plan,availableHours:0};
    expect(prepareTodayPlan(zero,context)).toBe(zero);
    expect(prepareTodayPlan(plan,{...context,profile:{...profile,onboardingCompleted:false}})).toBe(plan);
  });
  it('provides a real goal-setting action rather than inventing goals when no direction is saved', () => {
    const next = prepareTodayPlan(plan,{profile:{...profile,coreMission:'',desiredIdentity:'',ninetyDayTrajectory:''},goals:[],projects:[]});
    expect(next.priorityTasks[0].task).toBe('Write one goal and its first action');
  });
  it('supplies only relevant real goals, incomplete milestones and project next actions to the AI', () => {
    const data = buildPlanningContext({...context,projects:[project],profile:{...profile,email:'private@example.org'}});
    expect(data.goals).toContain('Finish a book');
    expect(data.notes).toContain('Draft first page');
    expect(data.notes).toContain('Revise opening');
    expect(data.notes).not.toContain('Write outline');
    expect(data.notes).not.toContain('private@example.org');
  });
});
