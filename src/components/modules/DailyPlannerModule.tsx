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
import { morningPlanContext, nextFinisherTask, reconcilePriorityTasks, reconcileTimeBlocks } from '../../services/finishingWorkflow';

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
  const [driftTrigger, setDriftTrigger] = useState(userProfile.finishingSystem?.driftTrigger || '');
  const protectiveRoutine = userProfile.finishingSystem?.protectiveRoutine || '';
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);

  // New task input
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const finisherTask = nextFinisherTask(dailyPlan);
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
          dayNotes: [morningPlanContext(morningNotes, driftTrigger, protectiveRoutine), planning.notes].filter(Boolean).join('\n'),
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
      const newPlan = ensureNextAction({
        ...basePlan,
        theme: planData.theme || dailyPlan.theme,
        priorityTasks: reconcilePriorityTasks(dailyPlan.priorityTasks, generatedTasks),
        timeBlocks: reconcileTimeBlocks(dailyPlan.timeBlocks, generatedBlocks),
        mindsetReminder: planData.mindsetReminder || dailyPlan.mindsetReminder,
      }, context);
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
  const orderedTasks = [...dailyPlan.priorityTasks.filter(t => !t.completed), ...dailyPlan.priorityTasks.filter(t => t.completed)];

  return (
    <div id="daily-planner-module" className="space-y-8 animate-fadeIn">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Calendar className="w-5 h-5 text-indigo-400" />
            <h2 className="text-lg font-bold text-white tracking-tight">
              Today’s Plan
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            {dailyPlan.date} • Theme: <strong className="text-indigo-300 font-semibold">{plainPlanLabel(dailyPlan.theme)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {onOpenCheckIn && <button type="button" onClick={onOpenCheckIn} className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold">Check-In</button>}
          <button
            onClick={() => setActiveMode('morning_align')}
            className="flex-1 sm:flex-none px-3.5 py-2 rounded-lg bg-amber-950/80 hover:bg-amber-900/80 text-amber-300 border border-amber-800/80 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Sun className="w-3.5 h-3.5 text-amber-400" />
            <span>Adjust today’s plan</span>
          </button>

          <button
            onClick={handleSyncToDrive}
            disabled={isSyncingDrive}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
            title="Sync Plan to Google Drive"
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
              <h3 className="text-base font-bold text-white">Adjust today’s plan: "How do you want today to go?"</h3>
            </div>
            <button onClick={() => setActiveMode('plan')} className="text-xs text-slate-400 hover:text-slate-200">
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
                value={energyLevel ?? 8}
                onChange={(e) => setEnergyLevel(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Available Productive Hours: <strong className="text-indigo-400">{availableHours} hrs</strong>
              </label>
              <input
                type="range"
                min="0"
                max="14"
                step="0.25"
                aria-label="Available productive hours"
                value={availableHours ?? 8}
                onChange={(e) => setAvailableHours(Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              What is your primary intent, responsibilities, or known obstacles for today?
            </label>
            <VoiceTextarea
              rows={3}
              value={morningNotes || ''}
              onChange={(e) => setMorningNotes(e.target.value)}
              placeholder="e.g. Focus on closing the $3,500 proposal with Alex, ship project deliverables, keep energy high, and hit the gym at 4:30pm."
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
              value={driftTrigger}
              onChange={(e) => setDriftTrigger(e.target.value)}
              placeholder="e.g. Checking messages before I finish the draft"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
            {protectiveRoutine && <p className="mt-2 text-xs text-amber-200 break-words">Your existing setup: {protectiveRoutine}</p>}
          </div>

          <div className="flex justify-end gap-3">
            <button
              onClick={() => setActiveMode('plan')}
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
              <span>{isGenerating ? 'Making your plan...' : 'Make my daily plan'}</span>
            </button>
          </div>
        </div>
      )}

      <nav aria-label="Plan horizon" className="grid grid-cols-3 sm:grid-cols-5 gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
        {(['today', 'tomorrow', 'weekly', 'monthly', 'timeline'] as const).map(horizon => (
          <button key={horizon} type="button" aria-pressed={plannerHorizon === horizon} onClick={() => setPlannerHorizon(horizon)}
            className={`min-w-0 px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${plannerHorizon === horizon ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'}`}>
            {horizon === 'today' ? 'Today' : horizon[0].toUpperCase() + horizon.slice(1)}
          </button>
        ))}
      </nav>

      {/* HORIZON VIEW: TODAY — priorities immediately after the horizon selector. */}
      {plannerHorizon === 'today' && (
        <div className="space-y-6 animate-fadeIn" data-testid="todays-plan-content">
            <section aria-labelledby="today-priority-heading" className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md space-y-5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 id="today-priority-heading" className="text-base font-bold text-white flex items-center gap-2">
                  <Zap className="w-4 h-4 text-emerald-400" />
                  <span>Here’s what we’re doing today</span>
                </h3>
                <span className="text-xs text-emerald-400 font-semibold">
                  {completedTasksCount} of {dailyPlan.priorityTasks.length} finished
                </span>
              </div>

              <div className="space-y-3">
                {orderedTasks.map((t) => (
                  <article
                    key={t.id}
                    className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row items-start gap-3 ${
                      t.completed
                        ? 'bg-slate-950/40 border-slate-800/60 opacity-60'
                        : `bg-slate-950 border-slate-800 hover:border-indigo-500/50 ${finisherTask?.id === t.id ? 'ring-1 ring-emerald-500/50' : ''}`
                    }`}
                  >
                    <button type="button" role="checkbox" aria-checked={t.completed} aria-label={`${t.task}, ${t.completed ? 'done' : 'not done'}`} onClick={() => handleToggleTask(t.id)} className={`mt-0.5 shrink-0 min-h-11 rounded-lg border px-2.5 py-2 flex items-center gap-1.5 text-xs font-semibold ${t.completed ? 'border-emerald-600 text-emerald-300' : 'border-slate-600 text-white'}`}>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{t.completed ? 'Done' : 'Mark done'}</span>
                    </button>
                    <div className="flex-1 min-w-0 text-sm break-words">
                      <div className={`font-semibold ${t.completed ? 'line-through text-slate-400' : 'text-white'}`}>
                        {t.task}
                        {finisherTask?.id === t.id && <span className="block mt-1 text-xs text-emerald-300">Start here — your next action.</span>}
                      </div>
                      <div className="flex items-center gap-2 mt-1.5 text-[10px] text-slate-400 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                          {t.category}
                        </span>
                        <span>{t.timeEstimate}</span>
                        <span className={`font-semibold ${t.impact === 'High' ? 'text-amber-400' : 'text-slate-400'}`}>
                          {t.impact} Impact
                        </span>
                      </div>
                      {t.description && (
                        <div className="mt-2.5 text-[11px] text-slate-200 leading-relaxed bg-slate-900/80 p-2.5 rounded-lg border border-slate-800 space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block">
                            Action Steps (What to do):
                          </span>
                          <div className="whitespace-pre-line text-slate-300">
                            {t.description}
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
                {dailyPlan.priorityTasks.length === 0 && <p className="text-sm text-slate-300">No priorities yet. Adjust today’s plan or add your first task below.</p>}
              </div>

              {/* Quick Task Add */}
              <form onSubmit={handleAddTask} className="flex gap-2 pt-2 border-t border-slate-800">
                <VoiceInput
                  type="text"
                  value={newTaskTitle || ''}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="+ Add another priority task..."
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold"
                >
                  Add
                </button>
              </form>
            </section>
            <section aria-labelledby="daily-wisdom-heading" className="bg-gradient-to-br from-indigo-950/60 to-slate-900 border border-indigo-900/40 rounded-2xl p-5 shadow-sm space-y-2">
              <h3 id="daily-wisdom-heading" className="text-[10px] uppercase font-bold text-indigo-400 tracking-wider">A reminder for today</h3>
              <p className="text-sm text-indigo-200 leading-relaxed">{wisdom.reflection}</p>
              <p className="text-xs text-slate-300"><strong>{wisdom.author}</strong> · <a href={wisdom.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{wisdom.work}</a> · Paraphrased teaching</p>
              <p className="text-xs text-indigo-200 leading-relaxed"><strong>Put it into practice:</strong> {wisdom.application}</p>
            </section>
            <section aria-label="Notice distractions, finish a step, make it easier" className="bg-slate-900 border border-indigo-800/60 rounded-2xl p-5 space-y-3 shadow-md">
              <h3 className="text-sm font-bold text-white">Notice, finish, make it easier</h3>
              <p className="text-xs text-slate-300 leading-relaxed break-words">
                <strong className="text-amber-300">What pulls you away:</strong>{' '}
                {userProfile.finishingSystem?.driftTrigger || 'Use Adjust today’s plan to name what pulls you away. You can always start again.'}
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
