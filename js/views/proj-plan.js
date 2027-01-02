// Wealth outlook → Planner: the one place where a year's plan is set up.
// A plan is a draft until it is made live. Live, it is locked, and This year, Years ahead and Market outlook all work from it.
// "Revise plan" opens it for changes; "Commit changes" makes the revised plan live again and writes what changed into the revision history.
import { S, mutate } from '../store.js';
import * as C from '../calc.js';
import * as P from '../projector.js';
import * as AL from '../allocation.js';
import * as PL from '../planner.js';
import { monthActual as monthActualOf } from '../yearplan.js';
import { h, money, pct, monthLabel, dateStr, section, stat, table, btn, formDialog, dialog, confirmDialog, canEdit, toast } from '../ui.js';
import { rerender, outlooks, ensure, pc, tone, outlookToggle, outlookSelects, currentPlan, planPicker, planSettingsCard, fmtValue, when, monthRange } from './proj-shared.js';

const revising = new Set();   // years being revised on this device (a plan with changes not yet live counts as revising too)
const frac = (x) => (x == null || x === '' ? 0 : Number(x) / 100);
const pctIn = (x) => (x == null || x === '' ? '' : Math.round(x * 10000) / 100);
const MON = PL.MONTH_NAMES;
const upd = (st, fn) => mutate((d) => fn(ensure(d).years[st.id], d));
/** Open for editing: the owner, and the plan is a draft, being revised, or has changes that are not live yet. */
const editable = (st) => canEdit() && (!st.live || revising.has(st.year) || PL.isDirty(st));
const startMonthOf = (st) => (st.initial && st.initial.asOfMonth) || `${st.year - 1}-12`;
const nextMonth = (m) => C.addMonths(m + '-01', 1).slice(0, 7);
const snapOf = (m) => P.cfg(S.data).snapshots.find((x) => x.month === m);
const homeInterest = () => { try { return Math.round(C.monthCashflow(S.data, S.all, C.monthKey(S.all.asOf)).totalExpected); } catch (e) { return 0; } };

/** A card that shows one setting and opens its bottom sheet on a tap. */
function tile(label, value, sub, onTap, ed) {
  return h('button', { type: 'button', class: 'stat tap' + (ed ? ' editable' : '') + (onTap && !ed ? ' hastap' : ''), onclick: onTap || null, 'aria-label': `${label}. ${ed ? 'Tap to change.' : ''}` },
    h('span', { class: 'stat-label' }, label), h('strong', { class: 'stat-value' }, value), sub ? h('span', { class: 'stat-sub' }, sub) : null, ed ? h('span', { class: 'tap-edit', 'aria-hidden': 'true' }, '✎') : null);
}
const subHead = (t) => h('h4', { class: 'plan-sub' }, t);
const locked = () => toast('The plan is live and locked. Press “Revise plan” to change it.');

