// Pure scheduling helpers. No provider calls or scheduled jobs are enabled here.
export function morningSlot(now, timeZone, hour = 5, minute = 0) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new TypeError('Invalid date');
  if (typeof timeZone !== 'string' || !timeZone.trim()) throw new TypeError('Time zone required');
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) throw new RangeError('Invalid local time');
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const parts = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
  const localDate = `${parts.year}-${parts.month}-${parts.day}`;
  const currentMinute = Number(parts.hour) * 60 + Number(parts.minute);
  return { localDate, due: currentMinute >= hour * 60 + minute };
}

// Fail closed. Merely configuring credentials never turns on paid calls.
export function mayUseGrounding({ enabled, budgetEnforced, reservationAcquired } = {}) {
  return enabled === true && budgetEnforced === true && reservationAcquired === true;
}
