import { S, mutate, nextId, subscribe } from '../store.js';
import * as C from '../calc.js';
import { h, money, dateStr, monthLabel, section, table, btn, formDialog, dialog, canEdit, toast, num, segTabs, subTab, route, setOptions, monthOptions, updatedCol, updView, updatedOn, agoText } from '../ui.js';
import * as CAT from '../categories.js';
import { hbars } from '../charts.js';
import { closeForm, reopen, removeCredits } from './closing.js';
import { openBankImport } from './cash-import.js';
import { bulkForm } from './bulk.js';
import { confirmDialog, pct, posNeg, stat, datalistId, icon, rowList, typeahead } from '../ui.js';
import { chitCards, isWallet } from '../monthinvest.js';
import { sortFilterBar } from '../mobilebar.js';
import { monthGroups } from '../ui.js';
import { openSummary, closedSummary } from '../savingsummary.js';
import * as CL from '../claims.js';
import * as CS from '../chitschedule.js';
import * as OW from '../owes.js';
import { NEEDS, NEED_KEYS } from '../needs.js';

/** Calendar and financial year (April to March) choices for the date filter. */
const PERIODS = (asOf) => {
  const y = Number(asOf.slice(0, 4)), m = Number(asOf.slice(5, 7)), fy = m >= 4 ? y : y - 1;
  const back = (n) => C.addMonths(asOf.slice(0, 7) + '-01', -n);
  return [['p:3m', 'Last 3 months', back(3), asOf], ['p:6m', 'Last 6 months', back(6), asOf], ['p:12m', 'Last 12 months', back(12), asOf],
    ['p:ty', `This year (${y})`, `${y}-01-01`, `${y}-12-31`], ['p:ly', `Last year (${y - 1})`, `${y - 1}-01-01`, `${y - 1}-12-31`],
    ['p:tfy', `This financial year (Apr ${fy} – Mar ${fy + 1})`, `${fy}-04-01`, `${fy + 1}-03-31`], ['p:lfy', `Last financial year (Apr ${fy - 1} – Mar ${fy})`, `${fy - 1}-04-01`, `${fy}-03-31`]];
};
const inPeriod = (v, date, asOf) => { if (v === 'all') return true; if (v.startsWith('p:')) { const p = PERIODS(asOf).find((x) => x[0] === v); return !!p && date >= p[2] && date <= p[3]; } return C.monthKey(date) === v; };
let fAcct = 'all', fMonth = null, fText = '', fKind = 'all', limit = 60;
let fCat = 'all', fAmtOp = 'any', fAmtVal = '', fSort = 'date', fDir = 'desc';
let fCats = { mode: 'all', cats: [] }, fView = 'entries';   // fCats: tick several categories to show only them or to leave them out; fView: entries, by category or by description
const TABS = [['accounts', 'Accounts'], ['ledger', 'Transactions'], ['claims', 'Claims & dues']];
/** Open the transactions list, optionally pre-filtered. Used by links from other screens. */
export function openLedger({ text = '', month = null, acct = 'all', kind = 'all' } = {}) { fText = text; fMonth = month; fAcct = acct; fKind = kind; limit = 60; location.hash = '#/cash/ledger'; }

export function render() {
  const root = h('div', { class: 'page' });
  const old = route().sub;
  if (old === 'savings' || old === 'closed') location.replace('#/savings' + (old === 'closed' ? '/closed' : ''));
  const tab = subTab(TABS.map((t) => t[0]));
  root.append(h('div', { class: 'pagebar' }, segTabs(TABS, tab, 'Cash views'), canEdit() ? h('span', { class: 'btn-row cash-btns' }, (() => { const b = btn('Import', () => openBankImport(categoryOptions)); b.classList.add('only-lg'); b.title = 'Import bank transactions from a CSV file'; return b; })(), (() => { const b = btn('Add many', () => bulkForm(), '', { keep: true }); b.classList.add('only-lg'); b.title = 'Add many income and expense entries in one go'; return b; })(), btn('Transfer', () => transferForm()), btn('Add transaction', () => txnForm(), 'primary')) : null));
  root.append(tab === 'ledger' ? ledger() : tab === 'claims' ? claimsTab() : accounts());
  if (canEdit()) root.append(cashFab(tab === 'ledger' ? fKind : 'accounts'));
  return root;
}
const rerender = () => window.dispatchEvent(new Event('rerender'));

// ----- phone: one floating button (bottom right), one tap. On Transactions it adds a transaction (colour and wording follow the tab: expense red, investment blue, income green); on Accounts it opens Transfer. -----
const FAB = { all: ['Add transaction', '--brand', 'debit'], expense: ['Add expense', '--neg', 'debit'], investment: ['Add investment', '--s1', 'debit'], income: ['Add income', '--pos', 'credit'] };
const FAB_PATH = { plus: 'M12 5v14M5 12h14', swap: 'M7 7h12l-3-3M17 17H5l3 3' };
function cashFab(kind) {
  const accounts = kind === 'accounts', [label, colour, dir] = accounts ? ['Transfer between accounts', '--brand'] : FAB[kind] || FAB.all;
  const icon = document.createElement('span');
  icon.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${accounts ? FAB_PATH.swap : FAB_PATH.plus}"/></svg>`;
  return h('div', { class: 'cash-fab' }, h('button', { type: 'button', class: 'cf-btn main', style: { background: `var(${colour})` }, title: label, 'aria-label': label, onclick: () => (accounts ? transferForm() : txnForm(undefined, { kind: dir, title: label })) }, icon));
}
// ----- accounts -----
const slug = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'acct';
function accountForm(acct) {
  const isNew = !acct;
  const { data } = S;
  formDialog({
    title: isNew ? 'Add bank account' : 'Edit ' + acct.name, saveLabel: isNew ? 'Add' : 'Save',
    value: acct ? { name: acct.name, holder: acct.holder, title: acct.title || '', wallet: !!acct.wallet } : { holder: (data.accounts[0] && data.accounts[0].holder) || '', openingDate: C.todayISO() },
    deleteMessage: 'Delete this account? It can only be deleted when it has no transactions.',
    fields: [
      { key: 'name', label: 'Bank / account name', required: true, hint: 'Short name, for example HDFC or Cash.' },
      { key: 'holder', label: 'Account holder', required: true },
      { key: 'wallet', label: 'This is a wallet, not a bank (leave it out of the investable amount)', type: 'checkbox' },
      { key: 'title', label: 'Full title (optional)', hint: 'Shown in reports, for example Standard Chartered (Kali).' },
      { key: 'opening', label: 'Balance today (₹)', type: 'number', showIf: () => isNew, hint: 'Optional. Added as an opening balance entry. It is not counted as income.' },
      { key: 'openingDate', label: 'Balance as on', type: 'date', showIf: (v) => isNew && v.opening !== '' && v.opening != null },
    ],
    onSave: (v) => {
      const name = v.name.trim();
      if (data.accounts.some((x) => (!acct || x.id !== acct.id) && x.name.toLowerCase() === name.toLowerCase() && x.holder.toLowerCase() === v.holder.trim().toLowerCase())) { toast('That account already exists.', 'bad'); return false; }
      mutate((d) => {
        if (isNew) {
          let id = slug(name + '_' + v.holder.split(' ')[0]); const taken = new Set(d.accounts.map((x) => x.id));
          for (let i = 2; taken.has(id); i++) id = slug(name + '_' + v.holder.split(' ')[0]) + i;
          d.accounts.push({ id, name, holder: v.holder.trim(), title: v.title || `${name} (${v.holder.trim()})`, ...(v.wallet ? { wallet: true } : {}) });
          if (v.opening) {
            const cat = CAT.add(d, { name: 'Opening balance', kind: 'transfer' });
            d.ledger.push({ id: Math.max(0, ...d.ledger.map((e) => e.id || 0)) + 1, acct: id, date: v.openingDate || C.todayISO(), desc: 'Opening balance', debit: v.opening < 0 ? -v.opening : 0, credit: v.opening > 0 ? v.opening : 0, category: cat });
          }
        } else { const auto = !acct.title || acct.title === `${acct.name} (${acct.holder})`; Object.assign(d.accounts.find((x) => x.id === acct.id), { name, holder: v.holder.trim(), title: auto && (!v.title || v.title === acct.title) ? `${name} (${v.holder.trim()})` : v.title || `${name} (${v.holder.trim()})` }); const t = d.accounts.find((x) => x.id === acct.id); if (v.wallet) t.wallet = true; else delete t.wallet; }
      });
      toast(isNew ? 'Account added' : 'Account updated');
    },
    onDelete: isNew ? null : () => {
      if (data.ledger.some((e) => e.acct === acct.id)) { toast('This account has transactions, so it cannot be deleted.', 'bad'); return false; }
      mutate((d) => { d.accounts = d.accounts.filter((x) => x.id !== acct.id); });
    },
  });
}
function accounts() {
  const { all, data } = S;
  const wrap = h('div');
  const banks = all.banks, total = all.cashTotal, cashInHand = banks.filter(isWallet).reduce((a, x) => a + x.balance, 0), bankSum = total - cashInHand;
  const posSum = banks.reduce((a, x) => a + Math.max(0, x.balance), 0);
  const ym = C.monthKey(all.asOf), flow = new Map();
  for (const e of data.ledger) if (C.monthKey(e.date) === ym) { const f = flow.get(e.acct) || { i: 0, o: 0 }; f.i += e.credit || 0; f.o += e.debit || 0; flow.set(e.acct, f); }
  const ago = (d) => { const n = Math.max(0, Math.round((Date.parse(all.asOf) - Date.parse(d)) / 864e5)); return n === 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; };
  const hero = h('div', { class: 'acc-hero' },
    h('div', { class: 'acc-hero-main' }, h('span', { class: 'acc-hl' }, txi('bank'), 'Total cash'), h('b', { class: 'acc-ht' + (total < 0 ? ' neg' : '') }, money(total)), h('span', { class: 'acc-hs' }, `across ${banks.length} account${banks.length === 1 ? '' : 's'}`)),
    cashInHand !== 0 ? h('div', { class: 'acc-split' },
      h('div', { class: 'acc-chip' }, h('small', null, txi('bank'), 'In banks'), h('b', null, money(bankSum))),
      h('div', { class: 'acc-chip' }, h('small', null, txi('wallet'), 'Cash in hand'), h('b', null, money(cashInHand)))) : null);
  const card = (b) => {
    const wal = isWallet(b), f = flow.get(b.id), share = posSum > 0 ? Math.max(0, b.balance) / posSum : 0;
    const open = () => openLedger({ acct: b.id });
    return h('div', { class: 'acc-card' + (wal ? ' wallet' : '') + (b.balance < 0 ? ' neg' : ''), tabindex: 0, role: 'button', 'aria-label': `${b.name}, ${b.holder}. Open its transactions.`, onclick: open, onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } } },
      h('div', { class: 'acc-top' },
        h('span', { class: 'acc-ic' }, txi(wal ? 'wallet' : 'bank')),
        h('div', { class: 'acc-nm' }, h('b', null, b.name), h('small', null, b.holder + (wal ? ' · cash in hand' : ''))),
        canEdit() ? h('button', { class: 'pencil', title: 'Edit account', 'aria-label': 'Edit ' + b.name, onclick: (e) => { e.stopPropagation(); accountForm(data.accounts.find((x) => x.id === b.id)); } }, icon('edit')) : null),
      h('b', { class: 'acc-bal' + (b.balance < 0 ? ' neg' : '') }, money(b.balance)),
      h('div', { class: 'acc-share' }, h('div', { class: 'acc-bar', 'aria-hidden': 'true' }, h('span', { style: { width: (share * 100).toFixed(1) + '%' } })), h('small', null, `${Math.round(share * 100)}% of your cash`)),
      h('div', { class: 'acc-foot' },
        h('span', { class: 'acc-last' }, txi('cal'), b.lastDate ? `Last entry ${dateStr(b.lastDate)} · ${ago(b.lastDate)}` : 'No entries yet'),
        f && (f.i || f.o) ? h('span', { class: 'acc-flow', title: 'This month: money in and money out' }, h('i', { class: 'pos' }, txi('in'), money(f.i)), h('i', { class: 'neg' }, txi('out'), money(f.o))) : null));
  };
  const accSec = section('Bank accounts & cash',
    h('div', null, hero, banks.length ? h('div', { class: 'acc-grid' }, banks.map(card)) : h('p', { class: 'empty' }, 'No account yet. Add one to start.'),
      canEdit() ? h('button', { type: 'button', class: 'acc-add-bottom', onclick: () => accountForm() }, '+  Add account') : null),
    canEdit() ? [btn('Add account', () => accountForm())] : null);
  accSec.classList.add('flat-sm'); wrap.append(accSec);
  wrap.append(h('p', { class: 'note' }, 'Tap an account to see its transactions. Balances come from the transactions, so to correct a balance add or edit a transaction. The money in and out under each account is for this month.'));
  return wrap;
}

