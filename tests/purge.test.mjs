import * as CL from '../js/claims.js';
import * as OW from '../js/owes.js';
import * as CAT from '../js/categories.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const d = { accounts: [{ id: 'a1', name: 'HDFC', holder: 'K' }], categories: [], categoryList: [], ledger: [
  { id: 1, acct: 'a1', date: '2026-01-05', desc: 'Bill A', debit: 1000, credit: 0, category: 'Claim back', claim: { from: 'Office', cat: 'Utilities' } },
  { id: 2, acct: 'a1', date: '2026-10-05', desc: 'Bill B', debit: 500, credit: 0, category: 'Claim back', claim: { from: 'Office', cat: 'Utilities' } },
  { id: 3, acct: 'a1', date: '2026-02-01', desc: 'Received from Office', debit: 0, credit: 1000, category: 'Claim back', claimFor: [{ id: 1, amount: 1000 }], claimPrev: null },
  { id: 4, acct: 'a1', date: '2026-11-01', desc: 'Received from Office', debit: 0, credit: 200, category: 'Claim back', claimFor: [{ id: 2, amount: 200 }], claimPrev: null }], owed: [] };
CAT.add(d, { name: 'Owed back', kind: 'transfer' });
OW.addOwe(d, { to: 'Ravi', amount: 3000, date: '2026-01-10', acct: 'a1' }); OW.payOwe(d, { to: 'Ravi', amount: 3000, date: '2026-02-10', acct: 'a1' });
OW.addOwe(d, { to: 'Mom', amount: 800, date: '2026-11-10' });
const ledgerN = d.ledger.length;
ok(CL.settledClaims(d).length === 1 && CL.settledClaims(d)[0].settledOn === '2026-02-01', 'one settled claim (the other is part paid)');
ok(OW.settledOwes(d).length === 1 && OW.settledOwes(d)[0].settledOn === '2026-02-10', 'one settled owe');
ok(CL.purgeSettledClaims(d, '2026-01-01') === 0 && OW.purgeSettledOwes(d, '2026-01-01') === 0, 'nothing settled before the cutoff, nothing cleared');
ok(CL.purgeSettledClaims(d, '2026-06-01') === 1, 'old settled claim cleared');
ok(!d.ledger.find((e) => e.id === 1).claim && d.ledger.find((e) => e.id === 1).category === 'Claim back', 'its bank entry stays, still in Claim back, no longer tracked');
ok(!d.ledger.find((e) => e.id === 3).claimFor, 'its repayment is released too');
ok(d.ledger.find((e) => e.id === 4).claimFor.length === 1 && CL.claimSummary(d).total === 300, 'the part-paid claim and its repayment stay: ' + CL.claimSummary(d).total);
ok(OW.purgeSettledOwes(d, '2026-06-01') === 1 && d.owed.length === 1 && d.owed[0].to === 'Mom', 'old settled owe cleared, the open one stays');
ok(d.ledger.length === ledgerN, 'no bank entry is ever deleted');
ok(d.ledger.filter((e) => e.category === 'Owed back').every((e) => e.oweId == null && e.owePay == null), 'cleared owe bank entries are released (editable again)');
ok(CL.purgeSettledClaims(d) === 0, 'purging again clears nothing more');
console.log(bad ? 'FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
