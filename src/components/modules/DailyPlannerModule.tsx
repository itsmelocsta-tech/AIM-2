import { VoiceTextarea, VoiceInput } from '../common/VoiceTextField';
import { plainPlanLabel } from '../../utils/planLanguage';
import { addCalendarDays, buildFuturePlans } from '../../services/futurePlanning';
import { getDailyWisdom } from '../../services/dailyWisdom';
import React, { useState } from 'react';
import {
  Calendar,
  Sun,
  CheckCircle2,
  Clock,
  Sparkles,
  Zap,
  Cloud,
  ChevronRight,
  Plus,
  RefreshCw,
  Layers,
  BarChart2,
  GitCommit,
  CheckSquare,
  Flame,
  Target,
} from 'lucide-react';
import { DailyPlan, PriorityTask, TimeBlock, UserProfile, Goal, AIMProject } from '../../types';
import { api, PlanGenerationError } from '../../services/api';
import { AuthenticationError } from '../../services/authenticatedFetch';
import { buildPlanningContext, ensureNextAction } from '../../services/nextActionPlanner';
import { driveService } from '../../services/driveService';
import { ensureDetailedTaskGuidance } from '../../utils/taskGuidance';
import { morningPlanContext, nextFinisherTask, defaultRetainedTaskIds, regenerationContext, regeneratePriorities } from '../../services/finishingWorkflow';

interface DailyPlannerProps {
  dailyPlan: DailyPlan;
  userProfile: UserProfile;
  goals: Goal[];
  projects?: AIMProject[];
  onSaveGeneratedPlan?: (plan: DailyPlan) => Promise<boolean>;
  onOpenCheckIn?: () => void;
  onUpdatePlan: (plan: DailyPlan) => void;
  onUpdateProfile: (profile: UserProfile) => void;
  onToast: (msg: string) => void;
}

type PlannerHorizon = 'today' | 'tomorrow' | 'weekly' | 'monthly' | 'timeline';

