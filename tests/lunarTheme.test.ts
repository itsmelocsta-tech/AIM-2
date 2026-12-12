import { describe, expect, it } from 'vitest';
import { lunarFractalImage, lunarPosition, lunarTheme, normalizeDegrees, PHASES, SIGNS } from '../src/atmosphere/lunarTheme';

describe('offline lunar atmosphere', () => {
  it('matches the April 2024 solar eclipse: new Moon at about 19 degrees Aries', () => {
    const theme = lunarTheme(new Date('2024-04-08T18:21:00Z'));
    expect(theme.sign).toBe('Aries');
    expect(theme.phase).toBe('New Moon');
    expect(theme.longitude).toBeGreaterThan(18.5);
    expect(theme.longitude).toBeLessThan(20.5);
    expect(theme.illumination).toBeLessThan(.001);
  });
  it('matches the March 2024 lunar eclipse: full Moon in Libra', () => {
    const theme = lunarTheme(new Date('2024-03-25T07:00:00Z'));
    expect(theme.sign).toBe('Libra');
    expect(theme.phase).toBe('Full Moon');
    expect(theme.illumination).toBeGreaterThan(.999);
  });
  it('uses the instant, independent of local timezone or calendar date', () => {
    expect(lunarTheme(new Date('2026-12-05T17:00:00-06:00'))).toEqual(lunarTheme(new Date('2026-12-05T23:00:00Z')));
    expect(() => lunarPosition(new Date('invalid'))).toThrow(RangeError);
    expect(normalizeDegrees(-1)).toBe(359);
    expect(normalizeDegrees(360)).toBe(0);
  });
  it('visits every sign and phase, with distinct art and palettes', () => {
    const signs = new Set<string>(), phases = new Set<string>(), art = new Set<string>();
    for (let day = 0; day < 60; day++) {
      const theme = lunarTheme(new Date(Date.UTC(2026, 11, 1 + day)));
      signs.add(theme.sign); phases.add(theme.phase);
      expect(theme.longitude).toBeGreaterThanOrEqual(0);
      expect(theme.longitude).toBeLessThan(360);
    }
    for (let sign = 0; sign < 12; sign++) for (let phase = 0; phase < 8; phase++) art.add(lunarFractalImage(sign, phase));
    expect(signs.size).toBe(SIGNS.length);
    expect(phases.size).toBe(PHASES.length);
    expect(art.size).toBe(96);
  });
});