// ---------- bottom sheets ----------
function salarySheet(st, focus) {
  const a = st.a, g = a.growth || {};
  const from = `${st.year - 1}-09`, months = monthRange(from, `${st.year}-12`);
  if (a.salaryMonth && !months.includes(a.salaryMonth)) months.unshift(a.salaryMonth);
  formDialog({
    title: 'Salary and EPF', focus, saveLabel: 'Save',
    value: { salary: a.salary, pfAdd: a.pfAdd, hike: pctIn(g.salary), hikeMonth: String(a.hikeMonth || 4), salaryMonth: a.salaryMonth || months[0] },
    fields: [
      { key: 'salary', label: 'Expected salary each month, take-home (₹)', type: 'number', required: true, hint: 'Starts as the last full month’s salary in your bank.' },
      { key: 'pfAdd', label: 'Expected EPF each month (₹)', type: 'number', hint: 'Your share and the employer’s. It goes in before the salary reaches the bank.' },
      { key: 'hike', label: 'Salary and EPF hike each year (%)', type: 'number', half: true },
      { key: 'hikeMonth', label: 'Hike month', type: 'select', half: true, options: MON.map((m, i) => ({ value: String(i + 1), label: m })) },
      { key: 'salaryMonth', label: 'These salary and EPF amounts are for', type: 'select', options: months.map((m) => ({ value: m, label: monthLabel(m, true) })), hint: 'So a hike that has already happened is not added again. Months after the hike month use the raised figure.' },
    ],
    onSave: (v) => upd(st, (p) => { p.a.salary = v.salary || 0; p.a.pfAdd = v.pfAdd || 0; p.a.growth = { ...(p.a.growth || {}), salary: frac(v.hike) }; p.a.hikeMonth = Number(v.hikeMonth) || 4; p.a.salaryMonth = v.salaryMonth; }),
  });
}
function otherIncomeSheet(st, focus) {
  const a = st.a, now = homeInterest(), fromHoldings = a.interestMonthly == null || a.interestMonthly === '';
  formDialog({
    title: 'Other income (monthly)', focus, saveLabel: 'Save',
    value: { interest: fromHoldings ? '' : a.interestMonthly, other: a.otherIncome || 0 },
    fields: [
      { key: 'interest', label: 'Expected interest income each month (₹)', type: 'number', hint: `This month’s card on Home expects ${money(now)}. The plan starts from this figure and adds the interest on new money put into bonds and lending. Leave it empty to work it out from your bonds and lending alone (their amounts × rates, less TDS).` },
      { key: 'other', label: 'Any other income each month (₹)', type: 'number', hint: 'Rent, dividends and so on. It rises with the salary hike.' },
    ],
    onSave: (v) => upd(st, (p) => { p.a.interestMonthly = v.interest == null ? null : v.interest; p.a.otherIncome = v.other || 0; }),
    extraActions: [{ label: 'Use this month’s Home figure', onclick: () => { upd(st, (p) => { p.a.interestMonthly = homeInterest(); }); toast('Interest income set from Home'); } },
      { label: 'Work it out from my bonds and lending', onclick: () => { upd(st, (p) => { p.a.interestMonthly = null; }); toast('Interest income will be worked out from your bonds and lending'); } }],
  });
}
/** Where the plan starts: the net worth at the end of a month. The plan runs from the month after it to December. */
function initialSheet(st) {
  const b = P.baseline(S.data, S.all), cur = startMonthOf(st), opts = PL.anchorOptions(S.all, st.year), months = opts.includes(cur) ? opts : [cur, ...opts].sort();
  const sn = snapOf(cur);
  formDialog({
    title: 'Where the plan starts', saveLabel: 'Save', value: { month: cur, net: st.initial.net },
    fields: [
      { key: 'month', label: 'The plan starts from the end of', type: 'select', required: true, options: months.map((m) => ({ value: m, label: monthLabel(m, true) + (snapOf(m) ? ' · snapshot saved' : '') })), hint: 'Pick the last month end you know the net worth for. The plan is worked out for every month after it, up to December, and nothing before it is used.' },
      { key: 'net', label: 'Net worth at the end of that month (₹)', type: 'number', required: true,
        hint: `Total assets minus loans at that month end.${sn ? ` Your saved snapshot for ${monthLabel(cur, true)} says ${money(sn.net)}.` : ''} Today it is ${money(b.net)}, which is only a rough guide for an earlier month.` },
    ],
    onSave: (v) => { if (v.month === cur && Math.round(v.net) === st.initial.net) return; upd(st, (p, d) => { const s1 = snapOf(v.month); p.initial = PL.startAt(d, S.all, v.month, v.net, s1 && Math.round(s1.net) === Math.round(v.net) ? s1 : null); }); },
    extraActions: [...(sn ? [{ label: `Use the ${monthLabel(cur, true)} snapshot`, onclick: () => { upd(st, (p, d) => { p.initial = PL.startAt(d, S.all, cur, sn.net, sn); }); toast('Starting net worth set from the snapshot'); } }] : []),
      { label: 'Use today’s net worth (rough)', onclick: () => { upd(st, (p, d) => { p.initial = PL.startAt(d, S.all, cur, null, null); }); toast('Starting net worth set to today’s figure'); } }],
  });
}
function expensesSheet(st, focus) {
  const a = st.a, g = a.growth || {};
  formDialog({
    title: 'Monthly expenses', focus, saveLabel: 'Save', value: { expenses: a.expenses, rise: pctIn(g.expenses), emi: a.emi },
    fields: [
      { key: 'expenses', label: 'Expected expenses each month (₹)', type: 'number', required: true, hint: 'Starts as your average this year so far, without EMI, tax and one-time bills.' },
      { key: 'rise', label: 'Expenses rise each year (%)', type: 'number', half: true, hint: 'From January of the next year.' },
      { key: 'emi', label: 'Loan EMI each month (₹)', type: 'number', half: true, hint: 'Fixed by the loan: it does not rise.' },
    ],
    onSave: (v) => upd(st, (p) => { p.a.expenses = v.expenses || 0; p.a.emi = v.emi || 0; p.a.growth = { ...(p.a.growth || {}), expenses: frac(v.rise) }; }),
  });
}
/** A one-time income or expense: tax, school fees, a trip, a bonus. */
function oneOffForm(st, o) {
  const isNew = !o, months = monthRange(`${st.year}-01`, `${st.year}-12`), g = st.a.growth || {};
  const mm = (x) => (x && x.length === 2 ? x : x ? x.slice(5) : '');
  formDialog({
    title: isNew ? 'Add a one-time item' : 'Edit ' + o.name, saveLabel: isNew ? 'Add' : 'Save', deleteMessage: 'Remove this item from the plan?',
    value: o ? { name: o.name, kind: o.kind, month: o.month.length === 2 ? st.year + '-' + o.month : o.month, amount: o.amount, repeat: o.month.length === 2, rise: o.rise == null ? '' : pctIn(o.rise) } : { kind: 'expense', month: months[3], repeat: false, rise: '' },
    fields: [
      { key: 'name', label: 'What', required: true, hint: 'For example Tax, School fees, Vacation, Insurance, Bonus.' },
      { key: 'kind', label: 'Type', type: 'select', options: [{ value: 'expense', label: 'Money going out' }, { value: 'income', label: 'Money coming in' }] },
      { key: 'month', label: 'Month', type: 'select', options: months.map((m) => ({ value: m, label: monthLabel(m, true) })) },
      { key: 'amount', label: 'Amount in this plan year (₹)', type: 'number', required: true },
      { key: 'repeat', label: 'It happens in this month every year', type: 'checkbox', hint: 'Tick this for yearly bills like tax and school fees. Years after this one use it too.' },
      { key: 'rise', label: 'Rises each year by (%)', type: 'number', showIf: (v) => v.repeat, hint: `Empty uses the yearly expense rise (${pc(g.expenses || 0, 1)}). Used for the years after ${st.year}.` },
    ],
    onSave: (v) => upd(st, (p) => {
      p.a.oneOffs = p.a.oneOffs || [];
      const rec = { name: v.name, kind: v.kind, amount: v.amount, month: v.repeat ? mm(v.month) : v.month };
      if (v.repeat && v.rise != null) rec.rise = frac(v.rise);
      if (isNew) p.a.oneOffs.push({ id: PL.nextId(p.a.oneOffs, 'o'), ...rec });
      else { const t = p.a.oneOffs.find((x) => x.id === o.id); delete t.rise; Object.assign(t, rec); }
    }),
    onDelete: isNew ? null : () => upd(st, (p) => { p.a.oneOffs = p.a.oneOffs.filter((x) => x.id !== o.id); }),
  });
}
/** Offer the one-time bills found in the last year of bank entries. */
function suggestDialog(st) {
  const found = P.suggestOneOffs(S.data, S.all);
  if (!found.length) return toast('No one-time bills found in the last 12 months of bank entries.');
  const rows = found.map((f) => ({ f, el: h('input', { type: 'checkbox', checked: true }) }));
  dialog('One-time bills from the last 12 months', h('div', null, h('p', { class: 'note' }, 'These were paid from your bank in the last year, in categories marked one-time (and tax). Tick the ones that come round every year. Each is added as a yearly item at what you paid.'),
    h('div', null, rows.map((x) => h('label', { class: 'check-inline', style: { display: 'block', padding: '3px 0' } }, x.el, ` ${x.f.name}, ${MON[Number(x.f.month) - 1]} · ${money(x.f.amount)}`)))),
    [{ label: 'Cancel', onclick: (c) => c() }, { label: 'Add the ticked ones', class: 'primary', onclick: (c) => { upd(st, (p) => { p.a.oneOffs = p.a.oneOffs || []; for (const x of rows) if (x.el.checked) p.a.oneOffs.push({ id: PL.nextId(p.a.oneOffs, 'o'), name: x.f.name, kind: 'expense', month: x.f.month, amount: x.f.amount }); }); c(); } }]);
}
/** New money going into an asset class every month. Market-linked lines can have their own outlook. */
function investForm(st, l) {
  const isNew = !l, months = monthRange(`${st.year}-01`, `${st.year}-12`), classes = P.CLASSES.filter((c) => c.key !== 'cash');
  formDialog({
    title: isNew ? 'Add a monthly investment' : 'Edit ' + l.name, saveLabel: isNew ? 'Add' : 'Save', deleteMessage: 'Remove this investment from the plan?',
    value: l ? { name: l.name, cls: l.cls, monthly: l.monthly, mode: l.mode === 'amt' ? 'amt' : 'pct', priority: l.priority || '', from: l.from || '', to: l.to || '', outlook: l.outlook || '', rate: l.rate == null ? '' : pctIn(l.rate) } : { cls: 'bonds', mode: 'pct', priority: '', from: '', to: '', outlook: '', rate: '' },
    fields: [
      { key: 'name', label: 'Name', required: true, half: true, hint: 'For example Navi bond, Gold coins.' },
      { key: 'cls', label: 'Goes into', type: 'select', half: true, options: classes.map((c) => ({ value: c.key, label: c.label + (c.kind === 'market' ? ' (market-linked)' : '') })) },
      { key: 'mode', label: 'How much goes in', type: 'select', half: true, options: [{ value: 'pct', label: 'Share of the month (default)' }, { value: 'amt', label: 'Fixed amount' }], hint: 'Share: its percentage of the month’s money. Fixed: the amount, or what is left.' },
      { key: 'monthly', label: 'Amount each month (₹)', type: 'number', required: true, half: true, hint: 'Share lines: only the proportion matters.' },
      { key: 'priority', label: 'Priority (1 = first)', type: 'number', half: true, hint: 'Empty = after numbered lines. Or reorder in the table.' },
      { key: 'outlook', label: 'Outlook for this money', type: 'select', half: true, showIf: (v) => P.isMarket(v.cls), options: [{ value: '', label: 'Same as the class outlook' }, ...outlooks().map((o) => ({ value: o.id, label: `${o.name} (${pc(o.rate, 0)} a year)` }))] },
      { key: 'rate', label: 'Yearly return (%), if different', type: 'number', half: true, showIf: (v) => !P.isMarket(v.cls), hint: 'Empty = class rate. For a bond, its rate.' },
      { key: 'from', label: 'Starting month', type: 'select', options: [{ value: '', label: 'Whole year' }, ...months.map((m) => ({ value: m, label: monthLabel(m) }))], half: true },
      { key: 'to', label: 'Last month', type: 'select', options: [{ value: '', label: 'Until December' }, ...months.map((m) => ({ value: m, label: monthLabel(m) }))], half: true },
    ],
    onSave: (v) => upd(st, (p) => {
      p.a.invest = p.a.invest || [];
      const rec = { name: v.name, cls: v.cls, monthly: v.monthly, mode: v.mode === 'amt' ? 'amt' : 'pct', priority: Number(v.priority) >= 1 ? Math.round(Number(v.priority)) : null, from: v.from || '', to: v.to || '' };
      if (P.isMarket(v.cls)) { rec.outlook = v.outlook || ''; rec.rate = null; } else { rec.outlook = ''; rec.rate = v.rate === '' || v.rate == null ? null : frac(v.rate); }
      if (isNew) p.a.invest.push({ id: PL.nextId(p.a.invest, 'i'), ...rec }); else Object.assign(p.a.invest.find((x) => x.id === l.id), rec);
    }),
    onDelete: isNew ? null : () => upd(st, (p) => { p.a.invest = p.a.invest.filter((x) => x.id !== l.id); }),
  });
}
const RATE_KEYS = [['bonds', 'Bonds'], ['lending', 'Private lending'], ['fds', 'FDs'], ['pf', 'EPF and PPF'], ['chits', 'Chits'], ['lic', 'Insurance and recurring deposits'], ['cash', 'Cash in banks'], ['other', 'Others']];
function ratesSheet(st) {
  const r = st.a.rates || {};
  formDialog({
    title: 'Yearly interest rates', saveLabel: 'Save', value: Object.fromEntries(RATE_KEYS.map(([k]) => [k, pctIn(r[k])])),
    fields: RATE_KEYS.map(([k, l]) => ({ key: k, label: `${l} (%)`, type: 'number', half: true })),
    onSave: (v) => upd(st, (p) => { p.a.rates = { ...(p.a.rates || {}), ...Object.fromEntries(RATE_KEYS.map(([k]) => [k, frac(v[k])])) }; }),
  });
}

