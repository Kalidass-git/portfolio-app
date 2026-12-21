// A chit with a fixed schedule: for each month number, what you pay (due) and what you would receive if you took the chit that month (prize).
// Stored on the savings record as the optional field  schedule: [{ n, due, prize }]  (month 1 is the month of the start date). Older records have none and work as before.
// prize may be left out: it is then estimated as  members x due - commission  (every member pays that month's due, the organiser keeps a fixed commission of
// commission% of the chit value, chit value = members x the largest due). Optional savings fields: members (default: the number of months), commission
// (a decimal, default 3%) and organiserMonths ([2]: months the organiser takes the chit, so it is not available to you). Estimated rows are marked est.
// This is exactly how the owner's own tables work: 20 x due - 15,000 = prize on the 5 lakh chit, 20 x due - 30,000 on the 10 lakh chit (3%).
// Pure functions, no DOM.
import { addMonths, toMs, xirr } from './calc.js';

const NUM = /\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

const DATE_AT_START = /^\s*(?:(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})|(\d{4})-(\d{2})-(\d{2}))(?=\s|,|$)/;
const pad = (n) => String(n).padStart(2, '0');
/**
 * Read a pasted table. One row per line, in either form:
 *   month number, amount due, amount received   (1  17750  340000)
 *   date, amount due, amount received           (05-12-2026  35500  680000; day-month-year, or year-month-day)
 * With dates the months are numbered 1, 2, 3... in date order and must follow one another. Words around the numbers (for example "1வது")
 * and commas inside amounts are fine. Lines with no numbers or just one (a heading such as "5 lakh chit") are skipped.
 * Returns { rows: [{ n, due, prize }], firstDate } (firstDate is the first row's date when dates were pasted, else null). Throws a short message when a row is unclear.
 */
