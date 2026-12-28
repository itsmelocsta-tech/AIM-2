import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DailyPlannerModule } from '../../src/components/modules/DailyPlannerModule';
import { EveningReflectionPanel } from '../../src/components/modules/EveningReflectionPanel';
import { ConversationalHomeModule } from '../../src/components/modules/ConversationalHomeModule';
import { DEFAULT_PROFILE, DEFAULT_DAILY_PLAN, storageService } from '../../src/services/storage';
import { prepareTodayPlan } from '../../src/services/nextActionPlanner';
import '../../src/index.css';
const userId = 'fictional-copy-review';
const key = 'fictional-plan-copy-commit';
if (!storageService.getCalibration(userId)) storageService.saveCalibration({
  currentState: 'I want to make more time to draw.', changesWanted: 'Practice after work.', desiredState: 'Finish my art book.',
  result: {
    analysis: { coreGapSummary: 'You want to draw more, but finding time has been hard.', hiddenStrengths: ['You enjoy drawing.'], primaryBottlenecks: ['Not enough free time.'], empoweringInsight: 'A short practice each day can help.' },
    recommendedOptionId: 'option-2', recommendedReason: 'A routine fits your time after work.',
    pathways: [
      ['Rapid Momentum & Quick-Win Sprint', 'Immediate high-leverage action to break inertia and generate fast proof in 7 days', 'Fast / Immediate'],
      ['Systematic Foundation & Compounding Engine', 'Restructure daily rhythms, core skills, and repeatable systems for sustainable growth', 'Balanced & Scalable'],
      ['Total Identity Shift & Bold Leap', 'High-conviction transformation: cutting low-leverage anchors and stepping directly into the target standard', 'Intensive & Transformative'],
    ].map(([title, tagline, pace], i) => ({ id: `option-${i+1}`, title, tagline, pace, focus: 'Draw after work.', whyItFits: 'It fits the time you have after work.', actionPlan48h: ['Draw for 15 minutes tonight.'], first7DaysMilestones: ['Finish one drawing.'], obstaclesNeutralized: ['Finding time to draw.'], projected30DayOutcome: 'Work toward a few finished pages.' })),
    synthesizedProfile: { desiredIdentity: 'An artist with a finished book', coreMission: 'Finish my art book.', primaryObstacle: 'Finding time.', topSkills: ['Drawing'], coreValues: ['Art'], ninetyDayTrajectory: 'Finish ten pages.' },
    suggestedInitialGoals: [{ title: 'Finish one page', category: 'Personal', why: 'I want to finish my book.', milestones: ['Finish a sketch'] }],
    suggestedTodayTasks: [{ task: 'Draw for 15 minutes tonight.', category: 'Personal', timeEstimate: '15m', impact: 'High' }],
  },
}, userId);
function Harness() {
  const saved = JSON.parse(localStorage.getItem(key) || 'null');
  const [profile, setProfile] = useState(saved?.profile || { ...DEFAULT_PROFILE, id: userId });
  const [plan, setPlan] = useState(saved?.plan || DEFAULT_DAILY_PLAN);
  const [chat, setChat] = useState(saved?.chat || []);
  return <main className="min-h-screen bg-slate-950 text-white">
    <ConversationalHomeModule userId={userId} userProfile={profile} dailyPlan={plan} goals={[]} memories={[]} wellnessLogs={[]} chatMessages={chat}
      onCommitOnboarding={async data => { localStorage.setItem(key, JSON.stringify(data)); setProfile(data.profile); setPlan(data.plan); }}
      onUpdateChat={messages => { setChat(messages); const data = JSON.parse(localStorage.getItem(key)); localStorage.setItem(key, JSON.stringify({ ...data, chat: messages })); }}
      onToast={()=>{}} onNavigateToTab={()=>{}} />
    {profile.onboardingCompleted && <section aria-label="Saved plan"><h2>Your saved plan</h2><p>{plan.theme}</p><p>{plan.priorityTasks[0]?.task}</p><p>{chat.at(-1)?.content}</p></section>}
  </main>;
}
const plannerKey = 'fictional-morning-plan';
const morningGoal = {id:'art',title:'Finish my art book',why:'Finish my book',category:'Creative Projects',targetDate:'2027-01-30',currentProgress:10,obstacles:[],milestones:[{id:'sketch',title:'Finish a sketch',completed:false}],status:'active',createdAt:'2026-12-01'};
const morningProfile = { ...DEFAULT_PROFILE, id:userId, onboardingCompleted:true };
const morningInitial = { ...DEFAULT_DAILY_PLAN, priorityTasks: [{ id:'done', task:'Send the draft', category:'Personal', timeEstimate:'15m', impact:'High', completed:true }] };
const layoutInitial = { ...morningInitial, timeBlocks:[{id:'fixture-block', time:'10:00 - 10:15', title:'Saved time block',details:'Do the saved work',completed:false}], eveningReflection:{summary:'Previously saved evening reflection',winsAcknowledged:[],patternsIdentified:[],adjustmentsForTomorrow:[],closingThought:'Rest',userNotes:'Saved note'}, priorityTasks: [{ id:'done', task:'Send the draft', category:'Personal', timeEstimate:'15m', impact:'High', completed:true }] };
function MorningHarness() {
  const [plan, setPlan] = useState(() => JSON.parse(localStorage.getItem(plannerKey) || 'null') || (new URLSearchParams(location.search).has('empty') ? prepareTodayPlan(DEFAULT_DAILY_PLAN,{profile:morningProfile,goals:[morningGoal],projects:[]}) : new URLSearchParams(location.search).has('layout') ? layoutInitial : morningInitial));
  const [toast, setToast] = useState('');
  const save = next => {
    if (Object.values(next).some(value => value === undefined)) throw new Error('Firestore rejects undefined fields');
    localStorage.setItem(plannerKey, JSON.stringify(next)); setPlan(next);
  };
  const [checkIn,setCheckIn] = useState(false);
  return <main className="min-h-screen bg-slate-950 text-white p-3">
    <button type="button" onClick={()=>setCheckIn(value=>!value)}>{checkIn ? 'Return to Today’s Plan' : 'Open Check-In fixture'}</button>
    <output aria-label="Plan notification">{toast}</output>
    {checkIn ? <EveningReflectionPanel dailyPlan={plan} userProfile={morningProfile} goals={[morningGoal]} onSavePlan={async next=>{save(next);return true;}} onUpdateProfile={()=>{}} onToast={setToast}/> : <DailyPlannerModule dailyPlan={plan} userProfile={morningProfile} goals={[morningGoal]}
      onUpdatePlan={save} onUpdateProfile={()=>{}} onToast={setToast}/>}
    <output aria-label="Saved plan state">{JSON.stringify(plan)}</output>
  </main>;
}
createRoot(document.getElementById('root')).render(new URLSearchParams(location.search).has('morning') ? <MorningHarness/> : <Harness/>);
