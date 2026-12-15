'use strict';

/**
 * Days the business is closed: the weekly off days and the holiday /
 * closure list from Settings → Attendance (`attendance.holidays`, a list of
 * { date: 'YYYY-MM-DD', name, paid }). A multi-day closure is stored as one
 * entry per date so every consumer can look a day up directly.
 *
 * Effects: the attendance sheet shows the day as closed, working-day counts
 * skip it, the "attendance not marked" reminder stays quiet, and a *paid*
 * holiday counts as a day worked for daily-wage staff in payroll.
 */
const { setting } = require('./policy');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function calendar() {
  const [weeklyOff, holidays] = await Promise.all([
    setting('attendance', 'weekly_off', ['Sunday']),
    setting('attendance', 'holidays', []),
  ]);
  const byDate = new Map();
  for (const h of Array.isArray(holidays) ? holidays : []) {
    if (h && ISO.test(h.date)) byDate.set(h.date, { name: h.name || 'Holiday', paid: !!h.paid });
  }
  return { weeklyOff: Array.isArray(weeklyOff) ? weeklyOff : [], holidays: byDate };
}

const weekdayOf = (date) => DAY_NAMES[new Date(`${date}T12:00:00Z`).getUTCDay()];

// Why the business is closed on `date` (YYYY-MM-DD), or null if it is open.
function closedOn(cal, date) {
  const h = cal.holidays.get(date);
  if (h) return { kind: 'holiday', name: h.name, paid: h.paid };
  if (cal.weeklyOff.includes(weekdayOf(date))) return { kind: 'weekly_off', name: `${weekdayOf(date)} (weekly off)`, paid: false };
  return null;
}

// Holidays inside a month (YYYY-MM), sorted.
function holidaysIn(cal, month) {
  return [...cal.holidays.entries()].filter(([d]) => d.startsWith(month)).sort(([a], [b]) => a.localeCompare(b)).map(([date, h]) => ({ date, ...h }));
}

module.exports = { calendar, closedOn, holidaysIn, weekdayOf, DAY_NAMES };
