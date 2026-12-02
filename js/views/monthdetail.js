// Spend & plan → Month in detail: the "This month in detail" card of Home as a page, for a month or a whole year.
import { S } from '../store.js';
import * as C from '../calc.js';
import { mutate } from '../store.js';
import { chipGroup, h, money, compact, pct, monthLabel, section, stat, table, dialog, setOptions, monthGroups, rowList, canEdit } from '../ui.js';
import { hbars, barChart, donut, legend, needKey } from '../charts.js';
import { usualPace, lineTone } from '../spendpace.js';
import * as N from '../needs.js';
import { bankChecks, bankCheckBlock } from './bankcheck.js';
import { BANDS, HEAT_MAX, bandOf, monthInsight, periodMonths, monthRow, periodTotal, mixOf } from '../monthdetail.js';

let period = 'this', ledgerOpen = false, whereBy = 'cat';
const rerender = () => window.dispatchEvent(new Event('rerender'));
const PERIODS = [['this', 'This month'], ['prev', 'Previous month'], ['ty', 'This year'], ['py', 'Previous year']];
const sgn = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + money(Math.abs(n));
const tone = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const short = (m) => monthLabel(m).slice(0, 3);

/** A coloured label for a month's status. */
const pill = (st) => (st ? h('span', { class: 'lvl lvl-' + st.level.id, title: st.level.hint }, st.level.label) : h('span', { class: 'muted' }, '–'));
const usedText = (st) => (st && st.used != null ? pct(st.used, 0) + ' used' : '');

/** The colour key: six bands from green (well under the limit) through amber (at it) to deep red (far over it). */
function legendRow() {
  return h('div', { class: 'hz-legend', role: 'img', 'aria-label': 'Colour key: ' + BANDS.map((b) => `${b.label}, ${b.range} of the limit`).join('; ') },
    h('div', { class: 'hz-bar' }, BANDS.map((b) => h('i', { class: 'hz-' + b.id, title: `${b.label}: ${b.range}` }))),
    h('div', { class: 'hz-ticks' }, ['0%', '60%', '80%', '100%', '120%', '160%+'].map((t, i) => h('span', { class: 'hz-tick' + (i === 0 ? ' first' : ''), style: { left: (i * 100 / 6).toFixed(2) + '%' } }, t))),
    h('div', { class: 'hz-names' }, BANDS.map((b) => h('span', null, b.label))),
    h('p', { class: 'note heat-note' }, 'Colour shows how much of the month\u2019s limit was spent. Green is well under it, amber is close to it, and red is over it.'));
}

/** The short sentence under the map: what the month in focus looks like. Tap it to open that month. */
function insightRow(yearRows, focus, cur, single) {
  const ins = monthInsight([...yearRows.values()], focus, cur, money, short);
  if (!ins) return null;
  return h(single ? 'div' : 'button', { type: single ? null : 'button', class: 'hz-insight hz-' + ins.band, onclick: single ? null : () => { period = focus; rerender(); }, 'aria-label': ins.title + '. ' + ins.text + (single ? '' : ' Tap to open this month.') },
    h('span', { class: 'hz-dot hz-' + ins.band, 'aria-hidden': 'true' }), h('span', { class: 'hz-txt' }, h('b', null, ins.title), h('small', null, ins.text)), single ? null : h('span', { class: 'hz-go', 'aria-hidden': 'true' }, '\u203a'));
}

