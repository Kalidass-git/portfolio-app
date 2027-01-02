// Copy an earlier year's Wealth outlook plan into a new draft: dates move into the new year, live settings (not unfinished edits) are copied. Needs no data file.
import * as C from '../js/calc.js';
import * as P from '../js/projector.js';
import * as PL from '../js/planner.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
ok(PL.shiftMonth('2026-05', 1) === '2027-05' && PL.shiftMonth('04', 1) === '04' && PL.shiftMonth('', 1) === '' && PL.shiftMonth(undefined, 1) === '' && PL.shiftMonth('2026-12', -1) === '2025-12', 'months move by whole years; a month of the year and blanks stay');
const a0 = { salary: 150000, oneOffs: [{ id: 'o1', name: 'Insurance', kind: 'expense', month: '2026-08', amount: 40000 }, { id: 'o2', name: 'Fees', kind: 'expense', month: '04', amount: 1 }, { id: 'o3', name: 'Bonus', kind: 'income', month: '', amount: 5 }],
  invest: [{ id: 'i1', cls: 'gold', name: 'Gold', from: '2026-03', to: '2026-11', amount: 5000 }, { id: 'i2', cls: 'funds', name: 'MF', from: '', to: '', amount: 20000 }] };
const s = PL.shiftYears(a0, 1);
ok(s.oneOffs[0].month === '2027-08' && s.oneOffs[1].month === '04' && s.oneOffs[2].month === '' && s.invest[0].from === '2027-03' && s.invest[0].to === '2027-11' && s.invest[1].from === '', 'items are moved a year');
ok(a0.oneOffs[0].month === '2026-08' && s !== a0, 'the original is untouched');

// a plan for 2026 made live, with an unfinished edit afterwards; a 2027 copy is made from the live version
const data = { settings: {}, accounts: [], ledger: [], categories: [], savings: [], bonds: [], fds: [], lending: [], receivables: [], stocks: [], mutualFunds: [], sipPlans: [], liabilities: [], targets: [], proj: [], incomeSources: [], manualMonthlyIncome: [], reportNotes: [], gold: { purchases: [], jewellery: [], others: [], holdings: [], schemes: [], chits: [] }, projector: { years: {} } };
const all = C.computeAll(data, { asOf: '2027-01-02', useLive: false });
const oc = P.cfg(data).outlooks;
const fix = (pl) => { for (const k of Object.keys(pl.initial.classes)) if (pl.initial.classes[k] == null) pl.initial.classes[k] = 0; pl.initial.classes.cash = pl.initial.net; return pl; };   // an empty file has no mix to scale, so put it all in cash
const p26 = fix(PL.freshPlan(data, all, 2026, { month: '2025-12', net: 1000000 }));
p26.a = { ...p26.a, salary: 150000, oneOffs: a0.oneOffs.map((o) => ({ ...o })), invest: a0.invest.map((o) => ({ ...o })), growth: { ...p26.a.growth, salary: 0.08 } };
PL.commit(p26, 'first', oc);
p26.a.salary = 999;   // an edit that was never made live
data.projector.years['2026'] = p26;
const list = PL.copyableYears(data, 2027);
ok(list.length === 1 && list[0].year === 2026 && list[0].live && list[0].rev === 1, 'the 2026 plan can be copied (live, revision 1)');
ok(PL.copyableYears(data, 2026).length === 0, 'a year cannot be copied from itself');
const c = PL.clonePlan(data, all, 2026, 2027, { month: '2026-12', net: 1200000 });
ok(c.year === 2027 && c.id === '2027' && c.clonedFrom === 2026 && !c.live && (c.revisions || []).length === 0, 'a draft for 2027 marked as copied from 2026');
ok(c.a.salary === 150000 && c.a.growth.salary === 0.08, 'the live settings are copied, not the unfinished edit (999)');
ok(c.a.oneOffs.length === 3 && c.a.oneOffs[0].month === '2027-08' && c.a.invest[0].to === '2027-11', 'one-time items and investment lines moved into 2027');
ok(c.initial.net === 1200000 && c.initial.asOfMonth === '2026-12', 'it starts from the month end and net worth given');
ok(p26.a.oneOffs[0].month === '2026-08', 'the 2026 plan is untouched');
ok(PL.clonePlan(data, all, 2026, 2027, { month: '2026-12', net: 1 }, { oneOffs: false }).a.oneOffs.length === 0, 'one-time items can be left out');
const fresh = PL.defaultsFor(data, all);
const r = PL.clonePlan(data, all, 2026, 2027, { month: '2026-12', net: 1 }, { refresh: true });
ok(r.a.salary === fresh.salary && r.a.expenses === fresh.expenses && r.a.growth.salary === 0.08 && r.a.oneOffs.length === 3, 'refresh takes salary, EPF, loans and expenses from the latest entries, keeps the rest');
let threw = false; try { PL.clonePlan(data, all, 2020, 2027); } catch (e) { threw = true; } ok(threw, 'no plan to copy: refused');
// the copy can be made live and projected like any plan
fix(c); const rec = PL.commit(c, 'copied', oc); ok(rec && rec.rev === 1 && PL.planPath(PL.effective(c, 'live'), oc).length === 12, 'the copy is made live and projects 12 months from December');
console.log(bad ? bad + ' failed' : 'planclone ok'); process.exit(bad ? 1 : 0);
