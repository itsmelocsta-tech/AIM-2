import React, { useState } from 'react';
import { useOptionalAuth } from '../../context/AuthContext';
import { AtmosphereCalibration } from './AtmosphereCalibration';
import { FractalSoundscapes } from './FractalSoundscapes';
import {
  Sliders,
  MapPin,
  Car,
  ShieldCheck,
  Download,
  Trash2,
  Save,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { PersonalOperatingContext, AIMProject } from '../../types';

interface SettingsModuleProps {
  context: PersonalOperatingContext;
  projects: AIMProject[];
  onUpdateContext?: (updatedContext: PersonalOperatingContext) => void;
  onOpenOpportunities?: () => void;
  onToast: (msg: string) => void;
  showAtmosphere?: boolean;
}

export const SettingsModule: React.FC<SettingsModuleProps> = ({
  context,
  projects,
  onOpenOpportunities,
  onToast,
  showAtmosphere = false,
}) => {
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const user = useOptionalAuth()?.user;

  const handleExportData = () => {
    const data = {
      context,
      projects,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aim-life-os-data-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Exported your context and projects.');
  };

  const handleResetData = () => {
    localStorage.removeItem('aim_personal_context');
    localStorage.removeItem('aim_projects_data');
    localStorage.removeItem('aim_job_listings');
    localStorage.removeItem('aim_job_scan_runs');
    onToast('Cleared legacy local caches. Reloading your saved account…');
    window.location.reload();
  };

  return (
    <div id="settings-screen" className="space-y-6 animate-fadeIn pb-12">
      {/* Header */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
        <h1 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
          <Sliders className="w-4 h-4 text-indigo-400" />
          Settings
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Manage your account preferences and data.
        </p>
      </div>

      {showAtmosphere && user && <AtmosphereCalibration userId={user.uid} />}
      {showAtmosphere && <FractalSoundscapes />}
      <div className="space-y-5">
        {onOpenOpportunities && <section aria-label="Opportunity preferences" className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <h2 className="text-base font-semibold text-white">Opportunity preferences</h2>
          <p className="text-sm text-slate-300">Your search location, commute range, and vehicle access now live in Your Opportunities.</p>
          <button type="button" onClick={onOpenOpportunities} className="min-h-11 px-4 rounded-xl border border-slate-700 bg-slate-950 hover:bg-slate-800 text-sm font-semibold text-white">Open Your Opportunities</button>
        </section>}
        {/* Section 5: Data Export & Reset */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <h2 className="text-white font-bold text-sm">Your data</h2>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleExportData}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export context and projects (JSON)</span>
            </button>

            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-red-950/80 hover:bg-red-900 text-red-300 border border-red-800 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear legacy local cache</span>
            </button>
          </div>

          {showResetConfirm && (
            <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-800/80 text-xs text-red-200 space-y-2">
              <div className="font-bold flex items-center gap-1.5 text-red-300">
                <AlertTriangle className="w-4 h-4" /> Clear legacy local caches?
              </div>
              <p className="text-[11px] text-red-200">
                AIM will reload. Your saved cloud account is not deleted.
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleResetData}
                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold text-xs"
                >
                  Clear local cache
                </button>
                <button
                  type="button"
                  onClick={() => setShowResetConfirm(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

      </div>
    </div>
  );
};