// ----- ledger -----
export const NEW = '__new__';
/** Category choices: money received shows income categories only, money paid out shows expenses (and investments). */
export function categoryOptions(data, direction, current) {
  const list = CAT.categoryList(data).filter((c) => (c.name.toLowerCase() !== 'transfer' || (current || '').toLowerCase() === 'transfer') && c.name !== CL.CLAIM_CAT);
  const names = (arr) => arr.map((c) => c.name).sort((a, b) => a.localeCompare(b));
  const keep = (c) => c.name === current;
  const opts = [];
  if (direction === 'credit') opts.push({ group: 'Income', options: names(list.filter((c) => c.kind === 'income' || keep(c))) });
  else {
    opts.push({ group: 'Expenses', options: names(list.filter((c) => c.kind === 'expense' || (keep(c) && c.kind !== 'investment'))) });
    const inv = list.filter((c) => c.kind === 'investment' || (keep(c) && c.kind === 'investment'));
    if (inv.length) opts.push({ group: 'Money put into investments', options: names(inv) });
  }
  opts.push({ group: 'Between my own accounts', options: [{ value: 'Transfer', label: 'Transfer (money moved between my own accounts)' }] });
  opts.push({ group: 'Not in the list', options: [{ value: NEW, label: '+ New category…' }] });
  return opts;
}

/** Move money between two of your own accounts: one account is debited, the other credited. Both rows share a transferId. */
export function transferForm(entry) {
  const { data } = S;
  const accts = data.accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.holder}` }));
  const isNew = !entry;
  let pair = [];
  if (entry) pair = data.ledger.filter((e) => e.transferId && e.transferId === entry.transferId);
  const out = pair.find((e) => e.debit > 0), inn = pair.find((e) => e.credit > 0);
  const base = entry && out && inn ? { from: out.acct, to: inn.acct, date: out.date, amount: out.debit, note: (out.note || '') } : { from: accts[0].value, to: (accts[1] || accts[0]).value, date: C.todayISO(), amount: '', note: '' };
  formDialog({
    title: isNew ? 'Transfer between accounts' : 'Edit transfer', value: base, saveLabel: isNew ? 'Transfer' : 'Save',
    deleteMessage: 'Delete this transfer? Both the debit and the credit entries are removed.',
    fields: [
      { key: 'from', label: 'From account (debited)', type: 'select', options: accts, required: true },
      { key: 'to', label: 'To account (credited)', type: 'select', options: accts, required: true },
      { key: 'amount', label: 'Amount (₹)', type: 'number', required: true, half: true },
      { key: 'date', label: 'Date', type: 'date', required: true, half: true },
      { key: 'note', label: 'Note (optional)', type: 'text' },
    ],
    onSave: (v) => {
      if (v.from === v.to) { toast('Pick two different accounts.', 'bad'); return false; }
      if (!(v.amount > 0)) { toast('Enter an amount above zero.', 'bad'); return false; }
      const name = (id) => { const a = data.accounts.find((x) => x.id === id); return a ? a.name : id; };
      mutate((d) => {
        const cat = CAT.add(d, { name: 'Transfer', kind: 'transfer' });
        const tid = (entry && entry.transferId) || 'tr' + Date.now().toString(36);
        d.ledger = d.ledger.filter((e) => !(e.transferId && e.transferId === tid));
        let id = Math.max(0, ...d.ledger.map((e) => e.id || 0));
        const note = v.note ? ' · ' + v.note : '';
        d.ledger.push({ id: ++id, acct: v.from, date: v.date, desc: `Transfer to ${name(v.to)}${note}`, debit: v.amount, credit: 0, category: cat, transferId: tid, note: v.note || '' });
        d.ledger.push({ id: ++id, acct: v.to, date: v.date, desc: `Transfer from ${name(v.from)}${note}`, debit: 0, credit: v.amount, category: cat, transferId: tid, note: v.note || '' });
      });
      toast(isNew ? 'Transfer recorded' : 'Transfer updated');
    },
    onDelete: isNew ? null : () => mutate((d) => { d.ledger = d.ledger.filter((e) => !(e.transferId && e.transferId === entry.transferId)); }),
  });
}

/**
 * Split one bank entry into several. Date and account stay as they are; each row has its own description, category and amount. The rows must add up to the original amount
 * (one row can be left empty to take whatever is left). On Split the original entry is replaced by the new ones, in the same place.
 */
export function splitForm(entry) {
  const { data } = S;
  const kind = entry.credit > 0 ? 'credit' : 'debit', total = kind === 'credit' ? entry.credit : entry.debit;
  const acct = data.accounts.find((a) => a.id === entry.acct);
  const known = new Map(data.categories.map((c) => [c.desc.toLowerCase(), c.category]));
  // categories you can split into: not transfers (they need two sides) and not a new category (add it first from Edit)
  const opts = categoryOptions(data, kind, entry.category).filter((g) => !g.group || !['Between my own accounts', 'Not in the list'].includes(g.group));
  const rows = [{ desc: entry.desc || '', category: entry.category || '', amount: String(total) }, { desc: '', category: '', amount: '' }];
  const list = h('div'), left = h('p', { class: 'summary-line', role: 'status' }), err = h('p', { class: 'form-error', role: 'alert' });
  const amt = (r) => (r.amount === '' || r.amount == null ? null : Number(r.amount));
  const leftOver = () => Math.round((total - rows.reduce((a, r) => a + (amt(r) || 0), 0)) * 100) / 100;
  const showLeft = () => {
    const l = leftOver(), blank = rows.filter((r) => amt(r) == null).length;
    left.replaceChildren(blank === 1 && l > 0.004 ? h('span', { class: 'muted' }, `The empty amount takes the rest: ${money(l)}`)
      : Math.abs(l) < 0.005 ? h('span', { class: 'pos' }, '✓ The rows add up to ' + money(total))
        : h('span', { class: l > 0 ? 'warn' : 'neg' }, (l > 0 ? 'Left to assign: ' : 'Over by: ') + money(Math.abs(l))));
  };
  const draw = () => {
    list.replaceChildren(...rows.map((r, i) => {
      const desc = h('input', { type: 'text', value: r.desc, placeholder: 'Description', 'aria-label': `Row ${i + 1} description`, style: { width: '100%' }, oninput: (e) => { r.desc = e.target.value; const c = known.get(r.desc.trim().toLowerCase()); if (c && [...cat.options].some((o) => o.value === c)) { cat.value = c; r.category = c; } } });
      const descWrap = h('div', { style: { position: 'relative', flex: '2 1 11em', minWidth: '0' } }, desc);
      typeahead(desc, () => data.categories.map((c) => c.desc), { host: descWrap });
      const cat = h('select', { 'aria-label': `Row ${i + 1} category`, style: { flex: '2 1 10em', minWidth: '0' }, onchange: (e) => { r.category = e.target.value; } });
      setOptions(cat, [{ value: '', label: 'Category…' }, ...opts], r.category);
      const amount = h('input', { type: 'number', step: 'any', inputmode: 'decimal', value: r.amount, placeholder: 'Amount ₹', 'aria-label': `Row ${i + 1} amount`, style: { flex: '1 1 6em', minWidth: '0' }, oninput: (e) => { r.amount = e.target.value; showLeft(); } });
      const rm = rows.length > 2 ? h('button', { class: 'icon', type: 'button', 'aria-label': `Remove row ${i + 1}`, title: 'Remove this row', onclick: () => { rows.splice(i, 1); draw(); } }, '✕') : null;
      return h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--line-2)' } }, descWrap, cat, amount, rm);
    }));
    showLeft();
  };
  const save = (close) => {
    err.textContent = '';
    const blanks = rows.filter((r) => amt(r) == null);
    if (blanks.length > 1) { err.textContent = 'Only one row can have an empty amount.'; return; }
    const l = leftOver();
    if (blanks.length === 1) { if (!(l > 0.004)) { err.textContent = 'Nothing is left for the empty row. Enter its amount or remove the row.'; return; } blanks[0].amount = String(l); }
    for (const [i, r] of rows.entries()) {
      if (!r.desc.trim()) { err.textContent = `Row ${i + 1} needs a description.`; return; }
      if (!r.category) { err.textContent = `Row ${i + 1} needs a category.`; return; }
      if (!(amt(r) > 0)) { err.textContent = `Row ${i + 1} needs an amount above zero.`; return; }
    }
    if (Math.abs(leftOver()) >= 0.005) { err.textContent = `The rows add up to ${money(total - leftOver())}, not ${money(total)}.`; showLeft(); return; }
    mutate((d) => {
      const at = d.ledger.findIndex((e) => e.id === entry.id);
      if (at < 0) return;
      const orig = d.ledger[at];
      let id = Math.max(0, ...d.ledger.map((e) => e.id || 0));
      const parts = rows.map((r) => ({ ...orig, id: ++id, desc: r.desc.trim(), category: r.category, debit: kind === 'debit' ? amt(r) : 0, credit: kind === 'credit' ? amt(r) : 0 }));
      d.ledger.splice(at, 1, ...parts);
      for (const r of rows) if (!d.categories.some((c) => c.desc.toLowerCase() === r.desc.trim().toLowerCase())) d.categories.push({ desc: r.desc.trim(), category: r.category, type: kind === 'credit' ? 'Income' : 'Expense' });
    });
    toast(`Split into ${rows.length} entries`);
    close();
  };
  draw();
  const body = h('div', null,
    h('p', { class: 'note', style: { marginTop: 0 } }, `${dateStr(entry.date)} · ${acct ? acct.name + ' · ' + acct.holder : ''} · ${kind === 'credit' ? 'Received' : 'Paid out'} `, h('b', null, money(total)), ` · ${entry.desc || ''}`),
    h('p', { class: 'note' }, 'Date and account stay the same. Give each part its description, category and amount. The parts must add up to the original amount; leave one amount empty to give it what is left.'),
    list, h('div', { style: { margin: '8px 0' } }, btn('Add row', () => { const l = leftOver(); rows.push({ desc: '', category: '', amount: l > 0.004 && rows.every((r) => amt(r) != null) ? String(l) : '' }); draw(); })), left, err);
  dialog('Split transaction', body, [{ label: 'Cancel', onclick: (c) => c() }, { label: 'Split', class: 'primary', onclick: save }]);
}

export function txnForm(entry, preset) {
  if (entry && entry.transferId) return transferForm(entry);
  if (entry && entry.claimFor) { toast('This is money paid back to you. Undo it from Claims & dues.', 'bad'); location.hash = '#/cash/claims'; return; }
  if (entry && (entry.oweId || entry.owePay)) { toast('This entry belongs to money you owe. Change it from Claims & dues.', 'bad'); location.hash = '#/cash/claims'; return; }
  const { data } = S;
  const accts = data.accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.holder}` }));
  const known = new Map(data.categories.map((c) => [c.desc.toLowerCase(), c.category]));
  const isNew = !entry;
  const base = entry ? { ...entry, kind: entry.credit > 0 ? 'credit' : 'debit', amount: entry.credit > 0 ? entry.credit : entry.debit, ...(entry.claim ? { category: entry.claim.cat, claimFrom: entry.claim.from } : {}) } : { acct: fAcct !== 'all' ? fAcct : accts[0].value, date: C.todayISO(), kind: (preset && preset.kind) || 'debit' };
  const descListId = 'desc-list';
  let dl = document.getElementById(descListId);
  if (!dl) { dl = h('datalist', { id: descListId }); document.body.append(dl); }
  dl.replaceChildren(...[...new Set(data.categories.map((c) => c.desc))].map((d) => h('option', { value: d })));
  formDialog({ focus: 'amount',
    title: !isNew ? 'Edit transaction' : preset && preset.title ? preset.title : 'Add transaction', value: base, saveLabel: isNew ? 'Add' : 'Save',
    fields: [
      { key: 'kind', label: 'Type', type: 'select', options: [{ value: 'debit', label: 'Expense', icon: 'down' }, { value: 'credit', label: 'Income', icon: 'up' }],
        onInput: (el, inputs) => setOptions(inputs.category, categoryOptions(data, el.value), '') },
      { key: 'amount', label: 'Amount (₹)', type: 'number', required: true, half: true },
      { key: 'date', label: 'Date', type: 'date', required: true, half: true },
      { key: 'desc', label: 'Description', type: 'text', required: true, suggest: () => data.categories.map((c) => c.desc), hint: 'Start typing, then press Tab to fill the first match. The category fills in by itself.',
        onInput: (el, inputs) => { const c = known.get(el.value.trim().toLowerCase()); if (c && [...inputs.category.options].some((o) => o.value === c)) inputs.category.value = c; } },
      { key: 'category', label: 'Category', type: 'select', options: categoryOptions(data, base.kind, base.category), required: true },
      { key: 'need', label: 'Was it a need? (optional)', type: 'chips', showIf: (v) => v.kind === 'debit' && v.category !== NEW, options: NEEDS.map((n) => ({ value: n.key, label: n.label, hint: n.hint })), hint: 'Tap one. Tap it again to clear it and use the category default.' },
      { key: 'acct', label: 'Account', type: 'select', options: accts, required: true },
      { key: 'claimFrom', label: 'Claim back from (optional)', type: 'text', showIf: (v) => v.kind === 'debit' && v.category !== NEW, suggest: () => CL.claimPeople(data),
        hint: 'A company that reimburses you, or a friend you sent money to. It is not counted as spending and stays under To claim back until it is paid back.' },
      { key: 'newCategory', label: 'Name of the new category', type: 'text', required: true, showIf: (v) => v.category === NEW, hint: 'It is added to your categories and can be changed later under Expenses → Categories.' },
      { key: 'newKind', label: 'This category is', type: 'select', default: 'expense', showIf: (v) => v.category === NEW && v.kind === 'debit',
        options: [{ value: 'expense', label: 'Expense' }, { value: 'investment', label: 'Investment (not an expense)' }] },
    ],
    onSave: (v) => {
      if (entry && entry.claim && !(v.kind === 'debit' && String(v.claimFrom || '').trim()) && CL.hasRepayments(data, entry.id)) { toast('Money has already come back for this. Undo those repayments first.', 'bad'); return false; }
      mutate((d) => {
        let category = v.category;
        if (category === NEW) category = CAT.add(d, { name: v.newCategory, kind: v.kind === 'credit' ? 'income' : (v.newKind || 'expense') });
        else if (String(category).toLowerCase() === 'transfer') category = CAT.add(d, { name: 'Transfer', kind: 'transfer' });
        const rec = { acct: v.acct, date: v.date, desc: v.desc, debit: v.kind === 'debit' ? v.amount : 0, credit: v.kind === 'credit' ? v.amount : 0, category };
        const from = v.kind === 'debit' ? String(v.claimFrom || '').trim() : '';
        let row;
        if (isNew) { row = { id: Math.max(0, ...d.ledger.map((e) => e.id || 0)) + 1, ...rec }; d.ledger.push(row); }
        else { row = d.ledger.find((e) => e.id === entry.id); Object.assign(row, rec); }
        if (v.kind === 'debit' && NEED_KEYS.has(v.need)) row.need = v.need; else delete row.need;
        if (from) { CL.ensureCategory(d, CAT); CL.markClaim(row, from, category); } else delete row.claim;
        // remember new descriptions so the next entry fills in automatically
        if (!from && !d.categories.some((c) => c.desc.toLowerCase() === v.desc.toLowerCase())) d.categories.push({ desc: v.desc, category, type: v.kind === 'credit' ? 'Income' : 'Expense' });
      });
      toast(isNew ? 'Transaction added' : 'Transaction updated');
    },
    onDelete: isNew ? null : () => mutate((d) => { d.ledger = d.ledger.filter((e) => e.id !== entry.id); }),
    extraActions: isNew || !canEdit() || !(base.amount > 0) || entry.claim || entry.claimFor ? [] : [{ label: 'Split', onclick: () => splitForm(entry) }],
  });
}