/** Choose which lines count as spending. The choice is saved with the data and is the same one Home uses for Spent. */
function countDialog(rows) {
  const names = mixOf(rows), ed = canEdit();
  const boxes = names.map((x) => h('input', { type: 'checkbox', checked: x.counted, disabled: !ed, 'aria-label': x.name, value: x.name.toLowerCase() }));
  const set = (f) => names.forEach((x, i) => { boxes[i].checked = f(x); });
  const body = h('div', { class: 'form' },
    h('p', { class: 'note', style: { marginTop: 0 } }, 'Tick what counts as spending against the interest income. Leave out one-time payments you do not want to judge a month by. Home uses the same choice for “Spent this month”.'),
    ed ? h('div', { class: 'chips-row' },
      h('button', { type: 'button', class: 'chip-btn', onclick: () => set((x) => !x.other && !/^rent$/i.test(x.name)) }, 'Regular only (no rent, EMI, tax, other)'),
      h('button', { type: 'button', class: 'chip-btn', onclick: () => set((x) => !x.other) }, 'Leave out EMI, tax & other'),
      h('button', { type: 'button', class: 'chip-btn', onclick: () => set(() => true) }, 'Count everything')) : h('p', { class: 'note' }, 'Only the owner can change this.'),
    h('div', { class: 'count-list' }, names.map((x, i) => h('label', { class: 'count-row' }, boxes[i], h('span', { class: 'cr-name' }, x.name, x.other ? h('small', { class: 'tag' }, 'other payment') : null), h('span', { class: 'cr-amt' }, money(x.amount))))));
  dialog('What counts as spending', body, ed ? [
    { label: 'Cancel', onclick: (c) => c() },
    { label: 'Save', class: 'primary', onclick: (c) => { c(); saveCounts(names.map((x, i) => ({ key: (x.cats && x.cats[0]) || x.name.toLowerCase(), other: !!x.other, on: boxes[i].checked }))); } },
  ] : [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}
/** Saves the shared choice: lines that are normally counted are listed when turned off, other payments when turned on. */
function saveCounts(picks) {
  mutate((d) => {
    d.settings = d.settings || {};
    const off = new Set((d.settings.homeSpendOff || []).map((x) => String(x).toLowerCase())), on = new Set((d.settings.homeSpendExtra || []).map((x) => String(x).toLowerCase()));
    for (const p of picks) { const k = String(p.key).toLowerCase(); if (p.other) { p.on ? on.add(k) : on.delete(k); } else { p.on ? off.delete(k) : off.add(k); } }
    d.settings.homeSpendOff = [...off]; d.settings.homeSpendExtra = [...on];
  });
}

/** Entries with their need chips. The owner taps Must / Choice / Avoidable (tap the lit one again to go back to the category default); family only reads. */
function needList(title, list, note) {
  const ed = canEdit(), cmap = N.categoryNeeds(S.data), shown = list.slice(0, 80);
  const items = shown.map((e) => {
    const own = N.NEED_KEYS.has(e.need) ? e.need : null, dflt = N.defaultNeed(cmap, e.category);
    const chips = chipGroup({ options: N.NEEDS.map((n) => ({ value: n.key, label: n.label, hint: n.hint })), value: own, dflt, label: 'Need', onChange: (v) => mutate((d) => N.setNeed(d, e.id, v || null)) }).el;
    return h('div', { class: 'nd-item' }, h('div', { class: 'nd-top' }, h('span', { class: 'nd-what' }, h('b', null, e.desc || e.category), h('small', null, `${e.date} · ${e.category}`)), h('b', { class: 'nd-amt' }, money(e.debit))),
      ed ? h('div', { class: 'nd-chips' }, chips) : h('small', { class: 'muted' }, N.needLabel(own || dflt)));
  });
  dialog(title, h('div', { class: 'nd-list' },
    note ? h('p', { class: 'note', style: { marginTop: 0 } }, note) : null,
    shown.length ? items : h('p', { class: 'empty' }, 'Nothing here.'),
    list.length > shown.length ? h('p', { class: 'note' }, `Showing the biggest ${shown.length} of ${list.length}. Tag these and open it again for the rest.`) : null,
    ed ? h('p', { class: 'note' }, 'A lit chip with a dotted edge comes from the category default. Tap a chip to tag just this entry.') : null), [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}

/** One default need and one monthly wants limit for each category that counts as spending. */
function needDefaults(counted, spell) {
  const cmap = N.categoryNeeds(S.data), rows = counted.map((x) => { const key = (x.cats && x.cats[0]) || x.name.toLowerCase(), cat = spell(key), cur = N.defaultNeed(cmap, cat), lim = (cmap.get(key) || {}).limit || 0;
    const sel = h('select', { 'aria-label': x.name + ' default' }, h('option', { value: '' }, 'None'), ...N.NEEDS.map((n) => h('option', { value: n.key }, n.label)));
    sel.value = cur || '';
    const inp = h('input', { type: 'number', min: '0', step: '100', inputmode: 'numeric', placeholder: 'No limit', value: lim || '', 'aria-label': x.name + ' monthly limit for Choice and Avoidable' });
    return { cat, cur, lim, sel, inp, name: x.name }; });
  dialog('Defaults and limits', h('div', { class: 'form' },
    h('p', { class: 'note', style: { marginTop: 0 } }, 'Pick what a category usually is. Entries you tag themselves keep their own tag. The limit is a monthly amount for the Choice and Avoidable part only.'),
    h('div', { class: 'nd-defs' }, h('div', { class: 'nd-defs-h' }, h('span', null, 'Category'), h('span', null, 'Usually'), h('span', null, 'Limit a month')), rows.map((r) => h('div', { class: 'nd-def' }, h('span', null, r.name), r.sel, r.inp)))),
  [{ label: 'Cancel', onclick: (c) => c() }, { label: 'Save', class: 'primary', onclick: (c) => { c(); mutate((d) => rows.forEach((r) => { const lim = Math.max(0, Number(r.inp.value) || 0), patch = {}; if ((r.sel.value || null) !== r.cur) patch.need = r.sel.value; if (lim !== r.lim) patch.limit = lim; if (Object.keys(patch).length) N.setCategory(d, r.cat, patch); })); } }]);
}

/** Needs and choices: the split, limits for the wants, what you keep buying and what cutting the avoidable would save. */
function needsSection(data, entries, months, counted, spell, label) {
  const ed = canEdit(), sp = N.needSplit(data, entries), n = months.length;
  if (!(sp.total > 0)) return null;
  const parts = [['must', 'Must'], ['choice', 'Choice'], ['avoid', 'Avoidable'], ['none', 'Not tagged']];
  const open = (k) => needList(`${parts.find((p) => p[0] === k)[1]} · ${label}`, N.entriesWith(data, entries, k === 'none' ? null : k), k === 'none' ? 'These have no tag and no category default yet. Tag them so the split is true.' : (N.NEEDS.find((x) => x.key === k) || {}).hint);
  const bar = h('div', { class: 'nd-bar', role: 'img', 'aria-label': parts.map(([k, l]) => `${l} ${money(sp[k].amount)}`).join(', ') }, parts.map(([k, l]) => (sp[k].amount > 0 ? h('i', { class: 'nd-seg nd-' + k, style: { width: (sp[k].amount / sp.total * 100).toFixed(2) + '%' }, title: `${l}: ${money(sp[k].amount)}` }) : null)));
  const legend = h('div', { class: 'nd-legend' }, parts.filter(([k]) => sp[k].count > 0).map(([k, l]) => h('button', { type: 'button', class: 'nd-key', onclick: () => open(k) }, h('i', { class: 'nd-dot nd-' + k }), h('span', null, l, h('small', null, `${sp[k].count} ${sp[k].count === 1 ? 'entry' : 'entries'} · ${pct(sp[k].amount / sp.total, 0)}`)), h('b', null, money(sp[k].amount)))));
  const w = N.wantsStatus(data, entries, n), hb = N.habits(data, entries, 5), sv = N.saving(data, entries, n), top = hb[0];
  const tools = ed ? h('div', { class: 'chips-row' }, sp.none.count ? h('button', { type: 'button', class: 'chip-btn', onclick: () => open('none') }, `Tag the untagged (${sp.none.count})`) : null, h('button', { type: 'button', class: 'chip-btn', onclick: () => needDefaults(counted, spell) }, 'Defaults and limits')) : null;
  return section(`Needs and choices · ${label}`, h('div', { class: 'nd' }, bar, legend, tools,
    h('p', { class: 'note' }, 'Tap a line to see its entries. Must is what you could not avoid, Choice is fine but skippable, Avoidable is what you would skip next time. A category default fills in the entries you did not tag.'),
    w.length ? h('div', null, h('h4', { class: 'md-sub-h' }, 'Limits for Choice and Avoidable'), w.map((r) => h('div', { class: 'nd-lim' }, h('div', { class: 'nd-lim-h' }, h('b', null, r.name), h('span', { class: r.used > 1 ? 'neg' : r.used > 0.8 ? 'warn' : 'muted' }, `${money(r.spent)} of ${money(r.limit)}`, r.left < 0 ? ` · ${money(-r.left)} over` : '')), h('div', { class: 'pbar ' + (r.used > 1 ? 'bad' : r.used > 0.8 ? 'warn' : 'good') }, h('span', { style: { width: Math.min(100, r.used * 100).toFixed(1) + '%' } }))))) : (ed ? h('p', { class: 'note' }, 'Set a monthly limit for Choice and Avoidable spending under “Defaults and limits” and it shows here.') : null),
    hb.length ? h('div', null, h('h4', { class: 'md-sub-h' }, 'What you keep buying'), rowList(hb.map((x) => ({ title: x.desc, sub: `${x.count} ${x.count === 1 ? 'time' : 'times'} · about ${money(x.avg)} each · ${x.category}`, value: money(x.amount), valueSub: x.avoid > 0 ? money(x.avoid) + ' avoidable' : '' }))),
      top && top.count > 1 ? h('p', { class: 'note' }, `You had “${top.desc}” ${top.count} times, ${money(top.amount)} in ${n === 1 ? 'the month' : n + ' months'}.`) : null) : null,
    sv.avoid > 0 ? h('p', { class: 'nd-save' }, h('b', null, money(sv.avoid)), ` was avoidable${n > 1 ? ` over ${n} months` : ''}. Cutting it in half would save about `, h('b', { class: 'pos' }, money(sv.halfPerYear)), ' a year.') : null));
}

/** One tile per month of the year, coloured by how much of its limit was used. Tap a month to open it. */
function monthMap(year, rowsByMonth, sel) {
  const cur = C.monthKey(S.all.asOf);
  return h('div', { class: 'mmap', role: 'group', 'aria-label': 'Months of ' + year }, Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`, r = rowsByMonth.get(m), st = r && r.status;
    const on = sel.includes(m), one = sel.length === 1, used = st && st.used != null ? st.used : null, band = used != null ? bandOf(used) : null;
    const title = r ? `${monthLabel(m, true)}: ${used != null ? pct(used, 0) + ' of the limit, ' + band.label.toLowerCase() : st ? st.level.label : 'nothing to judge'}${m === cur ? ' (this month, so far)' : ''}` : monthLabel(m, true) + ': no bank entries';
    return h('button', { type: 'button', class: 'mm' + (band ? ' hz hz-' + band.id : '') + (m === cur ? ' cur' : '') + (on ? (one ? ' on' : ' on-some') : ''), disabled: !r, 'aria-pressed': on ? 'true' : 'false', 'aria-current': m === cur ? 'date' : null, title, 'aria-label': title,
      onclick: () => { period = m; rerender(); } },
      h('b', null, short(m)), h('small', null, r ? (used != null ? pct(used, 0) : '\u2013') : ''),
      m === cur ? h('i', { class: 'mm-now' }, 'now') : null);
  }));
}

export function render() {
  const { data, all } = S;
  const ov = {};   // what counts is now one shared setting (see countDialog)
  const ledger = C.ledgerMonths(data), cur = C.monthKey(all.asOf);
  if (!PERIODS.some((p) => p[0] === period) && !ledger.concat(cur).includes(period)) period = 'this';
  const months = periodMonths(period, all.asOf, ledger);
  const root = h('div', { class: 'page' });

  const sel = h('select', { class: 'month-select', 'aria-label': 'Period', onchange: (e) => { period = e.target.value; rerender(); } });
  setOptions(sel, [{ group: 'Period', options: PERIODS.map(([v, l]) => ({ value: v, label: l })) }, ...monthGroups(ledger).map((g) => ({ group: g.label || 'A single month', options: g.months.map((m) => ({ value: m, label: monthLabel(m, true) })) }))], period);
  const rows = months.map((m) => monthRow(data, all, m, ov));
  const customised = ((data.settings.homeSpendOff || []).length + (data.settings.homeSpendExtra || []).length) > 0;
  root.append(h('div', { class: 'filters' }, sel, h('button', { class: 'chip-btn' + (customised ? ' primary' : ''), onclick: () => countDialog(rows) }, '⚙ What counts as spending')));

  if (!rows.length) { root.append(h('div', { class: 'card' }, h('p', { class: 'empty' }, 'No bank entries in this period yet.'))); return root; }
  const tot = periodTotal(rows), single = rows.length === 1, r0 = rows[0];
  const bank = bankChecks(data, all, rows.map((r) => r.month)), bankOf = new Map(bank ? bank.checks.map((c) => [c.month, c]) : []);   // bond interest against the bank, any month up to today
  const label = single ? monthLabel(r0.month, true) : period === 'py' ? 'Previous year' : period === 'ty' ? 'This year so far' : 'Period';

  // the year map, so any month is one tap away
  const year = (single ? r0.month : months[0]).slice(0, 4);
  const yearRows = new Map(Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter((m) => m <= cur && (ledger.includes(m) || m === cur)).map((m) => [m, rows.find((r) => r.month === m) || monthRow(data, all, m, ov)]));
  root.append(section(`${year}, month by month`, h('div', null, monthMap(year, yearRows, months), legendRow(), insightRow(yearRows, single ? r0.month : [...yearRows.keys()].pop(), cur, single), h('p', { class: 'note' }, (tot.manual ? 'Each month is judged by the spending that counts against its budget: the interest income expected, or the amount you set in Categories & budgets. Tap a month to open it.' : 'Each month is judged by the spending that counts against the interest income expected in it. Tap a month to open it.')))));

  // headline
  const worst = rows.filter((r) => r.status && ['over', 'beyond'].includes(r.status.level.id)).length;
  root.append(h('div', { class: 'stats' },
    stat('Interest income', money(tot.received), `of ${money(tot.expected)} expected${single ? '' : ' over ' + rows.length + ' months'}`),
    stat('Spending that counts', h('span', { class: tot.spent > tot.limit ? 'neg' : '' }, money(tot.spent)), usedText(tot.status) || ''),
    stat(tot.left >= 0 ? 'Left within the limit' : 'Over the limit', h('span', { class: tone(tot.left) }, sgn(tot.left)), single ? '' : `${worst} of ${rows.length} months over`),
    stat('Status', pill(tot.status), tot.status ? tot.status.level.hint : '')));

  // interest income against spending
  if (!single) {
    root.append(section(`Interest income vs spending · ${label}`, h('div', null,
      barChart({ groups: rows.map((r) => ({ label: short(r.month), title: monthLabel(r.month, true) + (r.status ? ' · ' + r.status.level.label : ''), values: [r.limit, r.spent] })), names: [tot.manual ? 'Budget' : 'Interest income expected', 'Spending that counts'], colors: [2, 1], fmt: money }),
      h('p', { class: 'note' }, 'Where the red bar is taller than the green one, that month went over its limit.'))));
  } else {
    const bar = (v, of, cls) => h('div', { class: 'pbar ' + (cls || '') }, h('span', { style: { width: (of > 0 ? Math.min(100, Math.max(0, (v / of) * 100)) : 0).toFixed(1) + '%' } }));
    root.append(section(`Interest income vs spending · ${label}`, h('div', { class: 'month' },
      h('div', null, h('p', { class: 'mini-title' }, 'Interest income'), h('p', { class: 'big-line' }, h('b', null, money(r0.received)), h('span', { class: 'muted' }, ` of ${money(r0.expected)} expected`)), bar(r0.received, r0.expected, 'good'),
        rowList(r0.mc.income.map((x) => { const bg = x.bonds && bankOf.get(r0.month); return { title: x.name, sub: 'expected ' + money(x.expected), value: money(x.received), valueSub: x.expected - x.received > 0.5 ? h('span', { class: 'warn' }, money(x.expected - x.received) + ' pending') : bg && bg.short ? h('span', { class: 'warn' }, money(bg.gap) + ' not in the bank') : '✓ received' }; })),
        bank ? bankCheckBlock(bank) : null),
      h('div', null, h('p', { class: 'mini-title' }, 'Spending that counts'), h('p', { class: 'big-line' }, h('b', { class: r0.spent > r0.limit ? 'neg' : '' }, money(r0.spent)), h('span', { class: 'muted' }, ` of ${money(r0.limit)} ${r0.source === 'manual' ? 'budget (set by you)' : 'limit'}`)), bar(r0.spent, r0.limit, r0.status && ['over', 'beyond'].includes(r0.status.level.id) ? 'bad' : r0.status && r0.status.level.id === 'marginal' ? 'warn' : '')))));
  }

  // what the spending is made of
  const mix = mixOf(rows), counted = mix.filter((x) => x.counted), left = mix.filter((x) => !x.counted);
  // for a single month: what each line usually is (by this day for the current month, over the whole month for a finished one), from the earlier months
  const dimOf = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  const ref = single ? usualPace(data, r0.mc, r0.month, r0.month === cur ? new Date(all.asOf).getUTCDate() : dimOf(r0.month)) : null, usualBy = new Map(ref ? ref.lines.map((l) => [l.name, l]) : []);
  // tapping a bar opens the entries behind it: one category, or one description across everything that counts
  const dFrom = months[0] + '-01', dTo = (() => { const m = months[months.length - 1]; return m + '-' + String(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0'); })(), range = `&from=${dFrom}&to=${dTo}`;
  const spell = (key) => { const e = data.ledger.find((x) => (x.category || '').trim().toLowerCase() === key); return e ? e.category.trim() : key; };
  const linkCat = (x) => { const l = counted.find((c) => c.name === x.label); location.hash = `#/flow/detail?cat=${encodeURIComponent(spell((l && l.cats && l.cats[0]) || x.label.toLowerCase()))}&dir=debit${range}`; };
  const monthSet = new Set(months), keySet = new Set(counted.flatMap((x) => x.cats || [x.name.toLowerCase()]));
  const entries = data.ledger.filter((e) => e.debit > 0 && monthSet.has((e.date || '').slice(0, 7)) && keySet.has((e.category || '').trim().toLowerCase()));
  const descs = C.byDescription(entries, 'debit');
  const descTop = descs.slice(0, 15), descRest = descs.slice(15).reduce((a, r) => a + r.amount, 0);
  const linkDesc = (d) => { location.hash = `#/flow/detail?cat=*&dir=debit&view=all&desc=${encodeURIComponent(d)}&cats=${encodeURIComponent([...keySet].join('|'))}&label=${encodeURIComponent('Spending that counts')}${range}`; };
  const toggle = h('nav', { class: 'seg', 'aria-label': 'View' }, [['cat', 'By category'], ['desc', 'By description']].map(([k, l]) => h('button', { type: 'button', role: 'tab', class: whereBy === k ? 'on' : '', 'aria-selected': whereBy === k ? 'true' : 'false', onclick: () => { whereBy = k; rerender(); } }, l)));
  const byDesc = whereBy === 'desc';
  root.append(toggle, h('div', { class: 'grid2' },
    section(byDesc ? 'Where it went, by description' : 'Where it went', counted.length ? h('div', null, byDesc
      ? [hbars(descTop.map((r) => ({ label: r.desc, value: r.amount, segs: N.descParts(data, entries, r.desc), note: `${r.desc}: ${money(r.amount)} in ${r.count} ${r.count === 1 ? 'entry' : 'entries'}` })), { fmt: money, colorIndex: 1, onClick: (x) => linkDesc(x.label) }), descs.length > 15 ? h('p', { class: 'note' }, `Top 15 of ${descs.length} descriptions${descRest ? ', ' + money(descRest) + ' in the rest' : ''}.`) : null, needKey(), h('p', { class: 'note' }, 'Tap a description to see its entries.')]
      : [hbars(counted.map((x) => { const u = usualBy.get(x.name), tone = u ? lineTone(x.amount, u.usualNow, u.kind) : null; return { label: x.name, value: x.amount, segs: N.rowParts(data, entries, x.cats || [x.name.toLowerCase()]), mark: u && u.usualNow > 0 ? u.usualNow : 0, tone, note: u ? (u.usualNow > 0 ? `${x.name}: ${money(x.amount)} against a usual ${money(u.usualNow)}` : `${x.name}: ${money(x.amount)}, not usual in most months`) : null }; }), { fmt: money, colorIndex: 1, onClick: (x) => linkCat(x) }),
        needKey(usualBy.size ? (cur === r0.month ? 'usual by now' : 'usual') : null), h('p', { class: 'note' }, 'Bar colour is the need tag. The sign beside the amount compares it with the usual. Tap a bar to see its entries.'),
        left.length ? h('p', { class: 'note' }, `Left out: ${left.map((x) => `${x.name} ${money(x.amount)}`).join(', ')}. Change this under “What counts as spending”.`) : null]) : h('p', { class: 'empty' }, 'Nothing counted as spending.')),
    section(byDesc ? 'Share by description' : 'Share of spending', counted.length ? (() => { const items = byDesc ? descTop.slice(0, 8).map((r) => ({ label: r.desc, value: r.amount })).concat(descs.length > 8 ? [{ label: 'Everything else', value: descs.slice(8).reduce((a, r) => a + r.amount, 0) }] : []) : counted.map((x) => ({ label: x.name, value: x.amount })); return h('div', null, donut(items, { fmt: money, center: compact(tot.spent), sub: 'spent', size: 190 }), legend(items, { fmt: money })); })() : h('p', { class: 'empty' }, 'Nothing to show.'))));

  if (!single && bank) root.append(section(`Bond interest and the bank · ${label}`, h('div', null, bankCheckBlock(bank), h('p', { class: 'note' }, 'A bond counts as received once its due date has passed. This checks each month in total against the Income Bond credits in your bank entries.'))));
  root.append(needsSection(data, entries, months, counted, spell, single ? monthLabel(r0.month, true) : label) || '');

  // month table
  if (!single) {
    root.append(section('Month by month', h('div', null, table([
      { label: 'Month', host: true, render: (r) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); period = r.month; rerender(); } }, monthLabel(r.month, true)) },
      { label: 'Interest income', cls: 'r', get: (r) => money(r.expected) },
      ...(tot.manual ? [{ label: 'Budget', cls: 'r', render: (r) => h('span', null, money(r.limit), r.source === 'manual' ? h('small', { class: 'muted' }, ' (set)') : null) }] : []),
      { label: 'Spending', cls: 'r', get: (r) => money(r.spent) },
      { label: 'Left', cls: 'r', render: (r) => h('span', { class: tone(r.left) }, sgn(r.left)) },
      { label: 'Used', cls: 'r', get: (r) => (r.status && r.status.used != null ? pct(r.status.used, 0) : '–') },
      { label: 'Status', render: (r) => pill(r.status) },
    ], rows.slice().reverse(), { m: { key: 'monthdetail', head: 'Month', sub: ['Status'], views: tot.manual ? [['Spending', 'Used'], ['Budget', 'Left'], ['Interest income']] : [['Spending', 'Used'], ['Interest income', 'Left']] } }),
      h('p', { class: 'note' }, (tot.manual ? 'Interest income is what the month was expected to bring (bonds and lending). Budget is that amount, or the one you set in Categories & budgets. Spending is what counts under your choice above.' : 'Interest income is what the month was expected to bring (bonds and lending); spending is what counts under your choice above.')))));
  }
  return root;
}
