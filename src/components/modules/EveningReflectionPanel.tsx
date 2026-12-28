import React, { useState } from 'react';
import { Moon, RefreshCw } from 'lucide-react';
import type { DailyPlan, Goal, UserProfile } from '../../types';
import { api } from '../../services/api';
import { groundedEveningReflection } from '../../services/finishingWorkflow';
import { VoiceInput, VoiceTextarea } from '../common/VoiceTextField';

interface Props {
  dailyPlan: DailyPlan;
  userProfile: UserProfile;
  goals: Goal[];
  onSavePlan: (plan: DailyPlan) => Promise<boolean>;
  onUpdateProfile: (profile: UserProfile) => void;
  onToast: (message: string) => void;
}

/** The existing evening reflection workflow lives in Check-In, not Today’s Plan. */
export function EveningReflectionPanel({dailyPlan,userProfile,goals,onSavePlan,onUpdateProfile,onToast}: Props) {
  const [notes,setNotes] = useState(dailyPlan.eveningReflection?.userNotes || '');
  const [routine,setRoutine] = useState(userProfile.finishingSystem?.protectiveRoutine || '');
  const [busy,setBusy] = useState(false);
  const reflection = dailyPlan.eveningReflection;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const completed = dailyPlan.priorityTasks.filter(task=>task.completed).map(task=>task.task);
      const unfinished = dailyPlan.priorityTasks.filter(task=>!task.completed).map(task=>task.task);
      const review = await api.generateDailyPlan({
        type:'evening', energyLevel:dailyPlan.energyLevel, availableHours:dailyPlan.availableHours,
        goals:goals.filter(goal=>goal.status === 'active').map(goal=>goal.title),
        dayNotes:`Confirmed completed tasks: ${JSON.stringify(completed)}. Unfinished tasks: ${JSON.stringify(unfinished)}. User reflection: ${notes.trim() || 'None provided'}. User's proposed repeatable setup: ${routine.trim() || 'None provided'}. Only treat confirmed completed tasks as wins.`,
      });
      if (!review) throw new Error('No review');
      const next = {...dailyPlan, eveningReflection:groundedEveningReflection(dailyPlan,notes,routine,review)};
      const synced = await onSavePlan(next);
      const finishingSystem = {driftTrigger:userProfile.finishingSystem?.driftTrigger || '', protectiveRoutine:routine.trim()};
      if (finishingSystem.protectiveRoutine !== (userProfile.finishingSystem?.protectiveRoutine || '')) onUpdateProfile({...userProfile,finishingSystem});
      onToast(synced ? 'Your evening review was saved.' : 'Your evening review is on this device; cloud sync not confirmed.');
    } catch {
      onToast('AIM could not save your evening review. Your notes are still here; please try again.');
    } finally {
      setBusy(false);
    }
  };
  return <details className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
    <summary className="cursor-pointer text-sm font-semibold text-white"><Moon className="inline w-4 h-4 mr-2 text-indigo-300"/>Evening reflection</summary>
    {reflection && <section aria-label="Saved evening reflection" className="text-xs text-slate-300 space-y-2 pt-3">
      <p>{reflection.summary}</p>
      {reflection.winsAcknowledged.length > 0 && <p>Finished: {reflection.winsAcknowledged.join(' · ')}</p>}
      {reflection.patternsIdentified.length > 0 && <p>Patterns: {reflection.patternsIdentified.join(' · ')}</p>}
      {reflection.adjustmentsForTomorrow.length > 0 && <p>Tomorrow: {reflection.adjustmentsForTomorrow.join(' · ')}</p>}
      {reflection.userNotes && <p>Your notes: {reflection.userNotes}</p>}
      {reflection.closingThought && <p>{reflection.closingThought}</p>}
    </section>}
    <form onSubmit={submit} className="space-y-3 pt-3">
      <div>
        <label htmlFor="evening-notes" className="block text-xs text-slate-300 mb-1">What went well? What was hard? What did you learn?</label>
        <VoiceTextarea id="evening-notes" rows={4} value={notes} onChange={event=>setNotes(event.target.value)}
          className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-white" />
      </div>
      <div>
        <label htmlFor="evening-setup" className="block text-xs text-slate-300 mb-1">What could make your next step easier? (optional)</label>
        <VoiceInput id="evening-setup" type="text" value={routine} onChange={event=>setRoutine(event.target.value)}
          className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-white" />
      </div>
      <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center gap-2">
        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />{busy ? 'Reviewing your day…' : 'Complete evening reflection'}
      </button>
    </form>
  </details>;
}
