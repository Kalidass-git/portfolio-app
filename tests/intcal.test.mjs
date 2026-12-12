import * as C from '../js/calc.js';
import * as I from '../js/insights.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const data = { settings: {}, accounts: [], ledger: [], categories: [], categoryList: [], savings: [], receivables: [], liabilities: [], stocks: [], mutualFunds: [], sipPlans: [], gold: { purchases: [], schemes: [], chits: [], jewellery: [], others: [] },
  bonds: [{ id: 1, name: 'Bond A', holder: 'K', principal: 200000, rate: 0.1, depositDate: '2025-04-07', maturityDate: '2027-02-15', dueRule: 'first', credit: 'Monthly' }],
  fds: [{ id: 1, name: 'FD Q', account: 'K', principal: 100000, rate: 0.08, depositDate: '2025-01-10', maturityDate: '2027-01-10', interestType: 'Payout', compound: 'Quarterly', tenure: 2, tenureType: 'Years' },
        { id: 2, name: 'FD C', account: 'K', principal: 100000, rate: 0.08, depositDate: '2025-01-10', maturityDate: '2027-01-10', interestType: 'Compound', compound: 'Quarterly', tenure: 2, tenureType: 'Years' }],
  lending: [{ id: 1, name: 'Anand', principal: 50000, rate: 0.12, depositDate: '2025-06-05', maturityDate: '2027-06-05', interestType: 'Payout', compound: 'Monthly', payoutAmount: 500 }] };
const all = C.computeAll(data, { asOf: '2026-12-12' });
const ev = I.interestEvents(data, all, 3);
ok(ev.every((e) => e.date >= '2026-12-12' && e.date <= '2027-02-31'), 'only the window');
ok(!ev.some((e) => e.item === 'FD C'), 'a deposit that compounds pays nothing until the end');
const kinds = [...new Set(ev.map((e) => e.kind))].sort();
ok(kinds.join() === 'Bond interest,FD interest,Lending interest', 'all three kinds: ' + kinds);
const fd = ev.filter((e) => e.item === 'FD Q'); ok(fd.length === 1 && fd[0].date === '2027-01-10' && Math.abs(fd[0].amount - 2000) < 1, 'quarterly FD pays on its quarter date: ' + JSON.stringify(fd));
const ln = ev.filter((e) => e.item === 'Anand'); ok(ln.length === 2 && ln[0].date === '2027-01-05' && ln[1].date === '2027-02-05' && ln[0].amount === 500, 'lending pays the entered amount each month from today: ' + JSON.stringify(ln.map((x) => x.date)));
const bd = ev.filter((e) => e.item === 'Bond A'); ok(bd.map((x) => x.date).join() === '2027-01-01,2027-02-01,2027-02-15', 'bond payments, including the maturity-day one: ' + JSON.stringify(bd.map((x) => x.date)));
const last = I.interestEvents(data, C.computeAll(data, { asOf: '2027-02-01' }), 1).filter((e) => e.item === 'Bond A');
ok(last.length === 2 && last[1].date === '2027-02-15' && last[1].title.includes('last interest'), 'the last stretch is paid on the maturity day: ' + JSON.stringify(last));
const m = I.bucketByPeriod(ev, 'month'); ok(m.length >= 2 && m[0].key === '2027-01', 'month buckets');
const w = I.bucketByPeriod([{ date: '2026-12-14' }, { date: '2026-12-20' }, { date: '2026-12-21' }], 'week'); ok(w.length === 2 && w[0].key === '2026-12-14' && w[0].to === '2026-12-20' && w[0].items.length === 2, 'weeks run Monday to Sunday: ' + JSON.stringify(w.map((x) => x.key)));
const d = I.bucketByPeriod([{ date: '2026-12-14' }, { date: '2026-12-14' }, { date: '2026-12-15' }], 'day'); ok(d.length === 2 && d[0].items.length === 2, 'day buckets');
console.log(bad ? 'FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
