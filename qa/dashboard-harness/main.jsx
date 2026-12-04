import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AimDashboardModule } from '../../src/components/modules/AimDashboardModule';
import { DailyPlannerModule } from '../../src/components/modules/DailyPlannerModule';
import { DEFAULT_PROFILE, DEFAULT_DAILY_PLAN } from '../../src/services/storage';
import { DEFAULT_PERSONAL_CONTEXT } from '../../src/services/aimContextService';
import '../../src/index.css';

function Fixture() {
  const [owner, setOwner] = useState('fictional-A');
  const [destination, setDestination] = useState('home');
  const [focusTaskId, setFocusTaskId] = useState();
  const [plan, setPlan] = useState({ ...DEFAULT_DAILY_PLAN, priorityTasks: [
    { id: 'fixture-1', task: 'Outline a short story', completed: true, impact: 'high', timeEstimate: '20m' },
    { id: 'fixture-2', task: 'Draft the opening page', description: 'Write one paragraph before editing.', completed: false, impact: 'high', timeEstimate: '30m' },
  ], timeBlocks: [{ id: 'fixture-block', time: '10:00 AM', title: 'Quiet writing time', details: 'Set aside 30 minutes.', completed: false }] });
  const profile = { ...DEFAULT_PROFILE, name: 'Taylor', onboardingCompleted: true, coreMission: 'Finish a short story' };
  return <main className="aim-fractal-shell p-3 text-white" data-aim-scene="workspace"><div className="max-w-6xl mx-auto">
    <p>Fictional component fixture</p><button onClick={() => setOwner(owner === 'fictional-A' ? 'fictional-B' : 'fictional-A')}>Switch fixture account</button><button onClick={() => setPlan(current => ({ ...current, priorityTasks: current.priorityTasks.map(task => task.id === 'fixture-2' ? { ...task, completed: true } : task) }))}>Complete fixture task</button><output aria-label="Navigation destination">{destination}</output>
    {destination === 'planner' ? <>
      <button type="button" onClick={() => setDestination('home')}>Back to Today</button>
      <DailyPlannerModule dailyPlan={plan} focusTaskId={focusTaskId} userProfile={profile} goals={[]} onUpdatePlan={setPlan} onUpdateProfile={() => {}} onToast={() => {}} />
    </> : <AimDashboardModule atmosphereOwnerId={owner} availableViews={['atmosphere']} userProfile={profile} dailyPlan={plan} context={DEFAULT_PERSONAL_CONTEXT} projects={[]}
      onOpenPlan={id => { setFocusTaskId(id); setDestination('planner'); }} onRefreshRecommendation={() => {}} onNavigateToTab={setDestination} onToast={() => {}} />}
  </div></main>;
}
createRoot(document.getElementById('root')).render(<Fixture />);
