// Chit with a monthly schedule: parsing, due per month, rates. Needs no data file.
import * as CS from '../js/chitschedule.js';
import * as C from '../js/calc.js';
import { chitPending, chitCards, chitMonths } from '../js/monthinvest.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const text = `5லட்சம் சீட்டு
1வது  17750  340000
2வது  18250  350000
3வது  18750  360000
4வது  19250  370000
5வது  19750  380000
6வது. 20100  387000
7வது  20450  394000
8வது  20800  401000
9வது  21150  408000
10வது 21500 415000
11வது 21850 422000
12வது 22200 429000
13வது 22550 436000
14வது 22900 443000
15வது 23250 450000
16வது 23600 457000
17வது 24000 465000
18வது 24500 475000
19வது 24750 480000
20வது 25000 485000`;
const rows = CS.parseSchedule(text);
ok(rows.length === 20 && rows[5].n === 6 && rows[5].due === 20100 && rows[19].prize === 485000, 'pasted Tamil table is read, heading skipped');
ok(CS.parseSchedule('1\t1,000\t5,00,000\n2 1100 510000').length === 2 && CS.parseSchedule('1 1,000 5,00,000')[0].prize === 500000, 'commas in amounts');
const throws = (t) => { try { CS.parseSchedule(t); return false; } catch (e) { return true; } };
ok(throws('1 100 200\n3 100 200') && throws('1 100 200\n1 100 200') && throws('1 0 200') && throws('1 100 200\n2 110'), 'bad rows are refused (a gap, a repeat, zero, some lines without the amount received)');
ok(CS.parseSchedule('').length === 0, 'empty is fine');
ok(CS.parseSchedule(CS.scheduleText(rows)).length === 20, 'text round trip');

// pasted with dates instead of month numbers (day-month-year)
{ const D = `05-12-2026\t35500\t680000
05-01-2027\t36500\t700000
05-02-2027\t37500\t720000
05-03-2027\t38500\t740000
05-04-2027\t39500\t760000
05-05-2027\t40200\t774000
05-06-2027\t40900\t788000
05-07-2027\t41600\t802000
05-08-2027\t42300\t816000
05-09-2027\t43000\t830000
05-10-2027\t43700\t844000
05-11-2027\t44400\t858000
05-12-2027\t45100\t872000
05-01-2028\t45800\t886000
05-02-2028\t46500\t900000
05-03-2028\t47200\t914000
05-04-2028\t48000\t930000
05-05-2028\t49000\t950000
05-06-2028\t49500\t960000
05-07-2028\t50000\t970000`;
  const r = CS.parseScheduleFull(D);
  ok(r.rows.length === 20 && r.firstDate === '2026-12-05' && r.rows[0].n === 1 && r.rows[0].due === 35500 && r.rows[19].n === 20 && r.rows[19].prize === 970000, 'dated table is read as months 1 to 20');
  ok(CS.parseScheduleFull('2026-12-05 100 200\n2027-01-05 110 210').rows.length === 2 && CS.parseScheduleFull('5/12/2026, 100, 200').firstDate === '2026-12-05', 'other date forms');
  ok(throws('05-12-2026 100 200\n05-02-2027 100 200') && throws('05-12-2026 100 200\n20-12-2026 100 200') && throws('05-12-2026 100 200\n2 100 200') && throws('31-13-2026 100 200'), 'gaps, same month, mixed and bad dates are refused');
  const dv = { id: 'x', name: 'x', type: 'Chit', depositDate: r.firstDate, entries: [], schedule: r.rows };
  const tt = CS.scheduleTable(dv, '2026-12-20'); ok(tt.now === 1 && tt.due === 35500 && tt.lastPrize === 970000, 'table from dated rows');
  console.log('dated chit: return if taken in the last month %', (tt.rateLast * 100).toFixed(2), '· if taken in month 1 %', (tt.rateNow * 100).toFixed(2)); }
// the amount received is optional: estimated from members x due x (1 - commission)
{ const P = `10-06-2026\t8200
10-07-2026\t10000
10-08-2026\t8600
10-09-2026\t8800
10-10-2026\t9000
10-11-2026\t9200
10-12-2026\t9400
10-01-2027\t9600
10-02-2027\t9800
10-03-2027\t10000`;
  const r = CS.parseScheduleFull(P);
  ok(r.rows.length === 10 && r.firstDate === '2026-06-10' && r.rows[0].prize === undefined && r.rows[1].due === 10000, 'dated rows without the amount received are read');
  ok(CS.parseSchedule('1 100\n2 110').length === 2 && CS.parseSchedule('1 100\n2 110')[1].prize === undefined, 'month-number rows without it too');
  const ev = { id: 'e', name: 'e', type: 'Chit', depositDate: r.firstDate, entries: [], schedule: r.rows };
  const rows = CS.scheduleRows(ev);
  ok(rows[0].est && rows[0].prize === 10 * 8200 - 3000 && rows[9].prize === 97000, 'default estimate: 10 members, commission 3% of the chit value 100000 = 3000 (82000 -> 79000, 100000 -> 97000)');
  const ev2 = { ...ev, members: 20, commission: 0.04 }; ok(CS.scheduleRows(ev2)[9].prize === 20 * 10000 - 8000, 'members and commission from the chit (4% of 200000 = 8000)');
  ok(CS.scheduleRows({ ...ev, commission: 0 })[9].prize === 100000, 'a commission of 0 is honoured');
  const tb = CS.scheduleTable(ev, '2026-12-20');
  ok(tb.estimated && tb.now === 7 && tb.due === 9400 && tb.assume.members === 10 && tb.assume.commissionDefault && tb.assume.commissionAmount === 3000 && tb.assume.value === 100000, 'table says it is estimated and what was assumed');
  const mixed = { ...ev, schedule: [{ n: 1, due: 100, prize: 900 }, { n: 2, due: 110 }] }; ok(CS.scheduleRows(mixed)[1].est && !CS.scheduleRows(mixed)[0].est, 'a row with an amount keeps it');
  ok(CS.scheduleText(r.rows).split('\n')[0] === '1\t8200', 'text for the edit box has no empty amount');
  const sx = C.savingXirr(ev, '2026-12-20'); console.log('estimated chit: XIRR if taken last month %', sx.xirr == null ? 'none' : (sx.xirr * 100).toFixed(2), '· total dues', rows.reduce((a, x) => a + x.due, 0), '· last prize', rows[9].prize);
  ok(sx.xirrBasis === 'schedule', 'XIRR works from estimated amounts'); }
// the owner's own 5 lakh and 10 lakh tables are exactly members x due - 3% of the chit value, so leaving the amounts off must give back the amounts he entered
{ const own = CS.parseSchedule(text), bare = own.map((x) => ({ n: x.n, due: x.due }));
  const est = CS.scheduleRows({ type: 'Chit', depositDate: '2026-06-05', entries: [], schedule: bare });
  ok(est.every((e, i) => e.prize === own[i].prize), 'the 5 lakh table is reproduced from the dues alone (20 members, 3% = 15000)'); }
// the organiser takes month 2: not available to you
{ const r = CS.parseScheduleFull('10-06-2026 8200\n10-07-2026 10000\n10-08-2026 8600\n10-09-2026 8800\n10-10-2026 9000\n10-11-2026 9200\n10-12-2026 9400\n10-01-2027 9600\n10-02-2027 9800\n10-03-2027 10000');
  const ov = { id: 'o', name: 'o', type: 'Chit', depositDate: r.firstDate, entries: [], schedule: r.rows, organiserMonths: [2] };
  const tb = CS.scheduleTable(ov, '2026-12-20');
  ok(tb.rows[1].organiser && tb.rows[1].rate === null && !tb.rows[0].organiser && tb.rows[0].rate != null, 'month 2 is the organiser: no return for it');
  ok(CS.parseMonthList('2, 5', 10).join() === '2,5' && CS.parseMonthList('', 10).length === 0 && (() => { try { CS.parseMonthList('11', 10); return false; } catch (e) { return true; } })(), 'organiser months are read and checked');
  const rowsO = tb.rows.filter((x) => !x.organiser).map((x) => x.rate); ok(rowsO.every((v, i, a) => i === 0 || v > a[i - 1]), 'the other months still rise one by one');
  console.log('10 month chit (3%): last month', (tb.rateLast * 100).toFixed(2) + '%', '· month 1', (tb.rows[0].rate * 100).toFixed(2) + '%', '· month 7', (tb.rows[6].rate * 100).toFixed(2) + '%'); }
const sv = { id: 'sv1', name: '5L_Test', type: 'Chit', holder: 'A', rate: 0.08, depositDate: '2026-06-05', entries: [{ date: '2026-06-05', amount: 17750 }], schedule: rows };
ok(CS.monthDate(sv, 1) === '2026-06-05' && CS.monthDate(sv, 20) === '2028-01-05' && CS.scheduleEnd(sv) === '2028-01-05', 'month dates and end');
ok(CS.scheduleDue(sv, '2026-06') === 17750 && CS.scheduleDue(sv, '2026-12') === 20450 && CS.scheduleDue(sv, '2028-01') === 25000 && CS.scheduleDue(sv, '2028-02') === 0 && CS.scheduleDue(sv, '2026-05') === 0, 'due by calendar month');
const t = CS.scheduleTable(sv, '2026-12-20');
ok(t.now === 7 && t.due === 20450 && t.prize === 394000 && t.count === 20, 'current month 7 in December');
ok(t.totalDue === 432350 && t.lastPrize === 485000, 'totals');
const last = t.rateLast, now = t.rateNow;
console.log('return if taken last month %', (last * 100).toFixed(2), '· month 7 %', (now * 100).toFixed(2), '· month 1 %', (t.rows[0].rate * 100).toFixed(2));
ok(last > 0.14 && last < 0.18, 'last-month return about 16% a year (432,350 paid in over 20 months, 485,000 back)');
ok(Math.abs(t.rows[19].rate - last) < 1e-9, 'the last row equals the headline XIRR');
ok(t.rows.every((r, i, a) => i === 0 || r.rate > a[i - 1].rate) && t.rows.slice(0, 19).every((r) => r.rate < last), 'the return rises every month and the last month is the highest');
ok(Math.abs(t.rows[17].rate - ((1 + last) * Math.pow(475000 / 485000, 1 / t.years) - 1)) < 1e-12, 'month 18 follows the formula');
ok(t.rows[0].rate < 0 && t.rows[0].rate > -0.15, 'month 1 is a loss (340000 for 432350 paid in)');
ok(t.rows.every((r) => r.rate != null), 'every month has a figure');
ok(t.netNow === 394000 - 432350 && t.rows[19].net === 485000 - 432350, 'net against all dues');
// the same number from an independent calculation (monthly IRR compounded)
{ let lo = -0.5, hi = 0.5; const f = (r) => rows.reduce((a, x) => a - x.due / Math.pow(1 + r, x.n - 1), 0) + 485000 / Math.pow(1 + r, 19);
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; } const yearly = Math.pow(1 + lo, 12) - 1;
  ok(Math.abs(yearly - last) < 0.004, 'agrees with a monthly IRR check (' + (yearly * 100).toFixed(2) + '%)'); }

const sx = C.savingXirr(sv, '2026-12-20');
ok(sx.xirrBasis === 'schedule' && Math.abs(sx.xirr - last) < 1e-9 && Math.abs(sx.xirrNow - now) < 1e-9 && sx.xirrNowMonth === 7, 'savingXirr uses the schedule');
ok(C.savingMaturity(sv).amount === 485000 && C.savingEnd(sv) === '2028-01-05', 'maturity is the last prize, on the last month');
ok(C.savingXirr({ ...sv, closed: { date: '2027-01-05', amount: 440000 } }, '2027-02-01').xirrKind === 'actual', 'a closed chit still uses the real amount');
ok(C.savingXirr({ ...sv, schedule: undefined, payout: 480000, maturityDate: '2028-01-05' }, '2026-12-20').xirrBasis === 'payout', 'no schedule: old behaviour');
ok(chitMonths(sv, 'chit') === 20 && chitMonths({ ...sv, tenure: 18, tenureType: 'Months' }, 'chit') === 18, 'length from the schedule, tenure still wins');

const data = { savings: [sv], gold: { chits: [], schemes: [] }, settings: {} };
let mp = chitPending(data, '2026-12'); ok(mp.rows.length === 1 && mp.rows[0].pending === 20450 && !mp.rows[0].done, 'December due is month 7 of the schedule: 20450');
ok(chitPending(data, '2028-02').rows.length === 0, 'no dues after the last month');
const cc = chitCards(data, '2026-12'); ok(cc.proj.length === 1 && cc.proj[0].amount === 20800, 'next month is exact (month 8: 20800)');
ok(chitPending({ ...data, savings: [{ ...sv, schedule: undefined, monthly: 5000 }] }, '2026-12').rows[0].pending === 5000, 'without a schedule the monthly amount is used');
console.log(bad ? bad + ' failed' : 'chitschedule ok'); process.exit(bad ? 1 : 0);
