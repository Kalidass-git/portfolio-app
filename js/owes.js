// Money you owe someone else: a friend who lent you cash, a bill somebody paid for you. The mirror of claims.js (money others owe you).
// Pure functions on the data object, no DOM.
//
// data.owed is a list of  { id, to, amount, date, note, creditId?, paid: [{ id, date, amount, debitId? }] }
//   to        who you owe
//   creditId  the bank credit made when the money came into an account (none for cash, or when somebody paid for you)
//   paid      what has been paid back; one payment can be spread over several records, and shares one id
// A bank credit or debit made here sits in the category "Owed back" (kind: transfer), so it is not income and not spending.
// The list is optional, so older data files and the live data are untouched until you use the feature.

export const OWE_CAT = 'Owed back';
const lc = (s) => (s || '').trim().toLowerCase();
const r2 = (n) => Math.round(n * 100) / 100;
const nextLedgerId = (d) => Math.max(0, ...d.ledger.map((e) => e.id || 0)) + 1;

/** Make the "Owed back" category exist (as a not-counted kind). Returns its name. */
export function ensureCategory(d, CAT) { return CAT.add(d, { name: OWE_CAT, kind: 'transfer' }); }

const paidOf = (o) => r2((o.paid || []).reduce((a, p) => a + p.amount, 0));

/** Every record with what is paid back and what is still owed: { id, to, date, note, amount, paid, pending, creditId }. Oldest first. */
export function oweRows(data) {
  return (data.owed || []).map((o) => { const paid = Math.min(o.amount, paidOf(o)); return { id: o.id, to: o.to, date: o.date, note: o.note || '', amount: o.amount, paid, pending: r2(o.amount - paid), creditId: o.creditId || null, payments: o.paid || [] }; })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
}

/** { total, people: [{ to, pending, count, oldest, items }], settled: [rows fully paid back] } */
export function oweSummary(data) {
  const rows = oweRows(data), by = new Map();
  for (const r of rows.filter((x) => x.pending > 0.004)) {
    const g = by.get(lc(r.to)) || { to: r.to, pending: 0, count: 0, oldest: r.date, items: [] };
    g.pending = r2(g.pending + r.pending); g.count++; g.items.push(r); if (r.date < g.oldest) g.oldest = r.date;
    by.set(lc(r.to), g);
  }
  const people = [...by.values()].sort((a, b) => b.pending - a.pending);
  return { total: r2(people.reduce((a, p) => a + p.pending, 0)), people, settled: rows.filter((x) => x.pending <= 0.004) };
}

/** Names already used, for suggestions. */
export const owePeople = (data) => [...new Set((data.owed || []).map((o) => o.to))].sort((a, b) => a.localeCompare(b));

/** Add money you owe. With `acct` the money also comes into that bank account (a credit in "Owed back"); without it nothing touches the bank. */
export function addOwe(d, { to, amount, date, note = '', acct = null }) {
  if (!lc(to)) throw new Error('Say who you owe.');
  if (!(amount > 0)) throw new Error('Enter an amount above zero.');
  d.owed = d.owed || [];
  const id = Math.max(0, ...d.owed.map((o) => o.id || 0)) + 1, rec = { id, to: to.trim(), amount: r2(amount), date, note: String(note || '').trim(), paid: [] };
  if (!rec.note) delete rec.note;
  if (acct) { const cid = nextLedgerId(d); d.ledger.push({ id: cid, acct, date, desc: 'Borrowed from ' + rec.to, debit: 0, credit: rec.amount, category: OWE_CAT, oweId: id }); rec.creditId = cid; }
  d.owed.push(rec);
  return rec;
}

/** Change a record that nothing has been paid against yet (its bank credit follows). */
export function editOwe(d, id, { to, amount, date, note }) {
  const o = (d.owed || []).find((x) => x.id === id);
  if (!o) return;
  if ((o.paid || []).length && r2(amount) !== o.amount) throw new Error('Money has already been paid back, so the amount cannot change. Undo those payments first.');
  if (!lc(to)) throw new Error('Say who you owe.');
  if (!(amount > 0)) throw new Error('Enter an amount above zero.');
  Object.assign(o, { to: to.trim(), amount: r2(amount), date });
  if (String(note || '').trim()) o.note = String(note).trim(); else delete o.note;
  const c = o.creditId ? d.ledger.find((e) => e.id === o.creditId) : null;
  if (c) { c.credit = o.amount; c.date = date; c.desc = 'Borrowed from ' + o.to; }
}

