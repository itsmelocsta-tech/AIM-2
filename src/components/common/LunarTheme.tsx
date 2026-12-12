import React, { useEffect, useMemo, useState } from 'react';
import { lunarFractalImage, lunarTheme } from '../../atmosphere/lunarTheme';

/** Single shared background, including routes outside App and all dialogs. */
export function LunarTheme({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState(() => lunarTheme());
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setTheme(lunarTheme()); };
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  const image = useMemo(() => lunarFractalImage(theme.signIndex, theme.phaseIndex), [theme.key]);
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const previous = meta?.getAttribute('content');
    meta?.setAttribute('content', `hsl(${theme.hue} 30% 8%)`);
    return () => { if (previous) meta?.setAttribute('content', previous); };
  }, [theme.hue]);
  const style = {
    '--aim-lunar-hue': theme.hue,
    '--aim-night': `hsl(${theme.hue} 30% 8%)`,
    '--aim-surface': `hsl(${theme.hue} 26% 13%)`,
    '--aim-lilac': theme.accent,
    '--aim-gold': theme.gold,
    '--aim-lunar-pattern': image,
    '--aim-photo-filter': `hue-rotate(${theme.hue - 275}deg) saturate(.85)`,
    '--aim-lunar-glow': .3 + theme.illumination * .3,
    '--aim-photo-position': `${58 + theme.phaseIndex * 3 + theme.illumination * 4}% ${38 + theme.phaseIndex * 2}%`,
  } as React.CSSProperties;
  return <div className="aim-fractal-shell aim-lunar-theme" style={style} data-moon-sign={theme.sign} data-moon-phase={theme.phase}>
    <div className="aim-lunar-photo" aria-hidden="true" />
    <div className="aim-lunar-pattern" aria-hidden="true" />
    <div className="aim-lunar-content">{children}</div>
    <div className="aim-lunar-caption" title="Approximate geocentric tropical Moon · refreshes automatically">
      {theme.phase} · Moon in {theme.sign}
    </div>
  </div>;
}
