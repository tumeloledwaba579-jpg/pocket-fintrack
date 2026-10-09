// Pay-period helpers. A "pay period" runs from the most recent payday up to
// (not including) the next one. Used by Budgets so a user paid on the 25th
// sees 25th→24th instead of a calendar month.

function daysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

/** Start date of the pay period containing `today`. payDay is clamped to the
 *  month length, so payDay 31 means "last day" in shorter months. */
export function payPeriodStart(today: Date, payDay: number | null | undefined): Date {
  const y = today.getFullYear();
  const m = today.getMonth();
  if (!payDay) return new Date(y, m, 1);
  const thisMonthPayday = Math.min(payDay, daysInMonth(y, m));
  if (today.getDate() >= thisMonthPayday) return new Date(y, m, thisMonthPayday);
  const py = m === 0 ? y - 1 : y;
  const pm = m === 0 ? 11 : m - 1;
  return new Date(py, pm, Math.min(payDay, daysInMonth(py, pm)));
}

/** Local-date ISO (YYYY-MM-DD) — avoids toISOString() shifting the day in UTC. */
export function toLocalIso(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}