/** Remove a record, and the bank credit made for it. Refused while payments point at it. */
export function deleteOwe(d, id) {
  const o = (d.owed || []).find((x) => x.id === id);
  if (!o) return;
  if ((o.paid || []).length) throw new Error('Money has already been paid back. Undo those payments first.');
  d.owed = d.owed.filter((x) => x.id !== id);
  if (o.creditId) d.ledger = d.ledger.filter((e) => e.id !== o.creditId);
}

/**
 * Pay `to` back. Pays that person's oldest records first. With `acct` a bank debit in "Owed back" is made; without it (cash) nothing touches the bank.
 * Throws when it is more than is owed. Returns the allocation [{ id, amount }].
 */
export function payOwe(d, { to, amount, date, acct = null }) {
  const own = oweRows(d).filter((r) => lc(r.to) === lc(to) && r.pending > 0.004);
  const owed = r2(own.reduce((a, r) => a + r.pending, 0));
  if (!(amount > 0)) throw new Error('Enter an amount above zero.');
  if (!own.length) throw new Error('You do not owe ' + to + ' anything.');
  if (amount > owed + 0.004) throw new Error(`That is more than the ${owed} you owe ${to}.`);
  const payId = Math.max(0, ...(d.owed || []).flatMap((o) => (o.paid || []).map((p) => p.id || 0))) + 1;
  let debitId = null;
  if (acct) { debitId = nextLedgerId(d); d.ledger.push({ id: debitId, acct, date, desc: 'Paid back to ' + own[0].to, debit: amount, credit: 0, category: OWE_CAT, owePay: payId }); }
  let left = amount; const alloc = [];
  for (const r of own) {
    if (left <= 0.004) break;
    const a = r2(Math.min(left, r.pending)), o = d.owed.find((x) => x.id === r.id);
    o.paid = o.paid || []; o.paid.push({ id: payId, date, amount: a, ...(debitId ? { debitId } : {}) });
    alloc.push({ id: r.id, amount: a }); left = r2(left - a);
  }
  return alloc;
}

/** Every payment made, newest first: { id, date, to, amount, debitId, parts }. */
export function payments(data) {
  const by = new Map();
  for (const o of data.owed || []) for (const p of o.paid || []) {
    const g = by.get(p.id) || { id: p.id, date: p.date, to: o.to, amount: 0, debitId: p.debitId || null, parts: [] };
    g.amount = r2(g.amount + p.amount); g.parts.push({ id: o.id, amount: p.amount }); by.set(p.id, g);
  }
  return [...by.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
}

/** Undo a payment: it goes back to "still owed" and its bank debit is removed. */
export function undoPayment(d, payId) {
  let debitId = null;
  for (const o of d.owed || []) { const keep = []; for (const p of o.paid || []) { if (p.id === payId) debitId = p.debitId || debitId; else keep.push(p); } o.paid = keep; }
  if (debitId) d.ledger = d.ledger.filter((e) => e.id !== debitId);
}

/** Records fully paid back, with the day of the last payment: [{ ...row, settledOn }]. */
export function settledOwes(data) {
  return oweRows(data).filter((r) => r.pending <= 0.004 && r.payments.length).map((r) => ({ ...r, settledOn: r.payments.reduce((a, p) => (p.date > a ? p.date : a), '') }));
}

/**
 * Clear fully paid records whose last payment is before `before` (every settled record when null) from the tracker.
 * Their bank entries stay in the "Owed back" category (not income, not spending); they just stop being managed here. Returns the number cleared.
 */
export function purgeSettledOwes(d, before = null) {
  const gone = settledOwes(d).filter((r) => !before || r.settledOn < before);
  if (!gone.length) return 0;
  const ids = new Set(gone.map((r) => r.id)), ledgerIds = new Set();
  for (const o of d.owed) if (ids.has(o.id)) { if (o.creditId) ledgerIds.add(o.creditId); for (const p of o.paid || []) if (p.debitId) ledgerIds.add(p.debitId); }
  d.owed = d.owed.filter((o) => !ids.has(o.id));
  for (const e of d.ledger) if (ledgerIds.has(e.id)) { delete e.oweId; delete e.owePay; }
  return gone.length;
}
