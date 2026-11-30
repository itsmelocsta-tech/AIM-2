import { useState } from 'react';
import { RoyalFractal } from './RoyalFractal';

export function FractalAtmosphere({ total, completed }: { total: number; completed: number }) {
  const [enabled, setEnabled] = useState(true);
  const depth = completed === 0 ? 0 : completed === total ? 2 : 1;

  return (
    <section aria-labelledby="aim-fractal-title" className="aim-fractal-panel rounded-2xl border border-indigo-800 bg-slate-900 p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="aim-fractal-title" className="text-lg font-semibold text-amber-200">Evolving Fractal</h2>
          <p className="mt-1 text-sm text-slate-300">The pattern adds detail as you complete your saved priorities.</p>
        </div>
        <button type="button" aria-pressed={enabled} onClick={() => setEnabled(value => !value)}
          className="min-h-11 shrink-0 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-slate-200 hover:bg-slate-800">
          Show fractal
        </button>
      </div>
      {enabled && <RoyalFractal className="mx-auto block h-48 w-48 sm:h-60 sm:w-60" depth={depth} />}
      <details className="mt-3 border-t border-slate-700 text-sm text-slate-300">
        <summary className="cursor-pointer font-medium text-slate-100">A moment for balance</summary>
        <p className="mb-2 max-w-prose leading-relaxed">Ma’at is associated with truth and order in ancient Egyptian thought. For your plan today, what needs your attention, and what can wait?</p>
        <a className="underline underline-offset-4" href="https://www.britishmuseum.org/sites/default/files/2022-10/Hieroglyphs_unlocking_ancient_Egypt_large_print_guide_The_British_Museum_2.pdf" target="_blank" rel="noreferrer">Read about Ma’at at the British Museum</a>
      </details>
    </section>
  );
}
