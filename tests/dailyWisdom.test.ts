import { expect, it } from 'vitest';
import { DAILY_WISDOM, getDailyWisdom } from '../src/services/dailyWisdom';
import { DEFAULT_DAILY_PLAN } from '../src/services/storage';

it('rotates all four previously approved thinkers over four consecutive plan dates', () => {
  const readings = [27,28,29,30].map(day=>getDailyWisdom({...DEFAULT_DAILY_PLAN,date:'2026-12-'+day}));
  expect(new Set(readings.map(entry=>entry.author)).size).toBe(4);
  expect(readings.every(entry=>entry.work && entry.sourceUrl.startsWith('https://') && entry.application)).toBe(true);
});
it('is stable on reload and uses the plan date rather than browser timezone or randomness', () => {
  const plan = {...DEFAULT_DAILY_PLAN,date:'2026-12-28'};
  expect(getDailyWisdom(plan)).toEqual(getDailyWisdom({...plan}));
});
it('chooses the same author but a context-sensitive teaching when capacity is low', () => {
  for (const day of [27,28,29,30]) {
    const plan = {...DEFAULT_DAILY_PLAN,date:'2026-12-'+day,energyLevel:2,availableHours:0};
    expect(getDailyWisdom(plan).author).toBe(getDailyWisdom({...plan,energyLevel:8,availableHours:6}).author);
    expect(getDailyWisdom(plan).themes.some(theme=>theme==='rest'||theme==='adaptation'||theme==='purpose')).toBe(true);
  }
  expect(DAILY_WISDOM.every(entry=>entry.reflection && entry.application)).toBe(true);
});