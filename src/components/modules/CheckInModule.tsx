import { VoiceTextarea } from '../common/VoiceTextField';
import { authenticatedFetch, AuthenticationError } from '../../services/authenticatedFetch';
import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import {
  PersonalOperatingContext,
  AIMProject,
  CheckInParseResult,
} from '../../types';
import { aimContextService } from '../../services/aimContextService';

interface CheckInModuleProps {
  context: PersonalOperatingContext;
  projects: AIMProject[];
  onApplyContextUpdate: (updatedContext: PersonalOperatingContext) => void;
  onApplyProjectUpdate: (updatedProjects: AIMProject[]) => void;
  onToast: (msg: string) => void;
  onNavigateToHome: () => void;
  onUserMention?: (text: string) => void;
}

export const CheckInModule: React.FC<CheckInModuleProps> = ({
  context,
  projects,
  onApplyContextUpdate,
  onApplyProjectUpdate,
  onToast,
  onNavigateToHome,
  onUserMention,
}) => {
  const [inputText, setInputText] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [parsedResult, setParsedResult] = useState<CheckInParseResult | null>(null);
  const updateField = useRef<HTMLTextAreaElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (parsedResult) reviewHeading.current?.focus();
  }, [parsedResult]);

  // Quick Action Chips
  const quickActions = [
    { label: 'I finished something', prompt: 'I finished ' },
    { label: 'I am blocked', prompt: 'I am currently blocked on ' },
    { label: 'Update a project', prompt: 'Update for project ' },
    { label: 'Change a priority', prompt: 'I want to change priority for ' },
    { label: 'Add a new project', prompt: 'I want to add a new project called ' },
    { label: 'Pause a project', prompt: 'Please pause project ' },
    { label: 'Record a job application', prompt: 'I applied for ' },
    { label: 'Update my qualifications', prompt: 'My qualifications changed: ' },
  ];

  const handleChipClick = (chipPrompt: string) => {
    setInputText((prev) => (prev ? prev + ' ' + chipPrompt : chipPrompt));
    handleEdit();
  };

  const handleEdit = () => {
    setParsedResult(null);
    updateField.current?.focus();
  };

  const handleAnalyzeCheckIn = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isAnalyzing || parsedResult || !inputText.trim()) return;
    onUserMention?.(inputText);

    setIsAnalyzing(true);
    try {
      // 1. First run deterministic local check
      const localResult = aimContextService.detectConflicts(inputText, context, projects);

      // 2. Also query server check-in endpoint for deep reasoning if available
      try {
        const res = await authenticatedFetch('/api/aim/context/check-in', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: inputText,
            context,
            projects,
          }),
        });
        if (res.ok) {
          const srv = await res.json();
          if (srv.hasConflict || srv.detectedProjectChanges?.length > 0) {
            localResult.hasConflict = Boolean(localResult.hasConflict || srv.hasConflict);
            if (Array.isArray(srv.conflicts)) {
              const serverConflicts = srv.conflicts
                .filter((conflict: unknown): conflict is string => typeof conflict === 'string')
                .map((contradiction: string) => ({ contradiction, confirmedFact: contradiction }));
              localResult.conflicts = [...(localResult.conflicts || []), ...serverConflicts];
            }
            localResult.userConfirmationRequired = true;
          }
        }
      } catch (err) {
        if (err instanceof AuthenticationError) return;
        console.warn('Server check-in fallback to local parser:', err);
      }

      setParsedResult(localResult);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleConfirmAndApply = () => {
    if (!parsedResult) return;

    // Apply project changes
    let updatedProjects = [...projects];
    if (parsedResult.detectedProjectChanges?.length) {
      for (const change of parsedResult.detectedProjectChanges) {
        updatedProjects = updatedProjects.map((p) => {
          if (p.id === change.projectId) {
            return {
              ...p,
              status: change.proposedStatus || p.status,
              lastCompletedAction: change.proposedLastAction || p.lastCompletedAction,
              nextAction: change.proposedNextAction || p.nextAction,
              whatChanged: `Updated via check-in: "${inputText.substring(0, 100)}"`,
              blockers: change.proposedBlocker
                ? Array.from(new Set([...p.blockers, change.proposedBlocker]))
                : p.blockers,
              lastUpdated: new Date().toISOString(),
            };
          }
          return p;
        });
      }
      onApplyProjectUpdate(updatedProjects);
    }

    // Record in audit log
    const updatedContext = {
      ...context,
      lastCheckInTime: new Date().toISOString(),
      auditLog: [
        {
          id: 'audit-' + Date.now(),
          timestamp: new Date().toISOString(),
          eventType: 'context_update' as const,
          description: `User check-in recorded: "${inputText.substring(0, 120)}"`,
        },
        ...context.auditLog,
      ],
    };
    onApplyContextUpdate(updatedContext);

    onToast('Check-in saved.');
    setParsedResult(null);
    setInputText('');
    onNavigateToHome();
  };

  return (
    <div id="check-in-screen" className="space-y-6 animate-fadeIn pb-12">
      {/* Header */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
        <h1 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
          <Send className="w-4 h-4 text-indigo-400" />
          Your check-in
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Tell AIM what you finished, what changed, or where you need help. You can review your update before saving.
        </p>

        {/* Quick Action Chips */}
        <div className="mt-4 pt-3 border-t border-slate-800">
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-2">
            Quick Actions
          </span>
          <div className="flex flex-wrap gap-1.5">
            {quickActions.map((chip, idx) => (
              <button
                key={idx}
                type="button"
                disabled={isAnalyzing}
                onClick={() => handleChipClick(chip.prompt)}
                className="px-2.5 py-1 text-xs rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700/60 transition-colors disabled:opacity-60"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Input Box with Mic & Submit */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5">
        <form onSubmit={handleAnalyzeCheckIn} className="space-y-3">
          <div className="space-y-2">
            <label htmlFor="check-in-update" className="block text-sm font-medium text-slate-200">What changed?</label>
            <VoiceTextarea
              id="check-in-update"
              ref={updateField}
              rows={4}
              placeholder="I finished a draft of my portfolio."
              voiceLabel="your check-in"
              value={inputText}
              readOnly={isAnalyzing}
              onChange={(e) => {
                setInputText(e.target.value);
                setParsedResult(null);
              }}
              className="w-full p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 leading-relaxed"
            />
          </div>

          {!parsedResult && (
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={isAnalyzing || !inputText.trim()}
                className="flex min-h-11 items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
              >
                <Sparkles aria-hidden="true" className={`w-4 h-4 ${isAnalyzing ? 'motion-safe:animate-spin' : ''}`} />
                <span>{isAnalyzing ? 'Reviewing…' : 'Review update'}</span>
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Preview & Conflict Review Modal / Box */}
      {parsedResult && (
        <section aria-labelledby="check-in-review" className="bg-slate-900 border border-indigo-500/50 rounded-2xl p-5 shadow-xl space-y-4">
          <div className="border-b border-slate-800 pb-3">
            <h2 id="check-in-review" ref={reviewHeading} tabIndex={-1} className="scroll-mt-24 text-base font-bold text-white">
              Review your check-in
            </h2>
          </div>

          {/* Conflict Warning List */}
          {parsedResult.hasConflict && (
            <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-800/80 text-xs text-amber-200 space-y-2">
              <div className="font-bold flex items-center gap-1.5 text-amber-300">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                Check this against what you’ve shared
              </div>
              <ul className="list-disc pl-4 space-y-1">
                {parsedResult.conflicts?.map((conflict, i) => (
                  <li key={i} className="leading-relaxed">
                    {conflict.contradiction}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Detected Project Changes */}
          {parsedResult.detectedProjectChanges?.length ? (
            <div className="space-y-2 text-sm">
              <span className="font-semibold text-slate-300 block">
                Proposed project changes
              </span>
              {parsedResult.detectedProjectChanges.map((change, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <span className="font-bold text-white">{change.projectName}</span>
                    <p className="text-slate-300">{change.explanation}</p>
                    {change.proposedNextAction && (
                      <p className="text-indigo-300">
                        <strong>Proposed Next Action:</strong> {change.proposedNextAction}
                      </p>
                    )}
                  </div>
                  {change.proposedStatus && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 uppercase font-semibold">
                      {change.proposedStatus}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-slate-300">Save this update as a check-in note.</p>}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={handleEdit}
              className="min-h-11 px-4 py-2 text-sm font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              Edit update
            </button>
            <button
              type="button"
              onClick={handleConfirmAndApply}
              className="flex min-h-11 items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              <CheckCircle2 aria-hidden="true" className="w-4 h-4" />
              <span>Save check-in</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
