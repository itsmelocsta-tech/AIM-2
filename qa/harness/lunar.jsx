import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LunarTheme } from '../../src/components/common/LunarTheme';
import '../../src/index.css';
function Harness() {
  const [view, setView] = useState('Today');
  return <LunarTheme><main className="mx-auto max-w-4xl p-6 text-slate-100">
    <h1 className="text-3xl mb-6">AIM · Your next move</h1>
    <nav className="flex gap-4 mb-8">{['Today', 'Planner', 'Settings'].map(name => <button key={name} onClick={() => setView(name)} className="bg-indigo-600 px-3 py-2 rounded-xl">{name}</button>)}</nav>
    <section className="bg-slate-900 rounded-2xl p-6"><h2 className="text-xl mb-3">{view}</h2><p>A calmer space for your next move.</p><label className="block mt-6">Your intention<input className="block bg-slate-950 border border-slate-700 p-3 mt-2 rounded-xl" /></label></section>
  </main></LunarTheme>;
}
createRoot(document.getElementById('root')).render(<Harness />);
