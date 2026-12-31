import { DailyPlan, PriorityTask, TimeBlock } from '../types';

export const nextFinisherTask = (plan: DailyPlan): PriorityTask | undefined =>
  plan.priorityTasks.find((task) => !task.completed);

export const morningPlanContext = (notes: string, driftTrigger: string, protectiveRoutine: string): string =>
  [
    notes.trim(),
    driftTrigger.trim() && `Distraction the user identified: ${driftTrigger.trim()}`,
    protectiveRoutine.trim() && `Existing setup the user wants to keep: ${protectiveRoutine.trim()}`,
  ].filter(Boolean).join('\n');

export const reconcilePriorityTasks = (existing: PriorityTask[], generated: PriorityTask[]): PriorityTask[] => {
  const byTitle = new Map(existing.map((task) => [task.task.trim().toLocaleLowerCase(), task]));
  // A new plan must not silently erase work the person checked off or tasks they added.
  const seen = new Set<string>();
  const merged = generated.map((task) => {
    const key = task.task.trim().toLocaleLowerCase();
    seen.add(key);
    const previous = byTitle.get(key);
    return previous ? { ...task, id: previous.id, completed: previous.completed } : task;
  });
  return [...merged, ...existing.filter((task) => !seen.has(task.task.trim().toLocaleLowerCase()))];
};

export const reconcileTimeBlocks = (existing: TimeBlock[], generated: TimeBlock[]): TimeBlock[] => {
  const key = (block: TimeBlock) => `${block.time}|${block.title.trim().toLocaleLowerCase()}`;
  const bySlot = new Map(existing.map((block) => [key(block), block]));
  const seen = new Set<string>();
  const merged = generated.map((block) => {
    const slot = key(block);
    seen.add(slot);
    const previous = bySlot.get(slot);
    return previous ? { ...block, id: previous.id, completed: previous.completed } : block;
  });
  return [...merged, ...existing.filter((block) => !seen.has(key(block)))];
};

export const groundedEveningReflection = (
  plan: DailyPlan,
  notes: string,
  protectiveRoutine: string,
  response?: Record<string, unknown>
): NonNullable<DailyPlan['eveningReflection']> => {
  const completed = plan.priorityTasks.filter((task) => task.completed);
  const count = plan.priorityTasks.length;
  const realResponse = response && response.source !== 'fallback' ? response : null;
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && !!item.trim()) : [];
  const routine = protectiveRoutine.trim();
  const adjustments = strings(realResponse?.adjustmentsForTomorrow);
  if (routine && !adjustments.includes(routine)) adjustments.unshift(routine);

  return {
    summary: `You finished ${completed.length} of ${count} priority tasks today. Unfinished work can be revisited tomorrow.`,
    // The checked tasks are the only wins AIM can confirm. The AI cannot award imaginary ones.
    winsAcknowledged: completed.map((task) => task.task),
    patternsIdentified: strings(realResponse?.patternsIdentified),
    adjustmentsForTomorrow: adjustments,
    closingThought: typeof realResponse?.closingThought === 'string' && realResponse.closingThought.trim()
      ? realResponse.closingThought : 'One clear step is enough to begin again.',
    userNotes: notes.trim(),
  };
};

/** Keep completed work and the priorities the person explicitly chooses.
 * Legacy or user-added tasks are selected by default; known generated suggestions can be replaced.
 */
export const defaultRetainedTaskIds = (tasks: PriorityTask[]) => tasks
  .filter(task => !task.completed && !/^pt-\d+-\d+$|^aim-next-|^task-calibrated-/.test(task.id)).map(task => task.id);
const taskKey = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
export function regenerationContext(tasks: PriorityTask[], retainedIds: string[]) {
  const chosen = new Set(retainedIds);
  const done = tasks.filter(t => t.completed).map(t => t.task);
  const keep = tasks.filter(t => !t.completed && chosen.has(t.id)).map(t => t.task);
  const skip = tasks.filter(t => !t.completed && !chosen.has(t.id)).map(t => t.task);
  return [
    'Regenerate only the remainder of today. Respect the user’s current constraints.',
    done.length && 'Already completed (do not repeat): ' + JSON.stringify(done),
    keep.length && 'Already scheduled (do not duplicate): ' + JSON.stringify(keep),
    skip.length && 'Leave these priorities out today, including renamed versions: ' + JSON.stringify(skip),
  ].filter(Boolean).join('\n');
}
/** Parse conservative duration estimates; an unrecognized estimate must not silently consume zero time. */
export function taskMinutes(estimate: string): number | null {
  const text = estimate.trim().toLowerCase();
  const simple = /^(\d+(?:\.\d+)?)\s*(m(?:in(?:ute)?s?)?|h(?:r|our)?s?)$/.exec(text);
  if (!simple) return null;
  const minutes = Math.ceil(Number(simple[1]) * (simple[2].startsWith('h') ? 60 : 1));
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}
export function regeneratePriorities(existing: PriorityTask[], generated: PriorityTask[], retainedIds: string[], availableHours = 24) {
  const chosen = new Set(retainedIds);
  const retained = existing.filter(t => t.completed || chosen.has(t.id));
  // Even if the provider ignores the exclusion instructions, never restore an explicitly rejected title.
  const seen = new Set(existing.map(t => taskKey(t.task)));
  let remaining = Math.max(0, Math.floor(availableHours * 60));
  for (const t of retained.filter(t => !t.completed)) remaining -= taskMinutes(t.timeEstimate) ?? remaining;
  const fresh = generated.filter(t => {
    const key = taskKey(t.task);
    const minutes = taskMinutes(t.timeEstimate);
    if (!key || seen.has(key) || minutes === null || minutes > remaining) return false;
    remaining -= minutes;
    seen.add(key);
    return true;
  });
  return [...retained.filter(t => !t.completed), ...fresh, ...retained.filter(t => t.completed)];
}
