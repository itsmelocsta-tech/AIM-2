import React, { useState, useEffect } from 'react';
import {
  Cloud,
  Mic,
  PlusCircle,
  Sliders,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { UserProfile, DriveSyncState } from '../../types';
import { WeatherPill } from './WeatherPill';
import { formatLocalTime, getEffectiveTimeZone } from '../../utils/dateTimeUtils';
import { AimBrand } from './AimBrand';
import { ContextualNavigation } from './ContextualNavigation';
import type { AimModuleId } from '../../services/moduleAccessService';

interface HeaderProps {
  userProfile: UserProfile;
  driveState: Partial<DriveSyncState>;
  onOpenDriveModal: () => void;
  onOpenVoiceModal: () => void;
  onOpenQuickCapture: () => void;
  onOpenFoundationModal: () => void;
  onOpenAuthModal?: () => void;
  isAuthenticated?: boolean;
  userEmail?: string | null;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  unlockedSpacesCount?: number;
  availableModules: ReadonlySet<AimModuleId>;
  onNavigateToSpace: (id: AimModuleId) => void;
  showLibrary?: boolean;
  isOnboarding?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  userProfile,
  driveState,
  onOpenDriveModal,
  onOpenVoiceModal,
  onOpenQuickCapture,
  onOpenFoundationModal,
  onOpenAuthModal,
  isAuthenticated = false,
  userEmail = null,
  activeTab,
  setActiveTab,
  unlockedSpacesCount = 0,
  availableModules,
  onNavigateToSpace,
  showLibrary = false,
  isOnboarding = false,
}) => {
  const effectiveTz = getEffectiveTimeZone(userProfile.timeZone);
  const [timeStr, setTimeStr] = useState(() => formatLocalTime(new Date(), effectiveTz));

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeStr(formatLocalTime(new Date(), effectiveTz));
    }, 1000);
    return () => clearInterval(timer);
  }, [effectiveTz]);

  return (
    <header id="aim-main-header" className="sticky top-0 z-40 bg-slate-950/85 backdrop-blur-md border-b border-slate-800/80 text-slate-100 px-2 sm:px-4 lg:px-8 py-2.5 transition-colors">
      <div className="max-w-6xl mx-auto flex min-w-0 items-center justify-between gap-1 sm:gap-4">
        {/* Brand & Identity */}
        <button type="button"
          id="aim-brand-logo"
          onClick={() => setActiveTab(isOnboarding ? 'home' : 'planner')}
          className="min-h-11 flex items-center gap-1 sm:gap-2.5 cursor-pointer group shrink-0"
          title={isOnboarding ? "Return to AIM Home" : "Open Today’s Plan"}
          aria-label={isOnboarding ? "Return to AIM Home" : "Open Today’s Plan"}
        >
          <AimBrand />
          <div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="font-semibold tracking-tight text-sm sm:text-base text-white">AIM</span>
              <span className="text-[10px] sm:text-xs tracking-wide text-indigo-200 font-medium hidden min-[420px]:block">Before I Am</span>
            </div>
          </div>
        </button>

        {/* Combined local time and weather; one compact control opens the forecast. */}
        {!isOnboarding && <div id="aim-header-time-weather" className="hidden md:flex items-center shrink-0">
          <WeatherPill userTimeZone={userProfile.timeZone} localTime={{ display: timeStr, timeZone: effectiveTz }} />
        </div>}

        {/* Header Right Actions */}
        <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
          {!isOnboarding && <>
          <ContextualNavigation accountId={userProfile.id} availableModules={availableModules} activeTab={activeTab}
            onNavigate={onNavigateToSpace} unlockedSpacesCount={unlockedSpacesCount} />

          {/* Google Drive Status Button */}
          {(showLibrary || driveState.isConnected) && <button
            id="google-drive-header-btn"
            onClick={onOpenDriveModal}
            className={`min-h-11 min-w-11 justify-center flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs rounded-xl font-medium transition-colors border ${
              driveState.isConnected
                ? 'bg-emerald-950/40 text-emerald-300 border-emerald-800/60 hover:bg-emerald-900/40'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800 hover:text-slate-200'
            }`}
            aria-label="Google Drive"
            title="Google Drive Sync Status"
          >
            <Cloud className={`w-3.5 h-3.5 ${driveState.isConnected ? 'text-emerald-400' : 'text-slate-400'}`} />
            <span className="hidden lg:inline">
              {driveState.isConnected ? 'Drive Synced' : 'Google Drive'}
            </span>
          </button>}

          {/* Quick Capture Button */}
          <button
            id="quick-capture-header-btn"
            onClick={onOpenQuickCapture}
            className="min-h-11 min-w-11 justify-center flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs rounded-xl font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 transition-colors"
            aria-label="Capture"
            title="Quick Note or Thought"
          >
            <PlusCircle className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Capture</span>
          </button>

          {/* Identity Calibration / Settings */}
          <button
            id="foundation-session-btn"
            onClick={onOpenFoundationModal}
            className="min-h-11 min-w-11 inline-flex items-center justify-center p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800 transition-colors"
            aria-label="Your goals"
            title="Your goals"
          >
            <Sliders className="w-3.5 h-3.5" />
          </button>
          </>}

          {/* Account & Security Modal Trigger */}
          {onOpenAuthModal && (
            <button
              id="aim-account-btn"
              onClick={onOpenAuthModal}
              className={`min-h-11 min-w-11 justify-center flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs rounded-xl font-medium border transition-colors ${
                isAuthenticated
                  ? 'bg-indigo-950/40 text-indigo-300 border-indigo-800/60 hover:bg-indigo-900/40'
                  : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800 hover:text-slate-200'
              }`}
              aria-label={isAuthenticated ? "Account" : "Sign in to AIM"}
              title={isAuthenticated ? `Account: ${userEmail || 'Active'}` : 'Sign In to AIM'}
            >
              <ShieldCheck className={`w-3.5 h-3.5 ${isAuthenticated ? 'text-indigo-400' : 'text-slate-400'}`} />
              <span className="hidden lg:inline max-w-[8rem] truncate">
                {isAuthenticated ? (userEmail ? userEmail.split('@')[0] : 'Account') : 'Sign In'}
              </span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
