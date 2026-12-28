import React, { useEffect, useRef, useState } from 'react';
import { Brain, Calendar, ChevronDown, Clock, Compass, Heart, Layers, MessageSquare, Send, Sliders, Sparkles, Target, Users } from 'lucide-react';
import type { AimModuleId } from '../../services/moduleAccessService';

const tabs: { id: AimModuleId; label: string; icon: React.ElementType }[] = [
  { id: 'home', label: 'Today', icon: Sparkles },
  { id: 'planner', label: 'My plan', icon: Calendar },
  { id: 'check-in', label: 'Check-In', icon: Send },
  { id: 'chat', label: 'Conversation', icon: MessageSquare },
  { id: 'scanner', label: 'Your Opportunities', icon: Compass },
  { id: 'projects', label: 'Projects', icon: Layers },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'memory', label: 'Memory Vault', icon: Brain },
  { id: 'wellness', label: 'Wellness', icon: Heart },
  { id: 'relationships', label: 'Relationships', icon: Users },
  { id: 'history', label: 'History', icon: Clock },
  { id: 'settings', label: 'Settings', icon: Sliders },
];

/** The existing header action opens contextual sections; nothing is rendered as a second header row. */
export function ContextualNavigation({ availableModules, activeTab, onNavigate, unlockedSpacesCount = 0, accountId }: {
  availableModules: ReadonlySet<AimModuleId>; activeTab: string; onNavigate: (id: AimModuleId) => void; unlockedSpacesCount?: number; accountId?: string;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  useEffect(() => { setOpen(false); }, [activeTab, accountId]);
  const navigate = (id: AimModuleId) => {
    setOpen(false);
    trigger.current?.focus();
    onNavigate(id);
  };
  return <div ref={container} className="shrink-0">
    <button ref={trigger} id="explore-spaces-header-btn" type="button" aria-label="Life Spaces" aria-expanded={open}
      aria-controls="aim-life-spaces-menu" onClick={() => setOpen(value => !value)}
      className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-xl font-medium bg-slate-900/90 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors">
      <Compass className="w-3.5 h-3.5 text-indigo-400 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline">Life Spaces</span>
      {unlockedSpacesCount > 0 && <span className="px-1.5 py-0.2 rounded-full bg-indigo-900 text-indigo-200 text-[10px]">{unlockedSpacesCount}</span>}
      <ChevronDown className="hidden sm:block w-3 h-3 shrink-0" aria-hidden="true" />
    </button>
    <nav id="aim-life-spaces-menu" aria-label="Your AIM sections" hidden={!open}
      className="absolute top-full left-3 right-3 sm:left-auto sm:right-4 lg:right-8 sm:w-60 mt-2 max-h-[60vh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 p-2 shadow-xl">
      {tabs.filter(tab => availableModules.has(tab.id)).map(({ id, label, icon: Icon }) =>
        <button key={id} id={`nav-tab-${id}`} type="button" aria-current={activeTab === id ? 'page' : undefined}
          onClick={() => navigate(id)}
          className={`w-full flex items-center gap-2 px-3 py-2 min-h-11 rounded-xl text-left text-sm font-medium transition-colors ${activeTab === id ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white hover:bg-slate-800/80'}`}>
          <Icon className="w-4 h-4 shrink-0" aria-hidden="true" /><span>{label}</span>
        </button>)}
    </nav>
  </div>;
}
