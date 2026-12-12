import { stampChanges, STAMPED } from '../js/store.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const recKey = (r) => JSON.stringify(r, (k, v) => (k === 'updatedAt' ? undefined : v));
const mk = () => ({ bonds: [{ id: 1, name: 'A', principal: 100 }, { id: 2, name: 'B', principal: 200, updatedAt: '2026-01-01T00:00:00.000Z' }], fds: [], lending: [], receivables: [], savings: [{ id: 1, name: 'Chit', entries: [] }], stocks: [{ id: 1 }] });
const prints = (d) => Object.fromEntries(STAMPED.map((k) => [k, new Map((d[k] || []).map((r) => [r.id, recKey(r)]))]));
const d = mk(), before = prints(d), T = '2026-12-12T10:00:00.000Z';
d.bonds[0].principal = 150;                 // changed
d.savings[0].entries.push({ date: '2026-12-10', amount: 5000 });   // a payment added to a chit
d.fds.push({ id: 9, name: 'New FD' });      // new
d.stocks[0].x = 1;                           // not a stamped list
stampChanges(d, before, T);
ok(d.bonds[0].updatedAt === T, 'a changed bond is stamped');
ok(!d.bonds[1].updatedAt || d.bonds[1].updatedAt === '2026-01-01T00:00:00.000Z', 'an untouched bond keeps its old stamp');
ok(d.savings[0].updatedAt === T, 'adding a payment to a chit stamps it');
ok(d.fds[0].updatedAt === T, 'a new record is stamped');
ok(d.stocks[0].updatedAt === undefined, 'other lists are not stamped');
const again = prints(d); stampChanges(d, again, '2026-12-13T10:00:00.000Z');
ok(d.bonds[0].updatedAt === T, 'a second pass with no change leaves the stamp alone (the stamp itself is not a change)');
console.log(bad ? 'FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
