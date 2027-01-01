// One holding: lots, trades, dividends, and the buttons to buy, sell, add a split or edit details.
import { alertsCard } from './watch.js';
import { terminal } from './terminal.js';
import { S, mutate } from '../store.js';
import * as C from '../calc.js';
import { h, money, dec, pct, num, dateStr, section, table, stat, btn, canEdit, route, gainText, posNeg, formDialog, toast } from '../ui.js';
import { classify } from '../classify.js';
import { symKey, xirrFor, changeSymbol } from '../trades.js';
import { tradeForm, sellForm, actionForm, classifyForm, ACTION_LABEL, describeAction, tradeMode } from './eqshared.js';

export function stockEditForm(s) {
  formDialog({
    title: 'Edit ' + s.name, value: { name: s.name, symbol: s.symbol, price: s.price, assetClass: s.assetClass },
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'symbol', label: 'Symbol', required: true, readonly: tradeMode(), hint: tradeMode() ? 'The symbol comes from the trades. If the exchange symbol has changed, press Change symbol below.' : 'Used to fetch live prices. To move to another (for example BSE) symbol, press Change symbol below.' },
      { key: 'price', label: 'Last price (₹)', type: 'number', required: true, hint: 'Replaced automatically when prices are refreshed.' },
      { key: 'assetClass', label: 'Kind', type: 'select', options: [{ value: 'equity', label: 'Share' }, { value: 'etf', label: 'ETF' }, { value: 'goldetf', label: 'Gold ETF' }] },
    ],
    onSave: (v) => mutate((d) => { const t = d.stocks.find((x) => x.id === s.id); if (v.price !== t.price) delete t.prevClose; Object.assign(t, v); }),
    extraActions: [{ label: 'Change symbol', onclick: () => changeSymbolForm(s) }],
  });
}

/** The exchange symbol of a holding changed (SETFGOLD → SBIGOLD) or you want it followed under its BSE symbol. */
export function changeSymbolForm(s) {
  const was = s.symbol;   // the record is renamed in place, so remember the old symbol
  formDialog({
    title: 'Change symbol of ' + s.name, saveLabel: 'Change symbol',
    sub: `Now ${s.symbol}${tradeMode() ? '. Your trades stay as they are; the holding moves to the new symbol from the date below, so cost, profit and XIRR carry on.' : '.'}`,
    value: { symbol: '', yahoo: s.yahoo || '', name: '', date: '' },
    fields: [
      { key: 'symbol', label: 'New symbol', required: true, hint: 'As your trading app shows it now, for example SBIGOLD. Prices are looked up on NSE first, then BSE.' },
      { key: 'yahoo', label: 'Price ticker (optional)', hint: 'Only if the price does not load. Yahoo Finance ticker, for example SBIGOLD.BO for a BSE symbol or SBIGOLD.NS for NSE. Leave empty to use the new symbol.' },
      { key: 'name', label: 'New name (optional)', hint: 'Leave empty to keep ' + s.name + '.' },
      { key: 'date', label: 'Date of the change (optional)', type: 'date', showIf: () => tradeMode(), hint: 'Leave empty: the app uses the day before your first trade under the new symbol, or today.' },
    ],
    onSave: (v) => {
      let res;
      try { mutate((d) => { res = changeSymbol(d, was, v.symbol, { yahoo: v.yahoo, name: v.name, date: v.date || null }); }); } catch (e) { toast(e.message, 'bad'); return false; }
      toast(`Now ${symKey(v.symbol)}.`);
      const q = route().query; if (q && q.get('sym') && symKey(q.get('sym')) === symKey(was)) location.replace(location.hash.replace(/sym=[^&]*/, 'sym=' + encodeURIComponent(symKey(v.symbol))));
    },
  });
}

