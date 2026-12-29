import React, { useState, useEffect } from 'react';
import { Sparkles } from 'lucide-react';
import {
  UserProfile,
  MemoryItem,
  Goal,
  DailyPlan,
  WellnessLog,
  ChatMessage,
  DriveSyncState,
  LifeUpdate,
  PersonalOperatingContext,
  AIMProject,
  JobListing,
  DailyActionRecommendation,
  CoachId,
} from './types';
import {
  storageService,
  DEFAULT_PROFILE,
  DEFAULT_MEMORIES,
  DEFAULT_GOALS,
  DEFAULT_DAILY_PLAN,
  DEFAULT_WELLNESS,
  DEFAULT_CHAT,
} from './services/storage';
import { driveService } from './services/driveService';
import { aimContextService, DEFAULT_PERSONAL_CONTEXT } from './services/aimContextService';
import { jobScannerService } from './services/jobScannerService';
import { Header } from './components/common/Header';
import { CoachShell } from './components/coach/CoachShell';
import { AimDashboardModule } from './components/modules/AimDashboardModule';
import { OpportunityScannerModule } from './components/modules/OpportunityScannerModule';
import { MyProjectsModule } from './components/modules/MyProjectsModule';
import { HistoryModule } from './components/modules/HistoryModule';
import { SettingsModule } from './components/modules/SettingsModule';
import { LifeUpdateModule } from './components/modules/LifeUpdateModule';
import { DailyPlannerModule } from './components/modules/DailyPlannerModule';
import { GoalManifestationModule } from './components/modules/GoalManifestationModule';
import { MemoryCategorizerModule } from './components/modules/MemoryCategorizerModule';
import { WellnessEngineModule } from './components/modules/WellnessEngineModule';
import { ChatAdvisorModule } from './components/modules/ChatAdvisorModule';
import { DriveSyncModal } from './components/modules/DriveSyncModal';
import { FoundationSessionModal } from './components/modules/FoundationSessionModal';
import { VoiceModal } from './components/common/VoiceModal';
import { GlobalQuickInput } from './components/common/GlobalQuickInput';
import { ConversationalHomeModule } from './components/modules/ConversationalHomeModule';
import { FirstRunGuide } from './components/modules/FirstRunGuide';
import { useContextualNavigation } from './hooks/useContextualNavigation';
import { DEFAULT_ENTITLEMENT, hasPremiumAccess } from './services/entitlementService';
import { fetchEntitlement } from './services/entitlementApi';
import { UpgradeModal } from './components/common/UpgradeModal';
import { useAuth } from './context/AuthContext';
import { firestoreRepository } from './services/repositories/firestoreRepository';
import { scheduleRepository } from './services/repositories/scheduleRepository';
import { AuthModal } from './components/auth/AuthModal';
import { getTodayDateString } from './utils/dateTimeUtils';
import { voiceEngine } from './services/voiceService';
import { buildFuturePlans, localMorningSlot } from './services/futurePlanning';
import { prepareTodayPlan } from './services/nextActionPlanner';
import { ReportAiResponse } from './components/common/ReportAiResponse';

