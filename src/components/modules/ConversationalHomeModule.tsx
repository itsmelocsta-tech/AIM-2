import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Keyboard,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  Compass,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Brain,
  Calendar,
  Target,
  Heart,
  ChevronDown,
  ChevronUp,
  Zap,
  ShieldCheck,
  Flame,
  Layers,
  RotateCcw,
  Clock,
  Award,
  RefreshCw,
} from 'lucide-react';
import { AimOrbCanvas } from '../common/AimOrbCanvas';
import { AimSpeakerButton } from '../common/AimSpeakerButton';
import {
  UserProfile,
  ChatMessage,
  DailyPlan,
  Goal,
  MemoryItem,
  WellnessLog,
  CrossReferenceResult,
  PathwayOption,
} from '../../types';
import { ensureDetailedTaskGuidance } from '../../utils/taskGuidance';
import { plainPlanOptions } from '../../utils/planLanguage';
import { api } from '../../services/api';
import { storageService } from '../../services/storage';
import { voiceEngine, SpeakerState } from '../../services/voiceService';

interface ConversationalHomeModuleProps {
  userId: string;
  userProfile: UserProfile;
  dailyPlan: DailyPlan;
  goals: Goal[];
  memories: MemoryItem[];
  wellnessLogs: WellnessLog[];
  chatMessages: ChatMessage[];
  onUpdateChat: (messages: ChatMessage[]) => void;
  onCommitOnboarding: (data: {
    profile: UserProfile;
    plan: DailyPlan;
    goals: Goal[];
    memory: MemoryItem;
  }) => Promise<void>;
  onNavigateToTab: (tab: string) => void;
  onToast: (msg: string) => void;
}

type OnboardingStep =
  | 'tell_about_yourself'
  | 'what_would_you_change'
  | 'who_do_you_wanna_be'
  | 'cross_referencing'
  | 'pathway_selection'
  | 'active_os';

// Pre-defined guidance constants for natural voice narration
const STEP_1_GUIDANCE =
  "Hello, I’m AIM. I’m here to help you make a plan. Let’s keep it simple. Who are you, and what’s your situation right now?";

const STEP_2_GUIDANCE =
  "And what would you like to change about your situation?";

const STEP_3_GUIDANCE =
  "What’s your goal in the end?";