export function render(root) {
  const { data, all } = S;
  const sym = symKey(route().query.get('sym') || '');
  const s = all.stocks.items.find((x) => symKey(x.symbol) === sym);
  const isEtf = s && s.assetClass !== 'equity';
  root.append(h('div', { class: 'pagebar' }, h('a', { class: 'back', href: isEtf ? '#/equity/holdings?v=stocks&f=etfs' : '#/equity/holdings?v=stocks&f=shares' }, isEtf ? '← ETFs' : '← Shares')));
  if (!s) { root.append(h('div', { class: 'card' }, h('p', { class: 'empty' }, 'This share is not in your holdings any more. If you sold all of it, see the Sold tab.'))); return; }
  const eq = all.stocks.eq;
  const flows = eq ? eq.flows.get(sym) || [] : [];
  const xi = eq ? xirrFor(eq, [sym], s.current, all.asOf) : null;
  const c = classify(s);
  const realized = eq ? eq.sold.filter((x) => symKey(x.symbol) === sym).reduce((a, x) => a + x.realized, 0) : 0;
  const divs = eq ? eq.dividends.filter((x) => x.symbol === sym) : [];
  const divTotal = divs.reduce((a, x) => a + x.amount, 0);
  root.append(h('div', { class: 'card' }, h('h2', { style: { margin: 0 } }, s.name), h('p', { class: 'note', style: { margin: '4px 0 0' } }, `${s.symbol} · ${s.assetClass === 'equity' ? 'Share' : s.assetClass === 'goldetf' ? 'Gold ETF' : 'ETF'} · ${c.sector} · ${c.cap}`),
    canEdit() ? h('div', { class: 'btn-row', style: { marginTop: 10 } }, btn('Buy more', () => tradeForm(null, { type: 'BUY', symbol: sym, name: s.name }), 'primary'), btn('Sell', () => sellForm(s), 'sell'), btn('Split / bonus / dividend', () => actionForm(null, { symbol: sym })), btn('Sector & size', () => classifyForm(s)), btn('Edit details', () => stockEditForm(data.stocks.find((x) => x.id === s.id))), btn('Change symbol', () => changeSymbolForm(data.stocks.find((x) => x.id === s.id)))) : null));
  root.append(h('div', { class: 'stats' },
    stat('Value now', money(s.current), `${num(s.qty)} × ${dec(s.livePrice)}`),
    stat('Invested', money(s.invested), `average ${dec(s.avgPrice)} a share`),
    stat('Gain', gainText(s.pl), pct(s.ret, 1)),
    stat('XIRR', xi == null ? '–' : h('span', { class: posNeg(xi) }, pct(xi, 1)), eq ? (flows.length ? 'yearly return including timing' : 'no buy dates for this share') : 'import your history to see it'),
    realized || divTotal ? stat('Already earned', money(realized + divTotal), `${money(realized)} from sales · ${money(divTotal)} dividends`) : null));
  // price chart (line, % change or candles with 50 / 200-day averages and P/E history) and key figures
  const myTrades = (data.trades || []).filter((t) => symKey(t.symbol) === sym).map((t) => ({ d: t.date, side: t.type === 'SELL' ? 'SELL' : 'BUY', price: t.qty ? t.amount / t.qty : null, qty: t.qty }));
  const pricesAt = data.settings && data.settings.pricesUpdatedAt;
  root.append(...terminal({ symbol: s.symbol, name: s.name, yahoo: s.yahoo || '', avgCost: s.avgPrice || null, firstBuy: flows.length ? flows.map((f) => f.date).sort()[0] : null, trades: myTrades,
    quote: { price: s.livePrice, prev: s.day != null && s.qty ? s.livePrice - s.day / s.qty : null, at: pricesAt || null } }));
  root.append(alertsCard('stock', s.symbol, s.name));
  if (eq) {
    const h0 = eq.holdings.find((x) => x.symbol === sym);
    if (h0) root.append(section('Purchase lots', h('div', null, table([
      { label: 'Bought', host: true, get: (l) => dateStr(l.date) }, { label: 'Qty', cls: 'r', get: (l) => num(l.qty) },
      { label: 'Cost / share', mob: 'under', mlabel: 'at ', cls: 'r', get: (l) => dec(l.cost / l.qty) }, { label: 'Cost', cls: 'r', get: (l) => money(l.cost) },
      { label: 'Gain', cls: 'r', render: (l) => gainText(l.qty * s.livePrice - l.cost) },
    ], h0.lots.slice().sort((a, b) => (a.date < b.date ? -1 : 1)), { footer: { label: 'Total' }, m: { key: 'eq-lots', head: 'Bought', views: [['Cost', 'Qty'], ['Gain', 'Cost / share']] } }),
      h('p', { class: 'note' }, 'Quantities already include splits and bonus shares. A sale uses the oldest lot first. Bonus shares have no cost of their own.'))));
    const tr = (data.trades || []).filter((t) => symKey(t.symbol) === sym).sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
    root.append(section(`Trades (${tr.length})`, table([
      { label: 'Date', host: true, get: (t) => dateStr(t.date) }, { label: 'Type', render: (t) => h('span', { class: t.type === 'SELL' ? 'neg' : '' }, t.type === 'SELL' ? 'Sell' : 'Buy') },
      { label: 'Qty', cls: 'r', get: (t) => num(t.qty) }, { label: 'Price', mob: 'under', mlabel: 'at ', cls: 'r', get: (t) => dec(t.amount / t.qty) }, { label: 'Value', cls: 'r', get: (t) => money(t.amount) },
    ], tr, { m: { key: 'eq-h-trades', head: 'Date', sub: ['Type'], views: [['Value', 'Qty'], ['Price']] }, onRow: canEdit() ? (t) => tradeForm(data.trades.find((x) => x.id === t.id)) : null, empty: 'No trades for this share.' })));
    const ac = (data.corporateActions || []).filter((a) => [symKey(a.symbol), symKey(a.to || '')].includes(sym)).sort((a, b) => (a.date < b.date ? 1 : -1));
    if (ac.length) root.append(section('Splits, bonus, dividends', table([
      { label: 'Date', get: (a) => dateStr(a.date) }, { label: 'What', get: (a) => ACTION_LABEL[a.type] }, { label: 'Details', get: (a) => (symKey(a.symbol) === sym ? '' : a.symbol + ': ') + describeAction(a) },
    ], ac, { m: { key: 'eq-h-actions', head: 'Date', sub: ['What'], views: [['Details']] }, onRow: canEdit() ? (a) => actionForm(data.corporateActions.find((x) => x.id === a.id)) : null })));
  } else root.append(h('div', { class: 'card' }, h('p', null, 'This holding was entered by hand, so there is no trade history. Import your Groww history to see lots, XIRR and sales.'), h('a', { class: 'btn small', href: '#/equity/manage?v=import' }, 'Go to Import')));
}
