// The Income Bond bank check, shared by Home and Month in detail: bond interest due against what the bank credited, in total.
// Home counts a bond as received once its due date has come; this is the cross-check that shows when the bank has not caught up.
import { h, money, dialog, rowList, monthLabel } from '../ui.js';
import { bondBankCheck } from '../calc.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (d) => (d ? `${Number(String(d).slice(8, 10))} ${MON[Number(String(d).slice(5, 7)) - 1]}` : '');

/** The two totals, the bonds due and the bank entries behind them, for one month. */
export function bankGapDialog(g) {
  const dueRows = g.dueBonds.map((b) => ({ title: b.name, sub: `${b.holder ? b.holder + ' · ' : ''}due ${shortDate(b.due)}`, value: money(b.expected) }));
  const credRows = g.credits.map((c) => ({ title: c.desc || 'Bank credit', sub: shortDate(c.date), value: h('span', { class: 'pos' }, money(c.amount)) }));
  const lateRows = (g.lateCredits || []).map((c) => ({ title: c.desc || 'Bank credit', sub: shortDate(c.date) + ' · next month', value: h('span', { class: 'pos' }, money(c.amount)) }));
  dialog('Bond interest and the bank, ' + monthLabel(g.month, true), h('div', null,
    h('div', { class: 'trio' }, h('div', null, h('span', { class: 'mini-title' }, 'Due'), h('b', null, money(g.due))), h('div', null, h('span', { class: 'mini-title' }, 'In the bank'), h('b', null, money(g.credited + g.late))),
      h('div', null, h('span', { class: 'mini-title' }, g.gap >= 0 ? 'Not in bank' : 'Bank has more'), h('b', { class: g.short ? 'warn' : 'pos' }, money(Math.abs(g.gap))))),
    h('h4', { style: { margin: '10px 0 4px' } }, 'Due'), dueRows.length ? rowList(dueRows) : h('p', { class: 'empty' }, 'Nothing yet.'),
    h('h4', { style: { margin: '10px 0 4px' } }, 'Bank credits under Income Bond'), credRows.length ? rowList(credRows) : h('p', { class: 'empty' }, 'No Income Bond credit in the bank this month.'),
    lateRows.length ? h('div', null, h('h4', { style: { margin: '10px 0 4px' } }, 'Credited a few days late (counted here)'), rowList(lateRows)) : null,
    h('p', { class: 'note' }, 'Home and Month in detail count a bond as received once its due date has passed. This is a cross-check of the totals: what is due against everything the bank credited as Income Bond. No credit is tied to a particular bond. Money credited in the first days of the next month counts for the month before when that month was short. ' + (g.short ? 'The difference is either not credited yet, or its bank entry has not been made.' : 'The difference is under ₹300, so it is ignored.'))),
  [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}

/** The check for these months (any month up to today). Returns { checks, short } or null when nothing was due. */
export function bankChecks(data, all, months) {
  const checks = months.map((m) => bondBankCheck(data, all, m)).filter(Boolean);
  return checks.length ? { checks, short: checks.filter((c) => c.short) } : null;
}

/** A warning row for each month that is short, or one quiet line when the bank agrees. Tap a row for the working. */
export function bankCheckBlock(res) {
  if (!res) return null;
  if (res.short.length) {
    return h('div', { class: 'bank-gap' }, rowList(res.short.map((g) => ({ title: `Income Bond · ${monthLabel(g.month, true)} not in the bank`, sub: `due ${money(g.due)}, bank shows ${money(g.credited + g.late)} · tap for details`, onClick: () => bankGapDialog(g), value: h('span', { class: 'warn' }, money(g.gap)), valueSub: 'not credited' }))));
  }
  const due = res.checks.reduce((a, c) => a + c.due, 0), got = res.checks.reduce((a, c) => a + c.credited + c.late, 0);
  return h('p', { class: 'note bank-ok' }, '✓ Bank check: ', money(due), ' of bond interest due, ', money(got), ' credited. ', h('a', { href: 'javascript:void 0', onclick: (e) => { e.preventDefault(); bankGapDialog(res.checks[res.checks.length - 1]); } }, 'Details'));
}