export function parseScheduleFull(text) {
  const rows = [], dated = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(DATE_AT_START);
    const rest = m ? line.slice(m[0].length) : line;
    const nums = (rest.match(NUM) || []).map((s) => Number(s.replace(/,/g, '')));
    if (m) {
      if (nums.length < 1) throw new Error(`“${line}” needs the date and the amount due (and the amount received, if you know it).`);
      const iso = m[4] ? `${m[4]}-${m[5]}-${m[6]}` : `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
      if (Number.isNaN(Date.parse(iso + 'T00:00:00Z')) || Number(iso.slice(5, 7)) > 12) throw new Error(`“${line}”: the date looks wrong (use day-month-year).`);
      const [due, prize] = nums;
      if (!(due > 0) || (prize !== undefined && !(prize > 0))) throw new Error(`“${line}”: amounts must be above zero.`);
      dated.push({ date: iso, due, ...(prize > 0 ? { prize } : {}) });
      continue;
    }
    if (nums.length < 2) continue;
    const [n, due, prize] = nums;
    if (!Number.isInteger(n) || n < 1 || n > 240) throw new Error(`“${line}”: the month number looks wrong.`);
    if (!(due > 0) || (prize !== undefined && !(prize > 0))) throw new Error(`“${line}”: amounts must be above zero.`);
    if (rows.some((r) => r.n === n)) throw new Error(`Month ${n} is entered twice.`);
    rows.push({ n, due, ...(prize > 0 ? { prize } : {}) });
  }
  if (dated.length && rows.length) throw new Error('Some lines start with a date and some with a month number. Use one kind.');
  const all = dated.length ? dated : rows;
  if (all.some((r) => r.prize > 0) && all.some((r) => !(r.prize > 0))) throw new Error('Some lines have the amount received and some do not. Give it on every line, or on none (it is then estimated).');
  if (dated.length) {
    dated.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const ym = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
    dated.forEach((r, i) => {
      if (i && ym(r.date) === ym(dated[i - 1].date)) throw new Error(`Two lines fall in the same month (${r.date.slice(8, 10)}-${r.date.slice(5, 7)}-${r.date.slice(0, 4)}).`);
      if (i && ym(r.date) !== ym(dated[i - 1].date) + 1) throw new Error(`A month is missing before ${r.date.slice(8, 10)}-${r.date.slice(5, 7)}-${r.date.slice(0, 4)}.`);
      rows.push({ n: i + 1, due: r.due, ...(r.prize > 0 ? { prize: r.prize } : {}) });
    });
    return { rows, firstDate: dated[0].date };
  }
  rows.sort((a, b) => a.n - b.n);
  rows.forEach((r, i) => { if (r.n !== i + 1) throw new Error(`Month ${i + 1} is missing.`); });
  return { rows, firstDate: null };
}
export const parseSchedule = (text) => parseScheduleFull(text).rows;
/** The rows as text for the edit box. */
export const scheduleText = (rows) => (rows || []).map((r) => `${r.n}\t${r.due}${r.prize > 0 ? '\t' + r.prize : ''}`).join('\n');

export const DEFAULT_COMMISSION = 0.03;
/** The numbers used when the amount received is not given: members (default: the number of months), commission (default 3% of the chit value) and the chit value itself. */
export function prizeAssumption(sv, count) {
  const m = Number(sv && sv.members), c = sv && sv.commission;
  const hasC = c !== undefined && c !== null && c !== '' && Number(c) >= 0 && Number(c) < 1;
  const members = m > 0 ? Math.round(m) : count, commission = hasC ? Number(c) : DEFAULT_COMMISSION;
  const top = Math.max(0, ...((sv && Array.isArray(sv.schedule) ? sv.schedule : []).map((r) => (r && r.due > 0 ? r.due : 0))));
  const value = members * top;   // the chit value: every member pays the full instalment in the month nobody bids
  return { members, commission, value, commissionAmount: Math.round(value * commission), membersDefault: !(m > 0), commissionDefault: !hasC };
}
/**
 * The schedule of a chit, or [] when it has none (or it is not a chit). A row without an amount received gets an estimate:
 * everybody pays that month's due, so the pot is members x due, less the commission (a fixed amount: commission% of the chit value). Estimated rows carry est: true.
 * Months in sv.organiserMonths carry organiser: true: the organiser takes the chit then, so it cannot be taken by you.
 */
export function scheduleRows(sv) {
  const s = sv && sv.type === 'Chit' && Array.isArray(sv.schedule) ? sv.schedule : [];
  const raw = s.filter((r) => r && r.n >= 1 && r.due > 0).slice().sort((a, b) => a.n - b.n);
  if (!raw.length) return [];
  const as = prizeAssumption(sv, raw.length);
  const org = new Set(Array.isArray(sv.organiserMonths) ? sv.organiserMonths.map(Number) : []);
  return raw.map((r) => {
    const x = r.prize > 0 ? { ...r } : { ...r, prize: Math.max(0, Math.round(as.members * r.due - as.commissionAmount)), est: true };
    if (org.has(r.n)) x.organiser = true;
    return x;
  });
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
 * The yearly return if the chit is taken in month k. The dues are the same whenever you take it, so only the prize changes: a smaller prize means a smaller return.
 *   return(k) = (1 + return if taken in the last month) x (prize k / last prize) ^ (1 / years of the chit) - 1
 * The prize you receive early is not assumed to earn anything elsewhere. The last month gives exactly the XIRR; because prizes rise every month, every earlier
 * month gives less. (A plain XIRR over these flows has several answers or none for middle months, and assuming the early money earns the same rate elsewhere made
 * month 18 come out above month 20 on a real schedule, so neither is used.)
 */
export function returnIfTaken(sv, k) {
  const rows = scheduleRows(sv), base = returnIfLast(sv);
  if (!rows.length || base == null || k < 1 || k > rows.length || rows[k - 1].organiser) return null;
  const years = (toMs(monthDate(sv, rows.length)) - toMs(monthDate(sv, 1))) / 86400000 / 365;
  if (!(years > 0)) return null;
  return (1 + base) * Math.pow(rows[k - 1].prize / rows[rows.length - 1].prize, 1 / years) - 1;
}
/**
 * Everything the screens need: { rows: [{ n, date, due, prize, rate, net, now, past }], count, now, due, prize, rateNow, rateLast, totalDue, lastPrize, netNow }.
 * `now` is the current month number kept inside 1..count (before the start it is 1, after the end the last month).
 * rateLast is the headline figure: the return if you wait and take the chit in the last month. rateNow (= rows[now].rate) is the return if you take it this month.
 * net is the prize less everything you pay in over the whole chit.
 */
export function scheduleTable(sv, asOf) {
  const rows = scheduleRows(sv);
  if (!rows.length || !scheduleStart(sv)) return null;
  const raw = monthNumber(sv, asOf.slice(0, 7)), now = Math.min(rows.length, Math.max(1, raw));
  const totalDue = rows.reduce((a, r) => a + r.due, 0);
  const out = rows.map((r) => ({ n: r.n, date: monthDate(sv, r.n), due: r.due, prize: r.prize, est: !!r.est, organiser: !!r.organiser, rate: returnIfTaken(sv, r.n), net: r.prize - totalDue, now: r.n === now, past: r.n < raw }));
  return { rows: out, count: rows.length, now, due: rows[now - 1].due, prize: rows[now - 1].prize, rateNow: out[now - 1].rate, rateLast: returnIfLast(sv),
    totalDue, lastPrize: rows[rows.length - 1].prize, netNow: out[now - 1].net, estimated: rows.some((r) => r.est), assume: prizeAssumption(sv, rows.length), years: (toMs(monthDate(sv, rows.length)) - toMs(monthDate(sv, 1))) / 86400000 / 365 };
}

/** "2, 5" -> [2, 5]; throws on anything else. Months must exist in the schedule. */
export function parseMonthList(text, count) {
  const out = [];
  for (const part of String(text || '').split(/[\s,;]+/).filter(Boolean)) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 1 || (count && n > count)) throw new Error(`“${part}” is not a month of the schedule.`);
    if (!out.includes(n)) out.push(n);
  }
  return out.sort((a, b) => a - b);
}