export const ConversationalHomeModule: React.FC<ConversationalHomeModuleProps> = ({
  userId,
  userProfile,
  dailyPlan,
  goals,
  memories,
  wellnessLogs,
  chatMessages,
  onUpdateChat,
  onCommitOnboarding,
  onNavigateToTab,
  onToast,
}) => {
  // Determine initial step based on profile state
  const initialCalibration = storageService.getCalibration(userId);
  const [currentStep, setCurrentStep] = useState<OnboardingStep>(() => {
    if (!userProfile.onboardingCompleted) {
      if (initialCalibration?.currentState && initialCalibration?.changesWanted &&
          initialCalibration?.desiredState && initialCalibration?.result) {
        return 'pathway_selection';
      }
      if (initialCalibration?.currentState && initialCalibration?.changesWanted) {
        return 'who_do_you_wanna_be';
      }
      if (initialCalibration?.currentState) return 'what_would_you_change';
      return 'tell_about_yourself';
    }
    return 'active_os';
  });

  // Onboarding Form Inputs (Unlimited space)
  const [currentStateText, setCurrentStateText] = useState(
    initialCalibration?.currentState || ''
  );
  const [changesWantedText, setChangesWantedText] = useState(
    initialCalibration?.changesWanted || ''
  );
  const [desiredStateText, setDesiredStateText] = useState(
    initialCalibration?.desiredState || ''
  );

  // Cross Reference Result
  const [crossReferenceData, setCrossReferenceData] = useState<CrossReferenceResult | null>(
    plainPlanOptions(initialCalibration?.changesWanted ? initialCalibration?.result || null : null)
  );

  // Save unfinished answers on this account only, so leaving and returning is safe.
  useEffect(() => {
    if (!userProfile.onboardingCompleted) {
      storageService.saveCalibration({
        currentState: currentStateText,
        changesWanted: changesWantedText,
        desiredState: desiredStateText,
        result: crossReferenceData || undefined,
      }, userId);
    }
  }, [currentStateText, changesWantedText, desiredStateText, crossReferenceData, userId, userProfile.onboardingCompleted]);
  const [selectedPathwayId, setSelectedPathwayId] = useState<string>('option-1');
  const [isActivatingPath, setIsActivatingPath] = useState(false);

  // Voice & Chat States
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState('');
  const voiceDraftBaseRef = useRef('');
  const activeVoiceTranscriptRef = useRef('');
  const voiceReplySubmittedRef = useRef(false);
  const [isVoiceMuted, setIsVoiceMuted] = useState(false);

  // Speaker Button States for the three onboarding questions
  const [speakerStateStep1, setSpeakerStateStep1] = useState<SpeakerState>('ready');
  const [speakerStateStep2, setSpeakerStateStep2] = useState<SpeakerState>('ready');
  const [speakerStateStep3, setSpeakerStateStep3] = useState<SpeakerState>('ready');
  const hasAutoSpokenStep1Ref = useRef(false);

  // General Chat In Active OS
  const [isTypingMode, setIsTypingMode] = useState(false);
  const [textInput, setTextInput] = useState('');

  // Progressive Disclosure Drawer in Active OS
  const [isLearnedDrawerOpen, setIsLearnedDrawerOpen] = useState(false);

  const activeTextAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const activeInputRef = useRef<HTMLInputElement | null>(null);

  // Auto-speak main written guidance once when onboarding screen finishes loading
  useEffect(() => {
    if (currentStep === 'tell_about_yourself' && !hasAutoSpokenStep1Ref.current) {
      hasAutoSpokenStep1Ref.current = true;
      const timer = setTimeout(() => {
        voiceEngine.speak(STEP_1_GUIDANCE, {
          onStateChange: (state) => setSpeakerStateStep1(state),
          onStart: () => setIsSpeaking(true),
          onEnd: () => setIsSpeaking(false),
          onError: () => setIsSpeaking(false),
        });
      }, 500);

      return () => clearTimeout(timer);
    }
  }, [currentStep]);

  // A new onboarding question should never inherit the previous page's scroll position.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [currentStep]);

  // Auto-focus input / textarea when step changes
  useEffect(() => {
    if (currentStep === 'tell_about_yourself' || currentStep === 'what_would_you_change' ||
        currentStep === 'who_do_you_wanna_be') {
      setTimeout(() => {
        if (activeTextAreaRef.current) {
          activeTextAreaRef.current.focus({ preventScroll: true });
          document.getElementById(currentStep === 'tell_about_yourself' ? 'aim-onboarding-step-1' : currentStep === 'what_would_you_change' ? 'aim-onboarding-step-2' : 'aim-onboarding-step-3')?.scrollIntoView({ block: 'start' });
        }
      }, 100);
    }
  }, [currentStep]);

  // Clean up voice engine on unmount
  useEffect(() => {
    return () => {
      voiceEngine.stopListening();
      voiceEngine.stopSpeaking();
    };
  }, []);

  // Speaker Button Click Handler for Step 1
  const handleSpeakerClickStep1 = () => {
    const textToSpeak = STEP_1_GUIDANCE;
    if (speakerStateStep1 === 'playing') {
      voiceEngine.pause();
    } else if (speakerStateStep1 === 'paused') {
      voiceEngine.resume();
    } else {
      voiceEngine.speak(textToSpeak, {
        onStateChange: (state) => setSpeakerStateStep1(state),
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    }
  };

  // Speaker Button Click Handler for Step 2
  const handleSpeakerClickStep2 = () => {
    const textToSpeak = STEP_2_GUIDANCE;
    if (speakerStateStep2 === 'playing') {
      voiceEngine.pause();
    } else if (speakerStateStep2 === 'paused') {
      voiceEngine.resume();
    } else {
      voiceEngine.speak(textToSpeak, {
        onStateChange: (state) => setSpeakerStateStep2(state),
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    }
  };

  const handleSpeakerClickStep3 = () => {
    if (speakerStateStep3 === 'playing') voiceEngine.pause();
    else if (speakerStateStep3 === 'paused') voiceEngine.resume();
    else voiceEngine.speak(STEP_3_GUIDANCE, {
      onStateChange: (state) => setSpeakerStateStep3(state),
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false),
    });
  };

  // Compute status pill text & style
  const getMicrophoneState = () => {
    if (errorMessage) {
      return {
        label: errorMessage,
        colorClass: 'bg-rose-950/70 text-rose-300 border-rose-800/80',
        dotClass: 'bg-rose-500 animate-pulse',
      };
    }
    if (isListening) {
      return {
        label: 'I’m listening… speak freely',
        colorClass: 'bg-blue-950/80 text-blue-300 border-blue-800/80 shadow-sm shadow-blue-500/20',
        dotClass: 'bg-blue-400 animate-ping',
      };
    }
    if (isThinking) {
      return {
        label: 'AIM is cross-referencing…',
        colorClass: 'bg-amber-950/80 text-amber-300 border-amber-800/80',
        dotClass: 'bg-amber-400 animate-pulse',
      };
    }
    if (isSpeaking) {
      return {
        label: 'AIM is speaking…',
        colorClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-800/80 shadow-sm shadow-emerald-500/20',
        dotClass: 'bg-emerald-400 animate-pulse',
      };
    }
    return {
      label: 'Tap to talk',
      colorClass: 'bg-slate-900/90 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white',
      dotClass: 'bg-indigo-400',
    };
  };

  const micState = getMicrophoneState();

  // Voice toggle for dictation or chatting
  const handleToggleVoice = () => {
    setErrorMessage(null);

    // Stop speaking immediately when microphone is activated
    voiceEngine.stopSpeaking(true);
    setIsSpeaking(false);
    setSpeakerStateStep1('ready');
    setSpeakerStateStep2('ready');
    setSpeakerStateStep3('ready');

    if (isListening) {
      // Keep accepting the final phrase until recognition actually ends.
      // The session's existing state callback handles the final draft.
      voiceEngine.finishListening();
    } else {
      activeVoiceTranscriptRef.current = '';
      voiceReplySubmittedRef.current = false;
      setLiveTranscript('');
      voiceDraftBaseRef.current = currentStep === 'tell_about_yourself' ? currentStateText.trim() :
        currentStep === 'what_would_you_change' ? changesWantedText.trim() :
        currentStep === 'who_do_you_wanna_be' ? desiredStateText.trim() : '';

      const started = voiceEngine.startListening(
        (text) => {
          setLiveTranscript(text);
          if (currentStep === 'active_os') activeVoiceTranscriptRef.current = text;

          // Interim results replace the current utterance instead of repeating it.
          const answer = [voiceDraftBaseRef.current, text].filter(Boolean).join(' ');
          if (currentStep === 'tell_about_yourself') {
            setCurrentStateText(answer);
            setCrossReferenceData(null);
          } else if (currentStep === 'what_would_you_change') {
            setChangesWantedText(answer);
            setCrossReferenceData(null);
          } else if (currentStep === 'who_do_you_wanna_be') {
            setDesiredStateText(answer);
            setCrossReferenceData(null);
          }
        },
        (listening) => {
          setIsListening(listening);
          if (!listening && currentStep === 'active_os' && !voiceReplySubmittedRef.current && activeVoiceTranscriptRef.current.trim()) {
            voiceReplySubmittedRef.current = true;
            void handleProcessActiveOSInput(activeVoiceTranscriptRef.current.trim());
          }
        },
        (message) => {
          setErrorMessage(message);
          setIsListening(false);
        }
      );

      if (!started) {
        setErrorMessage('Microphone unavailable. You can type unlimited text directly!');
        onToast('Microphone unavailable or blocked. Type directly in the text area.');
      }
    }
  };

  // Step 1: save the current situation before asking what should change.
  const handleProceedToChanges = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!currentStateText.trim()) {
      onToast('Please share a bit about your current situation so AIM can understand your baseline.');
      return;
    }

    // Save progress
    storageService.saveCalibration({
      currentState: currentStateText.trim(),
      changesWanted: changesWantedText,
      desiredState: desiredStateText.trim(),
      result: changesWantedText.trim() ? crossReferenceData || undefined : undefined,
    }, userId);

    voiceEngine.stopListening();
    setIsListening(false);
    if (!isVoiceMuted) voiceEngine.speak(STEP_2_GUIDANCE);

    setCurrentStep('what_would_you_change');
  };

  // Step 2: save the changes the user asked for before asking about the final goal.
  const handleProceedToDesiredIdentity = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!changesWantedText.trim()) {
      onToast('Please tell AIM what you would like to change.');
      return;
    }
    storageService.saveCalibration({
      currentState: currentStateText.trim(),
      changesWanted: changesWantedText.trim(),
      desiredState: desiredStateText,
      result: crossReferenceData || undefined,
    }, userId);
    voiceEngine.stopListening();
    setIsListening(false);
    if (!isVoiceMuted) voiceEngine.speak(STEP_3_GUIDANCE);

    setCurrentStep('who_do_you_wanna_be');
  };

  // Step 3: all three answers are required before AIM builds a plan.
  const handleTriggerCrossReference = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!currentStateText.trim() || !changesWantedText.trim() || !desiredStateText.trim()) {
      onToast('Please answer all three questions before AIM builds your plan.');
      return;
    }

    setIsListening(false);
    voiceEngine.stopListening();
    setErrorMessage(null);
    setCrossReferenceData(null);
    storageService.saveCalibration({
      currentState: currentStateText.trim(),
      changesWanted: changesWantedText.trim(),
      desiredState: desiredStateText.trim(),
    }, userId);
    setCurrentStep('cross_referencing');
    setIsThinking(true);

    try {
      const result = plainPlanOptions(await api.crossReferencePathways({
        currentState: currentStateText.trim(),
        changesWanted: changesWantedText.trim(),
        desiredState: desiredStateText.trim(),
        userProfile,
      }));
      if (!result?.pathways?.length) throw new Error('AIM returned no pathways');

      setCrossReferenceData(result);
      if (result.recommendedOptionId) {
        setSelectedPathwayId(result.recommendedOptionId);
      }

      // Save calibration data
      storageService.saveCalibration({
        currentState: currentStateText.trim(),
        changesWanted: changesWantedText.trim(),
        desiredState: desiredStateText.trim(),
        result,
      }, userId);

      setCurrentStep('pathway_selection');

      // Voice summary
      if (!isVoiceMuted && result.analysis?.empoweringInsight) {
        const spokenIntro = `I put together a few ways forward. ${result.analysis.empoweringInsight}`;
        voiceEngine.speak((spokenIntro || '').replace(/[*#_`]/g, ''));
      }
    } catch (err: any) {
      console.error('Cross reference error:', err);
      setErrorMessage('AIM couldn’t build your plan right now. Your answers are saved. Please try again.');
      setCurrentStep('who_do_you_wanna_be');
    } finally {
      setIsThinking(false);
    }
  };

  // Activate Selected Pathway into the User's Life OS
  const handleActivatePathway = async (pathway: PathwayOption) => {
    if (!crossReferenceData) return;
    setIsActivatingPath(true);
    setErrorMessage(null);

    // 1. Update User Profile
    const updatedProfile: UserProfile = {
      ...userProfile,
      desiredIdentity: crossReferenceData.synthesizedProfile.desiredIdentity || desiredStateText.trim(),
      coreMission: crossReferenceData.synthesizedProfile.coreMission || desiredStateText.trim(),
      primaryObstacle: crossReferenceData.synthesizedProfile.primaryObstacle || '',
      topSkills: crossReferenceData.synthesizedProfile.topSkills || [],
      coreValues: crossReferenceData.synthesizedProfile.coreValues || [],
      ninetyDayTrajectory: pathway.projected30DayOutcome || '',
      onboardingCompleted: true,
      firstRunGuideStep: 'intro',
    };
    // 2. Populate Initial Goals
    const newGoals: Goal[] = crossReferenceData.suggestedInitialGoals.map((g, idx) => ({
      id: 'goal-calibrated-' + (idx + 1) + '-' + Date.now(),
      title: g.title,
      why: g.why,
      category: g.category,
      targetDate: new Date(Date.now() + 60 * 86400000).toISOString().split('T')[0],
      currentProgress: 0,
      obstacles: pathway.obstaclesNeutralized,
      milestones: g.milestones.map((m, mIdx) => ({
        id: `m-${idx}-${mIdx}`,
        title: m,
        completed: false,
      })),
      status: 'active',
      createdAt: new Date().toISOString(),
    }));
    // 3. Populate Today's Priority Tasks
    const newPriorityTasks = (crossReferenceData.suggestedTodayTasks || []).map((t, idx) => ({
      id: 'task-calibrated-' + (idx + 1) + '-' + Date.now(),
      task: t.task,
      description: ensureDetailedTaskGuidance(t.task, t.description),
      category: t.category,
      timeEstimate: t.timeEstimate,
      impact: t.impact,
      completed: false,
    }));

    const startingPlan: DailyPlan = {
      ...dailyPlan,
      theme: pathway.title,
      mindsetReminder: pathway.tagline,
      priorityTasks: newPriorityTasks,
    };

    // 4. Log Memory Item of this Foundational Alignment
    const foundationalMemory: MemoryItem = {
      id: 'mem-alignment-' + Date.now(),
      title: `Your starting plan: ${pathway.title}`,
      content: `CURRENT SITUATION:\n${currentStateText}\n\nWHAT THEY WANT TO CHANGE:\n${changesWantedText}\n\nYOUR GOAL:\n${desiredStateText}\n\nCHOSEN PLAN: ${pathway.title}\n${pathway.whyItFits}\n\nFIRST 48-HOUR STEPS:\n${pathway.actionPlan48h.join('\n')}`,
      category: 'Goals',
      tags: ['alignment', 'identity', 'pathway'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      importance: 'critical',
    };
    // 5. Update Chat with AIM confirmation
    const activationMessage: ChatMessage = {
      id: 'msg-calibrated-' + Date.now(),
      role: 'aim',
      content: `🎯 **Your plan is ready: ${pathway.title}**\n\nHere’s your starting point, based on what you told me:\n\n- **Your goal:** ${updatedProfile.desiredIdentity}\n- **Start with:** ${pathway.actionPlan48h[0]}\n- **What we’ll work on:** ${pathway.obstaclesNeutralized.join(', ')}\n\nYour plan and goals are saved. How do you want today to go?`,
      timestamp: new Date().toISOString(),
      category: 'Goals',
    };
    try {
      await onCommitOnboarding({ profile: updatedProfile, plan: startingPlan, goals: newGoals, memory: foundationalMemory });
      onUpdateChat([...chatMessages, activationMessage]);
      storageService.saveCalibration({
        currentState: currentStateText,
        changesWanted: changesWantedText,
        desiredState: desiredStateText,
        result: crossReferenceData,
      }, userId);
      setIsActivatingPath(false);
      setCurrentStep('active_os');
      onToast(`Your plan is ready: ${pathway.title}`);
    } catch (error) {
      console.error('Could not save starting plan:', error);
      setErrorMessage('AIM couldn’t save your starting plan yet. Your answers are still here. Please try again.');
      setIsActivatingPath(false);
    }
  };

  // Process live conversation in Active OS
  const handleProcessActiveOSInput = async (userInput: string) => {
    if (!userInput.trim()) return;

    setErrorMessage(null);
    setIsListening(false);
    setIsThinking(true);
    setLiveTranscript('');
    setTextInput('');

    const userMessage: ChatMessage = {
      id: 'msg-user-' + Date.now(),
      role: 'user',
      content: userInput,
      timestamp: new Date().toISOString(),
    };

    const newChatHistory = [...chatMessages, userMessage];
    onUpdateChat(newChatHistory);

    try {
      const response = await api.chatWithAIM({
        message: userInput,
        history: newChatHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        userProfile,
      });

      const aimReply = response.reply;
      if (!aimReply?.trim()) throw new Error('AIM returned an empty reply');

      const aimMessage: ChatMessage = {
        id: 'msg-aim-' + Date.now(),
        role: 'aim',
        content: aimReply,
        timestamp: new Date().toISOString(),
      };

      onUpdateChat([...newChatHistory, aimMessage]);

      if (!isVoiceMuted && aimReply) {
        setIsSpeaking(true);
        const spokenText = (aimReply || '').replace(/[*#_`]/g, '');
        void voiceEngine.speak(spokenText, {
          onStart: () => setIsSpeaking(true),
          onEnd: () => setIsSpeaking(false),
          onError: () => {
            setIsSpeaking(false);
            setErrorMessage('I replied, but my voice could not play. Check your sound and try the speaker again.');
          },
        });
      }
    } catch (err) {
      setErrorMessage('I couldn’t get a reply right now. Please try again.');
      setIsSpeaking(false);
    } finally {
      setIsThinking(false);
    }
  };

  // ----------------------------------------------------
  // RENDER STEP 1: TELL ME ABOUT YOURSELF (THE GOOD, BAD & UGLY)
  // ----------------------------------------------------
  if (currentStep === 'tell_about_yourself') {
    return (
      <div
        id="aim-onboarding-step-1"
        className="min-h-[calc(100vh-120px)] flex flex-col items-center justify-start px-4 py-6 max-w-3xl mx-auto text-center animate-fadeIn"
      >
          <span className="self-start inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-indigo-950/80 text-indigo-300 border border-indigo-800">
            <Sparkles className="w-3 h-3 text-indigo-400" />
            Step 1: Who are you?
          </span>
        {/* Floating Orb */}
        <div className="relative flex items-center justify-center my-2">
          <div className="absolute w-44 h-44 rounded-full bg-indigo-600/25 blur-2xl pointer-events-none" />
          <AimOrbCanvas
            size={130}
            isListening={isListening}
            isSpeaking={isSpeaking}
            isThinking={isThinking}
            onClick={handleToggleVoice}
            className="z-10 cursor-pointer"
          />
        </div>

        {/* Introduction & Prompt */}
        <div className="space-y-2 mt-3 max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Hello. I’m AIM.
          </h1>
        </div>

        {/* Unlimited Character Space Text Area */}
        <form onSubmit={handleProceedToChanges} className="w-full mt-5 text-left space-y-3">
          <div className="relative bg-slate-900/90 border border-slate-800 focus-within:border-indigo-500/80 rounded-2xl p-4 shadow-xl transition-all">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs text-slate-400 mb-2 pb-2 border-b border-slate-800/80 gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-300 flex items-center gap-1.5">
                  <Brain className="w-4 h-4 text-indigo-400" />
                  Where you are right now
                </span>
              </div>

            </div>

            <textarea
              ref={activeTextAreaRef}
              id="aim-current-state-textarea"
              value={currentStateText || ''}
              onChange={(e) => { setCurrentStateText(e.target.value); setCrossReferenceData(null); }}
              rows={5}
              placeholder="For example: I'm looking for steady work and I feel overwhelmed by everything I need to do."
              className="w-full bg-transparent pb-16 text-sm sm:text-base text-slate-100 placeholder-slate-500 focus:outline-none resize-y leading-relaxed font-sans scrollbar-thin"
            />
            <div data-testid="current-state-voice-controls" className="absolute bottom-3 right-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleToggleVoice}
                aria-label={isListening ? 'Stop dictation' : 'Start dictation'}
                aria-pressed={isListening}
                title={isListening ? 'Stop dictation' : 'Speak your answer'}
                className="inline-flex items-center justify-center w-11 h-11 rounded-lg text-indigo-300 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-300"
              >
                {isListening ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
              </button>
              <AimSpeakerButton
                id="aim-step-1-speaker-btn"
                iconOnly
                className="min-h-11"
                state={speakerStateStep1}
                onClick={handleSpeakerClickStep1}
              />
            </div>


          </div>

          {/* Action Row */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <button
              id="submit-step-1-btn"
              type="submit"
              disabled={!currentStateText.trim()}
              className="w-full sm:w-auto px-7 py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition-all active:scale-95 cursor-pointer"
            >
              <span>Next: What you want to change</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    );
  }

  // ----------------------------------------------------
  // RENDER STEPS 2 AND 3: DESIRED CHANGE, THEN EVENTUAL GOAL
  // ----------------------------------------------------
  if (currentStep === 'what_would_you_change' || currentStep === 'who_do_you_wanna_be') {
    const isChangeQuestion = currentStep === 'what_would_you_change';
    const speakerState = isChangeQuestion ? speakerStateStep2 : speakerStateStep3;
    const onSpeakerClick = isChangeQuestion ? handleSpeakerClickStep2 : handleSpeakerClickStep3;
    const answer = isChangeQuestion ? changesWantedText : desiredStateText;
    return (
      <div
        id={isChangeQuestion ? 'aim-onboarding-step-2' : 'aim-onboarding-step-3'}
        className="min-h-[calc(100vh-120px)] flex flex-col items-center justify-start px-4 py-6 max-w-3xl mx-auto text-center animate-fadeIn"
      >
        {/* Floating Orb */}
        <div className="relative flex items-center justify-center my-2">
          <div className="absolute w-44 h-44 rounded-full bg-emerald-600/25 blur-2xl pointer-events-none" />
          <AimOrbCanvas
            size={130}
            isListening={isListening}
            isSpeaking={isSpeaking}
            isThinking={isThinking}
            onClick={handleToggleVoice}
            className="z-10 cursor-pointer"
          />
        </div>

        {/* Prompt Header */}
        <div className="space-y-2 mt-3 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-800">
            <Target className="w-3 h-3 text-emerald-400" />
            {isChangeQuestion ? 'Step 2 of 3 · What you want to change' : 'Step 3 of 3 · Where you want to be'}
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {isChangeQuestion ? 'What do you want to change?' : 'What’s your goal in the end?'}
          </h1>
          {!isChangeQuestion && <p className="text-sm sm:text-base text-slate-300 font-light leading-relaxed">
            Describe the life you’re working toward: money, relationships, health, or anything else that matters to you.
          </p>}
        </div>

        {/* Unlimited Character Space Text Area */}
        <form onSubmit={isChangeQuestion ? handleProceedToDesiredIdentity : handleTriggerCrossReference} className="w-full mt-5 text-left space-y-3">
          <div className="relative bg-slate-900/90 border border-slate-800 focus-within:border-emerald-500/80 rounded-2xl p-4 shadow-xl transition-all">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs text-slate-400 mb-2 pb-2 border-b border-slate-800/80 gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-300 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  {isChangeQuestion ? 'Tell me what you want to be different.' : 'Where you want to be'}
                </span>
              </div>
              {!isChangeQuestion && <span className="text-[11px] text-slate-400">
                {answer.length > 0 ? `${answer.length} chars` : 'Unlimited space'}
              </span>}
            </div>

            <div className="relative">
            <textarea
              ref={activeTextAreaRef}
              id={isChangeQuestion ? 'aim-changes-wanted-textarea' : 'aim-desired-state-textarea'}
              value={answer}
              onChange={(e) => {
                if (isChangeQuestion) setChangesWantedText(e.target.value);
                else setDesiredStateText(e.target.value);
                setCrossReferenceData(null);
                setErrorMessage(null);
              }}
              rows={5}
              placeholder={isChangeQuestion
                ? 'For example: I want to stop living paycheck to paycheck and have more time with my family.'
                : 'For example: I want financial stability, strong relationships, and better health.'}
              className="w-full bg-slate-950/80 border border-slate-800 rounded-xl p-3 sm:p-4 pb-20 sm:pb-20 text-base text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500/80 resize-none font-normal leading-relaxed"
            />

        {/* Controls Row: Microphone State Pill + Visible Speaker Button */}
        <div data-testid="answer-voice-controls" className="absolute bottom-3 right-3 left-3 flex items-center justify-end gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleToggleVoice}
            aria-label={isListening ? 'Listening… dictating live' : 'Dictate with Voice'}
            aria-pressed={isListening}
            title={isListening ? 'Stop dictation' : 'Dictate with Voice'}
            className="inline-flex items-center justify-center w-11 h-11 text-emerald-400 hover:text-emerald-200 focus-visible:outline-2 focus-visible:outline-emerald-300"
          >
            {isListening ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
          </button>

          <AimSpeakerButton
            id={isChangeQuestion ? 'aim-step-2-speaker-btn' : 'aim-step-3-speaker-btn'}
            iconOnly
            className="min-h-11"
            state={speakerState}
            onClick={onSpeakerClick}
          />
        </div>


            </div>
          </div>

          {/* Action Row */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                // Navigation must not depend on a failed audio/recognition cleanup.
                setCurrentStep(isChangeQuestion ? 'tell_about_yourself' : 'what_would_you_change');
                setIsListening(false);
                setIsSpeaking(false);
                setErrorMessage(null);
                try { voiceEngine.stopListening(); } catch { /* Continue navigating. */ }
                try { voiceEngine.stopSpeaking(true); } catch { /* Continue navigating. */ }
              }}
              id={isChangeQuestion ? 'aim-back-to-current-state' : 'aim-back-to-changes'}
              className="w-full sm:w-auto min-h-11 px-4 py-2.5 text-sm text-slate-300 hover:text-slate-200 bg-slate-900 hover:bg-slate-800 rounded-xl border border-slate-800 transition-colors flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isChangeQuestion ? 'Back to Current State' : 'Back to What You Want to Change'}</span>
            </button>

            <button
              id={isChangeQuestion ? 'submit-step-2-btn' : 'submit-cross-reference-btn'}
              type="submit"
              disabled={!answer.trim()}
              className="w-full sm:w-auto px-7 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/30 transition-all active:scale-95 cursor-pointer"
            >
              {isChangeQuestion ? <ArrowRight className="w-4 h-4" /> : <Zap className="w-4 h-4 text-emerald-200" />}
              <span>{isChangeQuestion ? 'Next: Who you want to be' : 'Build my starting plan'}</span>
            </button>
          </div>
        </form>
        {errorMessage && <p role="alert" className="mt-3 text-sm text-rose-300">{errorMessage}</p>}
      </div>
    );
  }

  // ----------------------------------------------------
  // RENDER AI ANALYSIS AFTER ALL THREE ANSWERS
  // ----------------------------------------------------
  if (currentStep === 'cross_referencing') {
    return (
      <div
        id="aim-cross-referencing-loading"
        className="min-h-[calc(100vh-140px)] flex flex-col items-center justify-center px-4 py-12 max-w-xl mx-auto text-center space-y-6 animate-fadeIn"
      >
        <div className="relative flex items-center justify-center">
          <div className="absolute w-60 h-60 rounded-full bg-indigo-500/30 blur-3xl animate-pulse" />
          <AimOrbCanvas size={180} isListening={false} isSpeaking={false} isThinking={true} />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            AIM is putting your plan together
          </h2>
          <p className="text-sm text-slate-400 font-light max-w-md mx-auto">
            We’re using your answers to find a few ways forward that fit your life.
          </p>
        </div>

        <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-xl p-4 text-left space-y-2.5 text-xs text-slate-300 shadow-lg">
          <div className="flex items-center gap-2 text-indigo-400">
            <span className="w-2 h-2 rounded-full bg-indigo-400 animate-ping" />
            <span>Looking at what you shared</span>
          </div>
          <div className="flex items-center gap-2 text-emerald-400">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            <span>Keeping your goals in mind</span>
          </div>
          <div className="flex items-center gap-2 text-purple-400">
            <span className="w-2 h-2 rounded-full bg-purple-400 animate-ping" />
            <span>Finding three plans you can choose from</span>
          </div>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // RENDER STEP 4: CROSS-REFERENCED PATHWAY SELECTION
  // ----------------------------------------------------
  if (currentStep === 'pathway_selection' && crossReferenceData) {
    const pathways = crossReferenceData.pathways || [];

    return (
      <div
        id="aim-pathway-selection-module"
        className="min-h-[calc(100vh-120px)] flex flex-col items-center justify-start px-3 sm:px-6 py-6 max-w-5xl mx-auto text-center space-y-6 animate-fadeIn"
      >
        {/* Header Diagnosis */}
        <div className="space-y-2 max-w-3xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-indigo-950/90 text-indigo-300 border border-indigo-800 shadow-sm">
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
            Step 3 of 3 · Your starting plan
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Here’s a way forward
          </h1>
          <p className="text-sm text-slate-300 font-light leading-relaxed">
            {crossReferenceData.analysis.coreGapSummary}
          </p>
        </div>

        {/* Deep Strategic Insight Banner */}
        <div className="w-full bg-slate-900/90 border border-indigo-900/50 rounded-2xl p-4 sm:p-5 text-left text-xs sm:text-sm text-slate-300 backdrop-blur-sm shadow-xl space-y-3">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
            <span className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
              <Brain className="w-4 h-4 text-indigo-400" />
              What you told us
            </span>
            <span className="text-[11px] text-slate-400">
              Your goal: <strong className="text-white">{crossReferenceData.synthesizedProfile.desiredIdentity}</strong>
            </span>
          </div>

          <p className="text-slate-200 italic leading-relaxed">
            “{crossReferenceData.analysis.empoweringInsight}”
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
            <div className="bg-emerald-950/30 border border-emerald-900/40 rounded-xl p-2.5">
              <span className="font-semibold text-emerald-400 block mb-1">
                What you’re good at:
              </span>
              <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                {crossReferenceData.analysis.hiddenStrengths.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>

            <div className="bg-rose-950/30 border border-rose-900/40 rounded-xl p-2.5">
              <span className="font-semibold text-rose-400 block mb-1">
                What’s getting in your way:
              </span>
              <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                {crossReferenceData.analysis.primaryBottlenecks.map((b, idx) => (
                  <li key={idx}>{b}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* Top 3 Options Grid */}
        <div className="w-full space-y-4">
          {errorMessage && <p role="alert" className="text-sm text-rose-300">{errorMessage}</p>}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-left px-1">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Flame className="w-5 h-5 text-amber-400" />
              <span>Choose your plan</span>
            </h2>
            <span className="text-xs text-slate-400">
              AIM recommends <strong className="text-indigo-300">{crossReferenceData.pathways.find(p => p.id === crossReferenceData.recommendedOptionId)?.title || 'Option 1'}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-left">
            {pathways.map((pathway) => {
              const isRecommended = pathway.id === crossReferenceData.recommendedOptionId;
              const isSelected = selectedPathwayId === pathway.id;

              return (
                <div
                  key={pathway.id}
                  id={`pathway-card-${pathway.id}`}
                  onClick={() => setSelectedPathwayId(pathway.id)}
                  className={`relative rounded-2xl p-5 flex flex-col justify-between transition-all duration-300 cursor-pointer border ${
                    isSelected
                      ? 'bg-slate-900 border-indigo-500 shadow-xl shadow-indigo-600/20 ring-1 ring-indigo-500/50'
                      : 'bg-slate-900/60 border-slate-800 hover:border-slate-700 hover:bg-slate-900/80'
                  }`}
                >
                  {/* Recommended Badge */}
                  {isRecommended && (
                    <div className="absolute -top-3 left-4 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-slate-950 shadow-md uppercase tracking-wider flex items-center gap-1">
                      <Award className="w-3 h-3" />
                      AIM Pick
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-750">
                        {pathway.pace}
                      </span>
                      {isSelected && (
                        <CheckCircle2 className="w-5 h-5 text-indigo-400 shrink-0" />
                      )}
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-white group-hover:text-indigo-300">
                        {pathway.title}
                      </h3>
                      <p className="text-xs text-slate-400 mt-1 leading-snug">
                        {pathway.tagline}
                      </p>
                    </div>

                    {/* Why It Fits */}
                    <div className="bg-slate-950/60 rounded-xl p-3 border border-slate-800/80 space-y-1.5 text-xs">
                      <span className="text-[11px] font-semibold text-indigo-300 block">
                        Why this could work for you:
                      </span>
                      <p className="text-slate-300 leading-relaxed text-[11px]">
                        {pathway.whyItFits}
                      </p>
                    </div>

                    {/* Action Plan 48h */}
                    <div className="space-y-1 text-xs">
                      <span className="text-[11px] font-semibold text-slate-400 block">
                        Your next two days:
                      </span>
                      <ul className="space-y-1 text-slate-300 text-[11px]">
                        {pathway.actionPlan48h.map((step, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0 mt-1.5" />
                            <span>{step}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* 30-day Outcome */}
                    <div className="pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
                      <strong className="text-slate-200">What you could work toward this month:</strong> {pathway.projected30DayOutcome}
                    </div>
                  </div>

                  {/* Activate Button Inside Card */}
                  <div className="pt-4 mt-4 border-t border-slate-800/80">
                    <button
                      type="button"
                      disabled={isActivatingPath}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleActivatePathway(pathway);
                      }}
                      className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                        isSelected
                          ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>{isActivatingPath && selectedPathwayId === pathway.id ? 'Saving your plan...' : 'Use this plan'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Back / Re-enter Options */}
        <div className="flex items-center justify-center gap-4 pt-2 text-xs">
          <button
            type="button"
            onClick={() => { setCrossReferenceData(null); setCurrentStep('tell_about_yourself'); }}
            className="text-slate-400 hover:text-slate-200 transition-colors flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Edit My Disclosures</span>
          </button>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // RENDER STEP 5: ACTIVE CONVERSATIONAL LIFE OS HOME
  // ----------------------------------------------------
  return (
    <div
      id="aim-conversational-home"
      className="min-h-[calc(100vh-140px)] flex flex-col items-center justify-between px-4 py-4 sm:py-6 max-w-xl mx-auto text-center animate-fadeIn"
    >
      {/* 1. Top Minimal Header Branding */}
      <div id="aim-home-header" className="space-y-1 pt-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white flex items-center justify-center gap-2">
          <span>AIM</span>
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 font-light">
          Your personal life operating system
        </p>

        {/* Active Identity Pill */}
        {userProfile.desiredIdentity && (
          <div className="pt-1 flex items-center justify-center gap-2">
            <button
              onClick={() => setCurrentStep('tell_about_yourself')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-slate-900 hover:bg-slate-850 text-indigo-300 border border-slate-800 hover:border-indigo-800 transition-all cursor-pointer group"
              title="Change your answers or goals"
            >
              <Sparkles className="w-3 h-3 text-emerald-400" />
              <span>Your goal: {userProfile.desiredIdentity}</span>
              <RotateCcw className="w-3 h-3 text-slate-500 group-hover:text-indigo-300 ml-1" />
            </button>
          </div>
        )}
      </div>

      {/* 2. Central Intelligent Floating Voice Orb */}
      <div className="flex flex-col items-center justify-center my-auto py-3 sm:py-5 w-full">
        <div className="relative flex items-center justify-center">
          {/* Ambient Glow Aura */}
          <div
            className={`absolute w-64 h-64 sm:w-72 sm:h-72 rounded-full transition-all duration-700 pointer-events-none blur-3xl opacity-30 ${
              isListening
                ? 'bg-blue-500/50 scale-110'
                : isSpeaking
                ? 'bg-emerald-500/50 scale-115'
                : isThinking
                ? 'bg-amber-500/50 scale-105'
                : 'bg-indigo-600/30'
            }`}
          />

          <AimOrbCanvas
            size={chatMessages.length > 0 ? 128 : 220}
            isListening={isListening}
            isSpeaking={isSpeaking}
            isThinking={isThinking}
            onClick={handleToggleVoice}
            className="z-10 transition-transform active:scale-95 hover:scale-105"
          />
        </div>

        {/* 8. Clearly Visible Microphone State Pill */}
        <button
          id="aim-mic-state-indicator"
          onClick={handleToggleVoice}
          className={`mt-4 inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-medium border transition-all duration-300 cursor-pointer ${micState.colorClass}`}
          title={isListening ? 'Click to finish speaking' : 'Click to talk'}
        >
          <span className={`w-2 h-2 rounded-full ${micState.dotClass}`} />
          <span>{micState.label}</span>
          {isListening && <Mic className="w-3.5 h-3.5 ml-0.5 text-blue-300 animate-pulse" />}
        </button>

        {/* Welcome Title */}
        <div className="mt-5 space-y-1 max-w-md px-2">
          <h2 className="text-xl sm:text-2xl font-semibold text-slate-100 tracking-tight">
            How do you want today to go?
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 font-normal">
            Tell me what’s going on. I’m here with you.
          </p>
        </div>

        {/* Live Conversation Reflection Bubble */}
        {chatMessages.length > 0 && (
          <div
            id="aim-recent-dialogue"
            role="region" aria-label="Latest AIM response" tabIndex={0}
            className="w-full min-w-0 min-h-[10rem] mt-4 bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 sm:p-5 text-left text-base leading-7 break-words [overflow-wrap:anywhere] backdrop-blur-sm shadow-lg space-y-3 transition-all"
          >
            {isListening && liveTranscript ? (
              <div className="flex items-start gap-2.5 text-blue-300 italic font-sans">
                <Mic className="w-4 h-4 text-blue-400 shrink-0 mt-0.5 animate-pulse" />
                <p>“{liveTranscript}”</p>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5 font-medium">
                  <span className="flex items-center gap-1.5 text-indigo-300">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                    <span>AIM</span>
                  </span>
                  <button
                    onClick={() => {
                      if (isSpeaking) {
                        voiceEngine.stopSpeaking();
                        setIsSpeaking(false);
                      }
                      setIsVoiceMuted(!isVoiceMuted);
                    }}
                    className="text-slate-400 hover:text-slate-200 transition-colors p-1"
                    title={isVoiceMuted ? 'Unmute AIM Voice' : 'Mute AIM Voice'}
                  >
                    {isVoiceMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="text-slate-200 whitespace-pre-wrap">
                  {chatMessages[chatMessages.length - 1]?.content}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Primary Action Buttons & Input Mode */}
      <div className="w-full space-y-3 pb-2">
        {!isTypingMode ? (
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 w-full">
            <button
              id="talk-to-aim-primary-btn"
              onClick={handleToggleVoice}
              className={`w-full sm:w-auto px-8 py-3.5 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2.5 shadow-xl transition-all active:scale-95 ${
                isListening
                  ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/30 animate-pulse'
                  : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/30'
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-4 h-4" />
                  <span>Finish speaking</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4 text-emerald-300" />
                  <span>Talk to AIM</span>
                </>
              )}
            </button>

            <button
              id="type-instead-secondary-btn"
              onClick={() => setIsTypingMode(true)}
              className="w-full sm:w-auto px-5 py-3 rounded-2xl text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-900 border border-transparent hover:border-slate-800 transition-all flex items-center justify-center gap-2"
            >
              <Keyboard className="w-4 h-4 text-slate-400" />
              <span>Write to AIM</span>
            </button>

            <button
              id="what-changed-life-update-btn"
              onClick={() => onNavigateToTab('life-update')}
              className="w-full sm:w-auto px-5 py-3 rounded-2xl text-xs font-medium text-indigo-300 hover:text-white bg-indigo-950/40 hover:bg-indigo-900/60 border border-indigo-800/60 transition-all flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4 text-indigo-400" />
              <span>Update my situation</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (textInput.trim()) {
                handleProcessActiveOSInput(textInput.trim());
              }
            }}
            className="w-full flex items-center gap-2 bg-slate-900/90 border border-slate-800 rounded-2xl p-1.5 focus-within:border-indigo-500/80 transition-colors shadow-lg"
          >
            <input
              ref={activeInputRef}
              id="aim-home-text-input"
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="What’s on your mind today?"
              className="min-w-0 flex-1 bg-transparent px-4 py-2.5 text-base text-white placeholder-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!textInput.trim() || isThinking}
              className="p-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white transition-colors"
              title="Send to AIM"
            >
              <Send className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsTypingMode(false)}
              className="px-2.5 py-2 text-slate-500 hover:text-slate-300 text-xs font-medium"
            >
              Close
            </button>
          </form>
        )}

        {/* Progressive Disclosure: Reveal Learned Spaces */}
        {(memories.length > 0 || goals.length > 0 || dailyPlan.priorityTasks.length > 0 || wellnessLogs.length > 0) && (
          <div className="pt-2 w-full">
            <button
              id="toggle-learned-spaces-btn"
              onClick={() => setIsLearnedDrawerOpen(!isLearnedDrawerOpen)}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors py-1 px-3 rounded-full hover:bg-slate-900"
            >
              <span>See my plan and progress</span>
              {isLearnedDrawerOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>

            {isLearnedDrawerOpen && (
              <div
                id="aim-learned-spaces-grid"
                className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-left animate-fadeIn"
              >
                {dailyPlan.priorityTasks.length > 0 && (
                  <div
                    onClick={() => onNavigateToTab('planner')}
                    className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-indigo-500/50 cursor-pointer transition-all group"
                  >
                    <div className="flex items-center justify-between text-indigo-400 mb-1">
                      <Calendar className="w-3.5 h-3.5" />
                      <span className="text-[10px] font-bold">
                        {dailyPlan.priorityTasks.length}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-200 group-hover:text-indigo-300">
                      Daily Plan
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {dailyPlan.priorityTasks[0]?.task}
                    </div>
                  </div>
                )}

                {goals.length > 0 && (
                  <div
                    onClick={() => onNavigateToTab('goals')}
                    className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-emerald-500/50 cursor-pointer transition-all group"
                  >
                    <div className="flex items-center justify-between text-emerald-400 mb-1">
                      <Target className="w-3.5 h-3.5" />
                      <span className="text-[10px] font-bold">{goals.length}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-200 group-hover:text-emerald-300">
                      Goals
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {goals[0]?.title}
                    </div>
                  </div>
                )}

                {memories.length > 0 && (
                  <div
                    onClick={() => onNavigateToTab('memory')}
                    className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-purple-500/50 cursor-pointer transition-all group"
                  >
                    <div className="flex items-center justify-between text-purple-400 mb-1">
                      <Brain className="w-3.5 h-3.5" />
                      <span className="text-[10px] font-bold">{memories.length}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-200 group-hover:text-purple-300">
                      Memory
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {memories[0]?.title}
                    </div>
                  </div>
                )}

                {wellnessLogs.length > 0 && (
                  <div
                    onClick={() => onNavigateToTab('wellness')}
                    className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-rose-500/50 cursor-pointer transition-all group"
                  >
                    <div className="flex items-center justify-between text-rose-400 mb-1">
                      <Heart className="w-3.5 h-3.5" />
                      <span className="text-[10px] font-bold">
                        {wellnessLogs.length}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-200 group-hover:text-rose-300">
                      Wellness
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {wellnessLogs[0]?.movementType || 'Energy logged'}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
