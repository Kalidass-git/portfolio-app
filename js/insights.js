// Insights: tax summary, cash calendar, annual review, spending anomalies and the allocation goal. Pure functions, no DOM.
import * as C from './calc.js';
import * as P from './projector.js';
import { kindOf } from './categories.js';
import { BUY_TYPES, SELL_TYPES } from './trades.js';

const DAY = 86400000;
const sum = (a, f = (x) => x) => a.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const lc = (s) => String(s || '').trim().toLowerCase();
const spanDays = (a, b) => Math.round((C.toMs(b) - C.toMs(a)) / DAY);      // b - a
const incl = (a, b) => spanDays(a, b) + 1;                                  // both days counted

// ---------- financial year (April to March) ----------
export const fyOf = (date) => (Number(date.slice(5, 7)) >= 4 ? Number(date.slice(0, 4)) : Number(date.slice(0, 4)) - 1);
export const fyRange = (y) => ({ y, from: `${y}-04-01`, to: `${y + 1}-03-31`, label: `FY ${y}-${String(y + 1).slice(2)}` });
/** Financial years that have any record, newest first. */
export function fyList(data, asOf) {
  const dates = [...data.ledger.map((e) => e.date), ...['bonds', 'fds', 'lending'].flatMap((k) => (data[k] || []).map((x) => x.depositDate)), ...((data.mfTxns || []).map((t) => t.date)), ...((data.trades || []).map((t) => t.date))].filter(Boolean).sort();
  const first = dates.length ? fyOf(dates[0]) : fyOf(asOf), last = fyOf(asOf);
  const out = []; for (let y = last; y >= first; y--) out.push(fyRange(y));
  return out;
}

/** Realised gains on mutual funds, oldest units first. Holding over 12 months is long term. */
export function fundGains(data) {
  const out = [], lots = new Map();
  const txns = (data.mfTxns || []).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id || 0) - (b.id || 0)));
  const BUY = BUY_TYPES, SELL = SELL_TYPES;
  const key = (s) => lc(s).replace(/\b(plan|option|fund)\b/g, ' ').replace(/[^a-z0-9]+/g, '');
  for (const t of txns) {
    const k = key(t.scheme), list = lots.get(k) || [];
    if (BUY.test(t.type)) { list.push({ units: t.units, cost: t.amount, date: t.date }); lots.set(k, list); continue; }
    if (!SELL.test(t.type)) continue;
    let need = t.units, cost = 0, firstDate = null, firstUnits = 0;
    const unitPrice = t.units ? t.amount / t.units : 0;
    while (need > 1e-9 && list.length) {
      const lot = list[0], take = Math.min(lot.units, need), part = lot.cost * (take / lot.units);
      const proceeds = unitPrice * take;
      out.push({ scheme: t.scheme, date: t.date, buyDate: lot.date, units: take, proceeds, cost: part, gain: proceeds - part, term: spanDays(lot.date, t.date) > 365 ? 'LT' : 'ST' });
      cost += part; need -= take; lot.units -= take; lot.cost -= part; if (lot.units <= 1e-9) list.shift();
    }
  }
  return out;
}

// ---------- 1. Tax summary ----------
export const NO_OWNER = 'Not set';
/** Whose a bond, FD, lending or savings item is: its holder, else (FDs and lending) the account it sits in, unless that only says Private or Family. */
export const itemOwner = (it) => { const h = String(it.holder || '').trim(); if (h) return h; const a = String(it.account || '').trim(); return /^(private|family)$/i.test(a) ? '' : a; };
/** Who owns what for the tax summary: data.taxOwners maps 'stocks', 'funds' and 'acct:<id>' to a person. Bonds, FDs, lending and savings use their own holder. */
export const ownerOfSource = (data, key, fallback) => String((data.taxOwners && data.taxOwners[key]) || fallback || '').trim() || NO_OWNER;
export const acctOwner = (data, acctId) => ownerOfSource(data, 'acct:' + acctId, ((data.accounts || []).find((a) => a.id === acctId) || {}).holder);
/**
 * Who owns what: every asset the Report lists, with its owner, grouped by person and by kind of asset.
 * Bonds, FDs, lending, savings and bank accounts use their own holder. Stocks, funds and gold use the owner set under "Who owns which account" (data.taxOwners: stocks, funds, gold).
 * Anything with no owner is listed under NO_OWNER. Loans are not counted: this is what is owned.
 */
