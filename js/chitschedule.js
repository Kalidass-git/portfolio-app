// A chit with a fixed schedule: for each month number, what you pay (due) and what you would receive if you took the chit that month (prize).
// Stored on the savings record as the optional field  schedule: [{ n, due, prize }]  (month 1 is the month of the start date). Older records have none and work as before.
// Pure functions, no DOM.
import { addMonths, toMs, xirr } from './calc.js';

const NUM = /\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

/**
 * Read a pasted table. One row per line: month number, amount due, amount received. Any words around the numbers
 * (for example "1வது" or "5th") and commas inside amounts are fine. Lines with no numbers or just one (a heading such as "5 lakh chit") are skipped.
 * Returns [{ n, due, prize }] sorted by month; throws a short message when a row is unclear or a month is missing.
 */
export function parseSchedule(text) {
  const rows = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const nums = (line.match(NUM) || []).map((s) => Number(s.replace(/,/g, '')));
    if (nums.length < 2) continue;
    if (nums.length === 2) throw new Error(`“${line}” needs three numbers: month, amount due, amount received.`);
    const [n, due, prize] = nums;
    if (!Number.isInteger(n) || n < 1 || n > 240) throw new Error(`“${line}”: the month number looks wrong.`);
    if (!(due > 0) || !(prize > 0)) throw new Error(`“${line}”: amounts must be above zero.`);
    if (rows.some((r) => r.n === n)) throw new Error(`Month ${n} is entered twice.`);
    rows.push({ n, due, prize });
  }
  rows.sort((a, b) => a.n - b.n);
  rows.forEach((r, i) => { if (r.n !== i + 1) throw new Error(`Month ${i + 1} is missing.`); });
  return rows;
}
/** The rows as text for the edit box. */
export const scheduleText = (rows) => (rows || []).map((r) => `${r.n}\t${r.due}\t${r.prize}`).join('\n');

/** The schedule of a chit, or [] when it has none (or it is not a chit). */
export function scheduleRows(sv) {
  const s = sv && sv.type === 'Chit' && Array.isArray(sv.schedule) ? sv.schedule : [];
  return s.filter((r) => r && r.n >= 1 && r.due > 0 && r.prize > 0).slice().sort((a, b) => a.n - b.n);
}
/** Day of month 1: the start date, else the first payment. */
export function scheduleStart(sv) {
  return sv.depositDate || sv.startDate || (sv.entries || []).map((e) => e.date).filter(Boolean).sort()[0] || null;
}
/** Date of month n (same day of the month as the start; short months use their last day). */
export function monthDate(sv, n) { const s = scheduleStart(sv); return s ? addMonths(s, n - 1) : null; }
/** The date of the last month. */
export function scheduleEnd(sv) { const r = scheduleRows(sv); return r.length ? monthDate(sv, r[r.length - 1].n) : null; }
/** Which month number a calendar month ('YYYY-MM') is: 1 for the start month; 0 before it; more than the length after the last month. null without a start date. */
export function monthNumber(sv, ym) {
  const s = scheduleStart(sv);
  if (!s) return null;
  return (Number(ym.slice(0, 4)) - Number(s.slice(0, 4))) * 12 + (Number(ym.slice(5, 7)) - Number(s.slice(5, 7))) + 1;
}
/** What the schedule says is payable in a calendar month ('YYYY-MM'); 0 when the month is outside it or there is no schedule. */
export function scheduleDue(sv, ym) {
  const rows = scheduleRows(sv), n = monthNumber(sv, ym);
  return rows.length && n >= 1 && n <= rows.length ? rows[n - 1].due : 0;
}
/**
 * What the chit returns a year if you wait and take it in the last month: every due is paid in its month and the last prize comes in the last month (XIRR).
 * This is the headline rate. There is only one sign change in these flows, so only one answer exists.
 */
export function returnIfLast(sv) {
  const rows = scheduleRows(sv);
  if (!rows.length || !scheduleStart(sv)) return null;
  const flows = rows.map((r) => ({ t: toMs(monthDate(sv, r.n)), amount: -r.due }));
  flows.push({ t: toMs(monthDate(sv, rows.length)), amount: rows[rows.length - 1].prize });
  return xirr(flows);
}
/**
 * The yearly interest you pay for taking the chit in month k instead of waiting for the last month. The dues are the same either way, so the only difference is
 * prize k now against the last prize later: prize_k grown at this rate until the last month equals the last prize. null for the last month itself (nothing to wait for).
 * (A single XIRR over all the flows is not used here: when the chit is taken in a middle month it has several answers or none.)
 */
export function earlyCost(sv, k) {
  const rows = scheduleRows(sv);
  if (!rows.length || !scheduleStart(sv) || k < 1 || k >= rows.length) return null;
  const days = (toMs(monthDate(sv, rows.length)) - toMs(monthDate(sv, k))) / 86400000;
  return days > 0 ? Math.pow(rows[rows.length - 1].prize / rows[k - 1].prize, 365 / days) - 1 : null;
}
/**
 * Everything the screens need: { rows: [{ n, date, due, prize, cost, net, now, past }], count, now, due, prize, rateNow, rateLast, totalDue, lastPrize, netNow }.
 * `now` is the current month number kept inside 1..count (before the start it is 1, after the end the last month).
 * rateLast is the headline figure: the return if you wait and take the chit in the last month. rateNow (= rows[now].cost) is what taking it this month costs a year; null in the last month.
 * net is the prize less everything you pay in over the whole chit.
 */
export function scheduleTable(sv, asOf) {
  const rows = scheduleRows(sv);
  if (!rows.length || !scheduleStart(sv)) return null;
  const raw = monthNumber(sv, asOf.slice(0, 7)), now = Math.min(rows.length, Math.max(1, raw));
  const totalDue = rows.reduce((a, r) => a + r.due, 0);
  const out = rows.map((r) => ({ n: r.n, date: monthDate(sv, r.n), due: r.due, prize: r.prize, cost: earlyCost(sv, r.n), net: r.prize - totalDue, now: r.n === now, past: r.n < raw }));
  return { rows: out, count: rows.length, now, due: rows[now - 1].due, prize: rows[now - 1].prize, rateNow: out[now - 1].cost, rateLast: returnIfLast(sv),
    totalDue, lastPrize: rows[rows.length - 1].prize, netNow: out[now - 1].net };
}