// ---------- committing, revising, discarding ----------
export function changeList(changes) {
  if (!changes || !changes.length) return h('p', { class: 'note' }, 'Nothing changed.');
  return h('ul', { class: 'chg' }, changes.map((c) => h('li', null, h('span', { class: 'chg-g' }, c.g), ' ', h('b', null, c.l),
    c.f === 'note' ? null : c.from == null && c.to != null ? h('span', null, ': ', fmtValue(c.to, c.f)) : c.to == null && c.from != null ? h('span', { class: 'muted' }, ` (was ${fmtValue(c.from, c.f)})`) : h('span', null, ': ', h('span', { class: 'muted' }, fmtValue(c.from, c.f)), ' → ', h('b', null, fmtValue(c.to, c.f))))));
}
function commitDialog(st) {
  const oc = outlooks(), first = !st.live;
  const changes = first ? PL.startingValues({ a: st.a, initial: st.initial }, oc) : PL.diffPlans(st.live, { a: st.a, initial: st.initial }, oc);
  if (!first && !PL.isDirty(st)) { revising.delete(st.year); toast('Nothing has changed since the plan went live.'); return rerender(); }
  const note = h('textarea', { rows: 3, placeholder: first ? 'Anything to remember about this plan (optional)' : 'Why did it change? For example: hike came in higher (optional)', 'aria-label': 'Note for the revision history', style: { width: '100%' } });
  dialog(first ? `Make plan ${st.year} live` : `Commit revision ${st.live.rev + 1}`, h('div', null,
    h('p', null, first ? `Once it is live the plan is locked. This year, Years ahead and Market outlook then use it. You can change it later with “Revise plan”, and every change is kept in the revision history.` : `This replaces revision ${st.live.rev} on This year, Years ahead and Market outlook. The change is added to the revision history.`),
    h('h4', { style: { margin: '10px 0 4px' } }, first ? 'The plan starts with' : 'What changed'), changeList(changes), note),
    [{ label: 'Cancel', onclick: (c) => c() }, { label: first ? 'Make it live' : 'Commit changes', class: 'primary', onclick: (c) => {
      mutate((d) => { PL.commit(ensure(d).years[st.id], note.value.trim(), oc); });
      revising.delete(st.year); c(); toast(first ? `Plan ${st.year} is live` : 'Revision committed');
    } }]);
}
async function discard(st) {
  if (!(await confirmDialog(`Throw away the changes made since revision ${st.live.rev}? The plan goes back to what is live.`, 'Discard changes'))) return;
  mutate((d) => PL.discardChanges(ensure(d).years[st.id]));
  revising.delete(st.year); toast('Changes discarded');
}


