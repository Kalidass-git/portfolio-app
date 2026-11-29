// Need tags, category defaults, wants limits, habits and saving. Synthetic data, no data file needed.
import * as N from '../js/needs.js';
import * as CAT from '../js/categories.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const e = (id, date, desc, category, debit, need) => ({ id, acct: 'a1', date, desc, category, debit, credit: 0, ...(need ? { need } : {}) });
const data = { settings: {}, accounts: [], categories: [], categoryList: [{ name: 'Rent', kind: 'expense', budget: 0 }, { name: 'Food', kind: 'expense', budget: 0 }, { name: 'Shopping', kind: 'expense', budget: 0 }],
  ledger: [e(1, '2026-11-02', 'Rent', 'Rent', 20000), e(2, '2026-11-03', 'Tea outside', 'Food', 100), e(3, '2026-11-05', 'Tea outside', 'Food', 120, 'avoid'), e(4, '2026-11-06', 'Tea outside', 'Food', 90, 'must'), e(5, '2026-11-07', 'Shoes', 'Shopping', 3000)] };
const cmap = N.categoryNeeds(data);
ok(N.needOf(data.ledger[0], cmap) === 'must', 'rent is a Must without any setting');
ok(N.needOf(data.ledger[1], cmap) === null, 'food is not tagged until you say');
ok(N.needOf(data.ledger[2], cmap) === 'avoid' && N.needOf(data.ledger[3], cmap) === 'must', 'an entry tag wins');
N.setCategory(data, 'Food', { need: 'choice', limit: 300 });
let c2 = N.categoryNeeds(data);
ok(N.needOf(data.ledger[1], c2) === 'choice' && N.needOf(data.ledger[3], c2) === 'must', 'category default applies to untagged entries only');
ok(data.categoryList.find((c) => c.name === 'Food').wantsLimit === 300 && CAT.ensure(data).find((c) => c.name === 'Food').needDefault === 'choice', 'fields survive CAT.ensure');
const sp = N.needSplit(data, data.ledger);
ok(sp.must.amount === 20090 && sp.choice.amount === 100 && sp.avoid.amount === 120 && sp.none.amount === 3000 && sp.total === 23310, 'split adds up: ' + JSON.stringify(sp));
ok(N.entriesWith(data, data.ledger, null).map((x) => x.id).join() === '5', 'untagged list');
const hb = N.habits(data, data.ledger);
ok(hb.length === 1 && hb[0].count === 2 && hb[0].amount === 220 && hb[0].avg === 110 && hb[0].avoid === 120, 'habits: ' + JSON.stringify(hb));
const w = N.wantsStatus(data, data.ledger, 1);
ok(w.length === 1 && w[0].spent === 220 && w[0].left === 80 && Math.abs(w[0].used - 220 / 300) < 1e-9, 'wants status: ' + JSON.stringify(w));
ok(N.wantsStatus(data, data.ledger, 2)[0].limit === 600, 'limit scales with months');
const sv = N.saving(data, data.ledger, 1); ok(sv.avoid === 120 && sv.perYear === 1440 && sv.halfPerYear === 720, 'saving: ' + JSON.stringify(sv));
N.setNeed(data, 2, 'avoid'); ok(data.ledger[1].need === 'avoid', 'tag an entry'); N.setNeed(data, 2, null); ok(!('need' in data.ledger[1]), 'reset to default removes the field');
N.setCategory(data, 'Food', { need: '', limit: 0 }); ok(!('needDefault' in data.categoryList.find((c) => c.name === 'Food')) && !('wantsLimit' in data.categoryList.find((c) => c.name === 'Food')), 'defaults and limits can be removed');
// merge keeps a default
N.setCategory(data, 'Shopping', { need: 'avoid' }); CAT.add(data, { name: 'Gifts' }); CAT.merge(data, 'Shopping', 'Gifts');
ok(CAT.categoryList(data).find((c) => c.name === 'Gifts').needDefault === 'avoid', 'merge keeps the need default');
// coloured bars
const dd = { ...data, categoryList: data.categoryList.map((c) => (c.name === 'Food' ? { ...c, needDefault: 'choice' } : c)) };
const rp = N.rowParts(dd, dd.ledger, ['food']);
ok(rp.map((x) => x.key + x.value).join() === 'must90,choice100,avoid120', 'row parts by need: ' + JSON.stringify(rp));
ok(N.rowParts(dd, dd.ledger, ['gifts']).map((x) => x.key).join() === 'avoid', 'a category default colours its entries');
ok(N.descParts(dd, dd.ledger, 'Tea outside').reduce((a, x) => a + x.value, 0) === 310, 'description parts add up');
console.log(bad ? bad + ' failed' : 'needs ok'); process.exit(bad ? 1 : 0);
