import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useContextualNavigation } from '../../src/hooks/useContextualNavigation';
import { Header } from '../../src/components/common/Header';
import { SettingsModule } from '../../src/components/modules/SettingsModule';
import { OpportunityScannerModule } from '../../src/components/modules/OpportunityScannerModule';
import { CoachTabBar } from '../../src/components/coach/CoachTabBar';
import { AimDashboardModule } from '../../src/components/modules/AimDashboardModule';
import { DEFAULT_PROFILE, DEFAULT_DAILY_PLAN } from '../../src/services/storage';
import { DEFAULT_PERSONAL_CONTEXT } from '../../src/services/aimContextService';
import { publishUserMention } from '../../src/services/contextualNavigationService';
import '../../src/index.css';

const profileFor = id => JSON.parse(localStorage.getItem(`fixture-profile:${id}`) || 'null') || { ...DEFAULT_PROFILE, id, name: 'Fictional tester', onboardingCompleted: true };
function Harness() {
  const [userId, setUserId] = useState('fictional-a');
  const [profile, setProfile] = useState(() => profileFor('fictional-a'));
  const [activeTab, setActiveTab] = useState('home');
  const [text, setText] = useState('');
  const [settingsContext, setSettingsContext] = useState(() => ({...DEFAULT_PERSONAL_CONTEXT, location:'Fictional city', hasPersonalVehicle:true, needsEmployerVehicle:true, autoScanWeekdays:true, transportation:{...DEFAULT_PERSONAL_CONTEXT.transportation, hasPersonalVehicle:true, needsEmployerVehicle:true}, opportunityFocus:{category:'jobs',description:'Fictional work',location:'Fictional city'}}));
  const nav = useContextualNavigation({ userId, ready: true, profile, context: new URLSearchParams(location.search).has('preferences') ? settingsContext : DEFAULT_PERSONAL_CONTEXT, projects: [], goals: [], memories: [], dailyPlan: DEFAULT_DAILY_PLAN, wellnessLogs: [],
    onUpdateProfile(next) { localStorage.setItem(`fixture-profile:${userId}`, JSON.stringify(next)); setProfile(next); } });
  return <div className="min-h-screen bg-slate-950 text-white"><Header userProfile={profile} driveState={{}} onOpenDriveModal={() => {}} onOpenVoiceModal={() => {}} onOpenQuickCapture={() => {}} onOpenFoundationModal={() => {}} onOpenAuthModal={() => {}} isAuthenticated activeTab={activeTab} setActiveTab={setActiveTab} availableModules={nav.modules} onNavigateToSpace={setActiveTab} unlockedSpacesCount={5} /><main className="p-3">
    <p>Fictional navigation fixture</p>
    <button onClick={() => { const id = userId === 'fictional-a' ? 'fictional-b' : 'fictional-a'; setUserId(id); setProfile(profileFor(id)); setActiveTab('home'); }}>Switch fixture account</button>
    <button onClick={() => publishUserMention('someone-else', 'Health and dating')}>Other account event</button>
    <CoachTabBar activeCoachId="guidance" availableCoaches={nav.coaches} onSelectCoach={() => {}} />
    <form onSubmit={event => { event.preventDefault(); nav.mention(text); setText(''); }}>
      <label>Tell AIM<input aria-label="Tell AIM" value={text} onChange={e => setText(e.target.value)} className="bg-slate-800 p-2" /></label><button type="submit">Share</button>
    </form>
    {activeTab === 'settings' ? <>
      <SettingsModule context={settingsContext} projects={[]} onOpenOpportunities={new URLSearchParams(location.search).has('preferences') ? ()=>setActiveTab('scanner') : undefined} onToast={() => {}} />
      <output hidden aria-label="Saved settings fixture">{JSON.stringify(settingsContext)}</output>
    </> : activeTab === 'scanner' ? <><OpportunityScannerModule context={settingsContext} onSaveContext={async next=>setSettingsContext(next)} onToast={()=>{}} /><output hidden aria-label="Saved settings fixture">{JSON.stringify(settingsContext)}</output></> : <AimDashboardModule atmosphereOwnerId={userId} availableViews={nav.spaces} availableModules={nav.modules} userProfile={profile} dailyPlan={DEFAULT_DAILY_PLAN} context={DEFAULT_PERSONAL_CONTEXT} projects={[]} onRefreshRecommendation={() => {}} onNavigateToTab={setActiveTab} onToast={() => {}} />}
  </main></div>;
}
createRoot(document.getElementById('root')).render(<Harness />);
