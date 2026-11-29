// Need tags: which spending was a Must, a Choice or Avoidable. Pure functions on the data object, no DOM.
//
// All fields are optional, so older data files and the live data are untouched until you use the feature:
//   ledger entry     need: 'must' | 'choice' | 'avoid'      this entry only (overrides the category default)
//   category         needDefault: same values                what an entry of this category is unless it has its own tag
//                    wantsLimit: number                      a monthly limit for the Choice + Avoidable part of the category
// A few lines that are always needs (rent, utilities, medical, groceries) are Must without any setting. Everything else is "not tagged" until you say.
import * as CAT from './categories.js';

export const NEEDS = [
  { key: 'must', label: 'Must', hint: 'You could not avoid it' },
  { key: 'choice', label: 'Choice', hint: 'Fine to have, but you could skip it' },
  { key: 'avoid', label: 'Avoidable', hint: 'In hindsight you did not need it' },
];
export const NEED_KEYS = new Set(NEEDS.map((n) => n.key));
export const needLabel = (k) => (NEEDS.find((n) => n.key === k) || { label: 'Not tagged' }).label;
const BUILTIN = new Map([['rent', 'must'], ['utilities', 'must'], ['medical', 'must'], ['family budget', 'must']]);
const lc = (s) => (s || '').trim().toLowerCase();
const r0 = (n) => Math.round(n);

/** Per category (lower-case key): { need (the default or null), limit (monthly, 0 = none) }. */
export function categoryNeeds(data) {
  return new Map(CAT.categoryList(data).map((c) => [lc(c.name), { need: NEED_KEYS.has(c.needDefault) ? c.needDefault : null, limit: c.wantsLimit > 0 ? c.wantsLimit : 0 }]));
}

/** What a category is when its entries have no tag of their own: its default, else the built-in Must lines, else null. */
export const defaultNeed = (cmap, category) => (cmap.get(lc(category)) || {}).need || BUILTIN.get(lc(category)) || null;

/** The need of one entry: its own tag, else its category default, else the built-in Must lines, else null (not tagged). */
export function needOf(e, cmap) {
  if (NEED_KEYS.has(e.need)) return e.need;
  const c = cmap.get(lc(e.category));
  if (c && c.need) return c.need;
  return BUILTIN.get(lc(e.category)) || null;
}

/** { must, choice, avoid, none: { amount, count }, total } for these debit entries. */
export function needSplit(data, entries) {
  const cmap = categoryNeeds(data), out = { must: { amount: 0, count: 0 }, choice: { amount: 0, count: 0 }, avoid: { amount: 0, count: 0 }, none: { amount: 0, count: 0 }, total: 0 };
  for (const e of entries) { const k = needOf(e, cmap) || 'none'; out[k].amount += e.debit; out[k].count++; out.total += e.debit; }
  for (const k of ['must', 'choice', 'avoid', 'none']) out[k].amount = r0(out[k].amount);
  out.total = r0(out.total);
  return out;
}

/** Entries (newest first, biggest first on a tie) that have this need, or are not tagged when need is null. */
export function entriesWith(data, entries, need) {
  const cmap = categoryNeeds(data);
  return entries.filter((e) => (needOf(e, cmap) || null) === need).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.debit - a.debit));
}

/** The Must / Choice / Avoidable / Not tagged amounts of the entries in these categories (lower-case keys), for the coloured bars: [{ key, label, value }]. */
export function rowParts(data, entries, cats) {
  const set = new Set((cats || []).map(lc)), sp = needSplit(data, entries.filter((e) => set.has(lc(e.category))));
  return [['must', 'Must'], ['choice', 'Choice'], ['avoid', 'Avoidable'], ['none', 'Not tagged']].map(([key, label]) => ({ key, label, value: sp[key].amount })).filter((p) => p.value > 0);
}

/** Same, for the entries with one description. */
export function descParts(data, entries, desc) {
  return rowParts(data, entries.filter((e) => lc(e.desc) === lc(desc)).map((e) => ({ ...e, category: '*' })), ['*']);
}

/** The things you keep buying that were a Choice or Avoidable: { desc, category, count, amount, avg, avoid } by description, biggest first. */
export function habits(data, entries, n = 5) {
  const cmap = categoryNeeds(data), by = new Map();
  for (const e of entries) {
    const k = needOf(e, cmap);
    if (k !== 'choice' && k !== 'avoid') continue;
    const key = lc(e.desc) || lc(e.category), g = by.get(key) || { desc: (e.desc || e.category || '').trim(), category: e.category, count: 0, amount: 0, avoid: 0 };
    g.count++; g.amount += e.debit; if (k === 'avoid') g.avoid += e.debit; by.set(key, g);
  }
  return [...by.values()].map((g) => ({ ...g, amount: r0(g.amount), avoid: r0(g.avoid), avg: r0(g.amount / g.count) })).sort((a, b) => b.amount - a.amount).slice(0, n);
}

/** Wants limits: one row for each category that has a limit: { name, limit, spent, left, used, count }. The limit is monthly, so it is multiplied by the months in the period. */
export function wantsStatus(data, entries, months) {
  const cmap = categoryNeeds(data), spent = new Map();
  for (const e of entries) {
    const k = needOf(e, cmap); if (k !== 'choice' && k !== 'avoid') continue;
    const g = spent.get(lc(e.category)) || { amount: 0, count: 0 }; g.amount += e.debit; g.count++; spent.set(lc(e.category), g);
  }
  return CAT.categoryList(data).filter((c) => c.wantsLimit > 0).map((c) => {
    const s = spent.get(lc(c.name)) || { amount: 0, count: 0 }, limit = c.wantsLimit * Math.max(1, months);
    return { name: c.name, limit, spent: r0(s.amount), left: r0(limit - s.amount), used: s.amount / limit, count: s.count };
  }).sort((a, b) => b.used - a.used);
}

/** What cutting the Avoidable spending would save: { avoid, perYear, halfPerYear } from the months in the period. */
export function saving(data, entries, months) {
  const avoid = needSplit(data, entries).avoid.amount, m = Math.max(1, months);
  return { avoid, perYear: r0((avoid / m) * 12), halfPerYear: r0((avoid / m) * 6) };
}

/** Tag one entry. need null (or '') goes back to the category default. */
export function setNeed(d, id, need) {
  const e = d.ledger.find((x) => x.id === id);
  if (!e) return;
  if (NEED_KEYS.has(need)) e.need = need; else delete e.need;
}

/** Set a category's default need and monthly wants limit. need '' removes the default; limit 0 removes the limit. */
export function setCategory(d, name, { need, limit }) {
  const c = CAT.ensure(d).find((x) => lc(x.name) === lc(name));
  if (!c) return;
  if (need !== undefined) { if (NEED_KEYS.has(need)) c.needDefault = need; else delete c.needDefault; }
  if (limit !== undefined) { if (limit > 0) c.wantsLimit = Math.round(limit); else delete c.wantsLimit; }
}