export const OWN_TYPES = ['Bonds', 'Private lending', 'Fixed deposits', 'EPF, PPF & LIC', 'Chits', 'Equity, ETFs & funds', 'Gold', 'Bank accounts', 'Others'];
export function ownership(data, all) {
  const items = [], add = (type, name, owner, value) => { if (Math.abs(value) > 0.5) items.push({ type, name, owner: String(owner || '').trim() || NO_OWNER, value }); };
  const sum = (a, f) => a.reduce((t, x) => t + (Number(f(x)) || 0), 0);
  for (const b of all.bonds || []) add('Bonds', b.name, itemOwner(b), b.principal);
  for (const l of (all.lending || []).filter((x) => x.principal !== 0)) add('Private lending', String(l.name || '').replace(/^To /, ''), itemOwner(l), l.principal + (l.accrued || 0));
  for (const f of all.fds || []) add('Fixed deposits', f.name, itemOwner(f), f.value);
  for (const sv of (all.savings || []).filter((x) => x.type !== 'Chit')) add('EPF, PPF & LIC', sv.name, itemOwner(sv), sv.principal);
  for (const sv of (all.savings || []).filter((x) => x.type === 'Chit')) add('Chits', sv.name, itemOwner(sv), sv.principal);
  add('Equity, ETFs & funds', 'Stocks & ETFs', ownerOfSource(data, 'stocks'), all.stocks ? all.stocks.current : 0);
  add('Equity, ETFs & funds', 'Mutual funds', ownerOfSource(data, 'funds'), all.mf ? all.mf.current : 0);
  add('Gold', 'Jewellery & gold', ownerOfSource(data, 'gold'), all.gold ? all.gold.value : 0);
  for (const b of all.banks || []) add('Bank accounts', b.name, b.holder, b.balance);
  for (const o of (all.gold && all.gold.others) || []) add('Others', o.name, '', o.amount);
  const total = sum(items, (x) => x.value), by = new Map();
  for (const it of items) { const k = it.owner.toLowerCase(), o = by.get(k) || { owner: it.owner, total: 0, items: [] }; o.total += it.value; o.items.push(it); by.set(k, o); }
  const people = [...by.values()].sort((a, b) => (a.owner === NO_OWNER) - (b.owner === NO_OWNER) || b.total - a.total).map((p) => ({ ...p, share: total > 0 ? p.total / total : 0,
    types: OWN_TYPES.map((t) => ({ type: t, value: sum(p.items.filter((x) => x.type === t), (x) => x.value) })).filter((t) => Math.abs(t.value) > 0.5) }));
  const types = OWN_TYPES.map((t) => ({ type: t, value: sum(items.filter((x) => x.type === t), (x) => x.value) })).filter((t) => Math.abs(t.value) > 0.5);
  return { items, total, people, types, unassigned: sum(items.filter((x) => x.owner === NO_OWNER), (x) => x.value) };
}
/** Everyone named anywhere, each spelled once, with the app's own owner first. */
export function taxPeople(data) {
  const seen = new Map();
  const add = (n) => { const t = String(n || '').trim(); if (t && !seen.has(lc(t))) seen.set(lc(t), t); };
  (data.accounts || []).forEach((a) => add(a.holder));
  ['bonds', 'fds', 'lending', 'savings'].forEach((k) => (data[k] || []).forEach((x) => add(itemOwner(x))));
  Object.values(data.taxOwners || {}).forEach(add);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
/**
 * Month by month for one bond in a financial year, to set against the bank statement: days held, interest, TDS, what should reach the bank that month
 * (a quarterly bond pays every third month) and what the bank really credited, matched with the same rule as Home.
 */
export function holdingMonths(data, all, row, from, end) {
  const b = row.ref, out = [], tds = data.settings.tdsRate ?? 0.1, asOf = all.asOf;
  if (!b || row.kind !== 'Bonds') return out;
  for (let m = from.slice(0, 7); m <= end.slice(0, 7); m = C.addMonths(m + '-01', 1).slice(0, 7)) {
    // each payment covers the days since the previous payment day up to its due date (C.bondPeriod); counted only once that due date has come
    // (a bond's last month can hold two payments: the coupon and the last stretch paid on the day it ends; each counts once its own date has come)
    const got = C.bondPayments(b, m, tds).filter((p) => p.due <= asOf);
    const paid = got.length > 0;
    const days = sum(got, (p) => p.days), gross = sum(got, (p) => p.gross);
    // the payment is counted only once its due date has come, so it can be set against the bank
    const due = sum(got, (p) => p.net);
    const cf = C.monthCashflow(data, all, m).income[0];
    const hit = cf && cf.bonds ? cf.bonds.find((x) => x.name === b.name) : null;
    const credited = hit ? hit.credited || 0 : 0;
    if (!days && !due && !credited) continue;
    out.push({ month: m, days, gross, tds: gross * tds, net: gross - gross * tds, due, received: credited });
  }
  return out;
}
export function taxSummary(data, all, y, who = 'all', opts = {}) {
  const { from, to, label } = fyRange(y);
  const mine = (name) => who === 'all' || lc(name || NO_OWNER) === lc(who);
  const end = opts.full || to < all.asOf ? to : all.asOf;
  const tdsRate = data.settings.tdsRate ?? 0.1;
  const span = (it) => {
    if (!it.depositDate) return null;
    const a = it.depositDate > from ? it.depositDate : from;
    const stop = it.closed ? it.closed.date : it.maturityDate;
    const b = stop && stop < end ? stop : end;
    return a <= b ? { a, b, days: incl(a, b) } : null;
  };
  const compound = (it, date) => { const cap = it.maturityDate && it.maturityDate < date ? it.maturityDate : date; return C.calcDeposit({ ...it, accruedOverride: undefined }, cap).accrued; };
  const interest = [];
  // Bonds: each payment covers the days since the previous payment day up to its due date (C.bondPeriod), and counts in the year its due date falls in,
  // once that date has come (a full-year view counts every payment of the year). So the figure matches what the bank is credited.
  for (const b of data.bonds || []) {
    if (!mine(itemOwner(b))) continue;
    let gross = 0, days = 0;
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = C.addMonths(m + '-01', 1).slice(0, 7)) {
      for (const p of C.bondPayments(b, m)) { if (p.due < from || p.due > end) continue; gross += p.gross; days += p.days; }
    }
    if (!(gross > 0)) continue;
    interest.push({ kind: 'Bonds', name: b.name, holder: itemOwner(b) || NO_OWNER, gross, tds: gross * tdsRate, days, ref: b, closedOn: b.closed ? b.closed.date || 'closed' : '' });
  }
  for (const [list, kind] of [[data.fds || [], 'Fixed deposits'], [data.lending || [], 'Private lending']]) {
    for (const it of list) {
      const s = span(it); if (!s || !mine(itemOwner(it))) continue;
      let gross;
      if (it.interestType === 'Compound') {
        const before = it.depositDate < from ? compound(it, new Date(C.toMs(from) - DAY).toISOString().slice(0, 10)) : 0;
        gross = compound(it, s.b) - before;
      } else gross = (it.principal * it.rate * s.days) / 365;
      interest.push({ kind, name: it.name, holder: itemOwner(it) || NO_OWNER, party: it.borrower || it.issuer, gross, tds: 0, ref: it, closedOn: it.closed ? it.closed.date || 'closed' : '' });
    }
  }
  const interestBy = ['Bonds', 'Fixed deposits', 'Private lending'].map((kind) => { const rows = interest.filter((r) => r.kind === kind); return { kind, rows, gross: sum(rows, (r) => r.gross), tds: sum(rows, (r) => r.tds) }; }).filter((g) => g.rows.length);

  // what really reached the bank
  const rs = C.rangeSummary(who === 'all' ? data : { ...data, ledger: data.ledger.filter((e) => mine(acctOwner(data, e.acct))) }, from, end);
  const salary = sum(rs.income.filter((x) => lc(x.category) === 'salary'), (x) => x.amount);
  const bankOther = rs.income.filter((x) => lc(x.category) !== 'salary');

  // dividends
  const divs = new Map();
  const stockOwner = ownerOfSource(data, 'stocks'), fundOwner = ownerOfSource(data, 'funds');
  for (const d of (mine(stockOwner) && all.stocks.eq && all.stocks.eq.dividends) || []) if (d.date >= from && d.date <= end) { const r = divs.get(d.symbol) || { name: d.name || d.symbol, amount: 0, count: 0 }; r.amount += d.amount; r.count++; divs.set(d.symbol, r); }
  const dividends = [...divs.values()].sort((a, b) => b.amount - a.amount);

  // capital gains
  const sales = ((mine(stockOwner) && all.stocks.eq && all.stocks.eq.sold) || []).filter((s) => s.date >= from && s.date <= end)
    .map((s) => ({ kind: 'Shares', name: s.name, date: s.date, buyDate: s.buyDate, proceeds: s.proceeds, cost: s.cost, gain: s.realized, term: spanDays(s.buyDate, s.date) > 365 ? 'LT' : 'ST' }));
  const funds = (mine(fundOwner) ? fundGains(data) : []).filter((g) => g.date >= from && g.date <= end).map((g) => ({ kind: 'Mutual funds', name: g.scheme, date: g.date, buyDate: g.buyDate, proceeds: g.proceeds, cost: g.cost, gain: g.gain, term: g.term }));
  const gains = sales.concat(funds).sort((a, b) => (a.date < b.date ? -1 : 1));
  const stcg = sum(gains.filter((g) => g.term === 'ST'), (g) => g.gain), ltcg = sum(gains.filter((g) => g.term === 'LT'), (g) => g.gain);

  return {
    fy: label, from, to, end, tdsRate, who, interestBy, interestGross: sum(interestBy, (g) => g.gross), tdsBonds: sum(interestBy, (g) => g.tds),
    salary, bankOther, bankOtherTotal: sum(bankOther, (x) => x.amount),
    dividends, dividendTotal: sum(dividends, (d) => d.amount), gains, stcg, ltcg, proceeds: sum(gains, (g) => g.proceeds),
  };
}

