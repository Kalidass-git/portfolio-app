// A holding whose exchange symbol changed (SETFGOLD -> SBIGOLD): cost, quantity and history carry on.
import { buildEquity, materialize, changeSymbol } from '../js/trades.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const mk = () => ({
  trades: [
    { id: 't1', symbol: 'SETFGOLD', name: 'SBI Gold ETF', type: 'BUY', qty: 100, amount: 10000, date: '2025-03-10', time: '10:00:00' },
    { id: 't2', symbol: 'SETFGOLD', name: 'SBI Gold ETF', type: 'BUY', qty: 50, amount: 6000, date: '2025-09-10', time: '10:00:00' },
    { id: 't3', symbol: 'INFY', name: 'Infosys', type: 'BUY', qty: 5, amount: 7000, date: '2025-04-10', time: '10:00:00' }],
  corporateActions: [],
  stocks: [{ id: 's1', symbol: 'SETFGOLD', name: 'SBI Gold ETF', price: 130, assetClass: 'goldetf', sector: 'Gold', yahoo: 'SETFGOLD.NS' }, { id: 's2', symbol: 'INFY', name: 'Infosys', price: 1500, assetClass: 'equity' }],
  alerts: [{ id: 'al1', kind: 'stock', ref: 'SETFGOLD', name: 'SBI Gold ETF', rule: 'below', value: 100 }],
  watchlist: [{ id: 'w1', kind: 'stock', ref: 'SETFGOLD', name: 'SBI Gold ETF' }],
  watchlists: [{ id: 'wl1', name: 'Mine', items: [{ symbol: 'SETFGOLD', name: 'x' }, { symbol: 'TCS', name: 'y' }] }],
});
{ const d = mk(); materialize(d);
  const r = changeSymbol(d, 'setfgold', 'sbigold', { yahoo: 'SBIGOLD.BO' });
  ok(r.merged && d.corporateActions.length === 1 && d.corporateActions[0].type === 'merger' && d.corporateActions[0].to === 'SBIGOLD' && d.corporateActions[0].ratio === 1, 'a 1:1 new-symbol entry is added');
  ok(d.corporateActions[0].date >= '2025-09-10', 'dated on or after the last trade under the old symbol');
  const eq = materialize(d);
  const g = d.stocks.find((s) => s.symbol === 'SBIGOLD');
  ok(eq.holdings.some((h) => h.symbol === 'SBIGOLD' && h.qty === 150 && Math.abs(h.cost - 16000) < 1e-9) && !eq.holdings.some((h) => h.symbol === 'SETFGOLD'), 'the holding moved: 150 units, cost 16000');
  ok(g && g.id === 's1' && g.price === 130 && g.sector === 'Gold' && g.assetClass === 'goldetf' && g.yahoo === 'SBIGOLD.BO' && d.stocks.length === 2, 'same record: id, price, sector, kind kept; price ticker set');
  ok(d.alerts[0].ref === 'SBIGOLD' && d.watchlist[0].ref === 'SBIGOLD' && d.watchlists[0].items[0].symbol === 'SBIGOLD' && d.watchlists[0].items[1].symbol === 'TCS', 'alerts and watchlists follow');
  ok(eq.flows.get('SBIGOLD').length === 2 && !eq.flows.has('SETFGOLD'), 'cash flows for XIRR move too');
  // a later buy under the new symbol adds to the same holding
  d.trades.push({ id: 't4', symbol: 'SBIGOLD', name: 'SBI Gold ETF', type: 'BUY', qty: 10, amount: 1400, date: '2026-12-20', time: '10:00:00' });
  ok(materialize(d).holdings.find((h) => h.symbol === 'SBIGOLD').qty === 160, 'new trades under the new symbol join it'); }
// trades already exist under the new symbol: the date defaults to the day before the first of them, and the two are merged
{ const d = mk(); d.trades.push({ id: 't9', symbol: 'SBIGOLD', name: 'SBI Gold ETF', type: 'BUY', qty: 10, amount: 1400, date: '2026-11-05', time: '10:00:00' }); materialize(d);
  ok(d.stocks.some((s) => s.symbol === 'SBIGOLD') && d.stocks.some((s) => s.symbol === 'SETFGOLD'), 'both are holdings before');
  const r = changeSymbol(d, 'SETFGOLD', 'SBIGOLD'); const eq = materialize(d);
  ok(r.date === '2026-11-04', 'day before the first trade under the new symbol'); ok(eq.holdings.find((h) => h.symbol === 'SBIGOLD').qty === 160 && d.stocks.length === 2, 'merged into one holding'); }
// a list kept by hand (no trades): the symbol is simply renamed
{ const d = { stocks: [{ id: 's1', symbol: 'SETFGOLD', name: 'SBI Gold ETF', price: 130, assetClass: 'goldetf' }, { id: 's2', symbol: 'INFY', name: 'Infosys', price: 1, assetClass: 'equity' }] };
  const r = changeSymbol(d, 'SETFGOLD', 'SBIGOLD', { name: 'SBI Gold ETF (BSE)' }); ok(!r.merged && d.stocks[0].symbol === 'SBIGOLD' && d.stocks[0].name === 'SBI Gold ETF (BSE)' && !d.corporateActions, 'renamed in place');
  const bad1 = (fn) => { try { fn(); return false; } catch (e) { return true; } };
  ok(bad1(() => changeSymbol(d, 'SBIGOLD', 'INFY')) && bad1(() => changeSymbol(d, 'SBIGOLD', 'SBIGOLD')) && bad1(() => changeSymbol(d, 'SBIGOLD', '')) && bad1(() => changeSymbol(d, 'NOPE', 'X')) && bad1(() => changeSymbol(d, 'SBIGOLD', 'BAD SYMBOL')), 'refused: already held, same, empty, unknown, odd characters'); }
console.log(bad ? bad + ' failed' : 'changesymbol ok'); process.exit(bad ? 1 : 0);