/** The working behind "Saved each month" and "Invested each month": twelve months added up, then divided by twelve. */
function stepsSheet(st, path, which) {
  const n = path.length || 1, S1 = (f) => path.reduce((t, r) => t + (f(r) || 0), 0), avg = (f) => S1(f) / n;
  const sal = avg((r) => r.salary), epf = avg((r) => r.pfAdd), intr = avg((r) => r.interest), oth = avg((r) => r.other + r.oneIn), emi = avg((r) => r.emi), exp = avg((r) => r.expenses), one = avg((r) => r.oneOut);
  const saved = sal + epf + intr + oth - emi - exp - one, inv = avg((r) => r.invested), kept = avg((r) => r.surplus), refill = avg((r) => r.refill);
  const row = (l, v, note, b) => ({ l, v, note, b });
  const lines = which === 'saved' ? [
    row('Salary reaching the bank', money(sal), 'Expected salary, raised in the hike month'), row('EPF', money(epf), 'Goes in before the salary reaches the bank, so it is saved too'),
    row('Interest income', money(intr), 'Your expected figure, growing as new money goes into bonds and lending'), row('Other income', money(oth), 'Any other income and one-time income'),
    row('Loan EMI', '−' + money(emi)), row('Everyday expenses', '−' + money(exp), 'Rising each year from January'), row('One-time items', '−' + money(one), 'Tax, fees and so on, added up over the year and divided by 12'),
    row('Saved each month', money(saved), 'Salary + EPF + interest + other − EMI − expenses − one-time', true),
  ] : [
    row('Saved each month', money(saved), 'From the steps of “Saved each month”', true), row('Less EPF', '−' + money(epf), 'EPF is already in EPF/PPF; it is not new money'),
    row('Money left in the bank after spending', money(saved - epf), 'What can be invested'), row('Kept back to rebuild cash', '−' + money(refill), 'After a short month (tax, fees) cash is topped up before investing'),
    row('Invested each month', money(inv), 'Split by the shares in New money going in', true), row('Left in cash', money(kept), 'Anything not invested stays in the bank'),
  ];
  dialog(which === 'saved' ? 'Saved each month: the steps' : 'Invested each month: the steps', h('div', null,
    h('p', { class: 'note' }, `Averages of the ${n} month${n === 1 ? '' : 's'} the plan covers. Each month is worked out on its own, so a month with tax saves less.`),
    table([{ label: 'Step', host: true, render: (x) => h('span', null, x.b ? h('b', null, x.l) : x.l, x.note ? h('small', { class: 'muted', style: { display: 'block', whiteSpace: 'normal' } }, x.note) : null) }, { label: 'Each month', cls: 'r', render: (x) => (x.b ? h('b', null, x.v) : x.v) }], lines, {}),
    h('details', { class: 'more' }, h('summary', null, 'Month by month'),
      table([{ label: 'Month', host: true, get: (r) => monthLabel(r.month, true) }, { label: 'Saved', cls: 'r', get: (r) => money(r.left + (r.pfAdd || 0)) }, { label: 'Invested', cls: 'r', get: (r) => money(r.invested) }, { label: 'Net worth', cls: 'r', get: (r) => money(r.nw) }], path, { m: { key: 'plan-steps-months', head: 'Month', views: [['Saved', 'Invested'], ['Net worth']] } }))),
    [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}

async function deletePlan(st) {
  if (!(await confirmDialog(h('div', null, h('p', null, `Delete the whole plan for ${st.year}, with its ${(st.revisions || []).length} revision${(st.revisions || []).length === 1 ? '' : 's'}?`), h('p', { class: 'note' }, `You can delete it because no month-end snapshot has been saved for ${st.year} yet. Snapshots of other years are not touched. A restore point is saved every day, so a mistake can be undone from Settings.`)), 'Delete plan'))) return;
  mutate((d) => { delete ensure(d).years[st.id]; revising.delete(st.year); }); toast(`Plan ${st.year} deleted`);
}
async function deleteRevision(st) {
  const revs = st.revisions || [], last = revs[revs.length - 1], prev = revs[revs.length - 2];
  const msg = prev ? `Delete revision ${last.rev}? The plan goes back to revision ${prev.rev}, and its settings become live again.${PL.isDirty(st) ? ' Changes you made since are discarded.' : ''}`
    : `Delete revision ${last.rev}, the first version? The plan goes back to a draft (not live) and keeps the settings it has now, so you can change it and make it live again.`;
  if (!(await confirmDialog(msg, 'Delete revision'))) return;
  let res = null;
  mutate((d) => { res = PL.deleteLatestRevision(ensure(d).years[st.id]); revising.delete(st.year); });
  toast(res ? (res.back ? `Back to revision ${res.back}` : 'Plan is a draft again') : 'Nothing to delete');
}

// ---------- cards ----------
function statusBar(st, path) {
  const dirty = PL.isDirty(st), live = !!st.live, rev = revising.has(st.year) || dirty;
  const badge = !live ? h('span', { class: 'plan-badge warn' }, 'Draft · not live') : rev ? h('span', { class: 'plan-badge warn' }, `Revising · revision ${st.live.rev} is live`) : h('span', { class: 'plan-badge pos' }, `Live · revision ${st.live.rev}`);
  const text = !live ? 'Everything is open for editing. Set it up the way you want; when it is ready, make it live. The other tabs start using it only then, and the plan is locked.'
    : rev ? `You are revising. The other tabs keep using revision ${st.live.rev} until you commit these changes${dirty ? '' : ' (nothing has changed yet)'}.`
      : `Live since ${when(st.live.at)}. It is locked, and This year, Years ahead and Market outlook use it. Press “Revise plan” to change it.`;
  const actions = !canEdit() ? null : !live ? [btn('Make this plan live', () => commitDialog(st), 'primary', { keep: true })]
    : rev ? [btn('Commit changes', () => commitDialog(st), 'primary', { keep: true }), btn(dirty ? 'Discard changes' : 'Cancel', () => (dirty ? discard(st) : (revising.delete(st.year), rerender())), '', { keep: true })]
      : [btn('Revise plan', () => { revising.add(st.year); rerender(); }, 'primary', { keep: true })];
  if (actions && PL.canDeletePlan(S.data, st.year)) actions.push(btn('Delete plan', () => deletePlan(st), 'danger', { keep: true }));
  const end = path.length ? path[path.length - 1].nw : st.initial.net;
  const saved = path.length ? path.reduce((s, r) => s + r.left + (r.pfAdd || 0), 0) / path.length : 0, inv = path.length ? path.reduce((s, r) => s + r.invested, 0) / path.length : 0;
  return section(`Plan ${st.year}`, h('div', null, h('div', { class: 'plan-state' }, badge, h('p', { class: 'note', style: { margin: 0 } }, text)),
    h('div', { class: 'stats' }, stat(`Net worth, December ${st.year}`, money(end), `as this plan projects it, from ${money(st.initial.net)} at the end of ${monthLabel(startMonthOf(st), true)}`),
      tile('Saved each month', h('span', { class: tone(saved) }, money(saved)), 'on average, with EPF · tap for the steps', () => stepsSheet(st, path, 'saved'), false),
      tile('Invested each month', money(inv), 'on average, new money · tap for the steps', () => stepsSheet(st, path, 'invested'), false)),
    actions ? h('div', { class: 'row-actions' }, ...actions) : null));
}

function incomeCard(st, ed) {
  const a = st.a, g = a.growth || {}, tap = (fn, focus) => (ed ? () => fn(st, focus) : canEdit() ? locked : null);
  const now = homeInterest();
  return section('Income', h('div', null,
    subHead('Salary'),
    h('div', { class: 'stats' },
      tile('Expected salary', money(a.salary || 0), 'a month, take-home', tap(salarySheet, 'salary'), ed),
      tile('Expected EPF', money(a.pfAdd || 0), 'a month, yours and the employer’s', tap(salarySheet, 'pfAdd'), ed),
      tile('Salary and EPF hike', pc(g.salary || 0, 1), 'each year', tap(salarySheet, 'hike'), ed),
      tile('Hike month', MON[(Number(a.hikeMonth) || 4) - 1], a.salaryMonth ? `figures above are for ${monthLabel(a.salaryMonth, true)}` : 'when the raise lands', tap(salarySheet, 'hikeMonth'), ed)),
    subHead('Other income (monthly)'),
    h('div', { class: 'stats' },
      tile('Expected interest income', a.interestMonthly == null || a.interestMonthly === '' ? 'From holdings' : money(a.interestMonthly), a.interestMonthly == null || a.interestMonthly === '' ? `bonds and lending, less TDS · Home expects ${money(now)} this month` : `a month · Home expects ${money(now)} this month`, tap(otherIncomeSheet, 'interest'), ed),
      tile('Any other income', money(a.otherIncome || 0), 'a month', tap(otherIncomeSheet, 'other'), ed)),
    subHead('Starting point'),
    h('div', { class: 'stats' }, tile(`Net worth at the end of ${monthLabel(startMonthOf(st), true)}`, money(st.initial.net), `the plan starts here and runs ${monthLabel(nextMonth(startMonthOf(st)), true)} to December`, ed ? () => initialSheet(st) : canEdit() ? locked : null, ed)),
    ed ? h('p', { class: 'note' }, 'Tap any card to change it.') : null));
}

function expensesCard(st, ed) {
  const a = st.a, g = a.growth || {}, tap = (fn, focus) => (ed ? () => fn(st, focus) : canEdit() ? locked : null);
  const ones = (a.oneOffs || []).slice().sort((x, y) => (x.month < y.month ? -1 : 1));
  const when1 = (o) => (o.month.length === 2 ? `every ${MON[Number(o.month) - 1]}` : monthLabel(o.month));
  const riseOf = (o) => (o.month.length !== 2 ? '–' : o.rise != null && o.rise !== '' ? pc(o.rise, 1) : `${pc(g.oneTime ?? g.expenses ?? 0, 1)} (as expenses)`);
  return section('Expenses', h('div', null,
    subHead('Monthly expenses'),
    h('div', { class: 'stats' },
      tile('Expected expenses', money(a.expenses || 0), 'a month, without EMI and one-time bills', tap(expensesSheet, 'expenses'), ed),
      tile('Expenses rise each year', pc(g.expenses || 0, 1), `from January ${st.year + 1}`, tap(expensesSheet, 'rise'), ed),
      tile('Loan EMI', money(a.emi || 0), 'a month, fixed: it does not rise', tap(expensesSheet, 'emi'), ed)),
    subHead('One-time expenses'),
    table([
      { label: 'What', host: true, get: (o) => o.name }, { label: 'When', mob: 'under', get: when1 },
      { label: 'Amount', cls: 'r', render: (o) => h('span', { class: o.kind === 'income' ? 'pos' : 'neg' }, (o.kind === 'income' ? '+' : '−') + money(o.amount)) },
      { label: 'Rises each year', mob: 'under', mlabel: 'rises ', cls: 'r', get: riseOf },
    ], ones, { m: { key: 'plan-oneoff', head: 'What', sub: ['When'], views: [['Amount', 'Rises each year']] }, onRow: ed ? (o) => oneOffForm(st, a.oneOffs.find((x) => x.id === o.id)) : null, empty: 'Nothing added. Add tax, school fees, insurance, a trip or a bonus so the plan sees them coming.' }),
    ed ? h('div', { class: 'row-actions' }, btn('Add item', () => oneOffForm(st), '', { keep: true }), btn('Find them in my bank entries', () => suggestDialog(st), '', { keep: true })) : null));
}

function marketCard(st, ed) {
  const a = st.a, set = (fn) => (ed ? fn() : canEdit() ? locked() : null);
  const rates = RATE_KEYS.filter(([k]) => k !== 'cash' && k !== 'other').map(([k, l]) => `${l.split(' ')[0]} ${pc((a.rates || {})[k] || 0, 1)}`).join(' · ');
  return section('Market outlook for this plan', h('div', null,
    outlookToggle(a.outlook, (id) => set(() => upd(st, (p) => { for (const k of P.MARKET) p.a.outlook[k] = id; for (const l of p.a.invest || []) if (P.isMarket(l.cls)) l.outlook = ''; })), { disabled: !ed }),
    h('details', { class: 'more' }, h('summary', null, 'Set each market class separately, and what the outlook means'),
      outlookSelects(a.outlook, (k, id) => set(() => upd(st, (p) => { p.a.outlook[k] = id; }))),
      h('p', { class: 'note' }, 'The outlook is the yearly return assumed for shares, ETFs, funds and gold (and fresh money put into them). Fixed income uses its own interest rates, below.')),
    h('div', { class: 'stats', style: { marginTop: '10px' } }, tile('Yearly interest rates', rates || 'From your holdings', 'bonds, lending, deposits, EPF, chits… tap to change', ed ? () => ratesSheet(st) : canEdit() ? locked : null, ed))));
}

/** "How this is worked out": every figure behind Available to invest, where it came from, and a check against what the bank shows you really kept. */
function availExplain(st, a, f) {
  const { data, all } = S;
  const cur = C.monthKey(all.asOf);
  const hist = C.ledgerMonths(data).filter((x) => x < cur).slice(-6).map((x) => ({ month: x, ...monthActualOf(data, x) })).filter((x) => x.has);
  const last3 = hist.slice(-3), avg = (rows, k) => (rows.length ? rows.reduce((t, x) => t + (x[k] || 0), 0) / rows.length : 0);
  const kept = avg(hist, 'left'), diff = f.avail - kept, tds = a.tds ?? 0.1;
  const row = (label, val, src, bold) => ({ label, val, src, bold });
  const list = (rows, k) => rows.map((x) => `${monthLabel(x.month).slice(0, 3)} ${money(x[k])}`).join(', ');
  const lines = [
    row('Salary reaching the bank', money(f.salary), `from the plan. Your last ${last3.length} months of salary credits averaged ${money(avg(last3, 'salary'))} (${list(last3, 'salary')})`),
    row('Other income', money(f.other), 'from the plan'),
    row('Interest paid out by bonds and lending', money(f.interest), `your expected interest income, after ${pct(tds, 0)} TDS. Deposits, EPF and chits add to their balances instead`),
    row('Money in each month', money(f.inc), '', true),
    row('Everyday expenses', '−' + money(a.expenses), `from the plan. Your last ${hist.length} months of everyday spending, without one-time bills, averaged ${money(avg(hist, 'regular'))} (${list(hist, 'regular')})`),
    row('Loan EMI', '−' + money(a.emi), `from the plan. Your last ${last3.length} months of EMI averaged ${money(avg(last3, 'emi'))}`),
    row('Available to invest each month', money(f.avail), 'money in − expenses − EMI. One-time bills are paid in their own month', true),
  ];
  return h('details', { class: 'more' }, h('summary', null, 'How this is worked out'),
    table([{ label: 'Step', host: true, render: (x) => h('span', null, x.bold ? h('b', null, x.label) : x.label, x.src ? h('small', { class: 'muted', style: { display: 'block', whiteSpace: 'normal' } }, x.src) : null) }, { label: 'Each month', cls: 'r', render: (x) => (x.bold ? h('b', null, x.val) : x.val) }], lines, {}),
    hist.length ? h('p', { class: Math.abs(diff) > Math.max(5000, 0.2 * Math.abs(kept)) ? 'form-error' : 'note' }, `Check against the bank: in the last ${hist.length} months you actually kept about ${money(kept)} a month after all spending, tax and one-time bills, before investing. This plan says ${money(f.avail - f.oneMonthly)} once yearly one-time bills are spread over the year. ${Math.abs(diff) > Math.max(5000, 0.2 * Math.abs(kept)) ? (diff > 0 ? 'The plan is more hopeful than your history. Check that the salary and expense figures are realistic.' : 'The plan is more cautious than your history. It may be assuming more spending or less income than you have seen.') : 'They are close, so the plan matches how you have really been living.'}`) : h('p', { class: 'note' }, 'There is not enough bank history to check this against.'),
    h('p', { class: 'note' }, `Not in this figure: EPF (${money(a.pfAdd || 0)} a month goes in before the salary reaches the bank) and the new investments themselves.`));
}
/** Let the rows of a table be dragged into a new order (computers). `onMove(from, to)` gets the row positions. Phones use the arrows. */
function dragRows(wrap, onMove) {
  if (!onMove || !wrap.querySelectorAll) return wrap;
  const rows = [...wrap.querySelectorAll('table.tbl tbody tr')];
  let from = -1;
  rows.forEach((tr, i) => {
    tr.draggable = true; tr.classList.add('dragrow');
    tr.addEventListener('dragstart', (e) => { from = i; tr.classList.add('dragging'); if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); } });
    tr.addEventListener('dragend', () => { tr.classList.remove('dragging'); rows.forEach((x) => x.classList.remove('dragover')); });
    tr.addEventListener('dragover', (e) => { if (from < 0) return; e.preventDefault(); rows.forEach((x) => x.classList.toggle('dragover', x === tr && i !== from)); });
    tr.addEventListener('drop', (e) => { e.preventDefault(); const f = from; from = -1; if (f >= 0 && f !== i) onMove(f, i); });
  });
  return wrap;
}
let flashMoved = null, flashId = null, flashTimer = null;   // rows whose place changed in the last move, shown shaded for a few seconds
function newMoneyCard(st, ed, path) {
  const w = PL.effective(st, 'working'), a = w.a, inv = a.invest || [], invTotal = inv.reduce((s, l) => s + (l.monthly || 0), 0);
  const r0m = path[0];
  const inc = r0m ? r0m.salary + r0m.other + r0m.interest : 0, spend = r0m ? r0m.expenses + r0m.emi : 0;
  const yearOnce = (a.oneOffs || []).filter((o) => o.kind !== 'income' && (o.month.length === 2 || o.month.startsWith(String(st.year)))).reduce((x, o) => x + (o.amount || 0), 0);
  const oneMonthly = yearOnce / 12, avail = inc - spend;   // yearly one-time bills are not taken off here: the projection pays them in their own month
  const sortedInv = AL.orderOf(inv).map((i) => inv[i]);   // shown in the order they are filled: priority 1 first
  const move = (id, to) => { const before = sortedInv.map((x) => x.id), ids = before.slice(), from = ids.indexOf(id); if (from < 0 || to < 0 || to >= ids.length || to === from) return; ids.splice(to, 0, ids.splice(from, 1)[0]);
    flashMoved = Object.fromEntries(ids.map((x, k) => [x, k === before.indexOf(x) ? 0 : k < before.indexOf(x) ? -1 : 1]).filter(([, d]) => d !== 0)); flashId = id; clearTimeout(flashTimer); flashTimer = setTimeout(() => { flashMoved = null; flashId = null; }, 4200);   // set first: the page redraws as soon as the plan changes
    upd(st, (p) => { ids.forEach((x, k) => { const l = p.a.invest.find((y) => y.id === x); if (l) l.priority = k + 1; }); }); };
  const ps = AL.plannedShares(inv), shareOfLine = new Map(ps.rows.map((r) => [r.id, r]));   // the split when every line gets what it asks for
  const shareOf = (l) => { const r = shareOfLine.get(l.id); return r && ps.total > 0 ? pct(r.share, 0) : '–'; };
  return section('New money going in each month', h('div', null,
    h('div', { class: 'stats' },
      stat('Available to invest', h('span', { class: tone(avail) }, money(avail)), `each month · ${money(inc)} in, ${money(spend)} out`),
      stat('New money is split', `${inv.length} ${inv.length === 1 ? 'line' : 'lines'}`, AL.hasRules(inv) ? 'each month fills the lines in priority order' : 'each month invests what is left, by the shares below')),
    (a.pfAdd || 0) > 0 ? h('p', { class: 'note' }, `Your EPF (${money(a.pfAdd)} a month, yours and the employer’s) goes in before salary reaches the bank, so it is already saved and is not part of the available amount.`) : null,
    availExplain(st, a, { inc, salary: r0m ? r0m.salary : 0, other: r0m ? r0m.other : 0, interest: r0m ? r0m.interest : 0, oneMonthly, yearOnce, avail }),
    oneMonthly > 1 ? h('p', { class: 'note' }, `Yearly one-time bills (${money(yearOnce)} in ${st.year}, about ${money(oneMonthly)} a month) are not taken off this figure. They come out in the month they fall due, so that month invests less. With them spread over the year it would be ${money(avail - oneMonthly)} a month.`) : null,
    avail <= 0 ? h('p', { class: 'form-error' }, 'Nothing is left in an average month after expenses and EMI, so little or nothing would be invested.') : null,
    dragRows(table([
      { label: 'Investment', host: true, get: (l) => l.name }, { label: 'Goes into', mob: 'under', get: (l) => P.classOf(l.cls).label },
      { label: 'Priority', mob: 'under', mlabel: 'priority ', cls: 'r', render: (l) => { const k = sortedInv.findIndex((x) => x.id === l.id); const arrow = (txt, to, label) => h('button', { type: 'button', class: 'mv-btn', 'aria-label': label + ' ' + l.name, disabled: !ed || to < 0 || to >= sortedInv.length, onclick: (e) => { e.stopPropagation(); move(l.id, to); } }, txt); return h('span', { class: 'mv' }, h('b', null, 'P' + (k + 1)), ed ? [arrow('▲', k - 1, 'Move up'), arrow('▼', k + 1, 'Move down')] : null); } },
      { label: 'Basis', mob: 'under', mlabel: '', get: (l) => (AL.modeOf(l) === 'amt' ? 'Fixed amount' : 'Share') },
      { label: 'Share of new money', mob: 'under', mlabel: 'share ', cls: 'r', render: (l) => h('b', null, shareOf(l)), total: () => (ps.total > 0 ? '100%' : '–') },
      { label: 'Amount', cls: 'r', render: (l) => h('span', { class: 'inv' }, money(l.monthly)), total: () => h('span', { class: 'inv' }, money(invTotal)) },
      { label: 'Return', mob: 'under', mlabel: 'return ', cls: 'r', get: (l) => (P.isMarket(l.cls) ? (l.outlook ? (outlooks().find((o) => o.id === l.outlook) || {}).name : 'class outlook') : pc(l.rate != null ? l.rate : (a.rates || {})[l.cls] || 0)) },
      { label: 'Period', mob: 'hide', get: (l) => (l.from || l.to ? `${l.from ? monthLabel(l.from) : 'January'} to ${l.to ? monthLabel(l.to) : 'Dec'}` : 'whole year') },
    ], sortedInv, { footer: { label: 'Total' }, rowClass: (l) => (flashMoved && flashMoved[l.id] ? (flashId === l.id ? 'moved moved-main' : 'moved moved-' + (flashMoved[l.id] > 0 ? 'down' : 'up')) : ''), m: { key: 'plan-invest', head: 'Investment', sub: ['Goes into'], views: [['Priority', 'Basis'], ['Share of new money', 'Amount'], ['Return', 'Period']] }, onRow: ed ? (l) => investForm(st, inv.find((x) => x.id === l.id)) : null, empty: 'No new investments planned. Add where your savings will go.' }), ed ? (from, to) => move(sortedInv[from].id, to) : null),
    ed && inv.length > 1 ? h('p', { class: 'note' }, 'Change the order with the arrows (or drag a row on a computer). The order is the priority: the first line is filled first.') : null,
    h('p', { class: 'note' }, 'EPF is added automatically from “Expected EPF” on the Income card (it goes into EPF/PPF), so do not add it here. A line here is for new money you choose to invest.'),
    h('p', { class: 'note' }, 'Each month, whatever is really left after spending, EMI and one-time bills is invested line by line in priority order, so a month with tax or fees invests less and a quiet month more. A fixed line takes its amount (or what is left if the month is short); a share line takes its percentage of that month’s money, worked out from the amounts of the share lines. A short month fills the first priorities and leaves the later ones empty. Money left after every line has had its turn goes into the last line, even beyond its amount. Lines with no priority come after the numbered ones, in the order listed. Fixed-income money earns the rate shown; market-linked money follows its outlook.'),
    AL.hasRules(inv) ? h('p', { class: 'note' }, 'The same rules are used on This year, Years ahead and on Home (Investable balance and Investing this month).') : null,
    ed ? h('div', { class: 'row-actions' }, btn('Add investment', () => investForm(st), '', { keep: true })) : null));
}