/** One line per person for the year, so each person's figures can be taken to their own return. */
export function taxByPerson(data, all, y) {
  const people = [...taxPeople(data), NO_OWNER];
  return people.map((p) => { const t = taxSummary(data, all, y, p); return { person: p, interest: t.interestGross, tds: t.tdsBonds, salary: t.salary, other: t.bankOtherTotal, dividends: t.dividendTotal, stcg: t.stcg, ltcg: t.ltcg }; })
    .filter((r) => [r.interest, r.salary, r.other, r.dividends, r.stcg, r.ltcg].some((v) => Math.abs(v) > 0.5));
}
export function taxCsv(t) {
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const r = (a) => a.map(q).join(',');
  const n = (v) => Math.round(v);
  const L = [r([`Tax summary ${t.fy}`, `${t.from} to ${t.end}`, t.who === 'all' ? 'All people' : t.who])];
  L.push('', r(['Interest (accrual basis)']), r(['Type', 'Name', 'Holder', 'Gross interest', 'TDS (estimate)']));
  for (const g of t.interestBy) for (const x of g.rows) L.push(r([g.kind, x.name, x.holder || '', n(x.gross), n(x.tds)]));
  L.push('', r(['Income credited to bank']), r(['Category', 'Amount']), r(['Salary', n(t.salary)]));
  for (const x of t.bankOther) L.push(r([x.category, n(x.amount)]));
  L.push('', r(['Dividends']), r(['Company', 'Amount']));
  for (const d of t.dividends) L.push(r([d.name, n(d.amount)]));
  L.push('', r(['Capital gains']), r(['Type', 'Name', 'Bought', 'Sold', 'Sale value', 'Cost', 'Gain', 'Term']));
  for (const g of t.gains) L.push(r([g.kind, g.name, g.buyDate, g.date, n(g.proceeds), n(g.cost), n(g.gain), g.term === 'LT' ? 'Long term' : 'Short term']));
  L.push('', r(['Short-term gain', n(t.stcg)]), r(['Long-term gain', n(t.ltcg)]));
  return L.join('\n');
}

// ---------- 2. Cash calendar and maturity ladder ----------
/** The kinds of maturing money the calendar can show, in the order and with the names used for its filter and colours. */
export const MATURITY_KINDS = [['Bond maturity', 'Bonds'], ['FD maturity', 'Fixed deposits'], ['Lending back', 'Private lending'], ['Chit payout', 'Chits'], ['RD maturity', 'Recurring deposits'], ['Savings maturity', 'Insurance & other savings']];
export function cashCalendar(data, all, nMonths) {
  const cur = C.monthKey(all.asOf);
  const months = Array.from({ length: nMonths }, (_, i) => C.addMonths(cur + '-01', i).slice(0, 7));
  const by = new Map(months.map((m) => [m, []]));
  const add = (date, title, amount, kind, dir) => { const m = date < all.asOf ? cur : date.slice(0, 7); if (by.has(m)) by.get(m).push({ date: date < all.asOf ? all.asOf : date, title, amount, kind, dir, late: date < all.asOf }); };
  for (const b of all.bonds) if (b.maturityDate) add(b.maturityDate, b.name + ' matures', b.principal, 'Bond maturity', 'in');
  for (const f of all.fds) if (f.maturityDate) add(f.maturityDate, f.name + ' matures', f.interestType === 'Compound' ? f.principal + (f.totalInterest || 0) : f.principal, 'FD maturity', 'in');
  for (const l of all.lending) if (l.maturityDate && l.principal > 0) add(l.maturityDate, l.name + ' due back', l.interestType === 'Compound' ? l.principal + (l.totalInterest || 0) : l.principal, 'Lending back', 'in');
  for (const s of all.savings) { const end = C.savingEnd(s); if (end && s.type !== 'EPF' && s.type !== 'PPF') { const m = C.savingMaturity(s); add(end, s.name + (m.kind === 'projected' ? ' matures (projected)' : ' matures'), m.amount, s.type === 'Chit' ? 'Chit payout' : s.type === 'RD' ? 'RD maturity' : 'Savings maturity', 'in'); } }
  // interest paid out every month while it runs
  for (const m of months) {
    const first = m + '-01';
    const bondsNet = sum(all.bonds.filter((b) => !b.maturityDate || b.maturityDate >= first), (b) => b.monthNet);
    const payout = sum(all.lending.concat(all.fds).filter((x) => x.interestType === 'Payout' && x.principal > 0 && (!x.maturityDate || x.maturityDate >= first)), (x) => C.payoutMonthly(x));
    if (bondsNet > 0) by.get(m).push({ date: first, title: 'Bond interest after TDS', amount: bondsNet, kind: 'Interest', dir: 'in' });
    if (payout > 0) by.get(m).push({ date: first, title: 'Lending and deposit interest', amount: payout, kind: 'Interest', dir: 'in' });
  }
  // money to receive
  for (const r of data.receivables || []) {
    if (r.active === false || !(r.balanceDue > 0) || !(r.expected > 0)) continue;
    const left = Math.ceil(r.balanceDue / r.expected);
    const st = C.receivableStatus(r, all.asOf);
    let n = 0;
    months.forEach((m, i) => {
      if (n >= left || st.notStarted && i === 0 && st.startDate > m + '-31') return;
      if (i === 0 && st.received) return;
      if (r.term === 'Yearly') { if (r.dueDate && r.dueDate.slice(0, 7) === m) { add(r.dueDate, r.name, r.expected, 'Money to receive', 'in'); n++; } return; }
      const day = String(Math.min(28, Math.max(1, r.dueDay || 1))).padStart(2, '0');
      add(`${m}-${day}`, r.name, r.expected, 'Money to receive', 'in'); n++;
    });
  }
  // loan EMIs
  for (const l of data.liabilities || []) {
    if (!(l.emi > 0) || !(l.amount > 0)) continue;
    const interest = (l.amount * (l.rate || 0)) / 12, principalPart = Math.max(0, l.emi - interest);
    const count = principalPart > 0 ? Math.ceil(l.amount / principalPart) : 120;
    const day = String(Math.min(28, Math.max(1, l.emiDay || 1))).padStart(2, '0');
    months.slice(0, count).forEach((m, i) => { if (i === 0 && `${m}-${day}` < all.asOf) return; add(`${m}-${day}`, l.name + ' EMI', l.emi, 'Loan EMI', 'out'); });
  }
  const rows = months.map((m) => {
    const items = by.get(m).sort((a, b) => (a.date < b.date ? -1 : 1));
    const inflow = sum(items.filter((x) => x.dir === 'in'), (x) => x.amount), outflow = sum(items.filter((x) => x.dir === 'out'), (x) => x.amount);
    const maturing = sum(items.filter((x) => /maturity|back|payout/i.test(x.kind)), (x) => x.amount);
    return { month: m, items, inflow, outflow, net: inflow - outflow, maturing };
  });
  let run = all.cashTotal;
  for (const r of rows) { run += r.net; r.cash = run; }
  return { months: rows, totalIn: sum(rows, (r) => r.inflow), totalOut: sum(rows, (r) => r.outflow), maturing: sum(rows, (r) => r.maturing) };
}

export const INTEREST_KINDS = [['Bond interest', 'Bonds'], ['FD interest', 'Fixed deposits'], ['Lending interest', 'Private lending']];
/**
 * Every interest payment still to come from bonds, fixed deposits and private lending that pay out (monthly, quarterly or yearly), from today to the end of the
 * `nMonths`-th month, each with its date: [{ date, title, amount, kind, item }], soonest first.
 *  - Bonds: the payments of `bondPayments` (net of TDS), including the last stretch paid on the maturity day.
 *  - Fixed deposits and lending that pay out: one payment each month, quarter or year after the start, up to the end date. Deposits and loans where the
 *    interest is added to the balance pay nothing until the end, so they are not here.
 */
