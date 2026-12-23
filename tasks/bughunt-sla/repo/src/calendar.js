// Business time. All dates are UTC, see docs/sla.md.
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const DEFAULT_CALENDAR = { open: '09:00', close: '18:00', holidays: [] };

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const startOfDay = (date) => new Date(Math.floor(date.getTime() / DAY) * DAY);

export const isoDay = (date) => date.toISOString().slice(0, 10);

export function isWorkday(date, calendar = DEFAULT_CALENDAR) {
  const weekday = date.getUTCDay();
  return weekday !== 0 && weekday !== 6 && !calendar.holidays.includes(isoDay(date));
}

/** Opening and closing time of the day `date` is in, or null on a day off. */
export function hoursOf(date, calendar = DEFAULT_CALENDAR) {
  if (!isWorkday(date, calendar)) return null;
  const day = startOfDay(date).getTime();
  return { open: new Date(day + toMinutes(calendar.open) * MINUTE), close: new Date(day + toMinutes(calendar.close) * MINUTE) };
}

const nextDay = (date) => new Date(startOfDay(date).getTime() + DAY);

export function addBusinessMinutes(from, minutes, calendar = DEFAULT_CALENDAR) {
  let at = from;
  let left = minutes * MINUTE;
  for (;;) {
    const hours = hoursOf(at, calendar);
    if (hours && at < hours.close) {
      const start = at < hours.open ? hours.open : at;
      const room = hours.close - start;
      if (left < room) return new Date(start.getTime() + left);
      left -= room;
    }
    at = nextDay(at);
  }
}

export function businessMinutesBetween(from, to, calendar = DEFAULT_CALENDAR) {
  let total = 0;
  for (let day = from; day < to; day = new Date(day.getTime() + DAY)) {
    const hours = hoursOf(day, calendar);
    if (!hours) continue;
    const start = Math.max(hours.open, from);
    const end = Math.min(hours.close, to);
    if (end > start) total += end - start;
  }
  return Math.round(total / MINUTE);
}
