// Keep provider text and any malformed JSON fragments out of logs.
const invalid = (): never => { throw new Error('AI_INVALID_PLAN_SCHEMA'); };
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const fields = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  record(value) && keys.every(key => text(value[key]));
const itemArray = (value: unknown, check: (item: unknown) => boolean): value is unknown[] =>
  Array.isArray(value) && value.every(check);
function parse(value: string): Record<string, unknown> {
  let data: unknown;
  try { data = JSON.parse(value); } catch { return invalid(); }
  if (!record(data) || data.source === 'fallback') return invalid();
  return data;
}

export function parseDailyPlanResponse(value: string, morning: boolean, requiresTask = false) {
  const data = parse(value);
  if (morning) {
    if (!fields(data, ['theme', 'mindsetReminder']) ||
        !itemArray(data.topThreePriorityTasks, task => fields(task, ['task', 'description', 'category', 'timeEstimate', 'impact'])) ||
        !itemArray(data.timeBlocks, block => fields(block, ['time', 'title', 'details'])) ||
        data.topThreePriorityTasks.length > 3 ||
        (requiresTask && !data.topThreePriorityTasks.length) ||
        (!data.topThreePriorityTasks.length && data.timeBlocks.length)) return invalid();
  } else if (!fields(data, ['summary', 'closingThought']) ||
      !strings(data.winsAcknowledged) || !strings(data.patternsIdentified) || !strings(data.adjustmentsForTomorrow)) {
    return invalid();
  }
  return data;
}

// Reject one-liners on new onboarding generations before persisting a vague task.
const hasNumberedSteps = (value: unknown): boolean =>
  text(value) && (value.match(/(?:^|\n)\s*\d+[.)]\s+\S/g)?.length ?? 0) >= 3;
export function parseStartingPlanResponse(value: string, requireTaskSteps = false) {
  const data = parse(value);
  const { analysis, synthesizedProfile: profile, pathways, suggestedInitialGoals: goals, suggestedTodayTasks: tasks } = data;
  if (!fields(analysis, ['coreGapSummary', 'empoweringInsight']) ||
      !strings(analysis.hiddenStrengths) || !strings(analysis.primaryBottlenecks) ||
      !fields(profile, ['desiredIdentity', 'coreMission', 'primaryObstacle', 'ninetyDayTrajectory']) ||
      !strings(profile.topSkills) || !strings(profile.coreValues) ||
      !fields(data, ['recommendedOptionId', 'recommendedReason']) ||
      !Array.isArray(pathways) || pathways.length !== 3 ||
      !pathways.every(path => fields(path, ['id', 'title', 'tagline', 'pace', 'focus', 'whyItFits', 'projected30DayOutcome']) &&
        strings(path.actionPlan48h) && path.actionPlan48h.length > 0 &&
        strings(path.first7DaysMilestones) && strings(path.obstaclesNeutralized)) ||
      new Set(pathways.map(path => path.id)).size !== 3 ||
      !pathways.some(path => path.id === data.recommendedOptionId) ||
      !itemArray(goals, goal => fields(goal, ['title', 'category', 'why']) && strings(goal.milestones)) ||
      !itemArray(tasks, task => fields(task, ['task', 'category', 'timeEstimate', 'impact']) && (!requireTaskSteps || hasNumberedSteps(task.description)))) return invalid();
  return data;
}

/** This deliberately returns only a boolean; no provider text in diagnostics. */
export function acceptsPlanText(value: string, parser: (value: string) => unknown): boolean {
  try { parser(value); return true; } catch { return false; }
}
