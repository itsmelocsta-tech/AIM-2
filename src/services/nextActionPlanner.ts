import { AIM_CATEGORIES, type AIMCategory, type AIMProject, type DailyPlan, type Goal, type PriorityTask, type UserProfile } from '../types';

type PlanningContext = { profile: UserProfile; goals: Goal[]; projects: AIMProject[] };
const clean = (value?: string) => (value || '').trim().replace(/\s+/g, ' ').slice(0, 240);
const titleKey = (value: string) => clean(value).toLowerCase();
const activeGoals = (goals: Goal[]) => goals.filter(g => g.status === 'active' && g.currentProgress < 100 && clean(g.title));
const activeProjects = (projects: AIMProject[]) => projects.filter(p => p.status === 'active' && p.progress < 100 && clean(p.name)).sort((a,b) => a.priority - b.priority);
const category = (value?: string): AIMCategory => AIM_CATEGORIES.includes(value as AIMCategory) ? value as AIMCategory : 'Personal';

/** Send only planning-relevant saved context, never account identifiers or unrelated records. */
export function buildPlanningContext({profile, goals, projects}: PlanningContext) {
  const active = activeGoals(goals);
  const work = activeProjects(projects);
  const mission = clean(profile.coreMission) || clean(profile.ninetyDayTrajectory) || clean(profile.desiredIdentity);
  return {
    goals: [...active.map(g => clean(g.title)), ...work.map(p => clean(p.goal) || clean(p.name)), ...(mission ? [mission] : [])].filter(Boolean).slice(0, 20),
    notes: [
      mission && 'Saved direction: ' + mission,
      ...active.slice(0, 8).map(g => 'Goal: ' + clean(g.title) + '; unfinished milestones: ' +
        (g.milestones || []).filter(m => !m.completed && clean(m.title)).slice(0, 3).map(m => clean(m.title)).join('; ')),
      ...work.slice(0, 8).map(p => 'Active project: ' + clean(p.name) + '; saved next action: ' + clean(p.nextAction)),
    ].filter(Boolean).join('\n'),
  };
}

function concreteGoalStep(goal: Goal): { title: string; steps: string } {
  const name = clean(goal.title);
  switch (goal.category) {
    case 'Career': return {title: 'Find one relevant role for: ' + name, steps: '1. Open a reputable job board or employer site.\n2. Review one role against your requirements; record the employer, role and application link.\n3. Save the matched role or record why it was not a fit.'};
    case 'Creative Projects': return {title: 'Make one small draft for: ' + name, steps: '1. Open your existing project materials or a new draft.\n2. Choose one small section and create or revise it.\n3. Save the updated draft and note the next unfinished part.'};
    case 'Education': return {title: 'Complete one short learning activity for: ' + name, steps: '1. Open the relevant course or study material you already have.\n2. Work through one short lesson or example.\n3. Save a brief note showing what you learned.'};
    case 'Business': return {title: 'Create one working deliverable for: ' + name, steps: '1. Open your existing business notes or project draft.\n2. Choose one useful deliverable and draft a small part of it.\n3. Save the result and identify its next unfinished part.'};
    default: return {title: 'Define and begin the next small step for: ' + name, steps: '1. Open this saved goal in AIM and review what is still missing.\n2. Write a single safe, feasible action that fits your time and start the first part.\n3. Record what you completed or what blocked you; keep the next step in AIM.'};
  }
}

/**
 * On-device starter: no model, fabricated appointments, claims of progress,
 * or execution of instructions embedded in free-form notes. Existing work wins.
 */
export function ensureNextAction(plan: DailyPlan, context: PlanningContext): DailyPlan {
  if (!Number.isFinite(plan.availableHours) || plan.availableHours <= 0 || plan.priorityTasks.some(t => !t.completed)) return plan;
  const minutes = Math.min(15, Math.floor(plan.availableHours * 60));
  if (minutes < 1) return plan;
  const existing = new Set(plan.priorityTasks.map(t => titleKey(t.task)));
  const candidates: {id: string; title: string; steps: string; category: AIMCategory}[] = [];
  for (const p of activeProjects(context.projects)) {
    if (!clean(p.nextAction) || titleKey(p.nextAction) === titleKey(p.lastCompletedAction)) continue;
    candidates.push({id: 'project-' + p.id, title: 'Progress ' + clean(p.name) + ': ' + clean(p.nextAction), category: category(p.category),
      steps: '1. Open your saved project and review its next action.\n2. Select a safe, feasible piece you can complete in ' + minutes + ' minutes and work on it.\n3. Save the result or record the obstacle and next action in the project.'});
  }
  for (const g of activeGoals(context.goals)) {
    const milestone = (g.milestones || []).find(m => !m.completed && clean(m.title) && !existing.has(titleKey('Work on ' + clean(g.title) + ': ' + clean(m.title))));
    if (milestone) {
      candidates.push({id: 'milestone-' + g.id + '-' + milestone.id, title: 'Work on ' + clean(g.title) + ': ' + clean(milestone.title), category: category(g.category),
        steps: '1. Open the materials for this saved milestone.\n2. Identify the smallest safe piece that moves it forward and spend up to ' + minutes + ' minutes on that piece.\n3. Save your work or record the result in AIM; mark the milestone complete only if it is actually finished.'});
    } else if (!(g.milestones || []).length) {
      const step = concreteGoalStep(g);
      candidates.push({id: 'goal-' + g.id, ...step, category: category(g.category)});
    }
  }
  if (candidates.length === 0 && plan.priorityTasks.length === 0) {
    const direction = clean(context.profile.coreMission) || clean(context.profile.ninetyDayTrajectory) || clean(context.profile.desiredIdentity);
    candidates.push({id: 'direction', title: direction ? 'Choose one actionable milestone for: ' + direction : 'Write one goal and its first action',
      steps: '1. Open Goals in AIM.\n2. Write one specific outcome and an achievable initial milestone that fits your circumstances.\n3. Save the goal and its first action so AIM can plan around it.', category: 'Goals'});
  }
  const next = candidates.find(c => !existing.has(titleKey(c.title)) && !plan.priorityTasks.some(t => t.id === 'aim-next-' + plan.date + '-' + c.id));
  if (!next) return plan;
  const task: PriorityTask = {
    id: 'aim-next-' + plan.date + '-' + next.id, task: next.title, description: next.steps,
    category: next.category, timeEstimate: minutes + 'm', impact: 'High', completed: false,
  };
  return { ...plan, theme: 'One concrete next step', priorityTasks: [...plan.priorityTasks, task] };
}

/** Only create a daily starter after the signed-in user's onboarding, and never overwrite a saved plan. */
export function prepareTodayPlan(plan: DailyPlan, context: PlanningContext): DailyPlan {
  return context.profile.onboardingCompleted && plan.priorityTasks.length === 0 && plan.timeBlocks.length === 0
    ? ensureNextAction(plan, context) : plan;
}