export function interestEvents(data, all, nMonths) {
  const cur = C.monthKey(all.asOf), from = all.asOf;
  const last = C.addMonths(cur + '-01', nMonths - 1).slice(0, 7);
  const to = last + '-31';
  const tds = data.settings && data.settings.tdsRate != null ? data.settings.tdsRate : 0.1;
  const out = [];
  for (const b of all.bonds) for (let m = cur; m <= last; m = C.addMonths(m + '-01', 1).slice(0, 7)) {
    for (const p of C.bondPayments(b, m, tds)) if (p.due >= from && p.due <= to && p.net > 0.5) out.push({ date: p.due, title: b.name + (p.stub ? ' · last interest' : ''), amount: p.net, kind: 'Bond interest', item: b.name });
  }
  const payouts = (list, kind) => {
    for (const x of list) {
      if (x.interestType !== 'Payout' || !(x.principal > 0) || !x.depositDate) continue;
      const step = C.payoutStep(x), end = x.closed ? x.closed.date : x.maturityDate, each = x.payoutAmount > 0 ? x.payoutAmount : C.payoutMonthly(x) * step;
      for (let n = 1; n < 1200; n++) {
        const d = C.addMonths(x.depositDate, step * n);
        if (d > to || (end && d > end)) break;
        if (d >= from && each > 0.5) out.push({ date: d, title: x.name, amount: each, kind, item: x.name });
      }
    }
  };
  payouts(all.fds, 'FD interest'); payouts(all.lending, 'Lending interest');
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.title.localeCompare(b.title)));
}