function historyCard(st) {
  const oc = outlooks(), revs = (st.revisions || []).slice().reverse();
  const dirty = PL.isDirty(st);
  const pending = dirty ? PL.diffPlans(st.live, { a: st.a, initial: st.initial }, oc) : null;
  const items = revs.map((r, i) => {
    const prev = revs[i + 1], k = r.key, pk = prev && prev.key;
    const dEnd = k && pk ? k.yearEnd - pk.yearEnd : null;
    return h('details', { class: 'cal-month rev', open: i === 0 },
      h('summary', { style: { padding: '8px', cursor: 'pointer' } }, h('b', null, `Revision ${r.rev}`), ' ', h('small', { class: 'muted' }, when(r.at)), st.live && st.live.rev === r.rev ? h('small', { class: 'tag good' }, 'live') : null, r.kind === 'first' ? h('small', { class: 'tag' }, 'first version') : null,
        k ? h('small', { class: 'muted', style: { display: 'block' } }, `net worth in December ${money(k.yearEnd)}${dEnd != null && Math.abs(dEnd) >= 1 ? ` (${dEnd > 0 ? '+' : '−'}${money(Math.abs(dEnd))} against revision ${prev.rev})` : ''}`) : null),
      h('div', { style: { padding: '0 8px 8px' } },
        r.note ? h('p', { class: 'note-box' }, r.note) : null,
        h('h4', { style: { margin: '6px 0 4px' } }, r.kind === 'first' ? 'The plan started with' : 'What changed'), changeList(r.changes),
        canEdit() && i === 0 ? h('div', { class: 'row-actions' }, btn(r.kind === 'first' ? 'Delete this revision (back to draft)' : `Delete this revision (back to revision ${r.rev - 1})`, () => deleteRevision(st), 'danger', { keep: true })) : null,
        k ? h('p', { class: 'note' }, `Key figures then: net worth in December ${money(k.yearEnd)}, saved about ${money(k.saved)} a month (with EPF), invested about ${money(k.invested)} a month.`) : null));
  });
  return section('Revision history', h('div', null,
    pending ? h('div', { class: 'alert warn' }, h('b', null, `Not live yet: ${pending.length || 1} ${pending.length === 1 ? 'change' : 'changes'} since revision ${st.live.rev}`), changeList(pending.length ? pending : [{ g: 'Other', l: 'Other settings changed', f: 'note' }])) : null,
    items.length ? items : h('p', { class: 'empty' }, 'No revisions yet. The first one is written when you make the plan live.'),
    h('p', { class: 'note' }, 'Every time a plan is made live or revised, what changed and when is kept here, with the key figures at that time. Revisions cannot be edited; the latest one can be deleted, which puts the plan back to the one before it.')));
}

