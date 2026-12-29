import type { AIMProject, DailyPlan, Goal, PriorityTask } from '../types';

export function addCalendarDays(date: string, days: number): string {
  const value = new Date(date + 'T12:00:00Z');
  if (!Number.isFinite(value.getTime())) throw new Error('Invalid plan date');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function localMorningSlot(now: Date, timeZone: string): { localDate: string; due: boolean } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return { localDate: parts.year + '-' + parts.month + '-' + parts.day, due: Number(parts.hour) >= 5 };
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const toMinutes = (value: string) => {
  const hours = /(\d+(?:\.\d+)?)\s*h/i.exec(value || '');
  const mins = /(\d+)\s*m/i.exec(value || '');
  return Math.min(180, Math.max(15, Math.round((hours ? Number(hours[1]) * 60 : 0) + (mins ? Number(mins[1]) : 0) || 45)));
};
const clock = (value: number) => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');

/** A reproducible, non-billable forecast of saved work, never invented achievements. */
export function buildFuturePlans(source: DailyPlan, goals: Goal[], startDate: string, days = 30, projects: AIMProject[] = []): DailyPlan[] {
  const seen = new Set(source.priorityTasks.filter(t => t.completed).map(t => norm(t.task)));
  const queue: PriorityTask[] = [];
  const enqueue = (t: PriorityTask) => {
    if (!t.task?.trim() || seen.has(norm(t.task))) return;
    seen.add(norm(t.task));
    queue.push({ ...t, completed: false });
  };
  const closedMilestones = new Set(goals.flatMap(g => (g.milestones || []).flatMap((m, i) => typeof m === 'string' ? (g.status === 'completed' ? ['goal-' + g.id + '-' + i] : []) : (m.completed || g.status === 'completed' ? ['goal-' + g.id + '-' + (m.id || i)] : []))));
  for (const task of source.priorityTasks) {
    if (!task.completed && !closedMilestones.has(task.id)) enqueue(task);
  }
  for (const project of projects.filter(p => p.status === 'active' && p.nextAction?.trim() && norm(p.nextAction) !== norm(p.lastCompletedAction || '')).sort((a,b) => a.priority - b.priority)) {
    enqueue({ id: 'project-next-' + project.id, task: 'Progress ' + project.name + ': ' + project.nextAction, category: 'Creative Projects',
      timeEstimate: '30m', impact: 'High', completed: false,
      description: 'Open the saved project, work on the stated next action, and record the result or blocker.' });
  }
  const activeGoals = goals.filter(g => g.status === 'active' || g.status === 'recalculating');
  for (const goal of activeGoals) {
    for (const [index, milestone] of (goal.milestones || []).entries()) {
      // Older saved onboarding plans used strings instead of milestone objects.
      const title = typeof milestone === 'string' ? milestone : milestone?.title;
      if (!title?.trim() || (typeof milestone !== 'string' && milestone.completed)) continue;
      const id = typeof milestone === 'string' ? String(index) : milestone.id || String(index);
      enqueue({ id: 'goal-' + goal.id + '-' + id, task: title, category: goal.category,
        timeEstimate: '45m', impact: 'High', completed: false,
        description: '1. Open your saved goal "' + goal.title + '".\n2. Work on this milestone for a focused session; record what you actually finish.\n3. Save the result and mark the milestone complete only when it is finished.' });
    }
    if (!(goal.milestones || []).length) enqueue({
      id: 'goal-' + goal.id + '-next', task: 'Choose the next action for ' + goal.title,
      description: '1. Open the saved goal and review your reason for pursuing it.\n2. Write one specific action you can finish with your current resources.\n3. Save it as a priority in AIM.',
      category: goal.category, timeEstimate: '15m', impact: 'High', completed: false,
    });
  }
  const hours = Number.isFinite(source.availableHours) ? Math.min(12, Math.max(0, source.availableHours)) : 8;
  const capacity = Math.floor(hours * 60);
  return Array.from({ length: Math.min(31, Math.max(0, days)) }, (_, index) => {
    const date = addCalendarDays(startDate, index);
    const priorityTasks: PriorityTask[] = [];
    let remaining = capacity;
    while (queue.length && priorityTasks.length < 3 && remaining >= 15) {
      const candidate = queue.shift()!;
      const duration = Math.min(toMinutes(candidate.timeEstimate), remaining);
      priorityTasks.push({ ...candidate, timeEstimate: duration + 'm', ...(duration < toMinutes(candidate.timeEstimate) ? { description: (candidate.description || 'Work on the saved task.') + '\nThis is a shorter focus session; mark the task complete only after its actual finish line.' } : {}) });
      remaining -= duration;
    }
    let cursor = 9 * 60;
    const timeBlocks = priorityTasks.map(task => {
      const duration = toMinutes(task.timeEstimate);
      const start = cursor;
      cursor += duration;
      const block = { id: date + '-block-' + task.id, title: task.task,
        details: task.description || 'Open the saved task, take the next concrete step, and record what you finished.',
        time: clock(start) + ' - ' + clock(cursor), completed: false };
      cursor += 15;
      return block;
    });
    return { date, theme: priorityTasks.length ? 'Move toward your goals' : 'Room to adjust',
      energyLevel: source.energyLevel, availableHours: hours, priorityTasks, timeBlocks,
      mindsetReminder: 'One meaningful step at a time.', notes: '' };
  });
}

/** Only explicit completion of a task linked to a milestone updates that milestone. */
export function applyMilestoneProgress(goals: Goal[], previous: DailyPlan, next: DailyPlan): Goal[] {
  const before = new Map(previous.priorityTasks.map(t => [t.id,t.completed]));
  const changed = new Map(next.priorityTasks.filter(t=>before.has(t.id) && before.get(t.id)!==t.completed).map(t=>[t.id,t.completed]));
  if (!changed.size) return goals;
  let any = false;
  const updated = goals.map(goal => {
    let matched = false;
    const milestones = (goal.milestones || []).map(m => {
      if (typeof m === 'string') return m;
      const value = changed.get('goal-' + goal.id + '-' + m.id);
      if (value === undefined || m.completed === value) return m;
      matched = true;
      return {...m,completed:value};
    });
    if (!matched) return goal;
    any = true;
    const progress = Math.round(milestones.filter(m=>typeof m !== 'string' && m.completed).length / milestones.length * 100);
    return {...goal,milestones,currentProgress:progress,status:progress===100?'completed' as const:'active' as const};
  });
  return any ? updated : goals;
}
