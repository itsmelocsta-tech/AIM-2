import { describe, it, expect } from 'vitest';
import { addCalendarDays, applyMilestoneProgress, buildFuturePlans, localMorningSlot } from '../src/services/futurePlanning';
import type { DailyPlan, Goal } from '../src/types';
const source: DailyPlan = {date:'2026-12-31',theme:'Art',energyLevel:8,availableHours:1,notes:'',mindsetReminder:'',
  priorityTasks:[{id:'a',task:'Finish drawing',category:'Personal',timeEstimate:'30m',impact:'High',completed:true},
    {id:'b',task:'Scan finished pages',category:'Personal',timeEstimate:'30m',impact:'High',completed:false}],timeBlocks:[]};
const goal: Goal = {id:'g',title:'Finish book',why:'Art',category:'Personal',targetDate:'2027-01-30',currentProgress:0,obstacles:[],createdAt:'2026-12-31',status:'active',
  milestones:[{id:'1',title:'Finish drawing',completed:true},{id:'2',title:'Print sample',completed:false},{id:'3',title:'Review sample',completed:false}]};
describe('automatic future plans',()=>{
  it('uses local 5 AM, including DST and date rollover',()=>{
    expect(localMorningSlot(new Date('2026-12-09T10:59:00Z'),'America/Chicago').due).toBe(false);
    expect(localMorningSlot(new Date('2026-12-09T11:00:00Z'),'America/Chicago').due).toBe(true);
    expect(localMorningSlot(new Date('2026-03-08T10:00:00Z'),'America/Chicago').due).toBe(true);
    expect(addCalendarDays('2026-12-31',1)).toBe('2027-01-01');
  });
  it('projects 30 real dates, never repeats completed work, and respects available hours',()=>{
    const plans=buildFuturePlans(source,[goal],'2027-01-01');
    expect(plans).toHaveLength(30);
    expect(plans.flatMap(p=>p.priorityTasks.map(t=>t.task))).toEqual(['Scan finished pages','Print sample','Review sample']);
    expect(plans[0].priorityTasks.map(t=>t.timeEstimate)).toEqual(['30m','30m']);
    expect(plans[0].timeBlocks[0].time).toBe('09:00 - 09:30');
    expect(plans[29].date).toBe('2027-01-30');
    expect(buildFuturePlans({...source,availableHours:0},[goal],'2027-01-01',1)[0].priorityTasks).toEqual([]);
  });
  it('marks only the explicitly linked milestone complete',()=>{
    const plan=buildFuturePlans({...source,priorityTasks:[]},[goal],'2027-01-01',1)[0];
    const next={...plan,priorityTasks:plan.priorityTasks.map((t,i)=>({...t,completed:i===0}))};
    const updated=applyMilestoneProgress([goal],plan,next);
    expect(updated[0].milestones[1].completed).toBe(true);
    expect(updated[0].milestones[2].completed).toBe(false);
    expect(goal.milestones[1].completed).toBe(false);
  });
  it('recalculates after a progress update without changing the original',()=>{
    const updated={...source,priorityTasks:source.priorityTasks.map(t=>({...t,completed:true}))};
    expect(buildFuturePlans(updated,[goal],'2027-01-01',1)[0].priorityTasks[0].task).toBe('Print sample');
    expect(source.priorityTasks[1].completed).toBe(false);
  });
});