function legacyCard(data) {
  const years = PL.legacyYears(data), keys = PL.legacyAheadKeys(data);
  if (!years.length && !keys.length) return null;
  return section('Settings from the earlier version', h('div', null,
    h('p', null, `${years.length ? `Plans from the earlier Wealth outlook exist for ${years.join(', ')}. ` : ''}${keys.length ? 'The old Years ahead page also kept its own salary, expense and outlook figures. ' : ''}They are not used any more: every tab now works only from the plan made here.`),
    h('p', { class: 'note' }, 'When you create a plan for a year, the one-time items, investment lines and rates of the old plan for that year are used as its starting point. Month-end snapshots are never touched.'),
    canEdit() ? btn('Delete old plans and settings', async () => {
      if (!(await confirmDialog(h('div', null, h('p', null, `Delete the old ${years.length ? 'plans for ' + years.join(', ') : 'plan settings'}${keys.length ? ' and the old Years ahead figures' : ''}? Your month-end snapshots stay.`), h('p', { class: 'note' }, 'A restore point is saved every day, so a mistake can be undone from Settings.')), 'Delete'))) return;
      mutate((d) => PL.clearLegacy(d)); toast('Old plans and settings deleted');
    }, '', { keep: true }) : null));
}

/** Create a plan: first ask where it starts (the month end and the net worth at it), so nothing is guessed. */
function createDialog(year) {
  const opts = PL.anchorOptions(S.all, year), def = PL.defaultAnchor(S.all, year), sug = PL.suggestStart(S.data, S.all, year, def);
  const copies = PL.copyableYears(S.data, year), prev = copies.find((c) => c.year < Number(year)) || copies[0];
  const why = sug.source === 'snapshot' ? `Your saved snapshot for ${monthLabel(def, true)}.` : sug.source === 'plan' ? `Where your ${Number(year) - 1} plan ends.` : `Today’s figure, only a rough guide: replace it with your net worth at the end of ${monthLabel(def, true)}.`;
  formDialog({
    title: `Plan ${year}: where it starts`, saveLabel: 'Create plan', value: { from: prev ? String(prev.year) : '', refresh: false, oneOffs: true, month: def, net: sug.net },
    fields: [
      ...(copies.length ? [
        { key: 'from', label: 'Start the plan from', type: 'select', options: [{ value: '', label: 'Today’s figures (a fresh plan)' }, ...copies.map((c) => ({ value: String(c.year), label: `A copy of the ${c.year} plan (${c.live ? 'live, revision ' + c.rev : 'draft'})` }))],
          hint: 'A copy brings across income, expenses, loans, growth rates, one-time items, investment lines, rates and the market outlook, with their dates moved into ' + year + '. It stays a draft: change what you like, then make it live.' },
        { key: 'refresh', label: 'Update salary, EPF, loan payments and expenses from my latest entries', type: 'checkbox', showIf: (v) => !!v.from, hint: 'Leave unticked to keep the copied figures exactly as they were.' },
        { key: 'oneOffs', label: 'Keep the one-time items', type: 'checkbox', showIf: (v) => !!v.from, hint: 'Their months move into ' + year + '. Remove the ones that will not happen again on the Expenses card.' },
      ] : []),
      { key: 'month', label: 'The plan starts from the end of', type: 'select', required: true, options: opts.map((m) => ({ value: m, label: monthLabel(m, true) + (snapOf(m) ? ' · snapshot saved' : '') })), hint: `The plan is worked out for every month after it, up to December. For example, made in October it starts from the end of September and projects October to December.` },
      { key: 'net', label: 'Net worth at the end of that month (₹)', type: 'number', required: true, hint: `${why} Total assets minus loans.` },
    ],
    onSave: (v) => {
      try { mutate((d) => { ensure(d).years[String(year)] = v.from ? PL.clonePlan(d, S.all, Number(v.from), year, { month: v.month, net: v.net }, { refresh: !!v.refresh, oneOffs: v.oneOffs !== false }) : PL.freshPlan(d, S.all, year, { month: v.month, net: v.net }); }); }
      catch (e) { toast(e.message, 'bad'); return false; }
      toast(v.from ? `Plan ${year} created as a draft, copied from ${v.from}. Adjust it, then make it live.` : `Plan ${year} created as a draft`);
    },
  });
}
function createCard(ctx) {
  const { year, legacy } = ctx;
  return section(`Plan ${year}`, h('div', null,
    h('p', null, `Set up the plan for ${year} here: where it starts, salary and EPF, other income, expenses, one-time items, the market outlook and where new money goes. Other figures start from today’s, which you can change on each card.`),
    PL.copyableYears(S.data, year).length ? h('p', { class: 'note' }, `You can start from a copy of an earlier plan (for example ${PL.copyableYears(S.data, year)[0].year}) and change what is different this year.`) : null,
    h('p', { class: 'note' }, 'You choose the net worth at a month end, and the plan is worked out from the month after it to December. Real months come from the month-end snapshots you save, so there is nothing to guess. It stays a draft until you make it live; then it is locked, and later changes are made by revising it.'),
    legacy ? h('p', { class: 'alert warn' }, `An older plan for ${year} exists. Creating this one replaces it, and its one-time items, investment lines and rates become the starting point.`) : null,
    canEdit() ? btn(`Create plan ${year}`, async () => {
      if (legacy && !(await confirmDialog(`Replace the older plan for ${year}? Its one-time items, investment lines and rates are carried over into the new plan.`, 'Replace'))) return;
      createDialog(year);
    }, 'primary', { keep: true }) : h('p', { class: 'muted' }, 'The owner has not made a plan for this year yet.')));
}

export function render(root) {
  const ctx = currentPlan(), { stored: st, year } = ctx, oc = outlooks();
  root.append(planPicker());
  if (!st) { root.append(createCard(ctx)); const lg = legacyCard(S.data); if (lg) root.append(lg); return; }
  if (!canEdit()) {
    // family: the plan that is live, read only
    if (!ctx.plan) root.append(section(`Plan ${year}`, h('p', { class: 'empty' }, 'The owner has not made this plan live yet.')));
    else root.append(planSettingsCard(ctx.plan), historyCard(st));
    return;
  }
  const ed = editable(st), w = PL.effective(st, 'working'), path = PL.planPath(w, oc);
  root.append(statusBar(st, path), incomeCard(st, ed), expensesCard(st, ed), marketCard(st, ed), newMoneyCard(st, ed, path), historyCard(st));
  const lg = legacyCard(S.data); if (lg) root.append(lg);
}