export const DailyPlannerModule: React.FC<DailyPlannerProps> = ({
  dailyPlan,
  userProfile,
  goals,
  projects = [],
  onSaveGeneratedPlan,
  onOpenCheckIn,
  onUpdatePlan,
  onUpdateProfile,
  onToast,
}) => {
  const [plannerHorizon, setPlannerHorizon] = useState<PlannerHorizon>('today');
  const forecast = React.useMemo(() => buildFuturePlans(dailyPlan, goals, addCalendarDays(dailyPlan.date, 1), 30, projects), [dailyPlan, goals, projects]);
  const [activeMode, setActiveMode] = useState<'plan' | 'morning_align'>('plan');
  const [energyLevel, setEnergyLevel] = useState(dailyPlan?.energyLevel ?? 8);
  const [availableHours, setAvailableHours] = useState(dailyPlan?.availableHours ?? 8);
  const [morningNotes, setMorningNotes] = useState('');
  const [retainedIds, setRetainedIds] = useState<string[]>([]);
  const openRegeneration = () => {
    setEnergyLevel(dailyPlan.energyLevel);
    setAvailableHours(dailyPlan.availableHours);
    setRetainedIds(defaultRetainedTaskIds(dailyPlan.priorityTasks));
    setActiveMode('morning_align');
  };
  const [driftTrigger, setDriftTrigger] = useState(userProfile.finishingSystem?.driftTrigger || '');
  const protectiveRoutine = userProfile.finishingSystem?.protectiveRoutine || '';
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);

  // New task input
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const finisherTask = nextFinisherTask(dailyPlan);
  const [startedTaskId, setStartedTaskId] = useState<string | null>(null);
  const nextStepsHeading = React.useRef<HTMLHeadingElement>(null);
  const showNextSteps = Boolean(finisherTask && startedTaskId === finisherTask.id);
  React.useEffect(() => {
    if (showNextSteps) nextStepsHeading.current?.focus();
  }, [showNextSteps]);
  const wisdom = getDailyWisdom(dailyPlan, goals);

  const saveFinishingSystem = () => {
    const finishingSystem = { driftTrigger: driftTrigger.trim(), protectiveRoutine: protectiveRoutine.trim() };
    if (finishingSystem.driftTrigger !== (userProfile.finishingSystem?.driftTrigger || '') ||
        finishingSystem.protectiveRoutine !== (userProfile.finishingSystem?.protectiveRoutine || '')) {
      onUpdateProfile({ ...userProfile, finishingSystem });
    }
  };

  // Toggle task completion
  const handleToggleTask = (taskId: string) => {
    if (startedTaskId === taskId) setStartedTaskId(null);
    const updatedTasks = dailyPlan.priorityTasks.map((t) =>
      t.id === taskId ? { ...t, completed: !t.completed } : t
    );
    const updated = { ...dailyPlan, priorityTasks: updatedTasks };
    onUpdatePlan(updated);
  };

  // Toggle timeblock completion
  const handleToggleBlock = (blockId: string) => {
    const updatedBlocks = dailyPlan.timeBlocks.map((b) =>
      b.id === blockId ? { ...b, completed: !b.completed } : b
    );
    const updated = { ...dailyPlan, timeBlocks: updatedBlocks };
    onUpdatePlan(updated);
  };

  // Add custom task
  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;

    const newTask: PriorityTask = {
      id: 'pt-' + Date.now(),
      task: newTaskTitle.trim(),
      description: ensureDetailedTaskGuidance(newTaskTitle.trim()),
      category: 'Business',
      timeEstimate: '45m',
      impact: 'High',
      completed: false,
    };

    onUpdatePlan({
      ...dailyPlan,
      priorityTasks: [...dailyPlan.priorityTasks, newTask],
    });
    setNewTaskTitle('');
    onToast('Priority task added to today’s plan.');
  };

  // Run morning planning. Preserve actual work even if the AI service is unavailable.
  const handleGenerateMorningPlan = async () => {
    setIsGenerating(true);
    const context = { profile: userProfile, goals, projects };
    const planning = buildPlanningContext(context);
    const basePlan: DailyPlan = {
      ...dailyPlan, energyLevel, availableHours,
      notes: morningNotes.trim() || dailyPlan.notes,
    };
    // Never write optional undefined fields to Firestore.
    if (basePlan.eveningReflection === undefined) delete basePlan.eveningReflection;
    const finish = async (plan: DailyPlan, message: string) => {
      saveFinishingSystem();
      setActiveMode('plan');
      if (onSaveGeneratedPlan) {
        const synced = await onSaveGeneratedPlan(plan);
        onToast(synced ? message : message + ' Kept on this device; cloud sync not confirmed.');
      } else {
        onUpdatePlan(plan);
        onToast(message);
      }
    };
    const fallback = async () => {
      if (morningNotes.trim() || dailyPlan.priorityTasks.some(t => !t.completed)) {
        onToast('AIM could not regenerate your plan. Your existing plan is unchanged. Please try again.');
        return;
      }
      const next = ensureNextAction(basePlan, context);
      const hasAction = next.priorityTasks.some(t => !t.completed);
      await finish(next, hasAction
        ? 'AI is unavailable. Your next step is ready from your saved goals and tasks.'
        : 'AI is unavailable. Your completed work is preserved; no new task was added.');
    };
    try {
      if (availableHours === 0) {
        await finish(basePlan, 'No new work planned. Your existing tasks are preserved.');
        return;
      }
      let planData;
      try {
        planData = await api.generateDailyPlan({
          type: 'morning', energyLevel, availableHours,
          goals: planning.goals,
          dayNotes: [morningPlanContext(morningNotes, driftTrigger, protectiveRoutine), planning.notes, regenerationContext(dailyPlan.priorityTasks, retainedIds), 'Current local time: ' + new Date().toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})].filter(Boolean).join('\n'),
        });
      } catch (error) {
        if (error instanceof AuthenticationError) {
          onToast('Please sign in again to generate your plan.');
          return;
        }
        if (error instanceof PlanGenerationError && error.status < 500 && error.status !== 429) {
          onToast(error.status === 422 ? 'AIM could not safely process this request. Please revise your notes.' : 'AIM could not accept this request. Check your settings and try again.');
          return;
        }
        await fallback();
        return;
      }
      const generatedTasks: PriorityTask[] = planData?.source !== 'fallback' &&
        Array.isArray(planData?.topThreePriorityTasks)
        ? planData.topThreePriorityTasks
          .filter((t: any) => typeof t?.task === 'string' && t.task.trim())
          .map((t: any, idx: number) => ({
            id: 'pt-' + idx + '-' + Date.now(), task: t.task.trim(),
            description: ensureDetailedTaskGuidance(t.task, t.description),
            category: t.category || 'Business', timeEstimate: t.timeEstimate || '60m',
            impact: t.impact || 'High', completed: false,
          })) : [];
      if (!generatedTasks.length) {
        await fallback();
        return;
      }
      const generatedBlocks: TimeBlock[] = Array.isArray(planData.timeBlocks) ? planData.timeBlocks
        .filter((b: any) => typeof b?.title === 'string' && b.title.trim())
        .map((b: any, idx: number) => ({
          id: 'tb-' + idx + '-' + Date.now(), time: b.time || '', title: b.title.trim(),
          details: ensureDetailedTaskGuidance(b.title, b.details), completed: false,
        })) : [];
      const priorities = regeneratePriorities(dailyPlan.priorityTasks, generatedTasks, retainedIds, availableHours);
      if (!priorities.some(t => !t.completed && generatedTasks.some(g => g.id === t.id))) {
        onToast('AIM did not suggest a different feasible task. Your previous plan is unchanged. Try adding more detail about what you want to do.');
        return;
      }
      const priorityTitles = new Set(priorities.filter(t => !t.completed).map(t => t.task.trim().toLowerCase()));
      const keptBlocks = dailyPlan.timeBlocks.filter(b => b.completed || priorityTitles.has(b.title.trim().toLowerCase()));
      const blockedTitles = new Set([...dailyPlan.priorityTasks, ...generatedTasks].filter(t => !priorityTitles.has(t.task.trim().toLowerCase())).map(t => t.task.trim().toLowerCase()));
      const blockKeys = new Set(keptBlocks.map(b => b.time + '|' + b.title.trim().toLowerCase()));
      const newPlan: DailyPlan = {
        ...basePlan,
        theme: planData.theme || dailyPlan.theme,
        priorityTasks: priorities,
        timeBlocks: [...keptBlocks, ...generatedBlocks.filter(b => !blockedTitles.has(b.title.trim().toLowerCase()) && !blockKeys.has(b.time + '|' + b.title.trim().toLowerCase()))],
        mindsetReminder: planData.mindsetReminder || dailyPlan.mindsetReminder,
      };
      await finish(newPlan, newPlan.priorityTasks.some(t => !t.completed)
        ? 'Today’s plan is ready. Start with one task you can finish.'
        : 'Your completed work is preserved. No new unfinished task was generated.');
    } catch {
      onToast('Your plan could not be saved. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  // Sync Daily Plan to Google Drive
  const handleSyncToDrive = async () => {
    setIsSyncingDrive(true);
    const content = `# AIM Daily Plan - ${dailyPlan.date}\n\n**Focus Theme:** ${plainPlanLabel(dailyPlan.theme)}\n**Energy Level:** ${dailyPlan.energyLevel}/10\n**A reminder for today:** ${wisdom.reflection} — ${wisdom.author}, ${wisdom.work} (paraphrased teaching)\n\n${wisdom.application}\n\n## Top Priority Tasks\n${dailyPlan.priorityTasks
      .map((t) => `- [${t.completed ? 'x' : ' '}] **${t.task}** (${t.category}, ${t.timeEstimate}, Impact: ${t.impact})`)
      .join('\n')}\n\n## Time Blocks\n${dailyPlan.timeBlocks
      .map((b) => `- [${b.completed ? 'x' : ' '}] **${b.time}** - ${b.title} (${b.details})`)
      .join('\n')}\n\n${
      dailyPlan.eveningReflection
        ? `## Evening Reflection & Recalculation\n**Summary:** ${dailyPlan.eveningReflection.summary}\n**Wins:**\n${dailyPlan.eveningReflection.winsAcknowledged
            .map((w) => `- ${w}`)
            .join('\n')}\n**Adjustments for Tomorrow:**\n${dailyPlan.eveningReflection.adjustmentsForTomorrow
            .map((a) => `- ${a}`)
            .join('\n')}\n`
        : ''
    }\n---\n*Synced from AIM Life Operating System.*`;

    try {
      const res = await driveService.exportDocumentToDrive({
        title: `AIM Daily Plan - ${dailyPlan.date}`,
        content,
      });
      if (res.success) {
        onToast('Daily Plan synced directly to Google Drive!');
      }
    } catch (e) {
      onToast('Error syncing to Drive');
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const completedTasksCount = dailyPlan.priorityTasks.filter((t) => t.completed).length;
  // Present the same saved tasks in actionable order without changing their persisted order.
  const otherTasks = [...dailyPlan.priorityTasks.filter(t => !t.completed && t.id !== finisherTask?.id), ...dailyPlan.priorityTasks.filter(t => t.completed)];
  const completionControl = (task: PriorityTask) => <button type="button" role="checkbox" aria-checked={task.completed} aria-label={`${task.task}, ${task.completed ? 'done' : 'not done'}`} onClick={() => handleToggleTask(task.id)} className={`shrink-0 min-h-11 rounded-xl border px-3 py-2 inline-flex items-center justify-center gap-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300 ${task.completed ? 'border-emerald-600 text-emerald-300' : 'border-slate-600 text-white hover:bg-slate-800'}`}><CheckCircle2 aria-hidden="true" className="w-4 h-4" />{task.completed ? 'Done' : 'Mark done'}</button>;

  return (
    <div id="daily-planner-module" className="space-y-4 sm:space-y-6 animate-fadeIn">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-md">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Calendar className="w-5 h-5 text-indigo-400" />
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Today’s Plan
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            <time dateTime={dailyPlan.date}>{new Date(dailyPlan.date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })}</time> · <strong className="text-indigo-200 font-medium">{plainPlanLabel(dailyPlan.theme)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            onClick={openRegeneration}
            disabled={isGenerating}
            className="flex-1 sm:flex-none min-h-11 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
            <span>Regenerate daily plan</span>
          </button>

          <button
            onClick={handleSyncToDrive}
            disabled={isSyncingDrive}
            className="min-w-11 min-h-11 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 inline-flex items-center justify-center"
            title="Sync Plan to Google Drive"
            aria-label="Sync plan to Google Drive"
          >
            <Cloud className="w-4 h-4 text-emerald-400" />
          </button>
        </div>
      </div>

      {/* Morning check-inment Modal / Drawer */}
      {activeMode === 'morning_align' && (
        <div className="bg-slate-900 border border-amber-500/50 rounded-2xl p-6 shadow-2xl space-y-5 animate-fadeIn">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Sun className="w-5 h-5 text-amber-400" />
              <h3 className="text-base font-bold text-white">Regenerate today’s plan</h3>
            </div>
            <button onClick={() => setActiveMode('plan')} disabled={isGenerating} className="text-xs text-slate-400 hover:text-slate-200">
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Current Energy Level (1-10): <strong className="text-amber-400">{energyLevel}</strong>
              </label>
              <input
                type="range"
                min="1"
                max="10"
                disabled={isGenerating}
                value={energyLevel ?? 8}
                onChange={(e) => setEnergyLevel(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Hours you have left today: <strong className="text-indigo-400">{availableHours} hrs</strong>
              </label>
              <input
                type="range"
                min="0"
                max="14"
                step="0.25"
                aria-label="Available productive hours"
                disabled={isGenerating}
                value={availableHours ?? 8}
                onChange={(e) => setAvailableHours(Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="aim-regenerate-notes" className="block text-xs font-medium text-slate-300 mb-1">
              What do you want to accomplish instead? What is not possible today?
            </label>
            <VoiceTextarea
              id="aim-regenerate-notes"
              rows={3}
              disabled={isGenerating}
              value={morningNotes || ''}
              onChange={(e) => setMorningNotes(e.target.value)}
              placeholder="e.g. I have 30 minutes, can work from home, and want to finish my draft. No calls today."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <label htmlFor="drift-trigger" className="block text-xs font-medium text-slate-300 mb-1">
              Drifter: What tends to pull you away from finishing? (optional)
            </label>
            <VoiceInput
              id="drift-trigger"
              type="text"
              disabled={isGenerating}
              value={driftTrigger}
              onChange={(e) => setDriftTrigger(e.target.value)}
              placeholder="e.g. Checking messages before I finish the draft"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
            {protectiveRoutine && <p className="mt-2 text-xs text-amber-200 break-words">Your existing setup: {protectiveRoutine}</p>}
          </div>

          {dailyPlan.priorityTasks.some(t => !t.completed) && <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-200">Keep these tasks today</legend>
            <p className="text-xs text-slate-300">Uncheck tasks that no longer fit. Completed work stays in your plan.</p>
            {dailyPlan.priorityTasks.filter(t => !t.completed).map(t => <label key={t.id} className="flex items-center gap-3 min-h-11 text-sm text-slate-200 break-words">
              <input type="checkbox" checked={retainedIds.includes(t.id)} disabled={isGenerating} onChange={e => setRetainedIds(ids => e.target.checked ? [...ids, t.id] : ids.filter(id => id !== t.id))} />
              <span>{t.task}</span>
            </label>)}
          </fieldset>}
          <div className="flex justify-end gap-3">
            <button
              onClick={() => setActiveMode('plan')}
              disabled={isGenerating}
              className="px-4 py-2 rounded-lg bg-slate-800 text-xs font-medium text-slate-300 hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              onClick={handleGenerateMorningPlan}
              disabled={isGenerating}
              className="px-5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs flex items-center gap-2 shadow-md transition-all"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isGenerating ? 'Regenerating…' : 'Regenerate my plan'}</span>
            </button>
          </div>
        </div>
      )}

      <nav aria-label="Plan horizon" className="grid grid-cols-3 sm:grid-cols-5 gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
        {(['today', 'tomorrow', 'weekly', 'monthly', 'timeline'] as const).map(horizon => (
          <button key={horizon} type="button" aria-pressed={plannerHorizon === horizon} onClick={() => setPlannerHorizon(horizon)}
            className={`min-w-0 min-h-11 px-2 py-2 rounded-lg text-sm font-semibold transition-all ${plannerHorizon === horizon ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'}`}>
            {horizon === 'today' ? 'Today' : horizon[0].toUpperCase() + horizon.slice(1)}
          </button>
        ))}
      </nav>

      {/* HORIZON VIEW: TODAY — priorities immediately after the horizon selector. */}
      {plannerHorizon === 'today' && (
        <div className="space-y-6 animate-fadeIn" data-testid="todays-plan-content">
            <section aria-labelledby="today-priority-heading" className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-md space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="today-priority-heading" className="text-base sm:text-lg font-bold text-white">Here’s what we’re doing today</h2>
                <span className="text-sm text-emerald-300" aria-live="polite">{completedTasksCount} of {dailyPlan.priorityTasks.length} finished</span>
              </div>
              {finisherTask ? <article data-testid="next-action-card" className="min-w-0 rounded-2xl bg-slate-950/80 border border-indigo-500/50 p-4 sm:p-6 space-y-3 shadow-sm">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-indigo-200">Your next move</h3>
                  <p className="text-xl sm:text-2xl font-bold leading-tight break-words text-white">{finisherTask.task}</p>
                  <p className="text-sm text-slate-300">{[finisherTask.timeEstimate, finisherTask.category].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" aria-expanded={showNextSteps} aria-controls="aim-next-action-steps"
                    onClick={() => setStartedTaskId(showNextSteps ? null : finisherTask.id)}
                    className="flex-1 sm:flex-none min-h-12 min-w-0 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300">
                    {showNextSteps ? 'Hide steps' : 'Start task'}
                  </button>
                  {completionControl(finisherTask)}
                </div>
                <div id="aim-next-action-steps" hidden={!showNextSteps} className="rounded-xl bg-slate-900/80 border border-slate-700 p-4 space-y-2">
                  <h4 ref={nextStepsHeading} tabIndex={-1} className="text-sm font-semibold text-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300">How to get started</h4>
                  <p className="text-sm text-slate-200 whitespace-pre-line break-words leading-relaxed">{ensureDetailedTaskGuidance(finisherTask.task, finisherTask.description)}</p>
                </div>
              </article> : <div className="rounded-2xl border border-slate-700 bg-slate-950/60 p-4 space-y-1">
                <h3 className="text-base font-semibold text-white">{dailyPlan.priorityTasks.length ? 'You finished today’s priorities.' : 'Ready for your first step?'}</h3>
                <p className="text-sm text-slate-300">{dailyPlan.priorityTasks.length ? 'Take the win. You can check in or add another task if you need to.' : 'Regenerate your daily plan or add one meaningful task below.'}</p>
              </div>}
              {/* A shortcut opens the dedicated conversational Check-In; no second form on this screen. */}
              {onOpenCheckIn && <button type="button" onClick={onOpenCheckIn} aria-label="Check-In" data-testid="planner-check-in-shortcut" className="w-full min-h-11 inline-flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-sm font-semibold text-slate-200 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300">
                <span>Check-In</span><span className="flex items-center gap-2 text-slate-300 font-normal">Tell AIM what changed <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" /></span>
              </button>}
              {otherTasks.length > 0 && <div data-testid="other-priorities" className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-300">Other priorities</h3>
                {otherTasks.map(t => <article key={t.id} className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 justify-between">
                    <div className="min-w-0 flex-1">
                      <p className={`text-base font-semibold break-words ${t.completed ? 'line-through text-slate-400' : 'text-white'}`}>{t.task}</p>
                      <p className="text-sm text-slate-300">{[t.timeEstimate,t.category].filter(Boolean).join(' · ')}</p>
                    </div>
                    {completionControl(t)}
                  </div>
                  {!t.completed && <details className="text-sm text-slate-200"><summary className="cursor-pointer min-h-11 flex items-center text-indigo-200 font-medium">Action steps</summary><p className="whitespace-pre-line break-words leading-relaxed pl-1 pb-2">{ensureDetailedTaskGuidance(t.task, t.description)}</p></details>}
                </article>)}
              </div>}
              {/* Quick Task Add */}
              <form onSubmit={handleAddTask} className="flex gap-2 pt-2 border-t border-slate-800">
                <VoiceInput
                  type="text"
                  value={newTaskTitle || ''}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  aria-label="Add a priority task"
                  placeholder="Add a priority task…"
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  className="min-h-11 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm font-semibold"
                >
                  Add
                </button>
              </form>
            </section>
            <section aria-labelledby="daily-wisdom-heading" className="bg-gradient-to-br from-indigo-950/60 to-slate-900 border border-indigo-900/40 rounded-2xl p-5 shadow-sm space-y-2">
              <h3 id="daily-wisdom-heading" className="text-base font-semibold text-indigo-200">A reminder for today</h3>
              <p className="text-sm text-indigo-200 leading-relaxed">{wisdom.reflection}</p>
              <p className="text-xs text-slate-300"><strong>{wisdom.author}</strong> · <a href={wisdom.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{wisdom.work}</a> · Paraphrased teaching</p>
              <p className="text-sm text-indigo-200 leading-relaxed"><strong>Put it into practice:</strong> {wisdom.application}</p>
            </section>
            <section aria-label="Notice distractions, finish a step, make it easier" className="bg-slate-900 border border-indigo-800/60 rounded-2xl p-5 space-y-3 shadow-md">
              <h3 className="text-sm font-bold text-white">Notice, finish, make it easier</h3>
              <p className="text-xs text-slate-300 leading-relaxed break-words">
                <strong className="text-amber-300">What pulls you away:</strong>{' '}
                {userProfile.finishingSystem?.driftTrigger || 'Use Regenerate daily plan to name what pulls you away. You can always start again.'}
              </p>
              <p className="text-xs text-slate-300 leading-relaxed break-words">
                <strong className="text-emerald-300">Finish one thing:</strong>{' '}
                {finisherTask ? finisherTask.task : dailyPlan.priorityTasks.length
                  ? `All ${completedTasksCount} priorities checked off. Take that win with you.`
                  : 'Add one concrete priority above, then check it off when it is actually done.'}
              </p>
              <p className="text-xs text-slate-300 leading-relaxed break-words">
                <strong className="text-indigo-300">Make it easier:</strong>{' '}
                {userProfile.finishingSystem?.protectiveRoutine || 'Pick one thing that will make tomorrow’s first step easier.'}
              </p>
            </section>
        </div>
      )}

      {(plannerHorizon === 'tomorrow' || plannerHorizon === 'weekly' || plannerHorizon === 'monthly') && (
        <section aria-label="Upcoming plan" className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4 animate-fadeIn">
          <h3 className="text-base font-bold text-white">{plannerHorizon === 'tomorrow' ? "Tomorrow's plan" : plannerHorizon === 'weekly' ? 'Your next 7 days' : 'Your next 30 days'}</h3>
          <p className="text-xs text-slate-400">Suggested from your saved goals and unfinished work. AIM adjusts this outlook as you make progress.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {forecast.slice(0, plannerHorizon === 'tomorrow' ? 1 : plannerHorizon === 'weekly' ? 7 : 30).map(day => (
              <article key={day.date} data-testid="forecast-day" className="min-w-0 p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-3">
                <h4 className="text-sm font-semibold text-white"><time dateTime={day.date}>{new Date(day.date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</time></h4>
                {day.priorityTasks.length ? <ul className="space-y-2">{day.priorityTasks.map(task => (
                  <li key={task.id} className="break-words text-sm text-slate-200 border-t border-slate-800 pt-2">
                    <div className="font-medium">{task.task}</div><span className="text-xs text-slate-400">{task.timeEstimate}</span>
                    {task.description && <p className="text-xs text-slate-400 whitespace-pre-line mt-1">{task.description}</p>}
                  </li>))}</ul> : <p className="text-xs text-slate-400">{day.availableHours === 0 ? 'No available focus time.' : 'No additional saved work is ready to plan for this date.'}</p>}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* HORIZON VIEW: TIMELINE */}
      {plannerHorizon === 'timeline' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md space-y-6 animate-fadeIn">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <GitCommit className="w-4 h-4 text-indigo-400" />
              <span>Your progress and plan changes</span>
            </h3>
          </div>

          <div className="relative pl-6 space-y-6 border-l-2 border-slate-800">
            <div className="relative">
              <div className="absolute -left-[31px] top-0 w-4 h-4 rounded-full bg-indigo-600 border-2 border-slate-950" />
              <div className="bg-slate-950 border border-indigo-500/40 rounded-xl p-4 space-y-1">
                <span className="text-[10px] text-indigo-400 font-mono">YOUR CURRENT PLAN</span>
                <h4 className="text-xs font-bold text-white">{plainPlanLabel(dailyPlan.theme)}</h4>
                <p className="text-xs text-slate-400">
                  {dailyPlan.priorityTasks.length} active priority tasks aligned with target identity: "{userProfile.desiredIdentity || 'High Performer'}".
                </p>
              </div>
            </div>

            <div className="relative">
              <div className="absolute -left-[31px] top-0 w-4 h-4 rounded-full bg-slate-700 border-2 border-slate-950" />
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-1">
                <span className="text-[10px] text-slate-500 font-mono">90-DAY DESTINATION</span>
                <h4 className="text-xs font-bold text-slate-200">What you’re working toward</h4>
                <p className="text-xs text-slate-400">
                  {userProfile.ninetyDayTrajectory || 'Take one useful step at a time.'}
                </p>
              </div>
            </div>
          </div>
          {dailyPlan.timeBlocks.length > 0 && (
            <div className="space-y-3 border-t border-slate-800 pt-4" aria-label="Planned time blocks">
              {dailyPlan.timeBlocks.map(block => (
                <button key={block.id} type="button" role="checkbox" aria-checked={block.completed}
                  onClick={() => handleToggleBlock(block.id)}
                  className="w-full text-left p-3 rounded-xl border border-slate-800 bg-slate-950 flex items-start gap-3">
                  <CheckCircle2 className={`w-4 h-4 shrink-0 mt-1 ${block.completed ? 'text-emerald-400' : 'text-slate-500'}`} />
                  <span className="min-w-0 flex-1 text-xs space-y-1">
                    <span className="block font-mono text-indigo-300">{block.time}</span>
                    <span className={`block font-semibold text-white ${block.completed ? 'line-through' : ''}`}>{block.title}</span>
                    <span className="block text-slate-300 whitespace-pre-line">{block.details}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
