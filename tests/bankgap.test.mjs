// Current-month cross-check of bond interest against the bank's Income Bond credits. No data file needed.
import { bondBankGap, bondBankCheck, BANK_TOLERANCE } from '../js/calc.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const mk = (bankCredit, bonds) => ({ income: [{ name: 'Income Bond', bonds, bankCredit }] });
const A = { name: 'A', expected: 3000, received: 3000, due: '2026-10-05' }, B = { name: 'B', expected: 2500, received: 2500, due: '2026-10-12' }, C = { name: 'C', expected: 1800, received: 0, due: '2026-10-28' };
let g = bondBankGap(mk(3000, [A, B, C]), '2026-10', '2026-10-25');
ok(g && g.short && g.due === 5500 && g.credited === 3000 && g.gap === 2500 && g.dueBonds.length === 2, 'missing credit found: ' + JSON.stringify(g));
g = bondBankGap(mk(5500, [A, B, C]), '2026-10', '2026-10-25'); ok(g && !g.short && g.gap === 0, 'all credited');
g = bondBankGap(mk(5300, [A, B, C]), '2026-10', '2026-10-25'); ok(g && !g.short && g.gap === 200 && BANK_TOLERANCE === 300, 'a gap under 300 is not flagged but still reported');
g = bondBankGap(mk(5200, [A, B, C]), '2026-10', '2026-10-25'); ok(g && g.short && g.gap === 300, 'exactly 300 is flagged');
g = bondBankGap(mk(7000, [A, B, C]), '2026-10', '2026-10-25'); ok(g && !g.short && g.gap === -1500, 'the bank has more than due');
ok(bondBankGap(mk(0, [A, B, C]), '2026-09', '2026-10-25') === null, 'only the current month');
ok(bondBankGap(mk(0, [C]), '2026-10', '2026-10-25') === null, 'nothing due yet');
ok(bondBankGap({ income: [] }, '2026-10', '2026-10-25') === null, 'no bond line');
// any month up to today, with a day or two of lateness carried to the next month
const bd = (n, x, due, rec = true) => ({ name: n, expected: x, received: rec ? x : 0, due });
const months = {
  '2026-10': mk(9000, [bd('A', 9000, '2026-10-05')]),
  '2026-11': mk(4000, [bd('A', 4000, '2026-11-05'), bd('B', 5000, '2026-11-30')]),   // B due on the 30th, not in the bank in November
  '2026-12': mk(5000, [bd('A', 4000, '2026-12-05', false)]),                         // 5,000 credited on 1 Dec: it is B, paid a day late
  '2027-01': mk(0, []),
};
const via = (m, asOf) => bondBankCheck({}, { asOf }, m, (k) => months[k] || mk(0, []));
let c = via('2026-11', '2026-11-30'); ok(c && c.short && c.gap === 5000 && c.late === 0, 'Nov 30: B is not in the bank: ' + JSON.stringify(c));
c = via('2026-11', '2026-12-02'); ok(c && !c.short && c.gap === 0 && c.late === 5000 && c.credited === 4000, 'Dec 2: the credit of 1 Dec covers Nov: ' + JSON.stringify(c));
months['2026-12'] = mk(0, [bd('A', 4000, '2026-12-05', false)]);
c = via('2026-11', '2026-12-02'); ok(c && c.short && c.gap === 5000, 'Dec 2 with nothing credited: November stays short instead of turning received: ' + JSON.stringify(c));
months['2026-12'] = mk(5000, [bd('A', 4000, '2026-12-05', false)]);
c = via('2026-12', '2026-12-02'); ok(c === null, 'December has nothing due yet: no check');
months['2026-12'] = mk(9000, [bd('A', 4000, '2026-12-05')]);
c = via('2026-12', '2026-12-10'); ok(c && c.carryIn === 5000 && c.credited === 4000 && !c.short, 'the 5,000 for November is not counted again for December: ' + JSON.stringify(c));
months['2026-12'] = mk(5000, [bd('A', 4000, '2026-12-05')]);
c = via('2026-12', '2026-12-10'); ok(c && c.carryIn === 1000 && c.credited === 4000 && !c.short, 'December own dues are paid first, only the spare 1,000 goes to November: ' + JSON.stringify(c));
c = via('2026-11', '2026-12-10'); ok(c && c.short && c.late === 1000 && c.gap === 4000, 'November still short by 4,000: ' + JSON.stringify(c));
ok(via('2027-01', '2026-12-10') === null, 'a future month has no check');
console.log(bad ? bad + ' failed' : 'bank gap tests passed'); process.exit(bad ? 1 : 0);