/** Small line icons for the Transactions table (arrows for money in and out, filter, sort, search and so on). */
const TXI = {
  in: ['M12 5v14', 'M5 12l7 7 7-7'], out: ['M12 19V5', 'M5 12l7-7 7 7'],
  all: ['M4 6h16', 'M4 12h16', 'M4 18h16'], list: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  invest: ['M3 17l6-6 4 4 8-8', 'M15 7h6v6'], filter: ['M3 5h18l-7 8v6l-4 2v-8z'], sort: ['M7 4v16', 'M3 16l4 4 4-4', 'M17 20V4', 'M13 8l4-4 4 4'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M21 21l-4.3-4.3'], bank: ['M3 10l9-6 9 6', 'M5 10v8M9.5 10v8M14.5 10v8M19 10v8', 'M3 20.5h18'],
  cal: ['M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M16 3v4M8 3v4M4 11h16'], tag: ['M3 12V3h9l9 9-9 9z', 'M7.5 7.5h.01'],
  wallet: ['M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1', 'M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4'],
  rupee: ['M6 4h12', 'M6 9h12', 'M9 4c5 0 6 5 0 5l7 11'], clear: ['M6 6l12 12', 'M18 6L6 18'], order: ['M3 7h13', 'M3 12h9', 'M3 17h5', 'M18 8v10', 'M15 15l3 3 3-3'],
};
const txi = (name) => { const NS = 'http://www.w3.org/2000/svg', e = document.createElementNS(NS, 'svg'); e.setAttribute('viewBox', '0 0 24 24'); e.setAttribute('class', 'txi'); e.setAttribute('aria-hidden', 'true'); for (const d of TXI[name] || []) { const q = document.createElementNS(NS, 'path'); q.setAttribute('d', d); e.append(q); } return e; };

function ledger() {
  const { data } = S;
  if (fMonth === null) fMonth = C.monthKey(S.all.asOf); // first visit: this month
  const kindOfCat = CAT.kindOf(data);
  const wrap = h('div');
  const months = [...new Set(data.ledger.map((e) => C.monthKey(e.date)))].sort().reverse();
  const selAcct = h('select', { 'aria-label': 'Account', onchange: (e) => { fAcct = e.target.value; limit = 60; rerender(); } },
    h('option', { value: 'all' }, 'All accounts'), data.accounts.map((a) => h('option', { value: a.id, selected: a.id === fAcct }, `${a.name} · ${a.holder}`)));
  const selMonth = h('select', { 'aria-label': 'Month', onchange: (e) => { fMonth = e.target.value; limit = 60; rerender(); } },
    h('option', { value: 'all', selected: fMonth === 'all' }, 'All months'), h('optgroup', { label: 'Periods' }, PERIODS(S.all.asOf).map(([v, l]) => h('option', { value: v, selected: fMonth === v }, l))), monthOptions(months, fMonth, monthLabel));
  const inSearch = h('input', { type: 'search', placeholder: 'Name or category', value: fText, 'aria-label': 'Search', oninput: (e) => { fText = e.target.value; clearTimeout(window.__ft); window.__ft = setTimeout(() => { limit = 60; rerender(); const i = document.querySelector('input[type=search]'); i && (i.focus(), i.setSelectionRange(fText.length, fText.length)); }, 250); } });
  // running balance per account
  const bal = new Map();
  const sorted = data.ledger.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id || 0) - (b.id || 0)));
  const withBal = sorted.map((e) => { const b = (bal.get(e.acct) || 0) + (e.credit || 0) - (e.debit || 0); bal.set(e.acct, b); return { ...e, balance: b }; });
  const q = fText.toLowerCase();
  const inKind = (e) => fKind === 'all' || (fKind === 'income' ? kindOfCat(e.category) === 'income' && e.credit > 0 : kindOfCat(e.category) === fKind && e.debit > 0);
  const chosenCats = new Set(fCats.cats.map((c) => c.toLowerCase())), catsOk = (e) => fCats.mode === 'all' || !chosenCats.size || (chosenCats.has(String(e.category || '').toLowerCase()) === (fCats.mode === 'only'));
  const amtOf = (e) => (e.credit > 0 ? e.credit : e.debit) || 0, lim = Number(fAmtVal);
  const amtOk = (e) => fAmtOp === 'any' || fAmtVal === '' || Number.isNaN(lim) || (fAmtOp === 'gt' ? amtOf(e) > lim : amtOf(e) < lim);
  let rows = withBal.filter((e) => (fAcct === 'all' || e.acct === fAcct) && inPeriod(fMonth, e.date, S.all.asOf) && inKind(e) && (fCat === 'all' || e.category === fCat) && catsOk(e) && amtOk(e) && (!q || (e.desc + ' ' + e.category).toLowerCase().includes(q)));
  rows.reverse();   // newest first
  if (fSort !== 'date' || fDir !== 'desc') {
    const key = (e) => (fSort === 'amount' ? amtOf(e) : fSort === 'category' ? String(e.category || '').toLowerCase() : fSort === 'desc' ? String(e.desc || '').toLowerCase() : e.date);
    const sign = fDir === 'asc' ? 1 : -1;
    rows = rows.map((e, i) => ({ e, i, k: key(e) })).sort((a, b) => (typeof a.k === 'string' ? sign * a.k.localeCompare(b.k) : sign * (a.k - b.k)) || a.i - b.i).map((o) => o.e);
  }
  const cats = [...new Set(data.ledger.map((e) => e.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const reset = () => { limit = 60; rerender(); };
  // Sort order wording follows what is sorted (dates: newest first; amounts: high to low; text: A to Z). The values stay asc / desc as before.
  const ORDER = { date: [['desc', 'Newest first'], ['asc', 'Oldest first']], amount: [['desc', 'High to low'], ['asc', 'Low to high']], category: [['asc', 'A to Z'], ['desc', 'Z to A']], desc: [['asc', 'A to Z'], ['desc', 'Z to A']] };
  const selCat = h('select', { 'aria-label': 'Category', onchange: (e) => { fCat = e.target.value; reset(); } }, h('option', { value: 'all' }, 'All categories'), cats.map((c) => h('option', { value: c, selected: c === fCat }, c)));
  const selOp = h('select', { 'aria-label': 'Amount filter', onchange: (e) => { fAmtOp = e.target.value; reset(); } }, [['any', 'Any amount'], ['gt', 'Greater than'], ['lt', 'Less than']].map(([v, l]) => h('option', { value: v, selected: v === fAmtOp }, l)));
  const inAmt = fAmtOp !== 'any' ? h('input', { type: 'number', min: '0', step: 'any', inputmode: 'decimal', placeholder: '₹ amount', value: fAmtVal, 'aria-label': 'Amount', style: { maxWidth: '9em' }, onchange: (e) => { fAmtVal = e.target.value; reset(); } }) : null;
  const selSort = h('select', { 'aria-label': 'Sort by', onchange: (e) => { fSort = e.target.value; fDir = fSort === 'category' || fSort === 'desc' ? 'asc' : 'desc'; reset(); } }, [['date', 'Date'], ['amount', 'Amount'], ['category', 'Category'], ['desc', 'Description']].map(([v, l]) => h('option', { value: v, selected: v === fSort }, l)));
  const selDir = h('select', { 'aria-label': 'Sort direction', onchange: (e) => { fDir = e.target.value; reset(); } }, (ORDER[fSort] || ORDER.date).map(([v, l]) => h('option', { value: v, selected: v === fDir }, l)));
  const filtersOn = fCat !== 'all' || fAmtOp !== 'any' || fCats.mode !== 'all', sortOn = fSort !== 'date' || fDir !== 'desc';
  const fld = (ic, label, ...ctl) => h('div', { class: 'tf' }, h('span', { class: 'tf-l' }, txi(ic), label), ...ctl);
  const bar = h('div', { class: 'txn-tools desk-ctl' },
    h('div', { class: 'tt-group' }, h('div', { class: 'tt-h' }, txi('filter'), 'Filter', filtersOn ? h('span', { class: 'tt-on' }, 'active') : null),
      h('div', { class: 'tt-row' }, fld('bank', 'Account', selAcct), fld('cal', 'Period', selMonth), fld('tag', 'Category', selCat), fld('rupee', 'Amount', h('div', { class: 'tf-row' }, selOp, inAmt)), fld('search', 'Search', inSearch))),
    h('div', { class: 'tt-group tt-sort' }, h('div', { class: 'tt-h' }, txi('sort'), 'Sort', sortOn ? h('span', { class: 'tt-on' }, 'changed') : null),
      h('div', { class: 'tt-row' }, fld('sort', 'Sort by', selSort), fld('order', 'Order', selDir),
        filtersOn || sortOn ? h('button', { type: 'button', class: 'tt-clear', onclick: () => { fCat = 'all'; fCats = { mode: 'all', cats: [] }; fAmtOp = 'any'; fAmtVal = ''; fSort = 'date'; fDir = 'desc'; reset(); } }, txi('clear'), 'Clear filters and sort') : null)));
  // phone: Sort and Filter sheets over the same fSort / fDir / fAcct / fMonth / fCat / fAmtOp / fAmtVal the desktop selects use
  const thisMonth = C.monthKey(S.all.asOf);
  const mfilters = { values: { q: fText, acct: fAcct, month: fMonth, cat: fCat, op: fAmtOp, val: fAmtVal },
    apply: (v) => { fText = String(v.q || '').trim(); limit = 60; fAcct = v.acct; fMonth = v.month; fCat = v.cat; fAmtOp = v.op; fAmtVal = v.op === 'any' ? '' : String(v.val ?? ''); reset(); },
    fields: [
      { key: 'q', label: 'Search', type: 'text', default: '', placeholder: 'Description or category' },
      { key: 'acct', label: 'Account', type: 'select', default: 'all', options: [{ value: 'all', label: 'All accounts' }, ...data.accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.holder}` }))] },
      { key: 'month', label: 'Period', type: 'select', default: thisMonth, chip: (v) => (v.month === 'all' ? 'All months' : 'Period: ' + (v.month.startsWith('p:') ? (PERIODS(S.all.asOf).find((x) => x[0] === v.month) || [0, v.month])[1] : monthLabel(v.month))),
        options: [{ value: 'all', label: 'All months' }, { group: 'Periods', options: PERIODS(S.all.asOf).map(([v, l]) => ({ value: v, label: l })) }, ...monthGroups(months, fMonth).flatMap((g) => (g.label ? [{ group: g.label, options: g.months.map((m) => ({ value: m, label: monthLabel(m) })) }] : g.months.map((m) => ({ value: m, label: monthLabel(m) }))))] },
      { key: 'cat', label: 'Category', type: 'select', default: 'all', options: [{ value: 'all', label: 'All categories' }, ...cats.map((c) => ({ value: c, label: c }))] },
      { key: 'op', label: 'Amount', type: 'select', default: 'any', options: [{ value: 'any', label: 'Any amount' }, { value: 'gt', label: 'Greater than' }, { value: 'lt', label: 'Less than' }], chip: (v) => (v.op === 'any' ? null : 'Amount ' + (v.op === 'gt' ? '>' : '<') + ' ₹' + (v.val || '…')) },
      { key: 'val', label: 'Amount (₹)', type: 'number', default: '', count: false, placeholder: 'e.g. 5000', showIf: (v) => v.op !== 'any' },
    ] };
  const mbar = sortFilterBar({ filters: mfilters,
    sort: { value: fSort, dir: fDir, apply: (v, d) => { fSort = v; fDir = d; reset(); }, options: [{ value: 'date', label: 'Date', kind: 'date' }, { value: 'amount', label: 'Amount', kind: 'num' }, { value: 'category', label: 'Category', kind: 'text' }, { value: 'desc', label: 'Description', kind: 'text' }] } });
  { const si = mbar.querySelector('.sf-sort .sf-ic'), fi = mbar.querySelector('.sf-filter .sf-ic'); if (si) si.replaceChildren(txi('sort')); if (fi) fi.replaceChildren(txi('filter')); }
  const total = rows.length, credit = rows.reduce((a, e) => a + (e.credit || 0), 0), debit = rows.reduce((a, e) => a + (e.debit || 0), 0);
  const acctName = new Map(data.accounts.map((a) => [a.id, `${a.name} · ${a.holder}`]));
  const KINDS = [['all', 'All'], ['expense', 'Expenses'], ['investment', 'Investments'], ['income', 'Income']];
  const seg = h('nav', { class: 'seg', 'aria-label': 'Show' }, KINDS.map(([k, l]) => h('a', { href: 'javascript:void 0', class: k === fKind ? 'on' : '', 'aria-selected': String(k === fKind), onclick: (e) => { e.preventDefault(); fKind = k; limit = 60; rerender(); } }, txi({ all: 'all', expense: 'out', investment: 'invest', income: 'in' }[k]), l)));
  // red for money out, green for money in, blue for investments; transfers between your own accounts stay neutral
  const tone = (e) => { const k = kindOfCat(e.category); return k === 'transfer' ? '' : k === 'investment' ? 'inv' : e.credit ? 'pos' : 'neg'; };
  const catTone = (e) => { const k = kindOfCat(e.category); return k === 'investment' ? 'inv' : k === 'expense' ? 'neg' : k === 'income' ? 'pos' : k === 'transfer' ? '' : e.credit ? 'pos' : 'neg'; };
  const catPill = (e) => h('span', { class: 'tx-cat ' + catTone(e) }, e.category || 'No category');
  const dirBadge = (e) => h('span', { class: 'tx-bd ' + tone(e), title: e.credit ? 'Money in' : 'Money out' }, txi(e.credit ? 'in' : 'out'));
  const tbl = table([
    { label: 'Date · account', render: (e) => h('div', null, h('div', { class: 'nm' }, dateStr(e.date)), h('div', { class: 'sub2' }, acctName.get(e.acct) || '')) },
    { label: 'Description · category', render: (e) => h('div', { class: 'tx-line' }, dirBadge(e), h('div', null, h('div', { class: 'nm' }, e.desc), h('div', { class: 'sub2' }, catPill(e)))) },
    { label: 'Amount', cls: 'r only-lg', render: (e) => h('span', { class: 'b ' + tone(e) }, e.credit ? '+ ' + money(e.credit) : '− ' + money(e.debit)) },
    { label: 'Balance', cls: 'r only-lg', get: (e) => money(e.balance) },
    { label: 'Amount · balance', cls: 'r only-sm', render: (e) => h('div', null, h('div', { class: 'b ' + tone(e) }, (e.credit ? '+ ' + money(e.credit) : '− ' + money(e.debit))), h('div', { class: 'sub2' }, 'bal ' + money(e.balance))) },
  ], rows.slice(0, limit), { mobile: {
    key: 'txns', head: 'Description',
    first: (e) => ({ title: h('span', { class: 'tx-t' }, dirBadge(e), e.desc), sub: h('span', null, dateStr(e.date), ' · ', catPill(e)) }),
    views: [
      { label: 'Amount · Balance', main: (e) => h('span', { class: tone(e) }, e.credit ? '+ ' + money(e.credit) : '− ' + money(e.debit)), sub: (e) => 'bal ' + money(e.balance) },
      { label: 'Amount · Account', main: (e) => h('span', { class: tone(e) }, e.credit ? '+ ' + money(e.credit) : '− ' + money(e.debit)), sub: (e) => acctName.get(e.acct) || '' },
    ] }, rowClass: (e) => 'tx ' + (e.credit ? 'tx-in' : kindOfCat(e.category) === 'investment' ? 'tx-inv' : 'tx-out'), onRow: canEdit() ? (e) => txnForm(data.ledger.find((x) => x.id === e.id)) : null, empty: 'No transactions match these filters.' });
  const t0 = tbl.querySelector('table'); if (t0) t0.classList.add('compact');
  const tile = (cls, ic, label, val) => h('div', { class: 'tx-tile ' + cls + (ic === 'in' || ic === 'out' || ic === 'wallet' ? ' tx-main' : ' tx-sub') }, h('span', { class: 'tx-ti' }, txi(ic)), h('span', { class: 'tx-tt' }, h('small', null, label), h('b', null, val)));
  const balAcct = fAcct === 'all' ? null : S.all.banks.find((b) => b.id === fAcct);
  const outLabel = fKind === 'all' ? 'Paid out' : fKind === 'investment' ? 'Invested' : 'Spent';
  const summary = h('div', { class: 'tx-sum' + (fKind === 'all' ? ' tx-all' : ''), role: 'status' },
    tile('', 'list', total === 1 ? 'Entry' : 'Entries', num(total)),
    fKind === 'all' || fKind === 'income' ? tile('pos', 'in', 'Received', money(credit)) : null,
    fKind !== 'income' ? tile(fKind === 'investment' ? 'inv' : 'neg', 'out', outLabel, money(debit)) : null,
    tile('bal', 'bank', h('span', null, 'Balance', h('span', { class: 'tx-more' }, fAcct === 'all' ? ' · all accounts' : ' · ' + (balAcct ? balAcct.name : 'account'))), money(fAcct === 'all' ? S.all.cashTotal : balAcct ? balAcct.balance : 0)),
    fKind === 'all' ? tile(credit - debit >= 0 ? 'pos' : 'neg', 'wallet', 'Net', (credit - debit < 0 ? '− ' : '') + money(Math.abs(credit - debit))) : null,
    total > 0 && fKind !== 'all' ? tile('', 'rupee', 'Average entry', money((fKind === 'income' ? credit : debit) / total)) : null);
  // same choices as Income & expenses: entries, by category or by description, and a filter that ticks several categories
  const VIEWS = [['entries', 'Entries'], ['cat', 'By category'], ['desc', 'By description']];
  const viewSeg = h('nav', { class: 'seg', 'aria-label': 'View' }, VIEWS.map(([k, l]) => h('a', { href: 'javascript:void 0', class: k === fView ? 'on' : '', 'aria-selected': String(k === fView), onclick: (e) => { e.preventDefault(); fView = k; rerender(); } }, l)));
  const catsText = fCats.mode === 'all' || !fCats.cats.length ? '' : (fCats.mode === 'only' ? 'Only ' : 'Leaving out ') + (fCats.cats.length > 3 ? fCats.cats.length + ' categories' : fCats.cats.join(', '));
  const catsDialog = () => {
    const chosen = new Set(fCats.cats.map((c) => c.toLowerCase())); let mode = fCats.mode === 'all' ? 'except' : fCats.mode;
    const boxes = cats.map((n) => h('input', { type: 'checkbox', value: n, checked: chosen.has(n.toLowerCase()), 'aria-label': n }));
    const modeSel = h('select', { 'aria-label': 'Filter mode', onchange: (e) => { mode = e.target.value; } }, [['only', 'Show only the categories I tick'], ['except', 'Show everything except the ones I tick']].map(([v, l]) => h('option', { value: v, selected: v === mode }, l)));
    dialog('Filter categories', h('div', { class: 'form' }, h('label', { class: 'field' }, h('span', null, 'How to filter'), modeSel),
      h('div', { class: 'chips-row' }, h('button', { type: 'button', class: 'chip-btn', onclick: () => boxes.forEach((b) => (b.checked = false)) }, 'Clear ticks')),
      h('div', { class: 'checklist' }, cats.map((n, i) => h('label', { class: 'check-row' }, boxes[i], h('span', null, n))))),
    [{ label: 'Show everything', onclick: (c) => { fCats = { mode: 'all', cats: [] }; c(); reset(); } },
     { label: 'Apply', class: 'primary', onclick: (c) => { const picked = boxes.filter((b) => b.checked).map((b) => b.value); fCats = picked.length ? { mode, cats: picked } : { mode: 'all', cats: [] }; c(); reset(); } }]);
  };
  const catBtn = h('span', { class: 'btn-row' }, h('button', { type: 'button', class: 'chip-btn' + (catsText ? ' primary' : ''), onclick: catsDialog }, catsText ? '⚙ ' + catsText : '⚙ Filter categories'), catsText ? h('button', { type: 'button', class: 'chip-btn', onclick: () => { fCats = { mode: 'all', cats: [] }; reset(); } }, 'Clear') : null);
  const groupedView = () => {
    const out = h('div');
    for (const [field, title, tone2, ci] of [['debit', 'Paid out', 'neg', 1], ['credit', 'Received', 'pos', 2]]) {
      if (field === 'debit' && fKind === 'income') continue; if (field === 'credit' && (fKind === 'expense' || fKind === 'investment')) continue;
      const list = rows.filter((e) => e[field] > 0); if (!list.length) continue;
      const tot = list.reduce((a, e) => a + e[field], 0);
      if (fView === 'cat') {
        const m = new Map(); for (const e of list) m.set(e.category || 'No category', (m.get(e.category || 'No category') || 0) + e[field]);
        const rs = [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
        out.append(h('div', { class: 'card inner' }, h('h4', { style: { margin: '0 0 6px' } }, `${title} · ${money(tot)}`), hbars(rs, { fmt: money, colorIndex: ci, onClick: (x) => { fCat = x.label === 'No category' ? 'all' : x.label; fView = 'entries'; reset(); } }), h('p', { class: 'note' }, 'Tap a category to see its entries.')));
      } else {
        const ds = C.byDescription(list, field);
        out.append(h('div', { class: 'card inner' }, h('h4', { style: { margin: '0 0 6px' } }, `${title} · ${money(tot)}`), table([
          { label: 'Description', host: true, get: (r) => r.desc }, { label: 'Entries', cls: 'r', get: (r) => String(r.count), total: () => String(list.length) }, { label: 'Total', cls: 'r', render: (r) => h('span', { class: tone2 }, money(r.amount)), total: () => money(tot) },
          { label: 'Average', mob: 'under', mlabel: 'avg ', cls: 'r', get: (r) => money(r.avg) }, { label: 'Share', mob: 'under', mlabel: 'share ', cls: 'r', get: (r) => pct(r.share, 0) }, { label: 'Last', mob: 'under', mlabel: 'last ', get: (r) => dateStr(r.last) },
        ], ds, { footer: { label: 'Total' }, onRow: (r) => { fText = r.desc; fView = 'entries'; reset(); }, m: { key: 'cash-desc-' + field, head: 'Description', sub: (r) => `${r.count} ${r.count === 1 ? 'entry' : 'entries'}`, views: [['Total', 'Share'], ['Average', 'Entries'], ['Last']] } }), h('p', { class: 'note' }, 'Tap a description to see its entries.')));
      }
    }
    if (!out.children.length) out.append(h('p', { class: 'empty' }, 'No transactions match these filters.'));
    return out;
  };
  const txSec = section('Transactions',
    h('div', { class: 'txn-card' }, h('div', { class: 'filters' }, seg, viewSeg, catBtn), mbar, bar, summary,
      fView === 'entries' ? tbl : groupedView(),
      fView === 'entries' && total > limit ? btn(`Show more (${total - limit} left)`, () => { limit += 100; rerender(); }, 'wide') : null),
    null);
  txSec.classList.add('flat-sm'); wrap.append(txSec);
  return wrap;
}

// ----- savings & chits -----
const BASE_TYPES = ['Chit', 'EPF', 'PPF', 'LIC', 'RD'];
const NEWTYPE = '__new__';
const typeList = (data) => [...BASE_TYPES, ...(data.savingTypes || []).filter((t) => !BASE_TYPES.includes(t))];
function savingForm(sv) {
  const isNew = !sv;
  const { data } = S;
  const autoEnd = (input, inputs) => { const d = C.maturityFromTenure(inputs.depositDate.value, inputs.tenure.value, inputs.tenureUnit.value); if (d) inputs.maturityDate.value = d; };
  formDialog({
    title: isNew ? 'Add savings account' : 'Edit ' + sv.name, value: sv ? { ...sv, tenureUnit: sv.tenureType, scheduleText: CS.scheduleText(sv.schedule), organiserText: (sv.organiserMonths || []).join(', ') } : { type: 'Chit', compound: 'Monthly', tenureUnit: 'Months', holder: 'Kalidass' },
    fields: [
      { key: 'name', label: 'Name', required: true },
      { key: 'type', label: 'Type', type: 'select', options: [...typeList(data).map((t) => ({ value: t, label: t })), { value: NEWTYPE, label: '+ New type…' }] },
      { key: 'newType', label: 'Name of the new type', type: 'text', required: true, showIf: (v) => v.type === NEWTYPE, hint: 'For example Post office, NSC, Sukanya, Gold savings. It appears in the type list from now on.' },
      { key: 'holder', label: 'Account holder', required: true },
      { key: 'organiser', label: 'Organiser / company (optional)', list: datalistId('org-list', data.savings.map((x) => x.organiser)), hint: 'Who runs the chit, or the insurer or bank. Only used to group things for your risk limits. Leave empty and the app works it out from the name.', showIf: (v) => v.type !== 'EPF' && v.type !== 'PPF' },
      { key: 'rate', label: 'Assumed yearly rate (%, e.g. 8.25)', type: 'percent', required: true, hint: 'Only used for the interest-per-day figure. The real return of a chit is the XIRR, worked out from your payments.' },
      { key: 'depositDate', label: 'Start date', type: 'date', onInput: autoEnd }, { key: 'maturityDate', label: 'Maturity date', type: 'date' },
      { key: 'tenure', label: 'Tenure', type: 'number', half: true, onInput: autoEnd, hint: 'For a chit, Home stops counting it as a pending payment once this many months of payments are in.' }, { key: 'tenureUnit', label: 'Tenure unit', type: 'select', options: ['Months', 'Years', 'Days'], half: true, onInput: autoEnd },
      { key: 'payout', label: 'Expected payout at the end (₹, optional)', type: 'number', showIf: (v) => v.type === 'Chit' || v.type === 'RD', hint: 'The amount you expect to receive. Leave it empty to project it from the assumed yearly rate. It gives an estimated XIRR while the chit runs. Close the chit with the real amount to get the actual XIRR.' },
      { key: 'monthly', label: 'Payable this month (₹, optional)', type: 'number', showIf: (v) => v.type === 'Chit' || v.type === 'RD', hint: 'What you have to pay into it this month (not needed when a monthly schedule is entered below). Home keeps this amount aside until you pay it. Chit amounts change every month, so update it each month; leave it empty to keep nothing aside.' },
      { key: 'nextPayment', label: 'Monthly payment for the remaining months (₹, optional)', type: 'number', showIf: (v) => v.type === 'Chit' || v.type === 'RD', hint: 'What you expect to pay each month from now to the end. Used for the estimated XIRR and the projected payout. Leave empty to assume the average paid so far.' },
      { key: 'scheduleText', label: 'Monthly schedule (optional)', type: 'textarea', showIf: (v) => v.type === 'Chit',
        hint: 'For a chit with fixed amounts. One line per month: month number (or the due date, like 05-12-2026), amount due, amount you receive if you take the chit that month (leave it off when you do not know it: it is then estimated from the members and commission below). Paste it as it is (for example “1  17750  340000”). The start date above is month 1; if you paste dates and leave the start date empty, the first date is used. When filled, the amount due each month, the estimated XIRR (chit taken in the last month) and the rate if taken this month all come from it.' },
      { key: 'members', label: 'Chit members (optional)', type: 'number', half: true, showIf: (v) => v.type === 'Chit' && String(v.scheduleText || '').trim() !== '',
        hint: 'Only used for a schedule without the amount received: that month\'s pot is members × the amount due. Empty = the number of months.' },
      { key: 'commission', label: 'Commission paid (%, optional)', type: 'percent', half: true, showIf: (v) => v.type === 'Chit' && String(v.scheduleText || '').trim() !== '',
        hint: 'A percentage of the chit value (members × the full instalment), kept by the organiser every month and taken off the pot. Empty = 3%.' },
      { key: 'organiserText', label: 'Months the organiser takes (optional)', type: 'text', showIf: (v) => v.type === 'Chit' && String(v.scheduleText || '').trim() !== '',
        hint: 'Month numbers, like 2. The organiser takes the chit in that month, so you cannot, and everybody pays the full amount.' },
      { key: 'desc', label: 'Notes / who to contact', type: 'textarea' },
    ],
    onSave: (v) => {
      let sched = [], org = [];
      if (v.type === 'Chit') {
        let first = null;
        try { ({ rows: sched, firstDate: first } = CS.parseScheduleFull(v.scheduleText)); } catch (e) { toast(e.message, 'bad'); return false; }
        // dates pasted with the table: the first one is month 1, so it is the start date when none is set
        if (first && !v.depositDate) v = { ...v, depositDate: first };
        else if (first && v.depositDate.slice(0, 7) !== first.slice(0, 7)) { toast(`The first date in the schedule is ${dateStr(first)} but the start date is ${dateStr(v.depositDate)}. Month 1 must be the start month.`, 'bad'); return false; }
        try { org = CS.parseMonthList(v.organiserText, sched.length); } catch (e) { toast(e.message, 'bad'); return false; }
        if (sched.length && !v.depositDate && !(sv && (sv.entries || []).length)) { toast('Enter the start date first: it is month 1 of the schedule.', 'bad'); return false; }
      }
      mutate((d) => {
      const rec = { ...v }; rec.tenureType = rec.tenureUnit; delete rec.tenureUnit; delete rec.scheduleText; delete rec.organiserText;
      if (sched.length && org.length) rec.organiserMonths = org;
      if (sched.length) rec.schedule = sched; else delete rec.schedule;
      if (rec.type === NEWTYPE) { rec.type = rec.newType; d.savingTypes = [...new Set([...(d.savingTypes || []), rec.type])]; }
      delete rec.newType;
      const blank = (k) => !(Number(rec[k]) > 0); const clear = ['payout', 'nextPayment', 'monthly', 'members'].filter(blank); if (rec.commission === '' || rec.commission == null || Number.isNaN(Number(rec.commission))) clear.push('commission'); clear.forEach((k) => delete rec[k]);
      rec.organiser = String(rec.organiser || '').trim(); if (!rec.organiser) delete rec.organiser;
      if (isNew) d.savings.push({ id: nextId('sv', d.savings), entries: [], compound: 'Monthly', ...rec }); else { const t = d.savings.find((x) => x.id === sv.id); Object.assign(t, rec); clear.forEach((k) => delete t[k]); if (!rec.organiser) delete t.organiser; if (!sched.length) { delete t.schedule; delete t.members; delete t.commission; } if (!(sched.length && org.length)) delete t.organiserMonths; }
      });
    },
    onDelete: isNew ? null : () => mutate((d) => { d.savings = d.savings.filter((x) => x.id !== sv.id); }),
    deleteMessage: 'Delete this account and all its entries? Use “Close it” instead to keep a history.',
  });
}
function entryForm(sv, idx) {
  const isEpf = sv.type === 'EPF';
  const isNew = idx == null;
  const e = isNew ? { date: C.todayISO(), kind: 'DEPOSIT' } : sv.entries[idx];
  formDialog({
    title: (isNew ? 'Add to ' : 'Edit entry in ') + sv.name, value: e,
    fields: isEpf ? [
      { key: 'date', label: 'Date', type: 'date', required: true }, { key: 'kind', label: 'Kind', type: 'select', options: ['DEPOSIT', 'INTEREST', 'WITHDRAWAL'] },
      { key: 'employee', label: 'Employee share', type: 'number' }, { key: 'employer', label: 'Employer share', type: 'number' }, { key: 'pension', label: 'Pension fund (not counted)', type: 'number' },
    ] : [
      { key: 'date', label: 'Date', type: 'date', required: true }, { key: 'amount', label: 'Amount (₹)', type: 'number', required: true }, { key: 'remarks', label: 'Remarks', type: 'text' },
    ],
    onSave: (v) => mutate((d) => {
      const s = d.savings.find((x) => x.id === sv.id);
      const rec = isEpf ? { ...v, employee: v.employee || 0, employer: v.employer || 0, pension: v.pension || 0 } : { ...v, remarks: v.remarks || undefined };
      if (isNew) s.entries.push(rec); else s.entries[idx] = rec;
      s.entries.sort((a, b) => (a.date < b.date ? -1 : 1));
    }),
    onDelete: isNew ? null : () => mutate((d) => { d.savings.find((x) => x.id === sv.id).entries.splice(idx, 1); }),
  });
}
/** This month's and next month's chit payments as two cards. Tap a card for the total per organiser / company. */
function chitDueCards(data) {
  const cur = C.monthKey(S.all.asOf), cc = chitCards(data, cur);
  if (!cc.thisMonth.length && !cc.proj.length) return null;
  const who = (g, sub) => ({ title: g.org, sub: `${g.count} chit${g.count === 1 ? '' : 's'}${sub ? ' · ' + sub(g) : ''}`, value: money(g.amount) });
  const thisPop = () => {
    let tab = 'due';
    const body = h('div'), seg = () => h('nav', { class: 'seg', 'aria-label': 'Due or paid' }, [['due', `Still to pay (${money(cc.dueTotal)})`], ['paid', `Paid (${money(cc.paidTotal)})`]].map(([k, l]) => h('a', { href: 'javascript:void 0', class: tab === k ? 'on' : '', 'aria-selected': String(tab === k), onclick: (e) => { e.preventDefault(); tab = k; draw(); } }, l)));
    const draw = () => {
      const groups = (tab === 'due' ? cc.dueByOrg : cc.paidByOrg).filter((g) => g.amount > 0.5);
      body.replaceChildren(seg(), groups.length ? rowList(groups.map((g) => who(g, (x) => x.items.filter((i) => (tab === 'due' ? i.due : i.paid) > 0.5).map((i) => i.name).join(', ')))) : h('p', { class: 'empty' }, tab === 'due' ? 'Every chit is paid for this month.' : 'No chit has been paid yet this month.'),
        h('p', { class: 'note' }, 'Grouped by Organiser / company (set on each chit). A chit counts as paid once anything is paid into it this month. “Still to pay” is the monthly amount set on the chit.'));
    };
    draw(); dialog('Chits, ' + monthLabel(cur, true), body, [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
  };
  const nextPop = () => dialog('Chits next month, ' + monthLabel(cc.next, true), h('div', null,
    cc.projByOrg.length ? rowList(cc.projByOrg.map((g) => ({ ...who(g, (x) => x.items.map((i) => i.name).join(', ')), value: h('i', null, money(g.amount) + '*') }))) : h('p', { class: 'empty' }, 'No chit is running next month.'),
    h('p', { class: 'note' }, '* Projected, not fixed: each chit is taken as the average of its last three payments, because the amount changes every month. Chits that finish before then are left out. Grouped by Organiser / company.')), [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
  const card = (label, val, sub, cls, onClick) => h('div', { class: 'stat tappable', role: 'button', tabindex: '0', onclick: onClick, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } }, h('span', { class: 'stat-label' }, label), h('strong', { class: 'stat-value ' + (cls || '') }, val), h('span', { class: 'stat-sub' }, sub));
  return h('div', { class: 'stats', style: { marginBottom: '12px' } },
    card('Chits due this month', money(cc.dueTotal), cc.dueTotal < 0.5 ? `all paid · ${money(cc.paidTotal)} paid this month · tap for details` : `${money(cc.paidTotal)} paid so far · tap for details`, cc.dueTotal > 0.5 ? 'warn' : 'pos', thisPop),
    card('Chits due next month *', h('i', null, money(cc.projTotal) + '*'), `* projected from the last 3 payments · ${cc.proj.length} chit${cc.proj.length === 1 ? '' : 's'} · tap for details`, '', nextPop));
}
export function savingsTab(only) {
  const { all } = S;
  const wrap = h('div');
  const known = ['Chit', 'EPF', 'PPF', 'LIC', 'RD'];
  const groups = [['Chits', 'Chit'], ['Provident fund', ['EPF', 'PPF']], ['Insurance', 'LIC'], ['Recurring deposits', 'RD'], ['Other savings', all.savings.filter((s) => !known.includes(s.type)).map((s) => s.type)]];
  for (const [title, types] of groups) {
    if (only && only !== title) continue;
    const list = all.savings.filter((s) => [].concat(types).includes(s.type));
    if (title === 'Other savings' && !list.length) continue;
    if (list.length) wrap.append(holdingSummary(title, list, all.asOf));
    if (title === 'Chits') { const cards = chitDueCards(S.data); if (cards) wrap.append(cards); }
    const withX = title === 'Chits' || title === 'Insurance' || title === 'Recurring deposits' || title === 'Other savings';
    wrap.append(section(title,
      table([
        { label: 'Name', host: true, get: (s) => s.name },
        { label: 'Holder', mob: 'under', get: (s) => s.holder },
        { label: 'Invested', cls: 'r', get: (s) => money(s.principal), total: (rs) => money(rs.reduce((a, s) => a + s.principal, 0)) },
        { label: 'Assumed rate', mob: 'under', mlabel: 'rate ', cls: 'r', get: (s) => (s.rate * 100).toFixed(2) + '%' },
        ...(withX ? [{ label: 'XIRR', mob: 'under', mlabel: 'XIRR ', cls: 'r', render: xirrCell }] : []),
        { label: 'Interest / day', cls: 'r', get: (s) => money(s.daily), total: (rs) => money(rs.reduce((a, s) => a + s.daily, 0)) },
        { label: 'Matures', mob: 'under', mlabel: 'matures ', get: (s) => dateStr(s.maturityDate) },
        updatedCol(),
      ], list, { footer: { label: 'Total' }, mobile: {
        key: 'sav-' + title, head: 'Name', midHead: 'Matures',
        first: (s) => ({ title: s.name, sub: s.holder }),
        mid: (s) => (s.maturityDate ? dateStr(s.maturityDate) : null),
        views: [
          { label: 'Invested · Rate', main: (s) => money(s.principal), sub: (s) => 'rate ' + (s.rate * 100).toFixed(2) + '%', total: (rs) => ({ main: money(rs.reduce((a, s) => a + s.principal, 0)) }) },
          { label: withX ? 'XIRR · Per day' : 'Per day', main: (s) => (withX ? xirrCell(s) : money(s.daily)), sub: (s) => (withX ? money(s.daily) + ' a day' : null), total: (rs) => ({ main: money(rs.reduce((a, s) => a + s.daily, 0)) + ' a day' }) },
          updView,
        ] }, onRow: openSaving, empty: 'No accounts of this kind.' }),
      canEdit() ? [btn('Add savings account', () => savingForm())] : null));
    if (title === 'Chits') wrap.append(h('p', { class: 'note' }, 'For a running chit the XIRR (marked ≈) is an estimate: it uses the “Expected payout” if you entered one, otherwise the assumed yearly rate. A chit with a monthly schedule uses it instead: its XIRR is the return if taken in the last month. When the chit ends, press “Close it”, enter the date you received the money and the amount you actually got after commission, and the real XIRR appears here and under Closed.'));
  }
  return wrap;
}
/** Summary card above each kind of open holding: paid in, interest earned so far, worth today, what to expect. */
function holdingSummary(title, list, asOf) {
  const pf = title === 'Provident fund', sm = openSummary(list, asOf, (s) => C.savingMaturity(s).amount);
  const gainPct = sm.paid > 0 ? sm.interest / sm.paid : null;
  return h('div', { class: 'stats', style: { marginBottom: '12px' } },
    stat('Paid in', money(sm.paid), `${sm.count} ${sm.count === 1 ? 'account' : 'accounts'}`),
    stat('Interest earned so far', h('span', { class: posNeg(sm.interest) }, money(sm.interest)), pf ? `${money(sm.credited)} credited · ${money(sm.accruing)} accruing` : (gainPct != null ? pct(gainPct, 1) + ' on what you paid · at the assumed rate' : 'at the assumed rate')),
    pf ? stat('Interest in a year', money(sm.yearly), 'at today’s balance and rate') : null);
}
const xirrCell = (s) => (s.xirr == null ? h('span', { class: 'muted' }, '–') : h('span', { class: posNeg(s.xirr), title: s.xirrKind !== 'estimate' ? 'Actual, from the closing amount' : s.xirrBasis === 'schedule' ? `Estimate from the monthly schedule, taking the chit in its last month. Taking it this month (month ${s.xirrNowMonth}) would return ${s.xirrNow == null ? '–' : pct(s.xirrNow, 1) + ' a year'}` : s.xirrBasis === 'rate' ? 'Estimate: the assumed yearly rate (no expected payout entered)' : 'Estimate from your expected payout' }, (s.xirrKind === 'estimate' ? '≈ ' : '') + pct(s.xirr, 1)));
function closeSaving(sv) {
  const paid = C.savingPrincipal(sv);
  closeForm({
    title: 'Close ' + sv.name, amount: Math.round(C.savingMaturity(sv).amount), desc: `${sv.type} closed: ${sv.name}`,
    dateLabel: 'Money received on', amountLabel: 'Amount you received, after commission (₹)',
    hint: 'Suggested: the expected payout if you entered one, otherwise a projection at the assumed rate. Change it to what actually reached you; the real XIRR is worked out from this date and amount.',
    principal: paid > 0 ? paid : 0, word: sv.type || 'Savings',
    apply: (d, v, lid, iid) => { const t = d.savings.find((x) => x.id === sv.id); t.closed = { date: v.date, amount: v.amount, acct: v.acct || '', ledgerId: lid, ...(iid ? { interestLedgerId: iid } : {}), note: v.note || '' }; },
  });
}
export function closedTab() {
  const { all, data } = S;
  const list = all.closed.savings.slice().sort((a, b) => (a.closed.date < b.closed.date ? 1 : -1));
  const acct = new Map(data.accounts.map((a) => [a.id, `${a.name} · ${a.holder}`]));
  const paid = list.reduce((a, s) => a + s.principal, 0), got = list.reduce((a, s) => a + s.closed.amount, 0);
  const wrap = h('div');
  const cs = closedSummary(list);
  if (list.length) {
    const a = cs.all;
    wrap.append(h('div', { class: 'stats' },
      stat('Closed accounts', String(a.count), 'chits, deposits and other savings'),
      stat('Paid in', money(a.paid), 'all payments you made'),
      stat('Received', money(a.got), 'what actually came back'),
      stat('Actual gain', h('span', { class: posNeg(a.gain) }, (a.gain < 0 ? '−' : '') + money(Math.abs(a.gain))), [a.ret != null ? pct(a.ret, 1) + ' on paid in' : null, a.xirr != null ? 'XIRR ' + pct(a.xirr, 1) : null].filter(Boolean).join(' · '))));
    if (cs.byKind.length > 1) wrap.append(section('Actual results by kind', table([
      { label: 'Kind', host: true, get: (k) => k.kind },
      { label: 'Closed', mob: 'under', mlabel: 'closed ', cls: 'r', get: (k) => String(k.count) },
      { label: 'Paid in', cls: 'r', get: (k) => money(k.paid), total: () => money(a.paid) },
      { label: 'Received', cls: 'r', get: (k) => money(k.got), total: () => money(a.got) },
      { label: 'Gain', cls: 'r', render: (k) => h('span', { class: posNeg(k.gain) }, (k.gain < 0 ? '−' : '') + money(Math.abs(k.gain)), k.ret != null ? h('small', { class: 'sub' }, ' ' + pct(k.ret, 1)) : null), total: () => money(a.gain) },
      { label: 'XIRR', mob: 'under', mlabel: 'XIRR ', cls: 'r', get: (k) => (k.xirr == null ? '–' : pct(k.xirr, 1)), total: () => (a.xirr == null ? '–' : pct(a.xirr, 1)) },
    ], cs.byKind, { footer: { label: 'All closed' }, mobile: { key: 'sav-closed-kind', head: 'Kind', first: (k) => ({ title: k.kind, sub: `${k.count} closed` }), views: [
      { label: 'Paid in · Received', main: (k) => money(k.paid), sub: (k) => money(k.got), total: () => ({ main: money(a.paid), sub: money(a.got) }) },
      { label: 'Gain · XIRR', main: (k) => h('span', { class: posNeg(k.gain) }, money(k.gain)), sub: (k) => (k.xirr == null ? '–' : pct(k.xirr, 1)), total: () => ({ main: money(a.gain) }) },
    ] } })));
  }
  wrap.append(section('Closed accounts', table([
    { label: 'Name', host: true, get: (s) => s.name }, { label: 'Type', mob: 'under', get: (s) => s.type }, { label: 'Holder', mob: 'under', get: (s) => s.holder },
    { label: 'Started', mob: 'hide', get: (s) => dateStr(s.depositDate || (s.entries[0] && s.entries[0].date)) }, { label: 'Closed', mob: 'under', mlabel: 'closed ', get: (s) => dateStr(s.closed.date) },
    { label: 'Paid in', cls: 'r', get: (s) => money(s.principal), total: () => money(paid) },
    { label: 'Received', cls: 'r', get: (s) => money(s.closed.amount), total: () => money(got) },
    { label: 'Gain', mob: 'under', mlabel: 'gain ', cls: 'r', render: (s) => h('span', { class: posNeg(s.closed.amount - s.principal) }, money(s.closed.amount - s.principal)), total: () => money(got - paid) },
    { label: 'XIRR', mob: 'under', mlabel: 'XIRR ', cls: 'r', render: xirrCell },
    { label: 'Money went to', mob: 'hide', get: (s) => (s.closed.acct ? acct.get(s.closed.acct) || '' : 'not added') },
  ], list, { footer: { label: 'Total' }, mobile: {
    key: 'sav-closed', head: 'Name',
    first: (s) => ({ title: s.name, sub: [s.type, s.holder, 'closed ' + dateStr(s.closed.date)].filter(Boolean).join(' · ') }),
    views: [
      { label: 'Paid in · Received', main: (s) => money(s.principal), sub: (s) => money(s.closed.amount), total: () => ({ main: money(paid), sub: money(got) }) },
      { label: 'Gain · XIRR', main: (s) => h('span', { class: posNeg(s.closed.amount - s.principal) }, money(s.closed.amount - s.principal)), sub: (s) => xirrCell(s), total: () => ({ main: money(got - paid) }) },
    ] }, onRow: (s) => openClosed(s), empty: 'Nothing closed yet. Open a chit on the Savings & chits tab and press “Close it” when it ends.' })));
  return wrap;
}
function openClosed(row) {
  const sv = S.data.savings.find((s) => s.id === row.id);
  const body = h('div', null, h('p', { class: 'note' }, `${sv.type} · ${sv.holder}. Closed on ${dateStr(sv.closed.date)}, received ${money(sv.closed.amount)}.${sv.closed.note ? ' ' + sv.closed.note : ''}`),
    table([{ label: 'Date', get: (e) => dateStr(e.date) }, { label: 'Amount', cls: 'r', get: (e) => money(e.amount) }], sv.entries.slice().reverse(), { empty: 'No payments recorded.' }));
  dialog(sv.name, body, canEdit() ? [
    { label: 'Delete', class: 'danger', onclick: async (c) => { if (await confirmDialog('Delete this closed account and its history? The bank entry stays as it is.')) { mutate((d) => { d.savings = d.savings.filter((x) => x.id !== sv.id); }); c(); } } },
    { label: 'Reopen', onclick: (c) => { c(); reopen(sv.name, (d) => { const t = d.savings.find((x) => x.id === sv.id); const was = t.closed; delete t.closed; removeCredits(d, was); }); } },
    { label: 'Close', onclick: (c) => c() },
  ] : [{ label: 'Close', onclick: (c) => c() }]);
}
/** A chit with a monthly schedule: this month's due, the rate if taken now and in the last month, and the whole table (folded). */
function scheduleBlock(cur) {
  const t = CS.scheduleTable(cur, S.all.asOf);
  if (!t) return [];
  const rate = (x) => (x == null ? '–' : pct(x, 1)), net = (x) => (x >= 0 ? '+' : '−') + money(Math.abs(x));
  return [
    h('p', { class: 'note' }, `Month ${t.now} of ${t.count} · due this month ${money(t.due)}`),
    t.estimated ? h('p', { class: 'note' }, `Amounts you receive (≈) are estimated: ${t.assume.members} members${t.assume.membersDefault ? ' (the number of months)' : ''} × that month's due, less the organiser's commission of ${money(t.assume.commissionAmount)} (${(t.assume.commission * 100).toFixed(2).replace(/\.?0+$/, '')}% of ${money(t.assume.value)}${t.assume.commissionDefault ? ', assumed; set it on Edit account' : ''}). Enter the real amounts in the schedule when you have them.`) : null,
    h('p', { class: 'note' }, t.rows[t.now - 1].organiser
      ? `The organiser takes the chit this month, so it is not available to you. You pay ${money(t.due)}.`
      : t.now === t.count
      ? `This is the last month: you receive ${money(t.prize)}, ${rate(t.rateLast)} a year on what you paid in.`
      : `If taken this month you receive ${money(t.prize)}, which is ${net(t.netNow)} against the ${money(t.totalDue)} you pay in over the whole chit (the remaining dues are still paid). That is ${rate(t.rateNow)} a year, against ${rate(t.rateLast)} if you wait and take it in the last month (${money(t.lastPrize)}, the XIRR on the list).`),
    h('details', { open: true }, h('summary', null, 'Monthly schedule'), table([
      { label: 'Month', get: (r) => (r.now ? r.n + ' · now' : String(r.n)) }, { label: 'Date', get: (r) => dateStr(r.date) },
      { label: 'Due', cls: 'r', get: (r) => money(r.due) }, { label: 'You receive', cls: 'r', get: (r) => (r.organiser ? 'organiser takes it' : (r.est ? '≈ ' : '') + money(r.prize)) }, { label: 'Net of all dues', cls: 'r', get: (r) => (r.organiser ? '–' : net(r.net)) }, { label: 'Return if taken (a year)', cls: 'r', get: (r) => rate(r.rate) },
    ], t.rows, { empty: '', rowClass: (r) => (r.now ? 'sch-now' : r.past ? 'sch-past' : '') })),
    h('p', { class: 'note' }, `Return if taken = (1 + ${rate(t.rateLast)}) × (that month's prize ÷ ${money(t.lastPrize)}) ^ (1 ÷ ${(t.years).toFixed(2)} years) − 1. The dues are the same whenever you take the chit, so only the prize changes; a smaller prize gives a smaller return, and the last month equals the XIRR on the list. Money received early is not assumed to earn anything elsewhere.`),
  ].filter(Boolean);
}
function openSaving(row) {
  const sv = S.data.savings.find((s) => s.id === row.id);
  const isEpf = sv.type === 'EPF';
  const list = h('div'), note = h('p', { class: 'note' }), sched = h('div');
  const draw = () => {
    const cur = S.data.savings.find((s) => s.id === sv.id);
    if (!cur) return;
    sched.replaceChildren(...scheduleBlock(cur));
    note.textContent = `${cur.type} · ${cur.holder} · balance ${money(C.savingPrincipal(cur))}` + (cur.updatedAt ? ` · last updated ${updatedOn(cur.updatedAt)} (${agoText(cur.updatedAt).toLowerCase()})` : '');
    list.replaceChildren(table(
      isEpf ? [
        { label: 'Date', get: (e) => dateStr(e.date) }, { label: 'Kind', get: (e) => e.kind },
        { label: 'Employee', cls: 'r', get: (e) => money(e.employee) }, { label: 'Employer', cls: 'r', get: (e) => money(e.employer) },
      ] : [
        { label: 'Date', get: (e) => dateStr(e.date) }, { label: 'Amount', cls: 'r', get: (e) => money(e.amount) }, { label: 'Remarks', get: (e) => e.remarks || '' },
      ],
      cur.entries.map((e, i) => ({ ...e, _i: i })).reverse(), { onRow: canEdit() ? (e) => entryForm(cur, e._i) : null, empty: 'No entries yet.' }));
  };
  draw();
  const acts = canEdit() ? [
    { label: 'Edit account', onclick: (c) => { c(); savingForm(S.data.savings.find((s) => s.id === sv.id)); } },
    ...(sv.type !== 'EPF' && sv.type !== 'PPF' ? [{ label: 'Close it', onclick: (c) => { c(); closeSaving(S.data.savings.find((s) => s.id === sv.id)); } }] : []),
    { label: 'Add entry', class: 'primary', onclick: () => entryForm(S.data.savings.find((s) => s.id === sv.id)) },   // the list stays open and updates when the entry is saved
  ] : [];
  dialog(sv.name, h('div', null, note, sv.desc ? h('p', null, sv.desc) : null, sched, list), acts);
  // an entry added or edited from this list (or anywhere else) shows up here and in the balance at once, without closing and reopening
  const off = subscribe(() => { if (!note.isConnected) { off(); return; } draw(); });
}

// ----- to claim back: money paid for a company or a friend that is still to come back -----
/** Record money coming back: pays the person's open claims oldest first. Can link a credit that is already in the bank list. */
function receivedForm(person) {
  const { data } = S, sum = CL.claimSummary(data);
  if (!sum.people.length) { toast('Nothing is waiting to come back.', 'bad'); return; }
  const first = person || sum.people[0].from;
  const credits = data.ledger.filter((e) => e.credit > 0 && !e.transferId && !(e.claimFor && e.claimFor.length)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 40);
  const accts = data.accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.holder}` }));
  const owed = (name) => (sum.people.find((p) => p.from === name) || { pending: 0 }).pending;
  formDialog({
    title: 'Money received', saveLabel: 'Save', value: { from: first, credit: '', amount: owed(first), date: C.todayISO(), acct: accts[0].value },
    fields: [
      { key: 'from', label: 'Paid back by', type: 'select', options: sum.people.map((p) => ({ value: p.from, label: `${p.from} · ${money(p.pending)} due` })), required: true,
        onInput: (el, inputs) => { if (inputs.amount && !inputs.credit.value) inputs.amount.value = owed(el.value); } },
      { key: 'credit', label: 'Is it already in your bank list?', type: 'select', options: [{ value: '', label: 'No, add it as new money received' }, ...credits.map((e) => ({ value: String(e.id), label: `${dateStr(e.date)} · ${money(e.credit)} · ${e.desc}` }))] },
      { key: 'amount', label: 'Amount (₹)', type: 'number', required: true, half: true, showIf: (v) => !v.credit, hint: 'Part payments are fine, and so is more than the claims (bills combined). The oldest claims are paid first; any extra is kept as extra, not income.' },
      { key: 'date', label: 'Date', type: 'date', required: true, half: true, showIf: (v) => !v.credit },
      { key: 'acct', label: 'Received in account', type: 'select', options: accts, required: true, showIf: (v) => !v.credit },
    ],
    onSave: (v) => {
      try {
        mutate((d) => { CL.ensureCategory(d, CAT); CL.applyRepayment(d, { from: v.from, amount: Number(v.amount), date: v.date, acct: v.acct, creditId: v.credit ? Number(v.credit) : null }); });
      } catch (e) { toast(e.message, 'bad'); return false; }
      toast('Payment recorded');
    },
  });
}

// ----- money I owe: a friend who lent you cash, a bill somebody paid for you -----
const acctOptions = (data) => data.accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.holder}` }));
/** Add money you owe. It can also come into a bank account (a credit that is not income). */
function oweForm(rec) {
  const { data } = S, accts = acctOptions(data);
  formDialog({
    title: rec ? 'Money I owe' : 'Add money I owe', saveLabel: 'Save', deleteMessage: 'Delete this record? The bank entry made for it is removed too.',
    value: rec ? { to: rec.to, amount: rec.amount, date: rec.date, note: rec.note || '' } : { to: '', amount: '', date: C.todayISO(), note: '', acct: '' },
    fields: [
      { key: 'to', label: 'Who you owe', type: 'text', required: true, suggest: () => OW.owePeople(data), hint: 'A friend, a relative, a company.' },
      { key: 'amount', label: 'Amount (₹)', type: 'number', required: true, half: true }, { key: 'date', label: 'Date', type: 'date', required: true, half: true },
      { key: 'note', label: 'What for (optional)', type: 'text' },
      ...(rec ? [] : [{ key: 'acct', label: 'Did the money come into a bank account?', type: 'select', options: [{ value: '', label: 'No, it is not in my bank (cash, or somebody paid for me)' }, ...accts.map((a) => ({ value: a.value, label: 'Yes, into ' + a.label }))], hint: 'If yes, it is added to that account as money received, but it is not counted as income.' }]),
    ],
    onSave: (v) => {
      try {
        mutate((d) => {
          if (rec) OW.editOwe(d, rec.id, { to: v.to, amount: Number(v.amount), date: v.date, note: v.note });
          else { OW.ensureCategory(d, CAT); OW.addOwe(d, { to: v.to, amount: Number(v.amount), date: v.date, note: v.note, acct: v.acct || null }); }
        });
      } catch (e) { toast(e.message, 'bad'); return false; }
      toast(rec ? 'Saved' : 'Added');
    },
    onDelete: rec && !rec.payments.length ? () => { try { mutate((d) => OW.deleteOwe(d, rec.id)); } catch (e) { toast(e.message, 'bad'); return false; } } : null,
  });
}
/** Pay somebody back: the oldest records are paid first. Can also come out of a bank account. */
function payOweForm(person) {
  const { data } = S, sum = OW.oweSummary(data);
  if (!sum.people.length) { toast('You do not owe anyone right now.', 'bad'); return; }
  const first = person || sum.people[0].to, accts = acctOptions(data);
  const owing = (name) => (sum.people.find((p) => p.to === name) || { pending: 0 }).pending;
  formDialog({
    title: 'Money paid back', saveLabel: 'Save', value: { to: first, amount: owing(first), date: C.todayISO(), acct: '' },
    fields: [
      { key: 'to', label: 'Paid to', type: 'select', options: sum.people.map((p) => ({ value: p.to, label: `${p.to} · ${money(p.pending)} owed` })), required: true,
        onInput: (el, inputs) => { inputs.amount.value = owing(el.value); } },
      { key: 'amount', label: 'Amount (₹)', type: 'number', required: true, half: true, hint: 'Part payments are fine. The oldest are paid first.' }, { key: 'date', label: 'Date', type: 'date', required: true, half: true },
      { key: 'acct', label: 'Paid from', type: 'select', options: [{ value: '', label: 'Not from my bank (cash)' }, ...accts.map((a) => ({ value: a.value, label: a.label }))], hint: 'From a bank account it is added as money paid out, but it is not counted as spending.' },
    ],
    onSave: (v) => {
      try { mutate((d) => { OW.ensureCategory(d, CAT); OW.payOwe(d, { to: v.to, amount: Number(v.amount), date: v.date, acct: v.acct || null }); }); }
      catch (e) { toast(e.message, 'bad'); return false; }
      toast('Payment recorded');
    },
  });
}

// ----- claims & dues: one compact list of what is open, a history that can be cleared -----
const cd = { view: 'open', dir: 'all', period: '6' };
const cdChips = (opts, cur, on) => h('div', { class: 'chips', role: 'group' }, opts.map(([k, l]) => h('button', { class: 'chip' + (cur === k ? ' on' : ''), type: 'button', 'aria-pressed': String(cur === k), onclick: () => on(k) }, l)));
const cutoffFor = (months) => (months === 'all' ? null : C.addMonths(C.todayISO(), -Number(months)));
/** Clear fully paid items from the tracker. The bank entries are never touched. */
function purgeForm() {
  const { data } = S, sc = CL.settledClaims(data), so = OW.settledOwes(data);
  if (!sc.length && !so.length) { toast('Nothing settled to clear yet.', 'bad'); return; }
  const count = (m) => { const cut = cutoffFor(m); return sc.filter((r) => !cut || r.settledOn < cut).length + so.filter((r) => !cut || r.settledOn < cut).length; };
  formDialog({
    title: 'Clear settled history', saveLabel: 'Clear', sub: 'Only fully paid items are cleared. Your bank entries stay exactly as they are (not counted as spending or income); they are just no longer tracked here.',
    value: { older: '12' },
    fields: [{ key: 'older', label: 'Clear items settled', type: 'select', options: [['3', 'More than 3 months ago'], ['6', 'More than 6 months ago'], ['12', 'More than a year ago'], ['all', 'All settled items']].map(([v, l]) => ({ value: v, label: `${l} (${count(v)})` })) }],
    onSave: (v) => {
      let n = 0; const cut = cutoffFor(v.older);
      mutate((d) => { n = CL.purgeSettledClaims(d, cut) + OW.purgeSettledOwes(d, cut); });
      toast(n ? `Cleared ${n} settled ${n === 1 ? 'item' : 'items'}` : 'Nothing to clear for that period');
    },
  });
}
export function claimsTab() {
  const { data } = S, sum = CL.claimSummary(data), owe = OW.oweSummary(data), paid = CL.repayments(data), mine = OW.payments(data);
  const wrap = h('div', { class: 'cd' });
  const settledN = CL.settledClaims(data).length + OW.settledOwes(data).length;
  const none = !sum.people.length && !owe.people.length && !paid.length && !mine.length && !settledN;
  const bar = h('div', { class: 'cd-bar' },
    cdChips([['open', 'Open'], ['history', 'History']], cd.view, (k) => { cd.view = k; rerender(); }),
    cdChips([['all', 'All'], ['in', 'To receive'], ['out', 'I owe']], cd.dir, (k) => { cd.dir = k; rerender(); }),
    canEdit() ? h('span', { class: 'cd-grow' }) : null,
    canEdit() ? btn('+ Money I owe', () => oweForm(), 'primary small') : null,
    canEdit() ? btn('+ Claim from a transaction', () => txnForm(), 'small') : null);
  if (none) {
    wrap.append(bar, h('div', { class: 'card' }, h('p', { class: 'empty' }, 'Nothing to claim back or to pay back yet. When you pay something that a company or a friend will repay, add the transaction and fill “Claim back from”. When you owe somebody, add it here. Neither is counted as spending or income.')));
    return wrap;
  }
  const net = sum.total - owe.total;
  wrap.append(h('div', { class: 'card cd-sum' },
    h('span', null, h('small', null, 'To receive'), h('b', { class: sum.total ? 'warn' : '' }, money(sum.total))),
    h('span', null, h('small', null, 'You owe'), h('b', { class: owe.total ? 'neg' : '' }, money(owe.total))),
    sum.people.length && owe.people.length ? h('span', null, h('small', null, 'Net'), h('b', null, (net < 0 ? '−' : '') + money(Math.abs(net)))) : null), bar);
  const showIn = cd.dir !== 'out', showOut = cd.dir !== 'in';

  if (cd.view === 'open') {
    const groups = [
      ...(showIn ? sum.people.map((p) => ({ dir: 'in', name: p.from, pending: p.pending, count: p.count, oldest: p.oldest, act: canEdit() ? ['Received', () => receivedForm(p.from)] : null,
        items: p.claims.map((c) => ({ date: c.date, text: c.desc, sub: c.received > 0 ? `${money(c.received)} of ${money(c.amount)} back` : c.cat, value: c.pending, click: canEdit() ? () => txnForm(data.ledger.find((e) => e.id === c.id)) : null })) })) : []),
      ...(showOut ? owe.people.map((p) => ({ dir: 'out', name: p.to, pending: p.pending, count: p.count, oldest: p.oldest, act: canEdit() ? ['Paid back', () => payOweForm(p.to)] : null,
        items: p.items.map((o) => ({ date: o.date, text: o.note || 'Owed to ' + p.to, sub: o.paid > 0 ? `${money(o.paid)} of ${money(o.amount)} paid` : o.creditId ? 'came into your bank' : '', value: o.pending, click: canEdit() ? () => oweForm(o) : null })) })) : []),
    ].sort((a, b) => b.pending - a.pending);
    if (!groups.length) wrap.append(h('div', { class: 'card' }, h('p', { class: 'empty' }, cd.dir === 'in' ? 'Nobody owes you anything right now.' : cd.dir === 'out' ? 'You do not owe anyone right now.' : 'All settled. Past payments are under History.')));
    else wrap.append(h('div', { class: 'card cd-list' }, groups.map((g) => h('details', { class: 'cd-p' },
      h('summary', null, h('i', { class: 'cd-dot cd-' + g.dir, title: g.dir === 'in' ? 'To receive' : 'You owe' }),
        h('span', { class: 'cd-who' }, h('b', null, g.name), h('small', { class: 'cd-meta' }, `${g.count} ${g.count === 1 ? 'item' : 'items'} · since ${dateStr(g.oldest)}`)),
        h('span', { class: 'cd-amt ' + (g.dir === 'in' ? 'warn' : 'neg') }, money(g.pending)),
        g.act ? h('button', { class: 'small', type: 'button', onclick: (e) => { e.preventDefault(); e.stopPropagation(); g.act[1](); } }, g.act[0]) : h('span')),
      g.items.map((it) => h('div', { class: 'cd-i', role: it.click ? 'button' : null, tabindex: it.click ? '0' : null, onclick: it.click || null },
        h('span', { class: 'cd-d' }, dateStr(it.date)), h('span', { class: 'cd-t' }, it.text, it.sub ? h('small', { class: 'cd-meta' }, ' · ' + it.sub) : null), h('span', { class: 'cd-amt' }, money(it.value))))))));
    return wrap;
  }

  // history: every payment made or received, newest first
  const cut = cutoffFor(cd.period);
  const events = [
    ...(showIn ? paid.map((r) => ({ dir: 'in', date: r.date, text: 'Received from ' + (r.from || 'someone'), sub: r.parts.map((x) => x.claim.desc).join(', ') + (r.extra > 0 ? ` · incl. ${money(r.extra)} extra` : ''), amount: r.amount, undo: async () => { if (await confirmDialog(`Undo this payment? ${money(r.amount)} from ${r.from} goes back to “to receive”.` + (r.linked ? ' The bank entry keeps its old category.' : ' The entry added for it is removed.'), 'Undo')) mutate((d) => CL.undoRepayment(d, r.id)); } })) : []),
    ...(showOut ? mine.map((r) => ({ dir: 'out', date: r.date, text: 'Paid back to ' + r.to, sub: r.debitId ? 'from your bank' : 'cash', amount: r.amount, undo: async () => { if (await confirmDialog(`Undo this payment? ${money(r.amount)} goes back to “you owe ${r.to}”.` + (r.debitId ? ' The bank entry made for it is removed.' : ''), 'Undo')) mutate((d) => OW.undoPayment(d, r.id)); } })) : []),
  ].filter((e) => !cut || e.date >= cut).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  wrap.append(h('div', { class: 'cd-bar' }, select2([['3', 'Last 3 months'], ['6', 'Last 6 months'], ['12', 'Last 12 months'], ['all', 'All time']], cd.period, 'Period', (v) => { cd.period = v; rerender(); }),
    h('span', { class: 'cd-grow' }), canEdit() && settledN ? btn(`Clear settled history (${settledN})`, purgeForm, 'small') : null));
  if (!events.length) wrap.append(h('div', { class: 'card' }, h('p', { class: 'empty' }, 'No payments in this period.')));
  else {
    const shownN = events.slice(0, 80);
    wrap.append(h('div', { class: 'card cd-list' }, shownN.map((e) => h('div', { class: 'cd-i cd-h', role: canEdit() ? 'button' : null, tabindex: canEdit() ? '0' : null, onclick: canEdit() ? e.undo : null },
      h('span', { class: 'cd-d' }, dateStr(e.date)), h('span', { class: 'cd-t' }, h('i', { class: 'cd-dot cd-' + e.dir }), ' ' + e.text, e.sub ? h('small', { class: 'cd-meta' }, ' · ' + e.sub) : null), h('span', { class: 'cd-amt ' + (e.dir === 'in' ? 'pos' : 'neg') }, money(e.amount))))));
    if (events.length > shownN.length) wrap.append(h('p', { class: 'note' }, `Showing the latest ${shownN.length} of ${events.length}. Narrow the period to see the rest.`));
  }
  wrap.append(h('p', { class: 'note' }, 'History is kept until you clear it. Clearing removes only the tracking of fully paid items; your bank transactions are never deleted. Tap a payment to undo it.'));
  return wrap;
}
const select2 = (opts, cur, label, on) => { const el = h('select', { class: 'month-select', 'aria-label': label, onchange: (e) => on(e.target.value) }); setOptions(el, opts.map(([v, l]) => ({ value: v, label: l })), String(cur)); return el; };
