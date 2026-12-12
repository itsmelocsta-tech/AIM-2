import { describe, it, expect } from 'vitest';
import { morningSlot, mayUseGrounding } from '../server/morningSchedule.mjs';

describe('morning scheduling foundation', () => {
  it('uses the user local date and waits until 5 AM', () => {
    expect(morningSlot(new Date('2026-12-09T10:59:00Z'), 'America/Chicago')).toEqual({ localDate: '2026-12-09', due: false });
    expect(morningSlot(new Date('2026-12-09T11:00:00Z'), 'America/Chicago')).toEqual({ localDate: '2026-12-09', due: true });
    expect(morningSlot(new Date('2026-12-09T10:00:00Z'), 'Asia/Kathmandu')).toEqual({ localDate: '2026-12-09', due: true });
  });
  it('uses the current daylight-saving offset', () => {
    expect(morningSlot(new Date('2026-03-08T09:59:00Z'), 'America/Chicago').due).toBe(false);
    expect(morningSlot(new Date('2026-03-08T10:00:00Z'), 'America/Chicago').due).toBe(true);
  });
  it('rejects missing and invalid time zones', () => {
    expect(() => morningSlot(new Date(), '')).toThrow();
    expect(() => morningSlot(new Date(), 'not/a-zone')).toThrow();
  });
  it('fails closed unless all grounding controls are explicitly satisfied', () => {
    expect(mayUseGrounding()).toBe(false);
    expect(mayUseGrounding({ enabled: true, budgetEnforced: true })).toBe(false);
    expect(mayUseGrounding({ enabled: true, budgetEnforced: true, reservationAcquired: true })).toBe(true);
  });
});
