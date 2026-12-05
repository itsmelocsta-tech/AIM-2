import React, { useState } from 'react';
import { ArrowRight, CalendarDays, ChevronDown, Sparkles } from 'lucide-react';
import { AimBrand } from '../common/AimBrand';
import { AimHomeModule } from './AimHomeModule';
import './crystal-dashboard.css';
import { AdaptiveAtmosphere } from './AdaptiveAtmosphere';
import { TodayGuide } from './TodayGuide';
import type { DailyPlan } from '../../types';

function DashboardFrame({ preview = false, initialView = 'day', ownerId, availableViews = [], dayHero, children }: { key?: string; preview?: boolean; initialView?: 'day' | 'atmosphere'; ownerId: string; availableViews?: string[]; dayHero: React.ReactNode; children?: React.ReactNode }) {
  const [chosenView, setView] = useState(initialView);
  const showAtmosphere = preview || availableViews.includes('atmosphere');
  const view = showAtmosphere ? chosenView : 'day';
  return <div className="aim-dashboard" data-testid="aim-dashboard">
    {view === 'day' && dayHero ? dayHero : <section className="crystal-hero"><div className="crystal-hero-copy"><p className="crystal-eyebrow">AIM BEFORE I AM</p><h1>Your next move,<br /><span>in focus.</span></h1><p>A clear direction. A space that feels like you.</p>{preview && <p className="crystal-preview-label">Interactive dashboard preview � no account data</p>}</div><AimBrand large /></section>}
    {(preview || showAtmosphere) && <div className="crystal-dashboard-nav" aria-label="Dashboard views">
      {preview && <a className="crystal-secondary" href="/"><CalendarDays size={16} />Open my AIM<ArrowRight size={15} /></a>}
      <button type="button" aria-pressed={view === 'day'} onClick={() => setView('day')}><CalendarDays size={16} />{preview ? 'Today preview' : 'My day'}</button>
      {showAtmosphere && <button type="button" aria-pressed={view === 'atmosphere'} onClick={() => setView('atmosphere')}><Sparkles size={16} />Atmosphere</button>}
    </div>}
    <AdaptiveAtmosphere key={ownerId} ownerId={ownerId} visible={view === 'atmosphere'} />
    {view === 'day' && children}
  </div>;
}

export function AimDashboardModule(props: React.ComponentProps<typeof AimHomeModule> & { atmosphereOwnerId: string; availableViews?: string[]; onOpenPlan: (taskId?: string) => void }) {
  const total = props.dailyPlan.priorityTasks.length;
  const complete = props.dailyPlan.priorityTasks.filter(task => task.completed).length;
  return <DashboardFrame key={props.atmosphereOwnerId} ownerId={props.atmosphereOwnerId} availableViews={props.availableViews}
    dayHero={<TodayGuide key={props.dailyPlan.date} plan={props.dailyPlan} onOpenPlan={props.onOpenPlan} />}>
    <details className="today-guide-disclosure">
      <summary>More from Today <ChevronDown size={18} aria-hidden="true" /></summary>
      <div className="crystal-day-summary" aria-label="Your saved day">
        <div><span>Today's priorities</span><strong>{complete}<small> / {total} complete</small></strong></div>
        {(!props.availableModules || props.availableModules.has('projects')) && <div><span>Active projects</span><strong>{props.projects.filter(project => project.status === 'active').length}</strong></div>}
      </div>
      <AimHomeModule {...props} />
    </details>
  </DashboardFrame>;
}

const samplePlan: DailyPlan = {
  date: '', theme: '', notes: '', mindsetReminder: '', energyLevel: 6, availableHours: 1,
  priorityTasks: [
    { id: 'sample-start', task: 'Sketch the first layout', description: 'Make three quick thumbnails and circle the one you want to keep.', category: 'Business', timeEstimate: '25 min', impact: 'High', completed: false },
    { id: 'sample-reference', task: 'Collect visual references', category: 'Business', timeEstimate: '15 min', impact: 'Medium', completed: true },
  ],
  timeBlocks: [{ id: 'sample-block', title: 'Quiet sketch time', time: '10:30 AM', details: 'Put your phone away and give the sketch your full attention.', completed: false }],
};

export function DashboardPreview({ atmosphere = false }: { atmosphere?: boolean }) {
  return <main className="min-h-svh p-3 text-slate-100 sm:p-6" data-aim-scene="workspace"><div className="max-w-6xl mx-auto"><DashboardFrame preview ownerId="public-preview" initialView={atmosphere ? 'atmosphere' : 'day'} dayHero={<TodayGuide plan={samplePlan} />} /></div></main>;
}
