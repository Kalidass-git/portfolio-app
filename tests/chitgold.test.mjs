// Gold saved up in running gold chits: grams from each payment (grams, or amount / that day's rate), value at today's rate, gain on the payments that bought known grams.
import { runningChitGold } from '../js/monthinvest.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const near = (a, b) => Math.abs(a - b) < 1e-9;
const chitA = [{ date: '2026-01-05', amount: 5000, rate: 6250 }, { date: '2026-02-05', amount: 5000, rate: 6400 }];
const chitB = [{ date: '2026-01-10', amount: 3000 }];                       // no rate: not counted as gold
const scheme = [{ date: '2026-01-15', amount: 4000, grams: 0.6 }, { date: '2026-02-15', amount: 4000, rate: 6500 }];
const r = runningChitGold([chitA, chitB, scheme], 7000);
const grams = 5000 / 6250 + 5000 / 6400 + 0.6 + 4000 / 6500;
ok(near(r.grams, grams) && near(r.sovereigns, grams / 8), 'grams and sovereigns (8 g)');
ok(r.paid === 21000 && r.ratedPaid === 18000 && r.unrated === 1, 'paid, paid on rated payments, payments without a rate');
ok(near(r.value, grams * 7000) && near(r.gain, grams * 7000 - 18000), 'value at today\'s rate; gain only on the payments with known grams');
ok(runningChitGold([chitA], 6000).gain < 0, 'a loss when the rate fell');
ok(runningChitGold([chitB], 7000).grams === 0 && runningChitGold([chitB], 7000).gain === 0, 'nothing known: no gold, no gain');
ok(runningChitGold([chitA], 0).value === null && runningChitGold([chitA], 0).gain === null, 'no gold rate: no value');
ok(runningChitGold([], 7000).grams === 0 && runningChitGold(null, 7000).paid === 0, 'no chits');
console.log(bad ? bad + ' failed' : 'chitgold ok'); process.exit(bad ? 1 : 0);