export default function App() {
  const { user, loading: isAuthLoading } = useAuth();
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [entitlement, setEntitlement] = useState(DEFAULT_ENTITLEMENT);
  const [isUpgradeOpen, setIsUpgradeOpen] = useState(false);

  const [reauthenticationRequired, setReauthenticationRequired] = useState(false);
  useEffect(() => {
    const requestSignIn = () => {
      setReauthenticationRequired(true);
      setIsAuthModalOpen(true);
    };
    window.addEventListener('aim:authentication-required', requestSignIn);
    return () => window.removeEventListener('aim:authentication-required', requestSignIn);
  }, []);

  // New accounts use the introduction; returning accounts open their actionable plan.
  const [activeTab, setActiveTab] = useState<string>('home');

  // Core Life OS State
  const [userProfile, setUserProfile] = useState<UserProfile>(() => storageService.getProfile());
  const [memories, setMemories] = useState<MemoryItem[]>(() => storageService.getMemories());
  const [goals, setGoals] = useState<Goal[]>(() => storageService.getGoals());
  const [dailyPlan, setDailyPlan] = useState<DailyPlan>(() => storageService.getDailyPlan());
  const [wellnessLogs, setWellnessLogs] = useState<WellnessLog[]>(() => storageService.getWellnessLogs());
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => storageService.getChatMessages());
  const [lifeUpdates, setLifeUpdates] = useState<LifeUpdate[]>(() => storageService.getLifeUpdates());

  // AIM Life OS State
  const [aimContext, setAimContext] = useState<PersonalOperatingContext>(() => aimContextService.getContext());
  const [aimProjects, setAimProjects] = useState<AIMProject[]>(() => aimContextService.getProjects());
  const [homeViewMode, setHomeViewMode] = useState<'daily_os' | 'advisor'>('daily_os');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  // Load user data from Firestore when auth state changes
  useEffect(() => {
    let isCancelled = false;
    async function loadUserData() {
      setLoadedUserId(null);
      setLoadError(false);
      if (!user) { setEntitlement(DEFAULT_ENTITLEMENT); return; }
      try {
        setEntitlement(await fetchEntitlement());
        // Local caches predate account scoping. Never show one person's cache to another.
        const sameAccountCache = storageService.getProfile().id === user.uid;
        if (!sameAccountCache) {
          storageService.clearAllData();
          setChatMessages([...DEFAULT_CHAT]);
          setDriveState({ isConnected: false, accessToken: null, userEmail: null, lastSyncTime: null, syncedFiles: [] });
          setSelectedProjectId(null);
          setHomeViewMode('daily_os');
        }
        // Read the saved timezone before choosing which day of the user's plan to load.
        const remoteProfile = await firestoreRepository.getUserProfile(user.uid);
        if (isCancelled) return;
        const today = getTodayDateString(remoteProfile?.timeZone);
        const [remoteContext, remoteProjects, remoteGoals, remoteMemories, remoteWellness, remoteLifeUpdates, remotePlan] = await Promise.all([
          firestoreRepository.getUserContext(user.uid),
          firestoreRepository.getUserProjects(user.uid),
          firestoreRepository.getUserGoals(user.uid),
          firestoreRepository.getUserMemories(user.uid),
          firestoreRepository.getUserWellness(user.uid),
          firestoreRepository.getUserLifeUpdates(user.uid),
          firestoreRepository.getUserDailyPlan(user.uid, today),
        ]);

        if (isCancelled) return;

        if (remoteProfile) {
          const profile = { ...remoteProfile, id: user.uid };
          setUserProfile(profile);
          storageService.saveProfile(profile);
        } else {
          // Initialize fresh profile for this user
          const initialProfile: UserProfile = {
            id: user.uid,
            name: user.displayName || (user.isAnonymous ? 'Guest User' : user.email?.split('@')[0] || 'AIM User'),
            email: user.email || '',
            location: '',
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago',
            desiredIdentity: '',
            coreMission: '',
            currentMonthlyIncome: 0,
            targetMonthlyIncome: 0,
            primaryObstacle: '',
            topSkills: [],
            coreValues: [],
            ninetyDayTrajectory: '',
            onboardingCompleted: false,
            createdAt: new Date().toISOString(),
          };
          setUserProfile(initialProfile);
          storageService.saveProfile(initialProfile);
          await firestoreRepository.saveUserProfile(user.uid, initialProfile);
        }

        if (remoteContext) {
          setAimContext(remoteContext);
          aimContextService.saveContext(remoteContext);
        } else {
          setAimContext(DEFAULT_PERSONAL_CONTEXT);
        }
        setAimProjects(remoteProjects || []);
        setGoals(remoteGoals || []);
        setMemories(remoteMemories || []);
        setWellnessLogs(remoteWellness || []);
        setLifeUpdates(remoteLifeUpdates || []);
        const cachedPlan = sameAccountCache ? storageService.getDailyPlan(today) : null;
        let basePlan = remotePlan || cachedPlan || { ...DEFAULT_DAILY_PLAN, date: today };
        if (!remotePlan && remoteProfile?.onboardingCompleted && !basePlan.priorityTasks.length && !basePlan.timeBlocks.length) {
          try {
            const previous = await firestoreRepository.getLatestPlanBefore(user.uid, today);
            if (previous) basePlan = { ...buildFuturePlans(previous, remoteGoals || [], today, 1, remoteProjects || [])[0], timeBlocks: [] };
          } catch { /* A fresh local starter remains available if cloud history is unavailable. */ }
        }
        if (isCancelled) return;
        let plan = remoteProfile ? prepareTodayPlan(basePlan, {
          profile: remoteProfile, goals: remoteGoals || [], projects: remoteProjects || [],
        }) : basePlan;
        if (!remotePlan && remoteProfile?.onboardingCompleted) {
          try { plan = await firestoreRepository.prepareDailyPlan(user.uid, plan); }
          catch { if (!isCancelled) showToast('Today’s plan is on this device; cloud sync not confirmed.'); }
        }
        if (isCancelled) return;
        setDailyPlan(plan);
        storageService.saveDailyPlan(plan);
        if (remotePlan && plan !== basePlan) {
          // Show the usable plan immediately; never block account loading on a cloud write.
          firestoreRepository.saveUserDailyPlan(user.uid, plan).catch(() => {
            if (!isCancelled) showToast('Today’s plan is on this device; cloud sync not confirmed.');
          });
        }
        if (plan) {
          try {
            scheduleRepository.syncDayFromPlan(user.uid, plan, remoteProfile?.timeZone);
          } catch (error) {
            console.warn('[App] Could not rebuild the coach schedule from this plan:', error);
          }
        }
        const savedJob = jobScannerService.getListings().find((job) => job.fitRating === 'strong_fit' && job.status === 'active' && job.provenance === 'verified' && !job.isMock && !job.is_mock) || null;
        setDailyRecommendation(aimContextService.generateDailyRecommendation(remoteContext || DEFAULT_PERSONAL_CONTEXT, remoteProjects || [], savedJob));
        setActiveTab(remoteProfile?.onboardingCompleted ? 'planner' : 'home');
        setLoadedUserId(user.uid);
      } catch (err) {
        if (isCancelled) return;
        console.warn('[App] Error syncing remote user data:', err);
        setLoadError(true);
      }
    }

    loadUserData();
    return () => {
      isCancelled = true;
    };
  }, [user]);

  // Catch up at 5 AM local time when the browser is open or resumes.
  useEffect(() => {
    if (!user?.uid || loadedUserId !== user.uid || !userProfile.onboardingCompleted) return;
    const uid = user.uid;
    let cancelled = false, busy = false, lastAttempt = 0;
    const tick = async () => {
      const now = new Date();
      let slot;
      try { slot = localMorningSlot(now, userProfile.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone); }
      catch { slot = localMorningSlot(now, Intl.DateTimeFormat().resolvedOptions().timeZone); }
      if (!slot.due || slot.localDate === dailyPlan.date || busy || now.getTime() - lastAttempt < 60_000) return;
      busy = true; lastAttempt = now.getTime();
      try {
        const existing = await firestoreRepository.getUserDailyPlan(uid, slot.localDate);
        const previous = existing || await firestoreRepository.getLatestPlanBefore(uid, slot.localDate) || dailyPlan;
        if (cancelled) return;
        const candidate = prepareTodayPlan({ ...buildFuturePlans(previous, goals, slot.localDate, 1, aimProjects)[0], timeBlocks: [] }, { profile: userProfile, goals, projects: aimProjects });
        const saved = existing || await firestoreRepository.prepareDailyPlan(uid, candidate);
        if (cancelled) return;
        setDailyPlan(saved); storageService.saveDailyPlan(saved);
        try { scheduleRepository.syncDayFromPlan(uid, saved, userProfile.timeZone); } catch { /* Daily priorities remain usable. */ }
      } catch { console.warn('Morning preparation will retry on foreground or next minute.'); }
      finally { busy = false; }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 60_000);
    const resume = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', resume); window.addEventListener('focus', resume);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', resume); window.removeEventListener('focus', resume); };
  }, [user?.uid, loadedUserId, userProfile, dailyPlan, goals, aimProjects]);

  const topJobMatch = jobScannerService.getListings().find((j) => j.fitRating === 'strong_fit' && j.status === 'active' && j.provenance === 'verified' && !j.isMock && !j.is_mock) || null;
  const [dailyRecommendation, setDailyRecommendation] = useState<DailyActionRecommendation | null>(null);

  const handleUpdateAimContext = (updated: PersonalOperatingContext) => {
    setAimContext(updated);
    aimContextService.saveContext(updated);
    if (user?.uid) {
      firestoreRepository.saveUserContext(user.uid, updated).catch(console.warn);
    }
    setDailyRecommendation(aimContextService.generateDailyRecommendation(updated, aimProjects, topJobMatch));
  };

  const handleSaveOpportunityContext = async (updated: PersonalOperatingContext) => {
    if (!user?.uid) throw new Error('Sign in to save your opportunity focus.');
    await firestoreRepository.saveUserContext(user.uid, updated);
    setAimContext(updated);
    aimContextService.saveContext(updated);
  };

  const handleUpdateAimProjects = (updated: AIMProject[]) => {
    setAimProjects(updated);
    aimContextService.saveProjects(updated);
    if (user?.uid) {
      firestoreRepository.saveUserProjects(user.uid, updated).catch(console.warn);
    }
    setDailyRecommendation(aimContextService.generateDailyRecommendation(aimContext, updated, topJobMatch));
  };

  const handleUpdateSingleProject = (updatedProj: AIMProject) => {
    const updated = aimProjects.map((p) => (p.id === updatedProj.id ? updatedProj : p));
    handleUpdateAimProjects(updated);
  };

  const handleCreateAimProject = (newProj: AIMProject) => {
    const updated = [...aimProjects, newProj];
    handleUpdateAimProjects(updated);
  };

  const handleRefreshRecommendation = () => {
    const freshTopJob = jobScannerService.getListings().find((j) => j.fitRating === 'strong_fit' && j.status === 'active' && j.provenance === 'verified' && !j.isMock && !j.is_mock) || null;
    const freshRec = aimContextService.generateDailyRecommendation(aimContext, aimProjects, freshTopJob);
    setDailyRecommendation(freshRec);
  };

  const handleJobApplied = (job: JobListing) => {
    const immIncome = aimProjects.find((p) => p.id === 'proj-immediate-income');
    if (immIncome) {
      const updatedImm = {
        ...immIncome,
        lastCompletedAction: `Applied to ${job.employer} (${job.role})`,
        whatChanged: `Submitted application to ${job.employer} via official portal.`,
        lastUpdated: new Date().toISOString(),
      };
      handleUpdateSingleProject(updatedImm);
    }
  };

  // Drive state
  const [driveState, setDriveState] = useState<Partial<DriveSyncState>>(driveService.getStoredState());

  // Modals state
  const [isDriveModalOpen, setIsDriveModalOpen] = useState(false);
  const [isFoundationModalOpen, setIsFoundationModalOpen] = useState(false);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [isQuickCaptureOpen, setIsQuickCaptureOpen] = useState(false);

  // Toast Notification state
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  useEffect(() => {
    voiceEngine.setErrorNotificationListener(message => showToast(message));
    return () => voiceEngine.setErrorNotificationListener(null);
  }, []);

  // State Persistence handlers
  const handleUpdateProfile = (profile: UserProfile) => {
    setUserProfile(profile);
    storageService.saveProfile(profile);
    if (user?.uid) {
      firestoreRepository.saveUserProfile(user.uid, profile).catch(console.warn);
    }
  };

  const handleUpdateMemories = (mems: MemoryItem[]) => {
    setMemories(mems);
    storageService.saveMemories(mems);
    if (user?.uid) {
      firestoreRepository.saveUserMemories(user.uid, mems).catch(console.warn);
    }
  };

  const handleUpdateGoals = (gls: Goal[]) => {
    setGoals(gls);
    storageService.saveGoals(gls);
    if (user?.uid) {
      firestoreRepository.saveUserGoals(user.uid, gls).catch(console.warn);
    }
  };

  const handleUpdateDailyPlan = (plan: DailyPlan) => {
    setDailyPlan(plan);
    storageService.saveDailyPlan(plan);
    if (user?.uid) {
      firestoreRepository.saveUserDailyPlan(user.uid, plan).catch(console.warn);
    }
  };

  const handleSaveGeneratedPlan = async (plan: DailyPlan): Promise<boolean> => {
    if (!user?.uid || storageService.getProfile().id !== user.uid) return false;
    setDailyPlan(plan);
    storageService.saveDailyPlan(plan);
    try {
      scheduleRepository.syncDayFromPlan(user.uid, plan, userProfile.timeZone);
    } catch {
      console.warn('[App] Could not sync generated time blocks.');
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Offline Firebase may queue a write indefinitely. Keep the local plan usable.
      return await Promise.race([
        firestoreRepository.saveUserDailyPlan(user.uid, plan).then(() => true),
        new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 8000); }),
      ]);
    } catch {
      return false;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };

  const handleUpdateWellnessLogs = (logs: WellnessLog[]) => {
    setWellnessLogs(logs);
    storageService.saveWellnessLogs(logs);
    if (user?.uid) {
      firestoreRepository.saveUserWellness(user.uid, logs).catch(console.warn);
    }
  };

  const handleUpdateChatMessages = (msgs: ChatMessage[]) => {
    setChatMessages(msgs);
    storageService.saveChatMessages(msgs);
  };

  const handleUpdateLifeUpdates = (updates: LifeUpdate[]) => {
    setLifeUpdates(updates);
    storageService.saveLifeUpdates(updates);
    if (user?.uid) {
      firestoreRepository.saveUserLifeUpdates(user.uid, updates).catch(console.warn);
    }
  };

  const handleCommitReroute = async (data: {
    plan: DailyPlan;
    update: LifeUpdate;
    memory: MemoryItem;
    goals?: Goal[];
    profile?: UserProfile;
  }) => {
    if (!user?.uid) throw new Error('Sign in to save your plan.');
    scheduleRepository.syncDayFromPlan(user.uid, data.plan, userProfile.timeZone, true);
    await firestoreRepository.saveConfirmedReroute(user.uid, data);
    scheduleRepository.syncDayFromPlan(user.uid, data.plan, userProfile.timeZone);
    setDailyPlan(data.plan);
    storageService.saveDailyPlan(data.plan);
    const updatedHistory = [data.update, ...lifeUpdates];
    setLifeUpdates(updatedHistory);
    storageService.saveLifeUpdates(updatedHistory);
    const updatedMemories = [data.memory, ...memories];
    setMemories(updatedMemories);
    storageService.saveMemories(updatedMemories);
    if (data.goals) {
      setGoals(data.goals);
      storageService.saveGoals(data.goals);
    }
    if (data.profile) {
      setUserProfile(data.profile);
      storageService.saveProfile(data.profile);
    }
  };

  const handleCommitOnboarding = async (data: {
    profile: UserProfile;
    plan: DailyPlan;
    goals: Goal[];
    memory: MemoryItem;
  }) => {
    if (!user?.uid || data.profile.id !== user.uid) throw new Error('Sign in to save your starting plan.');
    scheduleRepository.syncDayFromPlan(user.uid, data.plan, data.profile.timeZone, true);
    await firestoreRepository.saveConfirmedOnboarding(user.uid, data);
    scheduleRepository.syncDayFromPlan(user.uid, data.plan, data.profile.timeZone);
    setGoals(data.goals);
    storageService.saveGoals(data.goals);
    setDailyPlan(data.plan);
    storageService.saveDailyPlan(data.plan);
    const updatedMemories = [data.memory, ...memories];
    setMemories(updatedMemories);
    storageService.saveMemories(updatedMemories);
    // Completing this state last sends the new account to the short first-run guide.
    setUserProfile(data.profile);
    storageService.saveProfile(data.profile);
  };

  const handleCommitLifeNote = async (update: LifeUpdate, memory: MemoryItem) => {
    if (!user?.uid) throw new Error('Sign in to save your update.');
    await firestoreRepository.saveLifeNote(user.uid, update, memory);
    const updatedHistory = [update, ...lifeUpdates];
    setLifeUpdates(updatedHistory);
    storageService.saveLifeUpdates(updatedHistory);
    const updatedMemories = [memory, ...memories];
    setMemories(updatedMemories);
    storageService.saveMemories(updatedMemories);
  };

  // Full reset for new user testing
  const handleResetAllData = async () => {
    if (user?.uid) {
      await firestoreRepository.deleteAllUserData(user.uid).catch(console.warn);
    }
    storageService.clearAllData();
    localStorage.removeItem('aim_personal_context');
    localStorage.removeItem('aim_projects_data');
    localStorage.removeItem('aim_job_listings');
    localStorage.removeItem('aim_job_scan_runs');
    setUserProfile({ ...DEFAULT_PROFILE });
    setMemories([...DEFAULT_MEMORIES]);
    setGoals([...DEFAULT_GOALS]);
    setDailyPlan({ ...DEFAULT_DAILY_PLAN, date: getTodayDateString(userProfile.timeZone) });
    setWellnessLogs([...DEFAULT_WELLNESS]);
    setChatMessages([...DEFAULT_CHAT]);
    setLifeUpdates([]);
    setAimContext(aimContextService.getContext());
    setAimProjects(aimContextService.getProjects());
    setDriveState({
      isConnected: false,
      accessToken: null,
      userEmail: null,
      lastSyncTime: null,
      syncedFiles: [],
    });
    setActiveTab('home');
    showToast('All data reset to a clean baseline.');
  };

  // Quick Action Handler from Chat
  const handleQuickAction = (actionType: string, payload?: any) => {
    if (actionType === 'start_plan') {
      setActiveTab('planner');
      showToast('Switched to Daily Planner!');
    } else if (actionType === 'life_update') {
      setActiveTab('life-update');
      showToast('Switched to Life Update!');
    } else if (actionType === 'add_memory') {
      setIsDriveModalOpen(true);
    } else if (actionType === 'create_task') {
      const newTask = {
        id: 'pt-' + Date.now(),
        task: typeof payload === 'string' ? payload.substring(0, 60) : 'Take your next step',
        category: 'Personal' as const,
        timeEstimate: '45m',
        impact: 'High' as const,
        completed: false,
      };
      const updatedPlan = {
        ...dailyPlan,
        priorityTasks: [...dailyPlan.priorityTasks, newTask],
      };
      handleUpdateDailyPlan(updatedPlan);
      showToast('Task added to Today’s Priority Plan!');
    }
  };

  const calibration = storageService.getCalibration(user?.uid);
  const navigation = useContextualNavigation({
    userId: user?.uid,
    ready: Boolean(user && loadedUserId === user.uid),
    onUpdateProfile: handleUpdateProfile,
    profile: userProfile,
    calibrationText: [calibration?.currentState, calibration?.changesWanted, calibration?.desiredState].filter(Boolean).join(' '),
    context: aimContext,
    projects: aimProjects,
    goals,
    memories,
    dailyPlan,
    wellnessLogs,
    chatMessages,
    lifeUpdates,
  });
  const unlockedModules = navigation.modules;
  const isPremium = hasPremiumAccess(entitlement);
  const requirePremiumUi = (action: () => void) => { if (isPremium) action(); else setIsUpgradeOpen(true); };
  const isReady = Boolean(user && loadedUserId === user.uid);
  const isOnboarding = !isReady || !userProfile.onboardingCompleted;
  const guideStep = isReady && userProfile.onboardingCompleted && userProfile.firstRunGuideStep !== 'done'
    ? userProfile.firstRunGuideStep
    : undefined;
  const currentTab = guideStep === 'planner' ? 'planner' : guideStep === 'check-in' ? 'check-in' : guideStep === 'intro' ? 'home' : activeTab;

  // Every section change starts at the top, including the first-run guide.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [currentTab, guideStep]);

  const advanceGuide = () => {
    if (!guideStep) return;
    const next = guideStep === 'intro' ? 'planner' : guideStep === 'planner' ? 'check-in' : 'done';
    handleUpdateProfile({ ...userProfile, firstRunGuideStep: next });
    if (next === 'done') setActiveTab('planner');
  };

  useEffect(() => {
    if (!unlockedModules.has(activeTab as any) || (activeTab === 'relationships' && !isPremium)) setActiveTab('home');
  }, [activeTab, unlockedModules, isPremium]);

  const coachView = (initialCoachId: CoachId = 'guidance') => <CoachShell
    key={`${user?.uid}-${initialCoachId}`} initialCoachId={initialCoachId} availableCoaches={navigation.coaches}
    userProfile={userProfile} dailyPlan={dailyPlan} goals={goals} memories={memories}
    wellnessLogs={wellnessLogs} lifeUpdates={lifeUpdates}
    onUpdateDailyPlan={handleUpdateDailyPlan} onUpdateGoals={handleUpdateGoals}
    onUpdateMemories={handleUpdateMemories} onUpdateLifeUpdates={handleUpdateLifeUpdates}
    onUpdateProfile={handleUpdateProfile} onNavigateToTab={setActiveTab}
    onOpenLifeUpdate={() => requirePremiumUi(() => setActiveTab('life-update'))} onToast={showToast} />;

  return (
    <div id="aim-app-root" className="min-h-svh text-slate-100 flex flex-col font-sans selection:bg-indigo-500 selection:text-white">
      {/* Top Minimal Header with Live Weather & Time */}
      <Header
        userProfile={userProfile}
        driveState={driveState}
        onOpenDriveModal={() => setIsDriveModalOpen(true)}
        onOpenVoiceModal={() => setIsVoiceModalOpen(true)}
        onOpenQuickCapture={() => setIsQuickCaptureOpen(true)}
        onOpenFoundationModal={() => setIsFoundationModalOpen(true)}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        isAuthenticated={Boolean(user)}
        userEmail={user?.email || (user?.isAnonymous ? 'Guest Account' : null)}
        activeTab={currentTab}
        setActiveTab={setActiveTab}
        availableModules={unlockedModules}
        onNavigateToSpace={id => id === 'relationships' ? requirePremiumUi(() => setActiveTab(id)) : setActiveTab(id)}
        isOnboarding={isOnboarding || Boolean(guideStep)}
        showLibrary={unlockedModules.has('memory')}
      />

      {/* Main Content Area */}
      <main id="aim-main-content" className="flex-1 max-w-6xl w-full mx-auto p-3 sm:p-6">
        {isAuthLoading || (user && !isReady) ? (
          <div role="status" className="max-w-xl mx-auto mt-16 text-center text-slate-300">
            {loadError ? 'AIM couldn’t load your space. Please refresh to try again.' : 'Getting your space ready…'}
          </div>
        ) : !user ? (
          <div className="aim-welcome">
            <h1>Good day. <em>I’m AIM.</em></h1>
            <p>I’ll help you find where to start. Sign in, and we’ll take it one step at a time.</p>
            <button type="button" onClick={() => setIsAuthModalOpen(true)}>Get started</button>
          </div>
        ) : isOnboarding ? (
          <ConversationalHomeModule
            key={user.uid}
            userId={user.uid}
            userProfile={userProfile}
            dailyPlan={dailyPlan}
            goals={goals}
            memories={memories}
            wellnessLogs={wellnessLogs}
            chatMessages={chatMessages}
            onUpdateChat={handleUpdateChatMessages}
            onCommitOnboarding={handleCommitOnboarding}
            onNavigateToTab={setActiveTab}
            onToast={showToast}
          />
        ) : currentTab === 'home' && (guideStep === 'intro' ? (
          <FirstRunGuide step="intro" profile={userProfile} dailyPlan={dailyPlan} onNext={advanceGuide} />
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 bg-slate-900/80 border border-slate-800 rounded-2xl p-1.5 max-w-sm mx-auto mb-2">
              <button
                id="home-view-daily-os-btn"
                onClick={() => setHomeViewMode('daily_os')}
                className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition-all ${
                  homeViewMode === 'daily_os'
                    ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Overview
              </button>
              {navigation.coaches.length > 1 && <button
                id="home-view-advisor-btn"
                onClick={() => requirePremiumUi(() => setHomeViewMode('advisor'))}
                className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition-all ${
                  homeViewMode === 'advisor'
                    ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Your Coaches
              </button>}
            </div>

            {homeViewMode === 'daily_os' || !isPremium ? (
              <AimDashboardModule
                atmosphereOwnerId={user.uid}
                availableViews={navigation.spaces}
                availableModules={unlockedModules}
                userProfile={userProfile}
                dailyPlan={dailyPlan}
                startingPoint={calibration?.currentState}
                context={aimContext}
                projects={aimProjects}
                topJobMatch={topJobMatch}
                dailyRecommendation={dailyRecommendation}
                onRefreshRecommendation={handleRefreshRecommendation}
                onNavigateToTab={setActiveTab}
                onSelectProject={(id) => {
                  setSelectedProjectId(id);
                  setActiveTab('projects');
                }}
                onToast={showToast}
              />
            ) : (
              coachView()
            )}
          </div>
        ))}

        {(guideStep === 'planner' || guideStep === 'check-in') && (
          <FirstRunGuide step={guideStep} profile={userProfile} dailyPlan={dailyPlan} onNext={advanceGuide} />
        )}

        {isReady && !guideStep && currentTab === 'relationships' && isPremium && coachView('relationships')}

        {isReady && !guideStep && currentTab === 'scanner' && (
          <OpportunityScannerModule
            context={aimContext}
            onSaveContext={handleSaveOpportunityContext}
            onJobApplied={handleJobApplied}
            onToast={showToast}
          />
        )}

        {isReady && !guideStep && currentTab === 'projects' && (
          <MyProjectsModule
            projects={aimProjects}
            selectedProjectId={selectedProjectId}
            onUpdateProject={handleUpdateSingleProject}
            onCreateProject={handleCreateAimProject}
            onToast={showToast}
          />
        )}

        {isReady && currentTab === 'check-in' && (
          <div className="space-y-4">
          <LifeUpdateModule checkIn
            userProfile={userProfile} dailyPlan={dailyPlan} goals={goals} wellnessLogs={wellnessLogs}
            lifeUpdates={lifeUpdates} onUpdateLifeUpdates={handleUpdateLifeUpdates}
            onCommitReroute={handleCommitReroute} onCommitLifeNote={handleCommitLifeNote}
            onNavigateToTab={setActiveTab} onToast={showToast} onUserMention={navigation.mention}
          />
          </div>
        )}

        {isReady && !guideStep && currentTab === 'history' && (
          <HistoryModule
            context={aimContext}
            projects={aimProjects}
          />
        )}

        {isReady && !guideStep && currentTab === 'settings' && (
          <SettingsModule
            showAtmosphere={navigation.spaces.includes('atmosphere')}
            context={aimContext}
            projects={aimProjects}
            onOpenOpportunities={unlockedModules.has('scanner') ? () => setActiveTab('scanner') : undefined}
            onToast={showToast}
          />
        )}

        {isReady && !guideStep && currentTab === 'life-update' && (
          <LifeUpdateModule
            userProfile={userProfile}
            dailyPlan={dailyPlan}
            goals={goals}
            wellnessLogs={wellnessLogs}
            lifeUpdates={lifeUpdates}
            onUpdateLifeUpdates={handleUpdateLifeUpdates}
            onCommitReroute={handleCommitReroute}
            onCommitLifeNote={handleCommitLifeNote}
            onNavigateToTab={setActiveTab}
            onToast={showToast}
          />
        )}

        {isReady && currentTab === 'planner' && (
          <DailyPlannerModule
            dailyPlan={dailyPlan}
            userProfile={userProfile}
            goals={goals}
            projects={aimProjects}
            onOpenCheckIn={!guideStep ? () => setActiveTab('check-in') : undefined}
            onSaveGeneratedPlan={handleSaveGeneratedPlan}
            onUpdatePlan={handleUpdateDailyPlan}
            onUpdateProfile={handleUpdateProfile}
            onToast={showToast}
          />
        )}

        {isReady && !guideStep && currentTab === 'goals' && (
          <GoalManifestationModule
            goals={goals}
            userProfile={userProfile}
            onUpdateGoals={handleUpdateGoals}
            onToast={showToast}
          />
        )}

        {isReady && !guideStep && currentTab === 'memory' && (
          <MemoryCategorizerModule
            memories={memories}
            onUpdateMemories={handleUpdateMemories}
            onToast={showToast}
          />
        )}

        {isReady && !guideStep && currentTab === 'wellness' && (
          <WellnessEngineModule
            wellnessLogs={wellnessLogs}
            timeZone={userProfile.timeZone}
            onUpdateLogs={handleUpdateWellnessLogs}
            onToast={showToast}
          />
        )}

        {isReady && !guideStep && currentTab === 'chat' && (
          <ChatAdvisorModule
            chatMessages={chatMessages}
            userProfile={userProfile}
            goals={goals}
            memories={memories}
            dailyPlan={dailyPlan}
            wellnessLogs={wellnessLogs}
            lifeUpdates={lifeUpdates}
            onUpdateChat={handleUpdateChatMessages}
            onQuickAction={handleQuickAction}
            onToast={showToast}
          />
        )}
      </main>

      <footer className="max-w-6xl mx-auto px-4 py-5 flex flex-wrap gap-x-5 gap-y-3 text-xs text-slate-400" aria-label="AIM help and privacy">
        <a href="/privacy">Privacy policy</a>
        <a href="/terms">Terms of use</a>
        <a href="/delete-account">Delete account</a>
        <a href="mailto:franciscohilburn04@gmail.com">Support</a>
        {user && <ReportAiResponse feature={currentTab} />}
      </footer>

      {/* Modals */}
      <DriveSyncModal
        isOpen={isDriveModalOpen}
        onClose={() => setIsDriveModalOpen(false)}
        driveState={driveState}
        userProfile={userProfile}
        goals={goals}
        dailyPlan={dailyPlan}
        memories={memories}
        onUpdateDriveState={setDriveState}
        onToast={showToast}
      />

      <FoundationSessionModal
        isOpen={isFoundationModalOpen}
        onClose={() => setIsFoundationModalOpen(false)}
        userProfile={userProfile}
        onSaveProfile={handleUpdateProfile}
        onResetAllData={handleResetAllData}
        onToast={showToast}
      />

      <VoiceModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
        userProfile={userProfile}
        chatMessages={chatMessages}
        goals={goals}
        memories={memories}
        dailyPlan={dailyPlan}
        wellnessLogs={wellnessLogs}
        lifeUpdates={lifeUpdates}
        onAddChatMessage={(msg) => handleUpdateChatMessages([...chatMessages, msg])}
        onToast={showToast}
      />

      <GlobalQuickInput
        isOpen={isQuickCaptureOpen}
        onClose={() => setIsQuickCaptureOpen(false)}
        onSaveMemory={(mem) => { navigation.mention('Remember ' + mem.content); handleUpdateMemories([mem, ...memories]); }}
        onSaveTask={(task) => {
          navigation.mention(task.task);
          handleUpdateDailyPlan({
            ...dailyPlan,
            priorityTasks: [...dailyPlan.priorityTasks, task],
          });
        }}
        onToast={showToast}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        reauthenticationRequired={reauthenticationRequired}
        onAuthenticated={() => setReauthenticationRequired(false)}
        onClose={() => setIsAuthModalOpen(false)}
      />

      <UpgradeModal open={isUpgradeOpen} onClose={() => setIsUpgradeOpen(false)} entitlement={entitlement} />

      {/* Toast Alert Pill */}
      {toastMessage && (
        <div
          id="aim-toast-alert"
          className="fixed bottom-6 right-6 z-50 bg-slate-900 border border-emerald-500/50 text-white px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2.5 text-xs font-semibold animate-bounce"
        >
          <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