/** Group dated items by day, week (Monday to Sunday) or month: [{ key, from, to, items }] in date order. */
export function bucketByPeriod(items, grain) {
  const by = new Map();
  const keyOf = (d) => {
    if (grain === 'day') return [d, d, d];
    if (grain === 'month') { const m = d.slice(0, 7); return [m, m + '-01', m + '-31']; }
    const dow = (new Date(C.toMs(d)).getUTCDay() + 6) % 7, mon = new Date(C.toMs(d) - dow * DAY).toISOString().slice(0, 10);
    return [mon, mon, new Date(C.toMs(mon) + 6 * DAY).toISOString().slice(0, 10)];
  };
  for (const it of items) { const [key, from, to] = keyOf(it.date); const g = by.get(key) || { key, from, to, items: [] }; g.items.push(it); by.set(key, g); }
  return [...by.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** Everything that matures within `days` days (or is already past its date and still open), soonest first. */
export function maturityAlerts(data, all, days = 31) {
  const lim = new Date(C.toMs(all.asOf) + days * DAY).toISOString().slice(0, 10);
  const out = [];
  const push = (it, kind, amount, basis) => { if (it.maturityDate && it.maturityDate <= lim) out.push({ name: it.name, kind, date: it.maturityDate, amount, basis, daysLeft: spanDays(all.asOf, it.maturityDate), overdue: it.maturityDate < all.asOf }); };
  for (const b of all.bonds) push(b, 'Bond', b.principal);
  for (const f of all.fds) push(f, 'Fixed deposit', f.interestType === 'Compound' ? f.principal + f.totalInterest : f.principal);
  for (const l of all.lending) if (l.principal > 0) push(l, 'Private lending', l.interestType === 'Compound' ? l.principal + l.totalInterest : l.principal);
  for (const s of all.savings) { if (s.type === 'EPF' || s.type === 'PPF') continue; const end = C.savingEnd(s), m = C.savingMaturity(s); if (end) push({ ...s, maturityDate: end }, s.type === 'Chit' ? 'Chit' : s.type || 'Savings', m.amount, m.kind); }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

// ---------- 3. Annual review ----------
/** Net worth readings from the Wealth outlook month-end snapshots and today, one per month (the latest in that month). */
export function netWorthPoints(data, all) {
  const by = new Map();
  for (const s of (data.projector && data.projector.snapshots) || []) if (s.month <= C.monthKey(all.asOf)) by.set(s.month, s.net);
  by.set(C.monthKey(all.asOf), all.netAsset);
  return by;
}
/** Years to pick from: every year with entries, and always this year and last year. */
export function yearsWithLedger(data, asOf) {
  const set = new Set(data.ledger.map((e) => e.date.slice(0, 4)));
  if (asOf) { const y = Number(asOf.slice(0, 4)); set.add(String(y)); set.add(String(y - 1)); }
  return [...set].sort().reverse();
}
export { oneTimeSet, expenseCategoryNames, allCategories } from './categories.js';
import { oneTimeSet } from './categories.js';
const INTEREST_CAT = /^\s*income\s*(bond|lend)/i;   // only "Income Bond" and "Income Lending" count as interest; everything else is ignored here
export const isInterestCategory = (name) => INTEREST_CAT.test(name || '');
/**
 * Month by month for a year: interest received from bonds and private lending against spending, with loan EMI left out.
 * Spending is split into regular and one-time (the categories chosen in oneTimeSet). deviation = interest − all spending.
 */
export function interestVsSpend(data, all, year) {
  const kind = kindOf(data), once = oneTimeSet(data), cur = C.monthKey(all.asOf), rows = [];
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, '0')}`;
    if (month > cur) break;
    const s = C.rangeSummary(data, month + '-01', month + '-31');
    if (!s.count) continue;
    const expense = s.expense.filter((x) => lc(x.category) !== 'loan');
    // interest is read straight from the bank credits of those two categories, whatever kind the category is marked as
    const mRows = data.ledger.filter((e) => C.monthKey(e.date) === month && e.credit > 0 && isInterestCategory(e.category));
    const income = s.income, interest = sum(mRows, (e) => e.credit);
    const cm = new Map(); for (const e of mRows) cm.set(e.category, (cm.get(e.category) || 0) + e.credit);
    const counted = [...cm].map(([category, amount]) => ({ category, amount }));
    const oneTime = sum(expense.filter((x) => once.has(lc(x.category))), (x) => x.amount), total = sum(expense, (x) => x.amount);
    rows.push({ month, counted, interest, regular: total - oneTime, oneTime, total, deviation: interest - (total - oneTime), afterOneTime: interest - total, income, expense, emi: s.expense.filter((x) => lc(x.category) === 'loan').reduce((a, x) => a + x.amount, 0) });
  }
  return rows;
}

export function annualReview(data, all, year) {
  const from = `${year}-01-01`, to = `${year}-12-31`, end = to < all.asOf ? to : all.asOf;
  const s = C.rangeSummary(data, from, end);
  const pts = netWorthPoints(data, all);
  const keys = [...pts.keys()].sort();
  const startKey = keys.filter((k) => k < `${year}-01`).pop() || keys.find((k) => k.startsWith(String(year)));
  const endKey = keys.filter((k) => k <= end.slice(0, 7)).pop();
  const nwStart = startKey != null ? pts.get(startKey) : null, nwEnd = endKey != null ? pts.get(endKey) : null;
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const key = `${year}-${String(m).padStart(2, '0')}`;
    if (key > end.slice(0, 7)) break;
    const ms = C.monthSummary(data, key);
    if (!ms.count) continue;
    months.push({ month: key, income: ms.totalIncome, expense: ms.totalExpense, invest: ms.totalInvest, left: ms.saved, nw: pts.has(key) ? pts.get(key) : null });
  }
  const salary = sum(s.income.filter((x) => lc(x.category) === 'salary'), (x) => x.amount);
  const everyday = s.expense.filter((x) => !C.LOAN_TAX.has(lc(x.category)));
  const tax = taxSummary(data, all, C.monthKey(all.asOf) >= `${year}-04` ? year : year - 1);
  const best = months.slice().sort((a, b) => b.left - a.left)[0], worst = months.slice().sort((a, b) => a.left - b.left)[0];
  return {
    year, from, end, summary: s, months, salary, interest: s.totalIncome - salary,
    savingsRate: s.totalIncome ? (s.totalIncome - s.totalExpense) / s.totalIncome : null, investRate: s.totalIncome ? s.totalInvest / s.totalIncome : null,
    nwStart, nwEnd, nwStartKey: startKey, nwEndKey: endKey, nwChange: nwStart != null && nwEnd != null ? nwEnd - nwStart : null,
    topExpenses: everyday.slice(0, 6), best, worst, taxFy: tax,
  };
}

// ---------- 4. Spending anomalies ----------
export function anomalies(data, all, month, { back = 6 } = {}) {
  const kind = kindOf(data);
  const months = C.ledgerMonths(data);
  const prior = months.filter((m) => m < month).slice(-back);
  const cur = C.monthKey(all.asOf);
  const spend = (m) => { const mp = new Map(); for (const e of C.monthLedger(data, m)) if (e.debit > 0 && kind(e.category) === 'expense' && !C.LOAN_TAX.has(lc(e.category))) mp.set(e.category || 'Unknown', (mp.get(e.category || 'Unknown') || 0) + e.debit); return mp; };
  const now = spend(month), hist = prior.map(spend);
  const cats = new Set([...now.keys(), ...hist.flatMap((m) => [...m.keys()])]);
  const entriesOf = (cat) => C.monthLedger(data, month).filter((e) => e.debit > 0 && (e.category || 'Unknown') === cat).sort((a, b) => b.debit - a.debit);
  const spikes = [], missing = [], fresh = [];
  for (const cat of cats) {
    const vals = hist.map((m) => m.get(cat) || 0), avg = vals.length ? sum(vals) / vals.length : 0, seen = vals.filter((v) => v > 0).length;
    const amount = now.get(cat) || 0;
    if (amount > 0 && seen === 0 && prior.length >= 2 && amount >= 1000) fresh.push({ category: cat, amount, entries: entriesOf(cat).slice(0, 3) });
    else if (amount > 0 && avg > 0 && amount >= Math.max(1.5 * avg, avg + 2000)) spikes.push({ category: cat, amount, avg, ratio: amount / avg, extra: amount - avg, entries: entriesOf(cat).slice(0, 3) });
    else if (amount === 0 && seen >= Math.max(3, prior.length - 1) && avg >= 1000 && month < cur) missing.push({ category: cat, avg });
  }
  spikes.sort((a, b) => b.extra - a.extra); fresh.sort((a, b) => b.amount - a.amount); missing.sort((a, b) => b.avg - a.avg);
  // single entries far above what is normal for the category
  const big = [];
  const past = data.ledger.filter((e) => prior.includes(C.monthKey(e.date)) && e.debit > 0);
  for (const e of C.monthLedger(data, month)) {
    if (!(e.debit >= 5000) || kind(e.category) !== 'expense' || C.LOAN_TAX.has(lc(e.category))) continue;
    const ds = past.filter((x) => lc(x.category) === lc(e.category)).map((x) => x.debit).sort((a, b) => a - b);
    const med = ds.length ? ds[Math.floor(ds.length / 2)] : 0;
    if (ds.length >= 3 && e.debit >= 3 * med) big.push({ ...e, median: med });
  }
  big.sort((a, b) => b.debit - a.debit);
  const total = sum([...now.values()]), avgTotal = prior.length ? sum(hist, (m) => sum([...m.values()])) / prior.length : 0;
  return { month, prior, spikes, fresh, missing, big: big.slice(0, 8), total, avgTotal, basis: prior.length };
}

/** Everyday spending lines of a month: expense categories only, loan EMIs and tax left out (the same rule the rest of this tab uses). */
function everyday(data, month) {
  const kind = kindOf(data);
  return C.monthLedger(data, month).filter((e) => e.debit > 0 && kind(e.category) === 'expense' && !C.LOAN_TAX.has(lc(e.category)));
}
const median = (a) => { const v = a.slice().sort((x, y) => x - y); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : 0; };
const dayOf = (iso) => Number(String(iso).slice(8, 10));
const daysInMonth = (m) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
/** A description reduced to what stays the same from month to month (no dates, reference numbers or extra spaces). */
export const payKey = (d) => lc(d).replace(/\b\d{1,2}[-/]\d{1,2}([-/]\d{2,4})?\b/g, ' ').replace(/[0-9#*]+/g, ' ').replace(/[^a-z& ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * How this month is going, only for the month that is under way: spent so far, what the earlier months had spent by the same day,
 * the usual full month, and where the month is heading (spent so far plus the usual rest of the month). Null for other months or with fewer than two earlier months.
 */
export function spendingPace(data, all, month, { back = 6 } = {}) {
  const cur = C.monthKey(all.asOf);
  if (month !== cur) return null;
  const prior = C.ledgerMonths(data).filter((m) => m < month).slice(-back);
  if (prior.length < 2) return null;
  const day = dayOf(all.asOf), dim = daysInMonth(month);
  const spent = sum(everyday(data, month).filter((e) => e.date <= all.asOf), (e) => e.debit);
  const toDate = prior.map((m) => sum(everyday(data, m).filter((e) => dayOf(e.date) <= day), (e) => e.debit));
  const full = prior.map((m) => sum(everyday(data, m), (e) => e.debit));
  const usualToDate = sum(toDate) / prior.length, usualFull = sum(full) / prior.length;
  const projected = spent + Math.max(0, usualFull - usualToDate);
  return { day, daysIn: dim, daysLeft: dim - day, spent, usualToDate, usualFull, projected, ahead: spent - usualToDate, aheadPct: usualToDate > 0 ? (spent - usualToDate) / usualToDate : null, basis: prior.length };
}

/**
 * Spending week by week inside one month (days 1-7, 8-14, 15-21, 22-28, then the rest), against the same weeks of the earlier months.
 * Each week: total, usual (average of the earlier months' same week), the difference, the categories behind it and its biggest entry.
 * `over` marks the week that ran furthest above usual. Weeks that have not started yet (the month under way) come back with `future`.
 */
export function weeklySpending(data, all, month, { back = 6 } = {}) {
  const dim = daysInMonth(month), cur = C.monthKey(all.asOf);
  const prior = C.ledgerMonths(data).filter((m) => m < month).slice(-back);
  const wk = (d) => Math.min(5, Math.ceil(dayOf(d) / 7));
  const spans = [[1, 7], [8, 14], [15, 21], [22, 28], [29, dim]].filter(([a]) => a <= dim);
  const mine = everyday(data, month);
  const weeks = spans.map(([a, b], i) => {
    const n = i + 1, es = mine.filter((e) => wk(e.date) === n);
    const cats = new Map(); for (const e of es) cats.set(e.category || 'Unknown', (cats.get(e.category || 'Unknown') || 0) + e.debit);
    const top = [...cats.entries()].map(([category, amount]) => ({ category, amount })).sort((x, y) => y.amount - x.amount);
    const hist = prior.map((m) => sum(everyday(data, m).filter((e) => wk(e.date) === n && dayOf(e.date) <= daysInMonth(m)), (e) => e.debit));
    const usual = hist.length ? sum(hist) / hist.length : null, total = sum(es, (e) => e.debit);
    const future = month === cur && `${month}-${String(a).padStart(2, '0')}` > all.asOf;
    return { n, from: a, to: b, label: a + (b > a ? '–' + b : ''), total, usual, diff: usual == null ? null : total - usual, top, biggest: es.slice().sort((x, y) => y.debit - x.debit)[0] || null, future, current: month === cur && !future && all.asOf <= `${month}-${String(b).padStart(2, '0')}` };
  });
  let over = null;
  for (const w of weeks) if (!w.future && !w.current && w.diff != null && w.diff > 0 && (!over || w.diff > over.diff)) over = w;
  return { weeks, basis: prior.length, over: over ? over.n : null, total: sum(weeks, (w) => w.total) };
}

/**
 * Payments that come back month after month (rent, subscriptions, school fees, a regular transfer): the same description in at least three of the last six months.
 * Shows the usual monthly amount, what this month had, and whether it changed or has not happened yet.
 */
export function regularPayments(data, all, month, { window: win = 6 } = {}) {
  const cur = C.monthKey(all.asOf);
  const months = C.ledgerMonths(data).filter((m) => m <= month).slice(-win);
  if (months.length < 3) return { rows: [], monthly: 0, basis: months.length };
  const by = new Map();
  for (const m of months) for (const e of everyday(data, m)) {
    const k = payKey(e.desc); if (!k || k.length < 3) continue;
    const r = by.get(k) || { key: k, name: e.desc || k, category: e.category, perMonth: new Map(), days: [] };
    r.perMonth.set(m, (r.perMonth.get(m) || 0) + e.debit); r.days.push(dayOf(e.date)); r.name = e.desc || r.name; by.set(k, r);
  }
  const rows = [];
  for (const r of by.values()) {
    const seen = [...r.perMonth.keys()];
    if (seen.length < 3 || seen.length < Math.min(3, months.length)) continue;
    const vals = seen.filter((m) => m !== month).map((m) => r.perMonth.get(m)), usual = median(vals.length ? vals : [...r.perMonth.values()]);
    if (usual < 100) continue;
    const thisMonth = r.perMonth.get(month) || 0, usualDay = Math.round(median(r.days));
    const late = !thisMonth && (month < cur || dayOf(all.asOf) > usualDay + 3);
    const diff = thisMonth ? thisMonth - usual : 0;
    // In the month under way a lower total only means the month is not over: say so instead of calling it a drop.
    const moved = Math.abs(diff) >= Math.max(50, 0.1 * usual);
    const status = thisMonth ? (moved && !(month === cur && diff < 0) ? 'changed' : moved ? 'part' : 'ok') : late ? 'missing' : 'due';
    rows.push({ name: r.name, category: r.category, usual, thisMonth, diff, usualDay, months: seen.length, status, yearly: usual * 12 });
  }
  const order = { missing: 0, changed: 1, part: 2, due: 3, ok: 4 };
  rows.sort((a, b) => order[a.status] - order[b.status] || b.usual - a.usual);
  return { rows, monthly: sum(rows, (x) => x.usual), basis: months.length };
}

/** The same description and amount twice within three days in one month: maybe a double payment or a double entry. */
export function possibleDuplicates(data, month) {
  const groups = new Map();
  for (const e of everyday(data, month)) {
    const k = payKey(e.desc); if (!k || e.debit < 200) continue;
    const g = groups.get(k + '|' + Math.round(e.debit)) || []; g.push(e); groups.set(k + '|' + Math.round(e.debit), g);
  }
  const out = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const l = list.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    const near = l.filter((e, i) => (i > 0 && (new Date(e.date) - new Date(l[i - 1].date)) / 864e5 <= 3) || (i < l.length - 1 && (new Date(l[i + 1].date) - new Date(e.date)) / 864e5 <= 3));
    if (near.length >= 2) out.push({ desc: near[0].desc, category: near[0].category, amount: near[0].debit, dates: near.map((e) => e.date), count: near.length, extra: near[0].debit * (near.length - 1) });
  }
  return out.sort((a, b) => b.extra - a.extra);
}

// ---------- 5. Allocation goal ----------
export const ALLOC = [
  { key: 'bonds', label: 'Bonds', from: ['bonds'], dflt: 0.08 },
  { key: 'lending', label: 'Private lending', from: ['lending'], dflt: 0.10 },
  { key: 'safe', label: 'EPF, PPF, FDs, RDs & insurance', from: ['pf', 'fds', 'lic'], dflt: 0.075 },
  { key: 'equity', label: 'Stocks, ETFs & funds', from: ['shares', 'etfs', 'funds'], dflt: null },
  { key: 'gold', label: 'Gold', from: ['gold'], dflt: null },
  { key: 'chits', label: 'Chits', from: ['chits'], dflt: 0.08 },
  { key: 'other', label: 'Others (including cash)', from: ['cash', 'other'], dflt: 0.03 },
];
/** Illustrative starting points, not advice. Each adds up to 100. */
export const PRESETS = [
  { id: 'conservative', name: 'Conservative', note: 'Mostly fixed income and gold', pct: { bonds: 20, lending: 5, safe: 30, equity: 20, gold: 10, chits: 5, other: 10 } },
  { id: 'balanced', name: 'Balanced', note: 'A middle path', pct: { bonds: 15, lending: 10, safe: 20, equity: 30, gold: 10, chits: 5, other: 10 } },
  { id: 'growth', name: 'Growth', note: 'Leans on shares and funds', pct: { bonds: 10, lending: 5, safe: 15, equity: 45, gold: 10, chits: 5, other: 10 } },
];
export const goalTotal = (t) => sum(ALLOC, (g) => t[g.key] || 0);

/** Today's value and typical yearly rate of each of the seven groups. */
export function allocNow(data, all, outlookRate) {
  const b = P.baseline(data, all);
  return ALLOC.map((g) => {
    const parts = g.from.map((k) => ({ v: Math.max(0, b.values[k] || 0), r: P.isMarket(k) ? outlookRate : (b.rates[k] || 0) }));
    const value = sum(parts, (p) => p.v);
    let rate = value > 0 ? sum(parts, (p) => p.v * p.r) / value : (g.dflt ?? outlookRate);
    if (!(rate > 0) && g.dflt) rate = g.dflt;
    return { key: g.key, label: g.label, value, rate };
  });
}
/** Money you can put in each month: salary and other income less expenses and EMI, from the last few months. */
export function defaultMonthly(data, all) {
  const a = P.defaults(data, all);
  return Math.max(0, Math.round((a.salary + a.otherIncome - a.expenses - a.emi) / 1000) * 1000);
}

/**
 * Month by month: every group grows at its rate, then the new money goes to the groups furthest below their goal.
 * Nothing is sold. Done when every group is within `tol` (a share of the total, 0.02 = 2 points) of its goal.
 */
export function allocPath(groups, goal, monthly, { tol = 0.02, maxMonths = 360 } = {}) {
  const tot0 = sum(groups, (g) => g.value);
  const target = Object.fromEntries(ALLOC.map((g) => [g.key, (goal[g.key] || 0) / 100]));
  const within = (v) => { const t = sum(Object.values(v)); return t > 0 && ALLOC.every((g) => Math.abs(v[g.key] / t - target[g.key]) <= tol); };
  const v = Object.fromEntries(groups.map((g) => [g.key, g.value]));
  const rate = Object.fromEntries(groups.map((g) => [g.key, g.rate]));
  const path = [], firstSplit = {};
  const snap = (m) => { const t = sum(Object.values(v)); path.push({ m, total: t, values: { ...v }, shares: Object.fromEntries(ALLOC.map((g) => [g.key, t ? v[g.key] / t : 0])) }); };
  snap(0);
  if (tot0 > 0 && within(v)) return { reached: 0, path, firstSplit, target };
  for (let m = 1; m <= maxMonths; m++) {
    for (const g of ALLOC) v[g.key] *= 1 + rate[g.key] / 12;
    if (monthly > 0) {
      const T = sum(Object.values(v)) + monthly;
      const short = Object.fromEntries(ALLOC.map((g) => [g.key, Math.max(0, target[g.key] * T - v[g.key])]));
      const S = sum(Object.values(short));
      for (const g of ALLOC) {
        const add = S > 0 ? (S >= monthly ? (short[g.key] / S) * monthly : short[g.key] + ((monthly - S) * target[g.key])) : monthly * target[g.key];
        v[g.key] += add; if (m === 1) firstSplit[g.key] = add;
      }
    }
    if (m % 12 === 0 || m === maxMonths) snap(m);
    if (within(v)) { if (m % 12 !== 0 && m !== maxMonths) snap(m); return { reached: m, path, firstSplit, target }; }
  }
  return { reached: null, path, firstSplit, target };
}

// ---- group-level goals: set what you care about, the rest follows your current mix ----
export const GOAL_GROUPS = [
  { id: 'debt', label: 'Debts & fixed income' }, { id: 'gold', label: 'Gold' },
  { id: 'equity', label: 'Equity, ETFs & mutual funds' }, { id: 'other', label: 'Others' },
];
export const GROUP_OF = { bonds: 'debt', lending: 'debt', safe: 'debt', chits: 'debt', equity: 'equity', gold: 'gold', other: 'other' };
const isSet = (v) => v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v));
/** A goal saved by an older release (one overall % for each of the seven groups) turned into group and within-group targets. */
export function normGoal(g) {
  if (!g) return null;
  if (g.groupTargets || g.subTargets) return { groupTargets: g.groupTargets || {}, subTargets: g.subTargets || {}, monthly: g.monthly, outlook: g.outlook };
  if (!g.targets) return null;
  const groupTargets = {}, subTargets = {};
  for (const gr of GOAL_GROUPS) {
    const ks = ALLOC.filter((a) => GROUP_OF[a.key] === gr.id), tot = sum(ks, (a) => Number(g.targets[a.key]) || 0);
    groupTargets[gr.id] = tot;
    if (ks.length > 1 && tot > 0) for (const a of ks) subTargets[a.key] = Math.round(((Number(g.targets[a.key]) || 0) / tot) * 1000) / 10;
  }
  return { groupTargets, subTargets, monthly: g.monthly, outlook: g.outlook };
}
/** Turns what you typed into the full picture. Blank groups share what is left in the proportion they hold today; the same inside a group. */
export function resolveGoal(goal, now) {
  const val = (k) => Math.max(0, (now.find((x) => x.key === k) || {}).value || 0);
  const gNow = (id) => sum(now.filter((x) => GROUP_OF[x.key] === id), (x) => Math.max(0, x.value));
  const gt = (goal && goal.groupTargets) || {}, stt = (goal && goal.subTargets) || {};
  const setG = GOAL_GROUPS.map((g) => g.id).filter((id) => isSet(gt[id]));
  const autoG = GOAL_GROUPS.map((g) => g.id).filter((id) => !setG.includes(id));
  const setSum = sum(setG, (id) => Number(gt[id]));
  const remain = Math.max(0, 100 - setSum), autoNow = sum(autoG, gNow);
  const groups = {}, items = {}, within = {}, itemSet = {}, errors = [];
  for (const id of setG.concat(autoG)) groups[id] = setG.includes(id) ? Number(gt[id]) : autoNow > 0 ? (remain * gNow(id)) / autoNow : remain / autoG.length;
  if (setSum > 100.05) errors.push(`The groups you set add up to ${setSum.toFixed(1)}%. They cannot go above 100%.`);
  else if (!autoG.length && Math.abs(setSum - 100) > 0.05) errors.push(`All four groups are set and add up to ${setSum.toFixed(1)}%. Leave one blank to take the rest, or make it 100%.`);
  for (const gr of GOAL_GROUPS) {
    const ks = ALLOC.filter((a) => GROUP_OF[a.key] === gr.id).map((a) => a.key);
    if (ks.length === 1) { within[ks[0]] = 100; itemSet[ks[0]] = false; }
    else {
      const sk = ks.filter((k) => isSet(stt[k])), ak = ks.filter((k) => !sk.includes(k));
      const ss = sum(sk, (k) => Number(stt[k])), rem = Math.max(0, 100 - ss), av = sum(ak, val);
      for (const k of ks) { itemSet[k] = sk.includes(k); within[k] = sk.includes(k) ? Number(stt[k]) : av > 0 ? (rem * val(k)) / av : rem / ak.length; }
      if (ss > 100.05) errors.push(`Inside ${gr.label}, the rows you set add up to ${ss.toFixed(1)}%. They cannot go above 100%.`);
      else if (!ak.length && Math.abs(ss - 100) > 0.05) errors.push(`Inside ${gr.label} every row is set and they add up to ${ss.toFixed(1)}%. Leave one blank or make it 100%.`);
    }
    for (const k of ks) items[k] = (groups[gr.id] * within[k]) / 100;
  }
  return { groups, items, within, setG, autoG, itemSet, setSum, errors, ok: !errors.length };
}
/** A preset (overall % for the seven groups) written as group and within-group targets. */
export const presetGoal = (pct) => normGoal({ targets: pct });
/** Monthly amount needed to reach the goal within `years`, or null when even a very large amount is not enough. */
export function monthlyFor(groups, goal, years, hi = 5000000) {
  const ok = (m) => { const r = allocPath(groups, goal, m); return r.reached != null && r.reached <= years * 12; };
  if (ok(0)) return 0;
  if (!ok(hi)) return null;
  let lo = 0, up = hi;
  for (let i = 0; i < 22; i++) { const mid = (lo + up) / 2; if (ok(mid)) up = mid; else lo = mid; }
  return Math.ceil(up / 1000) * 1000;
}
export const monthsText = (m) => { if (m == null) return 'more than 30 years'; const y = Math.floor(m / 12), r = m % 12; return [y ? `${y} year${y > 1 ? 's' : ''}` : '', r ? `${r} month${r > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ') || 'already there'; };

// ---------- new tax regime: a quick yearly estimate ----------
/** New-regime slabs by financial year (start year). Rebate (section 87A) makes income up to the limit tax free. */
export function regimeFor(y) {
  if (y >= 2025) return { slabs: [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]], std: 75000, rebateLimit: 1200000, rebateMax: 60000, label: 'new regime, FY 2025-26 onwards' };
  if (y === 2024) return { slabs: [[300000, 0], [700000, 0.05], [1000000, 0.10], [1200000, 0.15], [1500000, 0.20], [Infinity, 0.30]], std: 75000, rebateLimit: 700000, rebateMax: 25000, label: 'new regime, FY 2024-25' };
  return { slabs: [[300000, 0], [600000, 0.05], [900000, 0.10], [1200000, 0.15], [1500000, 0.20], [Infinity, 0.30]], std: 50000, rebateLimit: 700000, rebateMax: 25000, label: 'new regime, before FY 2024-25' };
}
/** Tax on normal-slab income (interest, salary, other) under the new regime, with standard deduction, rebate with marginal relief, and 4% cess. */
export function newRegimeTax(y, salary, otherIncome) {
  const r = regimeFor(y);
  const gross = Math.max(0, salary) + Math.max(0, otherIncome);
  const stdDed = Math.min(r.std, Math.max(0, salary));
  const taxable = Math.max(0, gross - stdDed);
  let prev = 0, slab = 0;
  for (const [hi, rate] of r.slabs) { if (taxable > prev) slab += (Math.min(taxable, hi) - prev) * rate; prev = hi; }
  let rebate = 0;
  if (taxable <= r.rebateLimit) rebate = Math.min(slab, r.rebateMax);
  else slab = Math.min(slab, taxable - r.rebateLimit); // marginal relief: never more than the income above the limit
  const base = Math.max(0, slab - rebate), cess = base * 0.04;
  return { gross, stdDed, taxable, slab, rebate, cess, tax: base + cess, regime: r };
}
/**
 * The year's expected income and tax: salary so far plus the months still to come, interest on bonds and FDs worked out from the
 * holdings for the whole year (gross, so it does not matter whether TDS was cut), plus any other income typed in.
 * Private lending and chits are left out on purpose.
 */
export function taxProjection(data, all, y, who = 'all', plan = {}) {
  const now = taxSummary(data, all, y, who);
  const full = taxSummary(data, all, y, who, { full: true });
  const { from, to } = fyRange(y);
  const mine = (name) => who === 'all' || lc(name || NO_OWNER) === lc(who);
  const cur = C.monthKey(all.asOf);
  const months = []; for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = C.addMonths(m + '-01', 1).slice(0, 7)) months.push(m);
  const curIn = months.includes(cur) ? cur : (cur > to.slice(0, 7) ? to.slice(0, 7) : null);
  const sal = new Map();
  for (const e of data.ledger) if (lc(e.category) === 'salary' && e.date >= from && e.date <= to && mine(acctOwner(data, e.acct))) sal.set(C.monthKey(e.date), (sal.get(C.monthKey(e.date)) || 0) + (Number(e.credit) || 0));
  const credited = months.filter((m) => m <= cur && (sal.get(m) || 0) > 0);
  const latest = credited.length ? sal.get(credited[credited.length - 1]) : 0;
  const perMonth = Number(plan.salaryMonthly) > 0 ? Number(plan.salaryMonthly) : latest;
  const salSoFar = sum(credited, (m) => sal.get(m));
  const remaining = months.filter((m) => m > cur || (m === cur && !(sal.get(m) > 0))).length;
  const salaryYear = salSoFar + perMonth * remaining;
  const keep = (g) => g.rows.map((r) => r);
  const part = (res, kind) => (res.interestBy.find((g) => g.kind === kind) || { rows: [] }).rows;
  const holdings = [];
  const tdsRate = data.settings.tdsRate ?? 0.1;
  for (const kind of ['Bonds', 'Fixed deposits']) {
    const fullRows = part(full, kind), nowRows = part(now, kind);
    for (const r of fullRows) {
      const n = nowRows.find((x) => x.name === r.name && x.holder === r.holder) || { gross: 0 };
      const tdsFull = kind === 'Bonds' ? r.gross * tdsRate : (r.gross > 40000 ? r.gross * tdsRate : 0);
      const tdsNow = kind === 'Bonds' ? n.gross * tdsRate : (r.gross > 40000 ? n.gross * tdsRate : 0);
      holdings.push({ kind, name: r.name, holder: r.holder, yearInterest: r.gross, soFar: n.gross, tdsYear: tdsFull, tdsSoFar: tdsNow });
    }
  }
  const interestYear = sum(holdings, (x) => x.yearInterest), interestSoFar = sum(holdings, (x) => x.soFar);
  const other = Math.max(0, Number(plan.other) || 0);
  // savings-account interest credited to the bank (bond income is already counted from the holdings), carried forward at the pace so far
  const savSoFar = sum(now.bankOther.filter((x) => /interest/.test(lc(x.category)) && !/bond|fd|deposit/.test(lc(x.category))), (x) => x.amount);
  const elapsed = Math.max(1, months.filter((m) => m <= cur).length), monthsLeft = months.filter((m) => m > cur).length;
  const savings = { soFar: savSoFar, year: curIn && cur <= to.slice(0, 7) ? savSoFar + (savSoFar / elapsed) * monthsLeft : savSoFar };
  // did the bank get what the bond holdings say it should? Interest comes in after the month ends, so a window is allowed.
  const prevEnd = new Date(C.toMs(cur + '-01') - DAY).toISOString().slice(0, 10);
  // Only payments whose due date has come are counted: interest earned this month but not yet due cannot be in the bank, so it is left out of the comparison.
  const stop = to < all.asOf ? to : all.asOf;
  const dueTo = (day) => sum((data.bonds || []).filter((b) => mine(itemOwner(b))), (b) => {
    let t = 0;
    for (let m = from.slice(0, 7); m <= day.slice(0, 7); m = C.addMonths(m + '-01', 1).slice(0, 7)) { for (const p of C.bondPayments(b, m, tdsRate)) if (p.due >= from && p.due <= day) t += p.net; }
    return t;
  });
  const bondsNow = dueTo(stop), bondsPrev = prevEnd >= from ? dueTo(prevEnd) : 0;
  const received = sum(data.ledger.filter((e) => lc(e.category) === 'income bond' && e.date >= from && e.date <= stop && mine(acctOwner(data, e.acct))), (e) => e.credit);
  const tol = Math.max(500, 0.02 * bondsNow);
  const diff = received - bondsNow;   // bank minus holdings, both up to today
  const recon = { received, expectedNow: bondsNow, expectedPrev: bondsPrev, tol, diff, status: Math.abs(diff) <= tol ? 'ok' : diff < 0 ? 'short' : 'over' };
  const dividends = now.dividendTotal;   // what is recorded so far; nothing is guessed for the months ahead
  const calc = newRegimeTax(y, salaryYear, interestYear + savings.year + dividends + other);
  // headroom: how much more income the year can take before tax starts, and what that means in bond money at the chosen rate
  const r = regimeFor(y);
  const stdDed = Math.min(r.std, Math.max(0, salaryYear));
  const zeroLimit = r.rebateLimit + stdDed;                    // gross income at which tax is still nil
  const room = Math.max(0, zeroLimit - calc.gross);
  const rate = Number(plan.bondRate) > 0 ? Number(plan.bondRate) : 0.12;
  const daysLeft = Math.max(0, spanDays(all.asOf, to));
  return {
    fy: fyRange(y).label, y, from, to, who, months: months.length,
    salary: { soFar: salSoFar, perMonth, remaining, year: salaryYear },
    interest: { year: interestYear, soFar: interestSoFar, holdings },
    other, dividends, savings, calc, tdsRate, recon,
    tds: { soFar: sum(holdings, (x) => x.tdsSoFar), year: sum(holdings, (x) => x.tdsYear), other: Math.max(0, Number(plan.otherTds) || 0) },
    // TDS already cut counts as tax paid: whatever is left over after the tax is a refund (all of it when the income sits in the tax-free zone)
    balance: calc.tax - (sum(holdings, (x) => x.tdsYear) + Math.max(0, Number(plan.otherTds) || 0)),
    totalIncome: calc.gross,
    headroom: { zeroLimit, room, over: Math.max(0, calc.gross - zeroLimit), rate, daysLeft, bondsFullYear: room / rate, bondsThisYear: daysLeft > 0 ? room / (rate * (daysLeft / 365)) : 0 },
  };
}
