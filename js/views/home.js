// Home: a dashboard of cards. The detail tables live on each asset screen.
import { evalAlerts, lineAlertsAuto } from '../watch.js';
import { S, mutate } from '../store.js';
import * as C from '../calc.js';
import { tapSheet, h, money, compact, pct, dateStr, monthLabel, section, stat, monthPicker, rowList, kpi, dateChip, btn, canEdit, dec, toast, dialog, icon as uiIcon, withMask } from '../ui.js';
import { strip, legend, hbars, lineChart, donut, spark, color, riskColor, needKey } from '../charts.js';
import * as R from '../risk.js';
import { usualPace, paceSentence, lineTone } from '../spendpace.js';
import { monthReport, statusOf } from '../budgetreport.js';
import { budgetLines } from '../categories.js';
import { claimSummary } from '../claims.js';
import * as N from '../needs.js';
import { pools as yearPools, yearOutlook, interestIdeas } from '../yearcover.js';
import { rateHistory, ageText } from './gold.js';
import { GROUPS } from './groupmix.js';
import { allocationBody } from './allocview.js';
import { monthPlan } from '../monthinvest.js';
import { openInfo } from '../mobilebar.js';
import { refresh as refreshPrices, agoText } from './equity.js';
import * as P from '../projector.js';
import { LINES, classPoints } from '../classes.js';
import { fitAxis } from '../axis.js';

let selMonth = null;
const rerender = () => window.dispatchEvent(new Event('rerender'));
const sgn = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + money(Math.abs(n));
const shortDate = (d) => dateStr(d).replace(/ (\d\d)(\d\d)$/, " '$2");
const sgp = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + pct(Math.abs(n), 2);
const tone = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const RISK_ORDER = ['Safe', 'Medium', 'Medium High', 'High'];


// ---------- net worth over time ----------
const NW_RANGES = [['1w', '1 week', 7], ['1m', '1 month', 1], ['3m', '3 months', 3], ['6m', '6 months', 6], ['1y', '1 year', 12]];
let nwRange = '3m', nwLine = 'all', nwMode = 'amt';
const dayMs = 86400000, isoMs = (d) => Date.parse(d + 'T00:00:00Z'), msIso = (t) => new Date(t).toISOString().slice(0, 10);
/** Net worth for every day of the chosen range: readings where they exist, straight lines in between. */
function nwDaily(pts, from, to) {
  const out = [];
  let k = 0;
  for (let t = isoMs(from); t <= isoMs(to); t += dayMs) {
    const d = msIso(t);
    while (k < pts.length - 2 && pts[k + 1].date <= d) k++;
    const a = pts[k], b = pts[Math.min(k + 1, pts.length - 1)];
    const lerp = (x, y) => { if (x == null || y == null) return null; if (d <= a.date || a === b) return x; if (d >= b.date) return y; const f = (isoMs(d) - isoMs(a.date)) / (isoMs(b.date) - isoMs(a.date)); return x + (y - x) * f; };
    const exact = pts.find((p) => p.date === d);
    out.push({ date: d, net: exact ? exact.net : lerp(a.net, b.net), assets: exact ? exact.assets : lerp(a.assets, b.assets), exact: !!exact });
  }
  return out;
}
function netWorthHistory(data, all) {
  const pts = C.netWorthPoints(data, all);
  const r = NW_RANGES.find((x) => x[0] === nwRange) || NW_RANGES[2];
  const to = all.asOf;
  const from = r[0] === '1w' ? msIso(isoMs(to) - 6 * dayMs) : C.addMonths(to, -r[2]);
  const first = pts[0].date, start = from < first ? first : from;
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Period' }, NW_RANGES.map(([k, l]) => h('button', { type: 'button', class: 'chip-btn' + (nwRange === k ? ' on' : ''), 'aria-pressed': String(nwRange === k), onclick: () => { nwRange = k; rerender(); } }, l)));
  const inRange = pts.filter((p) => p.date >= start && p.date <= to);
  const daily = inRange.filter((p) => p.src === 'daily' || p.src === 'today').length, monthly = inRange.filter((p) => p.src === 'month end').length;
  if (inRange.length < 2) return section('Net worth over time', h('div', null, chips, h('p', { class: 'empty' }, 'Not enough saved readings in this period yet.'), h('p', { class: 'note' }, `The app saves one reading each day you open it on the owner’s device, and keeps the month-end figures too. The oldest reading is ${dateStr(first)}.`)));
  const days = nwDaily(pts, start, to);
  const nets = days.map((d) => d.net), hasAssets = days.every((d) => d.assets != null);
  const long = days.length > 100;
  const labels = days.map((d) => { const dt = new Date(isoMs(d.date)); const mon = dt.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' }); return long ? `${mon} '${d.date.slice(2, 4)}` : `${dt.getUTCDate()} ${mon}`; });
  const tipLabels = days.map((d) => dateStr(d.date) + (d.exact ? '' : ' (between readings)'));
  // the four asset lines: a value for every day of the range, straight between readings, nothing before the first one
  const cpts = classPoints(data, all), clsDays = {};
  for (const l of LINES) clsDays[l.id] = lineDaily(cpts, l.id, days.map((d) => d.date));
  const have = (id) => clsDays[id].filter((v) => v > 0).length >= 2;   // a line needs two readings above zero to be drawn
  const lines = [{ id: 'net', label: 'Net worth', color: 6, values: nets }, ...LINES.map((l) => ({ ...l, values: clsDays[l.id] }))];
  const info = (ln) => { const vs = ln.values.filter((v) => v != null); if (vs.length < 2) return null; const a0 = vs[0], a1 = vs[vs.length - 1]; return { now: a1, base: a0, change: a1 - a0, ret: a0 ? (a1 - a0) / Math.abs(a0) : null, hi: Math.max(...vs), lo: Math.min(...vs), firstAt: days[ln.values.findIndex((v) => v != null)].date }; };
  const sel = nwLine === 'all' || nwLine === 'net' || lines.some((l) => l.id === nwLine) ? nwLine : 'all';
  const filters = [['all', 'Compare all'], ['net', 'Net worth'], ...LINES.filter((l) => l.id !== 'other').map((l) => [l.id, l.label]), ['other', 'Others & cash']];
  const filterBar = h('div', { class: 'chips', role: 'group', 'aria-label': 'Show' }, filters.map(([k, l]) => h('button', { type: 'button', class: 'chip-btn' + (sel === k ? ' on' : ''), 'aria-pressed': String(sel === k), onclick: () => { nwLine = k; rerender(); } }, l)));
  const modeBar = h('div', { class: 'chips', role: 'group', 'aria-label': 'Measure' }, [['pct', 'Growth %'], ['amt', 'Amount ₹']].map(([k, l]) => h('button', { type: 'button', class: 'chip-btn' + (nwMode === k ? ' on' : ''), 'aria-pressed': String(nwMode === k), onclick: () => { nwMode = k; rerender(); } }, l)));
  const shown = sel === 'all' ? lines.filter((l) => l.id === 'net' || (l.id !== 'other' && have(l.id))) : lines.filter((l) => l.id === sel);
  const shownHave = shown.filter((l) => l.id === 'net' || have(l.id));
  const title = sel === 'all' || sel === 'net' ? 'Net worth over time' : (lines.find((l) => l.id === sel) || {}).label + ' over time';
  const mover = LINES.filter((l) => l.id !== 'other' && have(l.id)).map((l) => ({ l, i: info({ values: clsDays[l.id] }) })).sort((p, q) => Math.abs(q.i.change) - Math.abs(p.i.change))[0];
  const tile = (ln) => { const i = info(ln); return i ? stat(ln.label, money(i.now), h('span', { class: tone(i.change) }, `${sgn(i.change)}${i.ret != null ? ' · ' + sgp(i.ret) : ''}`)) : stat(ln.label, '–', 'no readings yet'); };
  let stats, chart;
  if (sel === 'all') {
    stats = h('div', { class: 'stats' }, tile(lines[0]), ...LINES.filter((l) => l.id !== 'other').map((l) => tile(lines.find((x) => x.id === l.id))),
      mover ? stat('Moved the most', mover.l.label, h('span', { class: tone(mover.i.change) }, `${sgn(mover.i.change)} in ${r[1]}`)) : null);
  } else {
    const ln = lines.find((l) => l.id === sel), i = info(ln);
    const share = sel !== 'net' && i && all.totalAssets ? i.now / all.totalAssets : null;
    stats = i ? h('div', { class: 'stats' },
      stat(sel === 'net' ? 'Change in ' + r[1] : ln.label + ' now', sel === 'net' ? h('span', { class: tone(i.change) }, sgn(i.change)) : money(i.now), sel === 'net' ? (i.base ? sgp(i.change / i.base) + ' since ' + shortDate(days[0].date) : '') : h('span', { class: tone(i.change) }, `${sgn(i.change)}${i.ret != null ? ' · ' + sgp(i.ret) : ''} in ${r[1]}`)),
      stat('Highest', money(i.hi), shortDate(days[ln.values.indexOf(i.hi)].date)),
      stat('Lowest', money(i.lo), shortDate(days[ln.values.indexOf(i.lo)].date)),
      share != null ? stat('Share of your assets', pct(share, 1), 'today') : stat('Readings used', `${daily + monthly}`, `${daily} daily · ${monthly} month-end`)) : null;
  }
  if (!shownHave.length || (sel !== 'all' && sel !== 'net' && !have(sel))) {
    chart = h('p', { class: 'empty' }, sel !== 'all' && sel !== 'net' ? `No readings of ${(lines.find((l) => l.id === sel) || {}).label} in this period yet. The app now saves it every day you open it on the owner’s device, so the line builds up from today.` : 'Not enough readings in this period yet.');
  } else if (nwMode === 'pct') {
    const rawTip = (vals) => (v, si, i) => { const at = vals[si].findIndex((x) => x > 0), b = at < 0 ? 0 : vals[si][at], a = vals[si][i]; const up = a != null && b ? a - b : 0, c = up > 0 ? 'tp' : up < 0 ? 'tn' : ''; return [h('span', { class: c }, sg100(v)), ' · ', h('span', { class: c }, a != null && b ? sgn(a - b) : ''), ` (${money(a)})`]; };
    // each line as growth since its own first reading in this period: 100 = start. Lines of very different sizes can be compared.
    const idx = shownHave.map((ln) => { const at = ln.values.findIndex((v) => v > 0), base = at < 0 ? 0 : ln.values[at]; return { name: ln.label, color: ln.color, values: ln.values.map((v, i) => (v == null || !base || i < at ? null : (v / base) * 100)) }; });
    const flat = idx.flatMap((x) => x.values).filter((v) => v != null), lo = Math.min(...flat, 100), hi = Math.max(...flat, 100), padv = Math.max(1, (hi - lo) * 0.1);
    // four equal steps of a round size, with the 0% line on one of them
    const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
    let stepv = STEPS.find((x) => x * 4 >= hi - lo + 2 * padv) || 1000, yLo = Math.floor((lo - padv) / stepv) * stepv;
    while (yLo + stepv * 4 < hi + padv) { stepv = STEPS[STEPS.indexOf(stepv) + 1] || stepv * 2; yLo = Math.floor((lo - padv) / stepv) * stepv; }
    const yHi = yLo + stepv * 4;
    const sg100 = (v) => sg(v);
    const sg = (v) => { const x = v - 100; return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(1) + '%'; };
    idx.forEach((x) => { const v = [...x.values].reverse().find((q) => q != null); x.end = v == null ? '' : sg(v); });
    chart = lineChart({ labels, tipLabels, ends: true, areaAll: true, fmt: sg, tipFmt: rawTip(shownHave.map((l) => l.values)), axisFmt: (v) => { const x = Math.round(v - 100); return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x) + '%'; }, yMin: yLo, yMax: yHi, height: 260, series: idx });
  } else {
    const ser = shownHave.map((ln) => ({ name: ln.label, color: ln.color, values: ln.values }));
    if (sel === 'net' && hasAssets) ser.push({ name: 'Total assets', values: days.map((d) => d.assets), color: 2, dashed: true });
    const ax = fitAxis(ser.flatMap((x) => x.values));   // round, equal steps that fit the lines, so a small move is not squeezed along the bottom
    const tipAmt = (v, si, i) => { const vals = ser[si].values, at = vals.findIndex((x) => x > 0), b = at < 0 ? 0 : vals[at]; if (!b) return money(v); const c = v > b ? 'tp' : v < b ? 'tn' : ''; return [money(v), ' · ', h('span', { class: c }, sgn(v - b)), ' · ', h('span', { class: c }, sgp((v - b) / Math.abs(b)))]; };
    ser.forEach((x) => { const v = [...x.values].reverse().find((q) => q != null); x.end = v == null || x.dashed ? '' : compact(v); });
    chart = lineChart({ labels, tipLabels, ends: true, areaAll: true, fmt: money, tipFmt: tipAmt, yMin: ax.yMin, yMax: ax.yMax, ticks: ax.ticks, height: 260, series: ser });
  }
  const missing = LINES.filter((l) => l.id !== 'other' && !have(l.id));
  // controls sit right above the chart: period, then Growth % / Value
  const seg = (arr, cur, on, label) => h('div', { class: 'nwp-seg', role: 'group', 'aria-label': label }, arr.map(([k, l]) => h('button', { type: 'button', class: cur === k ? 'on' : '', 'aria-pressed': String(cur === k), onclick: () => on(k) }, l)));
  const ctl = h('div', { class: 'nwp-ctl' },
    seg(NW_RANGES.map(([k]) => [k, k.toUpperCase()]), nwRange, (k) => { nwRange = k; rerender(); }, 'Period'),
    seg([['pct', 'Growth %'], ['amt', 'Value (₹)']], nwMode, (k) => { nwMode = k; rerender(); }, 'Measure'));
  // one row per line: tap a row to look at that line alone, tap again for all
  const rowOf = (ln) => { const i = info(ln); if (ln.id !== 'net' && !have(ln.id)) return null; if (!i) return null; const t = tone(i.change);
    return h('button', { type: 'button', class: 'nwp-row' + (sel === ln.id ? ' on' : ''), 'aria-pressed': String(sel === ln.id), onclick: () => { nwLine = sel === ln.id ? 'all' : ln.id; rerender(); } },
      h('span', { class: 'nwp-dot', style: { background: color(ln.color) } }),
      h('span', { class: 'nwp-nm' }, h('b', null, ln.label), h('small', null, money(i.now))),
      h('span', { class: 'nwp-sp' }, spark(ln.values.filter((v) => v != null), { height: 34, width: 110, tone: ln.color })),
      h('span', { class: 'nwp-ch ' + t }, h('b', null, i.ret != null ? sgp(i.ret) : '–'), h('small', null, sgn(i.change)))); };
  const rows = h('div', { class: 'nwp-rows' }, lines.map(rowOf).filter(Boolean));
  const nwI = info(lines[0]);
  const insight = nwI && nwI.ret != null ? h('p', { class: 'nwp-insight' }, h('b', null, 'Key insight'), ` Net worth ${nwI.change >= 0 ? 'grew' : 'fell'} by ${pct(Math.abs(nwI.ret), 2)} in ${r[1]}${mover ? `; ${mover.l.label} moved the most (${sgn(mover.i.change)}).` : '.'}`) : null;
  return section(sel === 'all' ? 'Asset performance' : title, h('div', { class: 'nwp' }, ctl, chart, sel === 'all' ? null : stats, rows, insight,
    h('p', { class: 'note' }, (nwMode === 'pct' ? 'Growth % starts every line at 0 on the first day of the period, so a small line and a big one can be compared. ' : '') + `A line also rises when you put new money in, not only when prices rise. The app saves net worth and the four asset lines (shares & funds, debt & fixed income, gold, others & cash) each day you open it on the owner’s device, and fills earlier months from your month-end check-ins; where a day has no reading the line runs straight between the nearest two. ${missing.length ? 'Not enough readings yet for ' + missing.map((l) => l.label).join(', ') + ' in this period: ' : ''}${missing.length ? 'they build up from today. ' : ''}The oldest net worth reading is ${dateStr(first)}. Hover or touch the chart for any day: it shows the amount and the change since the first day of the period.`)));
}

/** A value for every given day from dated readings (`pts`, oldest first, each with `key`): straight lines between readings, nothing before the first. */
function lineDaily(pts, key, dates) {
  const ok = pts.filter((p) => Number.isFinite(p[key]));
  if (!ok.length) return dates.map(() => null);
  let k = 0;
  return dates.map((d) => {
    if (d < ok[0].date) return null;
    while (k < ok.length - 1 && ok[k + 1].date <= d) k++;
    const a = ok[k], b = ok[k + 1];
    if (!b || d >= b.date) return a[key];
    const f = (isoMs(d) - isoMs(a.date)) / (isoMs(b.date) - isoMs(a.date));
    return a[key] + (b[key] - a[key]) * f;
  });
}

/** Small round icon for the Net worth card (class says which colour). */
/** The big figure with the gold bar under the number only (not under Cr / L). */
const heroNum = (t) => { const m = /^(.*\d)(\s.*)?$/.exec(t) || [t, t, '']; return h('p', { class: 'hero-num' }, h('span', { class: 'hn-amt' }, m[1]), m[2] ? h('span', { class: 'hn-unit' }, m[2]) : null); };
const hico = (k, cls) => { const e = document.createElement('span'); e.className = 'hico ' + cls; e.setAttribute('aria-hidden', 'true'); e.append(sv('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, ...ICONS[k].map((d) => sv('path', { d })))); return e; };
let heroOpen = false; // phones: the assets / loans / XIRR rows start folded away; the choice is kept while the app is open
/** The Net worth card: its amounts (net worth, assets, loans, change) can be hidden on their own with the eye next to the title; the percentages stay visible. */
function hero(all, series, ox) { return withMask(S.nwHidden !== false, () => heroCard(all, series, ox)); }
function heroCard(all, series, ox) {
  const monthStartIso = C.monthStart(all.asOf);
  const base = series.filter((p) => p.date < monthStartIso).pop();
  const delta = base ? all.netAsset - base.value : null;
  const trend = series.slice(-14).map((p) => p.value);
  return h('section', { class: 'hero card span-12' + (heroOpen ? ' open' : '') },
    h('div', { class: 'hero-top' },
      h('div', null,
        h('p', { class: 'hero-label' }, hico('wallet', 'nw'), h('span', null, 'Net worth'),
          h('button', { type: 'button', class: 'hero-eye', title: S.nwHidden !== false ? 'Show the amounts in this card' : 'Hide the amounts in this card', 'aria-label': S.nwHidden !== false ? 'Show the amounts in this card' : 'Hide the amounts in this card', 'aria-pressed': S.nwHidden !== false ? 'true' : 'false', onclick: () => { S.nwHidden = S.nwHidden === false; window.dispatchEvent(new Event('rerender')); } }, uiIcon(S.nwHidden !== false ? 'eyeoff' : 'eye'))),
        ox && ox.xirr != null ? h('span', { class: 'hero-pill ' + tone(ox.xirr), title: 'Overall XIRR' }, `${ox.xirr >= 0 ? '▲' : '▼'} ${pct(ox.xirr, 1)}`) : null,
        heroNum(compact(all.netAsset)),
        h('p', { class: 'hero-exact' }, hico('cal', 'cal'), h('span', { class: 'hx-txt' }, h('span', { class: 'hx-amt' }, money(all.netAsset)), h('span', { class: 'hx-dot', 'aria-hidden': 'true' }, '·'), h('span', { class: 'hx-date' }, dateStr(all.asOf).replace(/ \d{4}$/, '')))),
        delta != null ? h('p', { class: 'hero-delta ' + tone(delta) }, h('span', { class: 'dpill' }, `${delta >= 0 ? '▲' : '▼'} ${money(Math.abs(delta))}`), h('span', { class: 'dtxt' }, `since ${dateStr(base.date).replace(/ \d{4}$/, '')}`)) : null),
      h('div', { class: 'hero-right' },
        spark(trend, { width: 150, height: 44, tone: 2 }),
        h('dl', { class: 'hero-side' },
          h('div', null, h('dt', null, hico('db', 'assets'), h('span', null, 'Assets')), h('dd', null, compact(all.totalAssets))),
          h('div', null, h('dt', null, hico('loan', 'loans'), h('span', null, 'Loans')), h('dd', null, compact(all.liabTotal))),
          ox && ox.xirr != null ? h('div', { title: `Yearly return counting when each rupee went in, over gold, bonds, deposits, lending, EPF/PPF, shares, funds and anything you closed. Covers ${pct(ox.coverage, 0)} of your assets.` }, h('dt', null, hico('chart', 'xirr'), h('span', null, 'Overall XIRR')), h('dd', { class: tone(ox.xirr) }, pct(ox.xirr, 1))) : null,
          ox && ox.xirrNoPf != null && Math.abs(ox.xirrNoPf - ox.xirr) > 0.002 ? h('div', { title: 'The same, leaving out EPF and PPF, which are long, steady savings.' }, h('dt', null, hico('shield', 'nopf'), h('span', null, 'Without EPF/PPF')), h('dd', { class: tone(ox.xirrNoPf) }, pct(ox.xirrNoPf, 1))) : null,
          null)),
    // Phones only (the browser always shows the rows): fold the four figures away until asked for.
    h('button', { type: 'button', class: 'hero-more', 'aria-expanded': String(heroOpen), onclick: (e) => {
      const b = e.currentTarget, sec = b.closest('.hero'); heroOpen = !sec.classList.contains('open');
      sec.classList.toggle('open', heroOpen); b.setAttribute('aria-expanded', String(heroOpen));
    } }, h('span', { class: 'hm-closed' }, 'Assets, loans & XIRR'), h('span', { class: 'hm-open' }, 'Hide details'),
      sv('svg', { viewBox: '0 0 24 24', class: 'hm-chev', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, sv('path', { d: 'M6 9l6 6 6-6' })))));
}

const isEtf = (x) => x.assetClass && x.assetClass !== 'equity';
/** Shares, ETFs and funds as three groups with one total. */
function marketGroups(all) {
  const mk = (name, items) => {
    const priced = items.filter((x) => x.day != null);
    const day = priced.reduce((a, x) => a + x.day, 0), base = priced.reduce((a, x) => a + x.current - x.day, 0);
    const invested = items.reduce((a, x) => a + x.invested, 0), current = items.reduce((a, x) => a + x.current, 0);
    return { name, count: items.length, invested, current, gain: current - invested, ret: invested ? (current - invested) / invested : 0, day, dayPct: base ? day / base : 0, hasDay: priced.length > 0 };
  };
  const rows = [mk('Shares', all.stocks.items.filter((x) => !isEtf(x))), mk('ETFs', all.stocks.items.filter(isEtf)), mk('Mutual funds', all.mf.items)].filter((r) => r.count);
  const total = mk('Total', all.stocks.items.concat(all.mf.items));
  return { rows, total };
}

const mqDesk = () => window.matchMedia('(min-width: 900px)').matches;
const closeTiles = () => document.querySelectorAll('.kpi.open').forEach((k) => k.classList.remove('open'));
if (!window.__tileClose) {
  window.__tileClose = true;
  document.addEventListener('click', (e) => { document.querySelectorAll('.kpi.open').forEach((k) => { if (!k.contains(e.target)) k.classList.remove('open'); }); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTiles(); });
}
/** A summary tile. On a computer it opens a drop-down with the detail; on a phone it opens a bottom sheet (when it has one) or goes to the page. */
function tile(label, value, sub, { tone: t = '', href = null, pop = null, right = false, sheet = null } = {}) {
  const el = kpi(label, value, sub, { tone: t });
  el.classList.add('tap'); el.tabIndex = 0; el.setAttribute('role', pop ? 'button' : 'link');
  const go = () => {
    if (pop && mqDesk()) { const open = !el.classList.contains('open'); closeTiles(); el.classList.toggle('open', open); el.setAttribute('aria-expanded', String(open)); }
    else if (sheet) sheet();
    else if (href) location.hash = href;
  };
  el.addEventListener('click', (e) => { if (!e.target.closest('.kpi-pop')) go(); });
  el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('.kpi-pop')) { e.preventDefault(); go(); } });
  if (pop) { el.classList.add('has-pop'); if (right) el.classList.add('pop-right'); el.append(h('span', { class: 'kpi-caret', 'aria-hidden': 'true' }, '▾'), h('div', { class: 'kpi-pop' }, pop)); }
  return el;
}

/** The pieces of the investable balance, one line each: bank, cash in hand, interest still to come, chits still to pay and the projected expenses. */
function investableBody(m) {
  const mand = m.mandatory, pr = m.proj;
  return h('div', null,
    rowList([
      { title: 'Bank balance', sub: m.banks.length ? m.banks.map((a) => a.name).join(', ') : 'no bank account', value: money(m.bank) },
      { title: 'Cash in hand', sub: m.wallets.length ? m.wallets.map((w) => w.name).join(', ') : 'no wallet or cash account marked', value: money(m.cash) },
      { title: 'Interest income still expected', sub: m.pend && m.pend.notInBank > 0 ? `not received yet ${money(m.interest - m.pend.notInBank)} + Income Bond not in the bank yet ${money(m.pend.notInBank)}` : 'income not received yet, from This month in detail', value: h('span', { class: 'pos' }, '+ ' + money(m.interest)) },
      { title: 'Pending mandatory investments', sub: `${mand.pending.length} chit${mand.pending.length === 1 ? '' : 's'} and gold chit${mand.pending.length === 1 ? '' : 's'} not paid yet`, value: '− ' + money(mand.total) },
      { title: 'Expenses still to come', sub: h('i', null, `projected: ${pr.left} day${pr.left === 1 ? '' : 's'} left at the pace so far, no rent`), value: h('i', { class: 'neg' }, '− ' + money(pr.total)) },
      { title: 'Investable balance', value: h('b', { class: m.current >= 0 ? 'inv' : 'neg', style: { fontStyle: 'italic' } }, money(m.current)), sub: h('i', null, 'italic: it includes projected expenses') },
    ]),
    h('p', { class: 'note' }, 'Bank balance + cash in hand + interest still expected (income not received yet in This month in detail, plus Income Bond not in the bank yet) − pending mandatory investments − projected expenses. Mark an account as a wallet in its settings (or name it wallet or cash) to count it as cash in hand.'));
}
/** What went into each asset class this month against what the plan says is needed. */
function investedBody(m) {
  const cls = (c) => { try { return P.classOf(c).label; } catch (e) { return c; } };
  const rows = m.rows.map((r) => ({
    title: r.name, sub: `${cls(r.cls)} · ${r.priority != null ? 'P' + r.priority + ' · ' : ''}${r.fixed ? 'fixed' : Math.round(r.share * 100) + '% of the month'} · needed ${money(r.target)}`,
    value: h('span', { class: r.done > 0.5 ? 'pos' : '' }, money(r.done)),
    valueSub: r.over > 0.5 ? h('span', { class: 'warn' }, `${money(r.over)} over`) : r.left > 0.5 ? h('span', { class: 'neg' }, `${money(r.left)} to go`) : '✓ done',
  })).concat(m.unplanned.map((u) => ({ title: cls(u.cls), sub: 'not in your plan', value: h('span', { class: 'pos' }, money(u.done)) })));
  const needed = m.rows.reduce((a, r) => a + r.target, 0);
  return h('div', null,
    h('div', { class: 'trio' },
      h('div', null, h('span', { class: 'mini-title' }, 'Invested so far'), h('b', { class: 'pos' }, money(m.done))),
      h('div', null, h('span', { class: 'mini-title' }, 'Plan needs'), h('b', null, money(needed))),
      h('div', null, h('span', { class: 'mini-title' }, 'Still to go'), h('b', { class: m.stillToInvest > 0.5 ? 'neg' : 'pos' }, money(m.stillToInvest)))),
    m.rows.length || m.unplanned.length ? rowList(rows) : h('p', { class: 'empty' }, 'Nothing invested yet this month, and no plan lines to compare with.'),
    h('p', { class: 'note' }, `Invested comes from bank entries and asset records of ${monthLabel(m.month, true)}. “Needed” is the month’s income less its spending (${money(m.investable)}), shared out by the priority, fixed amount or share set on each Wealth outlook plan line${m.hasPlan ? '' : ' (no live plan yet, so standard assumptions are used)'}.`));
}
/** Both Investable balance cards open this: how it is worked out (first), and what was invested this month by asset class. */
function showInvestable(m, start = 'calc') {
  let tab = start;
  const body = h('div');
  const draw = () => {
    const seg = h('nav', { class: 'seg', 'aria-label': 'Investable balance' }, [['calc', 'How it is calculated'], ['done', 'Invested this month']].map(([k, l]) => h('a', { href: 'javascript:void 0', class: tab === k ? 'on' : '', 'aria-selected': String(tab === k), onclick: (e) => { e.preventDefault(); tab = k; draw(); } }, l)));
    body.replaceChildren(seg, tab === 'calc' ? investableBody(m) : investedBody(m));
  };
  draw();
  dialog('Investable balance · ' + monthLabel(m.month), body, [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}
const investSub = (m) => h('span', null, `invested so far ${money(m.done)} this month · tap for working`);
/** The remaining amount uses projected expenses, so it is shown in italics. */
const blueTile = (el) => { el.classList.add('blue'); el.setAttribute('role', 'button'); return el; };
const italicValue = (el) => { const v = el.querySelector('.kpi-value'); if (v) v.style.fontStyle = 'italic'; return el; };

// ----- the four summary cards: icon + label, a large amount, a quiet line, and one small extra per card (trend, progress or a hint) -----
const SVGNS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
const ICONS = {
  db: ['M3 5c0 1.66 4.03 3 9 3s9-1.34 9-3-4.03-3-9-3-9 1.34-9 3z', 'M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5', 'M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3'],
  up: ['M22 7l-8.5 8.5-5-5L2 17', 'M16 7h6v6'],
  down: ['M22 17l-8.5-8.5-5 5L2 7', 'M16 17h6v-6'],
  cal: ['M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M16 3v4M8 3v4M4 11h16'],
  loan: ['M3 7h18v10H3z', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', 'M6.5 10v.01M17.5 14v.01'],
  chart: ['M3 3v18h18', 'M7 15l4-4 3 3 5-6'],
  shield: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M9 12l2 2 4-4'],
  alert: ['M12 3.5l9.5 16.5h-19z', 'M12 10v4.5M12 17.2v.01'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7.5V12l3 2'],
  bank: ['M3 10l9-6 9 6', 'M5 10v8M9.5 10v8M14.5 10v8M19 10v8', 'M3 20.5h18'],
  receipt: ['M6 3h12a1 1 0 0 1 1 1v17l-3-2-2 2-2-2-2 2-2-2-3 2V4a1 1 0 0 1 1-1z', 'M9 8h6M9 12h6'],
  coins: ['M12 3.5c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z', 'M4 6.5v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5', 'M4 11.5v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5'],
  chev: ['M6 9l6 6 6-6'],
  bell: ['M6 9a6 6 0 0 1 12 0c0 6 2 7.5 2 7.5H4S6 15 6 9z', 'M10 20a2 2 0 0 0 4 0'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  undo: ['M9 14L4 9l5-5', 'M4 9h10a6 6 0 0 1 0 12h-3'],
  wallet: ['M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1', 'M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4'],
};
const icon = (k) => sv('svg', { viewBox: '0 0 24 24', class: 'kt-svg', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, ...ICONS[k].map((d) => sv('path', { d })));
// A small decorative trend line (it shows direction only; it is not drawn from data).
const TREND = { up: 'M2,28 L12,22 L20,25 L30,15 L38,19 L48,10 L58,14 L68,6 L78,9 L88,3', down: 'M2,6 L10,10 L18,8 L26,14 L34,12 L44,20 L54,18 L64,25 L72,22 L88,30' };
let trendId = 0;
function trend(dir) {
  const id = 'kt-g' + (++trendId), d = TREND[dir];
  const end = d.split(' ').pop().slice(1).split(',').map(Number);
  return sv('svg', { viewBox: '0 0 92 34', class: 'kt-spark kt-' + dir, 'aria-hidden': 'true', width: '92', height: '34' },
    sv('defs', {}, sv('linearGradient', { id, x1: '0', y1: '0', x2: '0', y2: '1' }, sv('stop', { offset: '0', 'stop-color': 'currentColor', 'stop-opacity': '.22' }), sv('stop', { offset: '1', 'stop-color': 'currentColor', 'stop-opacity': '0' }))),
    sv('path', { d: d + ' L88,34 L2,34 Z', fill: `url(#${id})`, stroke: 'none' }),
    sv('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
    sv('path', { d: dir === 'up' ? `M${end[0] - 7},${end[1] - 0.5} L${end[0]},${end[1]} L${end[0] - 0.5},${end[1] + 7}` : `M${end[0] - 7},${end[1] + 0.5} L${end[0]},${end[1]} L${end[0] - 0.5},${end[1] - 7}`, fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}
/** Give a summary tile the card layout: icon and label on top, the amount (with an optional trend line beside it), then what the card adds. Data, handlers and pop-ups are the tile's own. */
function dress(el, { kind, ico, trendDir = null, extra = [], foot = [] }) {
  const label = el.querySelector('.kpi-label'), value = el.querySelector('.kpi-value'), sub = el.querySelector('.kpi-sub');
  el.classList.add('kt', 'kt-' + kind);
  const head = h('div', { class: 'kt-head' }, h('span', { class: 'kt-ico' }, icon(ico)));
  el.insertBefore(head, label); head.append(label);
  const row = h('div', { class: 'kt-row' });
  el.insertBefore(row, value); row.append(value);
  if (trendDir) row.append(h('span', { class: 'kt-trend' }, trend(trendDir)));
  let at = row;
  for (const x of extra) { if (!x) continue; at.after(x); at = x; }   // between the amount and the quiet line (the budget bar)
  if (sub) { at.after(sub); at = sub; }
  for (const x of foot) { if (!x) continue; at.after(x); at = x; }    // after it (the "tap" hint)
  return el;
}

function tiles(all, data, mc, plan) {
  const mk = marketGroups(all), gd = all.gold.day;
  const dayAll = mk.total.day + (gd ? gd.total : 0);
  const anyDay = mk.total.hasDay || !!gd;
  const baseAll = (mk.total.dayPct ? mk.total.day / mk.total.dayPct : 0) + (gd ? all.gold.value - gd.total : 0);
  const dayPctAll = baseAll ? dayAll / baseAll : 0;
  const spent = mc.totalSpent;
  const budget = mc.budget, used = budget ? spent / budget : 0;   // same budget and same spending as This month in detail (yearly pools included)
  const bar = budget ? h('div', { class: 'kt-barrow' }, h('div', { class: 'kt-bar', role: 'img', 'aria-label': `${pct(used, 0)} of the budget spent` }, h('i', { style: { width: Math.min(100, Math.max(2, used * 100)).toFixed(1) + '%' } })), h('b', { class: 'kt-pctl' }, pct(used, 0))) : null;
  const spentSub = h('span', { class: 'kt-one' }, (budget ? `${pct(used, 0)} of ${money(budget)} budget` : 'no budget income yet') + (mc.poolSpent > 0.5 ? ` · incl. ${money(mc.poolSpent)} yearly pools` : '') + (mc.notCounted > 0 ? ` · ${money(mc.notCounted)} not counted` : ''));
  const earnPerDay = all.cfTotal.perDay;
  return h('div', { class: 'kpis kpis-home span-12' },
    plan ? blueTile(italicValue(dress(tile('Investable balance', money(plan.current), h('span', null, `Invested so far ${money(plan.done)} this month`), { tone: plan.current >= 0 ? 'inv' : 'neg', sheet: () => showInvestable(plan) }), { kind: 'invest', ico: 'db' })))
      : dress(tile('Net monthly inflow', money(all.netMonthly), h('span', null, `${money(all.cfTotal.perMonth)} earned `, all.loans.monthlyInterest > 0 ? h('span', { class: 'neg' }, `− ${money(all.loans.monthlyInterest)} loan interest`) : '− ₹ 0 loan interest'), { tone: tone(all.netMonthly), href: '#/fixed/loans' }), { kind: 'invest', ico: 'db' }),
    dress(tile('Earning every day', money(earnPerDay), h('span', null, `${money(earnPerDay - all.loans.monthlyInterest / 30)} after `, h('span', { class: 'neg' }, `${money(all.loans.monthlyInterest / 30)} loan interest`)), { tone: 'pos', href: '#/fixed', pop: h('div', null, earningBody(all, false), h('p', null, h('a', { href: '#/fixed' }, 'Open Fixed income'))), sheet: () => openInfo('Earning every day', h('div', null, earningBody(all, true), h('p', null, h('a', { href: '#/fixed' }, 'Open Fixed income')))) }), { kind: 'earn', ico: 'up', trendDir: earnPerDay > 0 ? 'up' : null }),
    dress(tile('Markets today', anyDay ? sgn(dayAll) : '–', anyDay ? `${sgp(dayPctAll)} · shares, funds, ETFs, gold` : 'refresh prices to see', { tone: anyDay ? tone(dayAll) : '', href: '#/equity', pop: h('div', null, todayBody(all, (href) => { closeTiles(); location.hash = href; }), h('p', null, h('a', { href: '#/equity' }, 'Open Shares & funds'))), sheet: () => { const dlg = openInfo('Markets today', h('div', null, todayBody(all, (href) => { dlg.close(); location.hash = href; }), h('p', null, h('a', { href: '#/equity' }, 'Open Shares & funds')))); } }), { kind: anyDay ? (dayAll < 0 ? 'down' : 'up') : 'flat', ico: anyDay && dayAll < 0 ? 'down' : 'up', trendDir: anyDay && Math.abs(dayAll) > 0 ? (dayAll < 0 ? 'down' : 'up') : null }),
    dress(tile('Spent this month', money(spent), spentSub, { tone: budget && spent > mc.totalReceived ? 'neg' : '', href: '#/flow', pop: spentBody(mc, spent), right: true }), { kind: 'spent', ico: 'wallet', extra: [bar] }));
}

/** Short expense summary for the drop-down. */
function spentBody(mc, spent) {
  const top = mc.spend.filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 5);
  return h('div', null,
    h('p', { class: 'mini-title' }, 'Biggest spends so far'),
    top.length ? rowList(top.map((x) => ({ title: x.name, value: money(x.amount), valueSub: spent ? pct(x.amount / spent, 0) : null }))) : h('p', { class: 'empty' }, 'No expenses recorded this month.'),
    h('p', { class: 'summary-line' }, 'Spent ', h('b', null, money(spent)), mc.budget ? ' of ' + money(mc.budget) + ' budget · left ' : null, mc.budget ? h('b', { class: tone(mc.budget - spent) }, sgn(mc.budget - spent)) : null),
    mc.notCounted > 0 ? h('p', { class: 'note' }, `${money(mc.notCounted)} (${mc.lines.filter((o) => !o.counted && o.amount > 0.5).map((o) => o.name).join(', ')}) is not counted here. Open “What counts” under This month in detail to change it.`) : null,
    h('p', null, h('a', { href: '#/flow' }, 'See where it went')));
}

/** Money you are waiting for this month, and anything overdue. */
/** A monthly income line that keeps showing as pending: mark it received for the month, or remove it. */
function fixIncome(name, month) {
  const m = (S.data.manualMonthlyIncome || []).find((x) => x.name === name);
  if (!m) return;
  const marked = (m.paidMonths || []).includes(month);
  dialog(name, h('p', null, marked ? `Marked as received for ${monthLabel(month, true)}. If that was a mistake, mark it not received.` : `Expected ${money(m.amount)} each month. Mark it received for ${monthLabel(month, true)}, or remove it if you no longer expect it.`), [
    { label: 'Remove it for good', class: 'danger', onclick: (c) => { mutate((d) => { d.manualMonthlyIncome = d.manualMonthlyIncome.filter((x) => x.name !== name); }); c(); } },
    marked
      ? { label: 'Not received', class: 'primary', onclick: (c) => { mutate((d) => { const t = d.manualMonthlyIncome.find((x) => x.name === name); t.paidMonths = (t.paidMonths || []).filter((x) => x !== month); }); c(); } }
      : { label: 'Received this month', class: 'primary', onclick: (c) => { mutate((d) => { const t = d.manualMonthlyIncome.find((x) => x.name === name); t.paidMonths = [...new Set([...(t.paidMonths || []), month])]; }); c(); } },
    { label: 'Close', onclick: (c) => c() },
  ]);
}
/**
 * Current month: the payments behind a lending income line, each marked received or not received.
 * They are the very marks on Money to receive (Fixed income), so a change here shows there and the other way round. Only the owner can change them.
 */
function lendingPayments(name, month) {
  const body = h('div', { class: 'ax-sheet' });
  const draw = () => {
    const line = C.monthCashflow(S.data, S.all, month).income.find((x) => x.name === name), pays = (line && line.payments) || [];
    const got = pays.filter((p) => p.received).reduce((a, p) => a + p.amount, 0);
    const dup = (n) => pays.filter((p) => p.name === n).length > 1;
    const mark = (p) => {
      try { mutate((d) => { const r = (d.receivables || []).find((x) => x.id === p.id); if (!r) return; if (p.received) C.markNotReceivedOn(r, S.all.asOf); else C.markReceivedOn(r, S.all.asOf); }); } catch (e) { toast(e.message); return; }
      draw();
    };
    body.replaceChildren(
      h('p', { class: 'ax-sheet-sum' }, h('b', null, money(got)), ` received of ${money(line ? line.expected : 0)} expected`),
      h('p', { class: 'mini-title' }, 'Each payment you expect'),
      rowList(pays.map((p, i) => ({
        title: dup(p.name) ? `${p.name} · loan ${pays.filter((q, j) => j <= i && q.name === p.name).length}` : p.name,
        sub: p.received ? h('span', { class: 'pos' }, 'Received' + (p.lastReceived ? ' ' + shortDate(p.lastReceived) : '')) : 'Due ' + shortDate(p.due),
        value: money(p.amount),
        valueSub: canEdit() ? h('button', { type: 'button', class: 'small', style: { whiteSpace: 'nowrap', marginTop: '4px' }, onclick: () => mark(p) }, p.received ? 'Not received' : 'Mark received') : null,
      })), { empty: 'No payment is expected this month.' }),
      h('p', { class: 'note' }, 'Only these marks count towards Received. They are the same marks as Money to receive on Fixed income, so a change here shows there too.'));
  };
  draw();
  const title = name + ' · ' + monthLabel(month, true);
  if (window.matchMedia('(max-width: 700px)').matches) openInfo(title, body);
  else dialog(title, body, [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}
/** Which bonds still have interest to come this month, with the amount and day each is due. */
function pendingBonds(bonds, month) {
  const list = bonds.slice().sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  const pend = list.filter((b) => b.pending > 0.5), got = list.filter((b) => b.received > 0.5);
  let tab = 'pending';
  const body = h('div');
  const draw = () => {
    const seg = h('nav', { class: 'seg', 'aria-label': 'Pending or received' }, [['pending', `Pending (${pend.length})`], ['received', `Received (${got.length})`]].map(([k, l]) => h('a', { href: 'javascript:void 0', class: tab === k ? 'on' : '', 'aria-selected': String(tab === k), onclick: (e) => { e.preventDefault(); tab = k; draw(); } }, l)));
    const rows = tab === 'pending'
      ? pend.map((b) => ({ title: b.name, sub: `${b.holder ? b.holder + ' · ' : ''}due ${shortDate(b.due)}`, value: h('span', { class: 'warn' }, money(b.pending)), valueSub: `not due yet` }))
      : got.map((b) => ({ title: b.name, sub: `${b.holder ? b.holder + ' · ' : ''}due ${shortDate(b.due)}`, value: h('span', { class: 'pos' }, money(b.received)), valueSub: `due date passed` }));
    body.replaceChildren(seg,
      rows.length ? rowList(rows) : h('p', { class: 'empty' }, tab === 'pending' ? 'Nothing pending: every bond due this month has passed its due date.' : 'No bond has reached its due date yet this month.'),
      h('p', { class: 'note' }, 'Interest for the real days in the month, after TDS. A bond is received once its due date has come; bank entries are not used here because they often come late or several together.'));
  };
  draw();
  dialog('Bond interest, ' + monthLabel(month, true), body, [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}
/** Current month: bond interest due so far against what the bank has credited under Income Bond, in total (nothing is matched bond by bond). */
function bankGapDialog(g) {
  const dueRows = g.dueBonds.map((b) => ({ title: b.name, sub: `${b.holder ? b.holder + ' · ' : ''}due ${shortDate(b.due)}`, value: money(b.expected) }));
  const credRows = g.credits.map((c) => ({ title: c.desc || 'Bank credit', sub: shortDate(c.date), value: h('span', { class: 'pos' }, money(c.amount)) }));
  dialog('Bond interest and the bank, ' + monthLabel(C.monthKey(S.all.asOf), true), h('div', null,
    h('div', { class: 'trio' }, h('div', null, h('span', { class: 'mini-title' }, 'Due so far'), h('b', null, money(g.due))), h('div', null, h('span', { class: 'mini-title' }, 'In the bank'), h('b', null, money(g.credited))),
      h('div', null, h('span', { class: 'mini-title' }, g.gap >= 0 ? 'Not in bank' : 'Bank has more'), h('b', { class: g.short ? 'warn' : 'pos' }, money(Math.abs(g.gap))))),
    h('h4', { style: { margin: '10px 0 4px' } }, 'Due so far'), dueRows.length ? rowList(dueRows) : h('p', { class: 'empty' }, 'Nothing yet.'),
    h('h4', { style: { margin: '10px 0 4px' } }, 'Bank credits under Income Bond'), credRows.length ? rowList(credRows) : h('p', { class: 'empty' }, 'No Income Bond credit in the bank this month.'),
    h('p', { class: 'note' }, 'Home counts a bond as received once its due date has passed. This is a cross-check of the totals for this month only: what is due so far against everything the bank credited as Income Bond. No credit is tied to a particular bond. ' + (g.short ? 'The difference is either not credited yet, or its bank entry has not been made. ' : 'The difference is small, so nothing is flagged. ') + 'A difference under ₹' + C.BANK_TOLERANCE + ' is ignored. It is not added to the totals above.')),
  [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}
/** A card the person can tap for the working behind a figure. */
const tapStat = (label, val, sub, cls, onClick) => h('div', { class: 'stat tappable', role: 'button', tabindex: '0', onclick: onClick, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } },
  h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value ' + (cls || '') }, val), h('div', { class: 'stat-sub' }, sub));
const detail = (title, rows, notes) => dialog(title, h('div', null, rows.length ? rowList(rows) : h('p', { class: 'empty' }, 'Nothing to show.'), ...notes.map((n) => h('p', { class: 'note' }, n))), [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);

/** Chit and gold chit payments for the month: Pending first, then Received (paid this month). Any payment this month counts, since the amount can change. */
function mandatoryDialog(mand) {
  let tab = 'pending';
  const body = h('div');
  const kindText = (r) => `${r.kind === 'gold' ? 'Gold chit' : 'Chit'}${r.duration ? ` · ${r.count} of ${r.duration} payments` : ''}`;
  const draw = () => {
    const seg = h('nav', { class: 'seg', 'aria-label': 'Pending or received' }, [['pending', `Pending (${mand.pending.length})`], ['received', `Received (${mand.done.length})`]].map(([k, l]) => h('a', { href: 'javascript:void 0', class: tab === k ? 'on' : '', 'aria-selected': String(tab === k), onclick: (e) => { e.preventDefault(); tab = k; draw(); } }, l)));
    const rows = tab === 'pending'
      ? mand.pending.map((r) => ({ title: r.name, sub: `${kindText(r)} · took ${money(r.last)} last month`, value: h('span', { class: 'warn' }, money(r.pending)) }))
      : mand.done.map((r) => ({ title: r.name, sub: `${kindText(r)}${r.last > 0 ? ' · last month ' + money(r.last) : ''}`, value: h('span', { class: 'pos' }, money(r.paid)), valueSub: 'paid this month' }));
    body.replaceChildren(seg,
      rows.length ? rowList(rows) : h('p', { class: 'empty' }, tab === 'pending' ? 'Every running chit has a payment this month.' : 'No chit has been paid yet this month.'),
      h('p', { class: 'note' }, 'A chit counts as paid once anything is paid into it this month, because the amount can change every month. Pending shows what it took last month. Gold chits run for the number of months set on Gold & others → Gold chits (11 by default); chits use their tenure.'));
  };
  draw();
  dialog('Chit payments, ' + monthLabel(C.monthKey(S.all.asOf), true), body, [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}

/** Where this month's money stands: what came in, what is already promised (chits), what will be spent, and what that leaves to invest. */
function investCard(data, all, planIn) {
  let m = planIn;
  if (!m) { try { m = monthPlan(data, all, P.cfg(data).outlooks); } catch (e) { return null; } }
  const mand = m.mandatory, pr = m.proj;
  const incomeNote = m.planIn > m.actualIn ? 'expected' : 'received';
  const showIncomeAdded = () => detail('Investable income added, ' + monthLabel(m.month, true), [
    { title: 'Money in this month', sub: `the higher of ${money(m.actualIn)} received so far and ${money(m.planIn)} the plan expects (${incomeNote})`, value: money(m.income) },
    { title: 'Money out this month', sub: `the higher of ${money(m.actualOut)} paid so far and ${money(m.planOut)} the plan expects (expenses, EMI, tax, yearly bills)`, value: '− ' + money(m.spend) },
    { title: 'Investable income added', sub: 'what is left to invest from this month’s money', value: h('b', { class: 'inv' }, money(m.investable)) },
  ], ['EPF is not counted: it goes straight to the EPF account and never reaches the bank.', 'This is the month’s income, not the bank balance. The bank balance is used for “Current investable amount” below.']);
  const showMandatory = () => mandatoryDialog(mand);
  const showSpend = () => detail('Expenses still to come this month', pr.rows.map((r) => ({ title: r.name, sub: `${money(r.spent)} spent in ${pr.days} day${pr.days === 1 ? '' : 's'} = ${money(r.perDay)} a day × ${pr.left} days left`, value: h('i', { class: 'neg' }, '− ' + money(r.more)) })),
    ['Projected from the Spent column in “This month in detail”: regular spending only. Rent, clothes, entertainment, vacation, gifts, EMI and tax are not projected.']);
  const showCurrent = () => showInvestable(m);
  return section('Investing this month · ' + monthLabel(m.month), h('div', null,
    h('div', { class: 'stats' },
      tapStat('Investable income added this month', money(m.investable), `${money(m.income)} in − ${money(m.spend)} out · tap for working`, 'inv', showIncomeAdded),
      tapStat('Pending mandatory investments (approx.)', money(mand.total), mand.pending.length ? `${mand.pending.length} chit${mand.pending.length === 1 ? '' : 's'} not paid yet this month${mand.done.length ? ', ' + mand.done.length + ' paid' : ''} · chits and gold chits` : (mand.done.length ? `all ${mand.done.length} paid this month · chits and gold chits` : 'no chits running · chits and gold chits'), mand.total > 0.5 ? 'warn' : '', showMandatory),
      tapStat('Expenses still to come (projected)', h('i', { class: 'neg' }, '− ' + money(pr.total)), h('i', null, `${pr.left} day${pr.left === 1 ? '' : 's'} left · regular spending, no rent`), '', showSpend),
      tapStat('Investable balance', h('i', null, money(m.current)), investSub(m), m.current >= 0 ? 'inv' : 'neg', showCurrent)),
    m.current < 0 ? h('p', { class: 'note warn' }, `The bank is short by ${money(-m.current)} for what is still expected this month.`) : null,
    h('h4', { style: { margin: '12px 0 4px' } }, 'Where the current investable amount can go'),
    m.current > 0.5 ? rowList([
      mand.chits > 0.5 ? { title: 'Chits', sub: 'already set aside, from last month', value: money(mand.chits) } : null,
      mand.gold > 0.5 ? { title: 'Gold chits', sub: 'already set aside, from last month', value: money(mand.gold) } : null,
      m.goldWanted > 0.5 ? { title: 'Gold', sub: 'what you bought last month, less this month so far', value: money(m.goldWanted) } : null,
      ...m.alloc.filter((r) => r.amount > 0.5).map((r) => ({ title: r.name, sub: m.rules ? `${P.classOf(r.cls).label} · ${r.priority != null ? 'priority ' + r.priority : 'no priority'}${r.fixed ? ' · fixed amount' : ''}${r.extra > 0.5 ? ' · includes ' + money(r.extra) + ' left over' : ''}` : `${P.classOf(r.cls).label} · ${Math.round(r.share * 100)}% of the rest, by your plan`, value: h('span', { class: 'inv' }, money(r.amount)) })),
    ].filter(Boolean)) : h('p', { class: 'empty' }, 'Nothing is free to invest right now.'),
    m.current > 0.5 && !m.hasLines ? h('p', { class: 'note' }, 'Make a plan under Wealth outlook to split the rest.') : null,
    h('p', { class: 'note' }, m.rules ? 'The amount is shared out by the priority, fixed amount or share set on each plan line (Wealth outlook), after chits already set aside. Money left over after every line goes to the last one. Figures are approximate.' : 'Gold and chits come from what actually happened. The rest of the amount is split by the shares of your plan lines. Figures are approximate.'),
    h('p', null, h('a', { href: '#/projector' }, 'Open Wealth outlook'))));
}

/** When prices were last fetched, and a button that fetches shares, ETFs, funds and gold again (the same refresh as Shares & funds). */
function refreshBar() {
  const upd = S.data.settings.pricesUpdatedAt, ms = upd ? Date.now() - new Date(upd).getTime() : null, stale = ms == null || ms > 864e5;
  return h('div', { class: 'price-bar inline mk-refresh' },
    h('span', { class: 'stamp' + (stale ? ' warn' : ''), title: upd ? 'Prices ' + new Date(upd).toLocaleString('en-IN') : '' }, stale ? '⚠ ' : '', ms == null ? 'Prices not fetched yet' : 'Prices updated ' + agoText(ms)),
    h('button', { class: 'refresh-btn small', type: 'button', title: 'Fetch the latest prices of shares, ETFs, funds and gold', 'aria-label': 'Refresh all market prices', onclick: (e) => { e.stopPropagation(); refreshPrices(e.currentTarget); } }, h('span', { class: 'lb' }, 'Refresh')));
}
const MARKET_LINK = { Shares: '#/equity/holdings?f=shares', ETFs: '#/equity/holdings?f=etfs', 'Mutual funds': '#/equity/holdings?v=funds', Gold: '#/gold' };
/** `go(href)` opens a page and closes the popover or sheet the list is shown in. Each line opens its own list: shares, ETFs or funds on Holdings with that filter on, gold on the Gold page. */
function todayBody(all, go) {
  const mk = marketGroups(all), gd = all.gold.day;
  const link = (name) => (go ? () => go(MARKET_LINK[name]) : null);
  const rows = mk.rows.filter((r) => r.hasDay).map((r) => ({ title: r.name, sub: sgp(r.dayPct), value: h('span', { class: tone(r.day) }, sgn(r.day)), onClick: link(r.name) }));
  if (gd) rows.push({ title: 'Gold', sub: `${sgp(gd.pct)} · ${money(all.gold.rate)}/g (${sgn(gd.perGram)})`, value: h('span', { class: tone(gd.total) }, sgn(gd.total)), onClick: link('Gold') });
  const total = rows.length ? mk.total.day + (gd ? gd.total : 0) : null;
  return h('div', null,
    refreshBar(),
    rows.length ? rowList(rows) : h('p', { class: 'empty' }, 'Press Refresh to see today’s change.'),
    total != null ? h('p', { class: 'summary-line' }, 'All together ', h('b', { class: tone(total) }, sgn(total)), (() => { const b = (mk.total.dayPct ? mk.total.day / mk.total.dayPct : 0) + (gd ? all.gold.value - gd.total : 0); return b ? h('span', { class: tone(total) }, ' (' + sgp(total / b) + ')') : null; })()) : null,
    gd ? null : h('p', { class: 'note' }, 'Gold today appears after a price refresh.'));
}

const DISMISS = 'fw.dismissed';
const dismissed = () => { try { const o = JSON.parse(localStorage.getItem(DISMISS) || '{}'), t = C.todayISO(); return Object.fromEntries(Object.entries(o).filter(([, d]) => d === t)); } catch (e) { return {}; } };
const setDismissed = (o) => { try { localStorage.setItem(DISMISS, JSON.stringify(o)); } catch (e) { /* private window */ } rerender(); };
// Dated items (EMIs, lending, bonds, maturities) hidden with "Dismiss": { ref: due date }, on this device only. The ref has the due date in it,
// so next month's payment is a new item. Entries older than a year are dropped.
const DIS_ITEMS = 'fw.dismissed.items';
const dismissedItems = () => { try { const o = JSON.parse(localStorage.getItem(DIS_ITEMS) || '{}'), cut = C.addMonths(C.todayISO().slice(0, 7) + '-01', -12); return Object.fromEntries(Object.entries(o).filter(([, d]) => d >= cut)); } catch (e) { return {}; } };
const setDismissedItems = (o) => { try { localStorage.setItem(DIS_ITEMS, JSON.stringify(o)); } catch (e) { /* private window */ } rerender(); };
const refsOf = (u) => (u.bonds ? u.bonds.map((b) => b.ref) : [u.ref]).filter(Boolean);
const dismissRows = (u) => { const o = dismissedItems(); for (const r of refsOf(u)) o[r] = u.date; setDismissedItems(o); toast('Reminder dismissed', '', { label: 'Undo', onClick: () => restoreRows(u) }); };
const restoreRows = (us) => { const o = dismissedItems(); for (const u of [].concat(us)) for (const r of refsOf(u)) delete o[r]; setDismissedItems(o); };
/** A loan EMI due within this many days is also an alert (the Alerts tab); before that it is in Next 7 days. */
const EMI_ALERT_DAYS = 3;
/** Things that need a look: overdue money, old prices, loans, behind plan. Each can be hidden for the rest of today (this device only). */
// ---------- Action centre: everything dated that needs you, and the notices, in one card ----------
const ACTION_KIND = { 'Money to receive': { href: '#/fixed/lending', dir: 'in' }, 'Bond interest': { href: '#/fixed/bonds', dir: 'in' }, Bond: { href: '#/fixed/bonds', dir: 'in' }, 'Fixed deposit': { href: '#/fixed/fds', dir: 'in' }, Lending: { href: '#/fixed/lending', dir: 'in' }, 'Loan EMI': { href: '#/fixed/loans', dir: 'out' } };
const acState = { tab: null, chosen: false, more: {}, open: false };   // closed whenever Home opens; the person opens it when it asks for attention
/** One dated list from the single source (C.upcoming, 60 days: maturities, interest, money to receive, EMIs), plus bond interest due today, each item once. */
function agenda(data, all) {
  const items = C.upcoming(data, all, 60).map((u) => ({ ...u, key: u.date + '|' + u.title }));
  const seen = new Set(items.map((u) => u.key));
  const bn = C.bondNotify(data);
  if (bn.on) for (const d of C.bondsDueSoon(all, all.asOf, 0)) {
    const u = { date: d.date, title: d.b.name + ' interest due', amount: C.bondDueAmount(d.b, d.date.slice(0, 7), data.settings.tdsRate ?? 0.1), kind: 'Bond interest', days: 0, ref: 'bondint:' + (d.b.id || d.b.name) + '|' + d.date };
    u.key = u.date + '|' + u.title; if (!seen.has(u.key)) { seen.add(u.key); items.push(u); }
  }
  // Items that come every month or quarter (monthly lending, bond interest) are only worth a place in the next 7 days; yearly lending and maturities stay as they were.
  return items.filter((u) => !(u.recurring && u.days > 7)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
/** Notices that have no date: price alerts, old prices, loan interest higher than what you earn. Each can be hidden until tomorrow. */
function notices(data, all) {
  const out = [];
  // One row per triggered price alert (shares and funds), each opening Equity > Manage > Alerts.
  lineAlertsAuto();
  for (const x of evalAlerts(data).hit) out.push({ title: `${x.alert.rule === 'trendline' ? 'Trendline alert' : 'Price alert'}: ${x.alert.name}`, sub: x.text, value: '', tone: 'warn', href: '#/equity/manage?v=alerts' });
  // One row per holding, group or kind that is over a limit set under Risk; it opens Risk limits.
  try {
    const cfg = R.riskCfg(data), ev = R.evaluate(cfg, R.stateNow(data, all));
    const pc = (x) => (Math.round(x * 1000) / 10) + '%', kw = (b) => (b.kind === 'item' ? 'single holding' : b.kind === 'bucket' ? 'risk group' : 'kind of holding');
    for (const b of ev.breaches) out.push({ title: `Over risk limit: ${b.name}`, sub: `${kw(b)} at ${pc(b.pct)}, over by ${money(b.excess)}`, value: '', tone: 'neg', href: '#/risk/limits' });
  } catch (e) { /* risk limits not set up: nothing to show */ }
  const at = data.settings.pricesUpdatedAt;
  const age = at ? Math.round((Date.now() - new Date(at).getTime()) / 864e5) : null;
  if (age == null || age >= 3) out.push({ title: 'Share and fund prices are ' + (age == null ? 'not fetched yet' : age + ' days old'), sub: 'Refresh on Shares & funds', value: '', tone: 'warn', href: '#/equity' });
  if (all.loans.monthlyInterest > all.cfTotal.perMonth) out.push({ title: 'Loan interest is more than the interest you earn', sub: `${money(all.loans.monthlyInterest)} out, ${money(all.cfTotal.perMonth)} in each month`, value: '', tone: 'neg', href: '#/fixed/loans' });
  const hid = dismissed();
  return { shown: out.filter((o) => !hid[o.title]), hidden: out.filter((o) => hid[o.title]).length, hid };
}
const AX_KIND = { 'Bond interest': ['receipt', 'bond'], Bond: ['receipt', 'bond'], 'Fixed deposit': ['bank', 'fd'], Lending: ['loan', 'lend'], 'Money to receive': ['loan', 'lend'], 'Loan EMI': ['receipt', 'emi'], Chit: ['coins', 'chit'] };
const axKind = (k) => AX_KIND[k] || ['coins', 'chit'];
/** Bond interest due on the same date is shown as one row (tap it for the list). A single bond, and every other kind of item, stays as it was. */
function mergeBondDues(list) {
  const out = [], at = {};
  for (const u of list) {
    if (u.kind !== 'Bond interest') { out.push(u); continue; }
    const k = u.date;
    if (!at[k]) { at[k] = { ...u, bonds: [u] }; out.push(at[k]); } else at[k].bonds.push(u);
  }
  for (const m of out) if (m.bonds && m.bonds.length > 1) {
    m.amount = m.bonds.reduce((a, b) => a + Math.round(b.amount || 0), 0);
    m.title = 'Bond interest due';
  } else if (m.bonds) delete m.bonds;
  return out;
}
/** The individual bonds behind a merged row. */
function showBondDues(u) {
  const body = h('div', { class: 'ax-sheet' },
    h('p', { class: 'ax-sheet-sum' }, h('b', null, '+' + money(u.amount)), ` from ${u.bonds.length} bonds · ${dateStr(u.date)}`),
    h('ul', { class: 'ax-sheet-list' }, u.bonds.slice().sort((a, b) => (b.amount || 0) - (a.amount || 0)).map((b) => h('li', null,
      h('span', null, b.title.replace(/\s*interest due$/, '')), h('b', { class: 'pos' }, '+' + money(b.amount))))),
    h('p', null, h('a', { href: '#/fixed/bonds' }, 'Open Bonds')));
  if (window.matchMedia('(max-width: 700px)').matches) openInfo('Bond interest due', body);
  else dialog('Bond interest due', body, [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
}

/** A small round icon button (close or restore) for a row. */
const axBtn = (ik, label, title, onClick) => h('button', { type: 'button', class: 'ax-x' + (ik === 'undo' ? ' ax-restore' : ''), 'aria-label': label, title, onclick: (e) => { e.stopPropagation(); onClick(); } }, hico(ik, 'ax-xi'));

function actionCentre(data, all) {
  const every = agenda(data, all), hidRefs = dismissedItems(), nt = notices(data, all), today = C.todayISO();
  const isHid = (u) => !!u.ref && Object.prototype.hasOwnProperty.call(hidRefs, u.ref);
  const items = every.filter((u) => !isHid(u)), dis = every.filter(isHid), disN = mergeBondDues(dis).length;
  const soonEmi = items.filter((u) => u.kind === 'Loan EMI' && u.days >= 0 && u.days <= EMI_ALERT_DAYS), promoted = new Set(soonEmi);
  const groups = [
    { id: 'overdue', label: 'Overdue', tone: 'neg', icon: 'alert', list: items.filter((u) => u.days < 0) },
    { id: 'today', label: 'Today', tone: 'warn', icon: 'clock', list: items.filter((u) => u.days === 0) },
    { id: 'week', label: 'Next 7 days', tone: '', icon: 'cal', list: items.filter((u) => u.days >= 1 && u.days <= 7) },
    { id: 'later', label: 'Later (to 60 days)', tone: '', icon: 'cal', list: items.filter((u) => u.days > 7) },
  ];
  // Each amount is shown in whole rupees, so the totals add up the rupees that are shown (adding the exact paise and rounding once could differ by ₹1 from the rows above).
  const sumOf = (l) => l.reduce((a, u) => a + Math.round(u.amount || 0), 0);
  const od = groups[0].list, week = groups[1].list.concat(groups[2].list);
  const tabs = [['all', 'All', items.length + nt.shown.length], ['overdue', 'Overdue', od.length], ['week', 'Next 7 days', week.length], ['later', 'Later', groups[3].list.length], ['alerts', 'Alerts', nt.shown.length + soonEmi.length]];
  if (disN) tabs.push(['dismissed', 'Dismissed', disN]);
  // Opens on what matters most: alerts first, then overdue, then the next 7 days (otherwise everything). Once the person picks a tab, it stays.
  const count = (k) => (tabs.find((t) => t[0] === k) || [])[2] || 0;
  if (!acState.chosen || !tabs.some((t) => t[0] === acState.tab)) acState.tab = count('alerts') ? 'alerts' : count('overdue') ? 'overdue' : count('week') ? 'week' : 'all';
  const dir = (u) => (ACTION_KIND[u.kind] || {}).dir;
  const line = (u, g, first, o = {}) => { const [ik, kc] = axKind(u.kind), soon = promoted.has(u) && !o.dismissed; return h('li', { class: 'ax-row ' + (soon ? 'warn' : g.tone || '') + (dir(u) ? ' ' + dir(u) : '') + ' k-' + kc + (o.dismissed ? ' is-dismissed' : ''), tabindex: 0, onclick: () => { if (u.bonds) showBondDues(u); else location.hash = (ACTION_KIND[u.kind] || {}).href || '#/savings'; } },
    h('div', { class: 'ax-date' }, first ? dateChip(u.date) : null),
    h('div', { class: 'ax-node', 'aria-hidden': 'true' }, h('i', null, dir(u) === 'in' ? '↓' : dir(u) === 'out' ? '↑' : '•')),
    h('div', { class: 'ax-card' },
      hico(ik, 'ax-ev'),
      h('div', { class: 'ax-main' }, h('b', null, (u.bonds ? u.title : u.title.replace(/ to pay you$/, '').replace(/ EMI( due)?$/, '').replace(/ interest due$/, '')).replace(/\s*\((overdue|due today)\)$/, '').replace(/ EMI$/, '')), h('span', { class: 'ax-meta' }, u.bonds ? `${u.bonds.length} bonds` : ({ 'Loan EMI': 'EMI', 'Money to receive': 'Lending' })[u.kind] || u.kind, ' · ', u.days < 0 ? h('span', { class: 'neg' }, `${-u.days} day${u.days === -1 ? '' : 's'} late`) : u.days === 0 ? h('span', { class: 'warn' }, 'today') : h('span', { class: soon ? 'warn' : '' }, `in ${u.days} day${u.days === 1 ? '' : 's'}`))),
      h('div', { class: 'ax-end' },
        h('b', { class: 'ax-amt ' + (u.days < 0 && !o.dismissed ? 'neg' : dir(u) === 'in' ? 'pos' : '') }, (dir(u) === 'in' ? '+' : dir(u) === 'out' ? '−' : '') + money(u.amount)),
        axBtn(o.dismissed ? 'undo' : 'close', o.dismissed ? 'Restore: ' + u.title : 'Dismiss: ' + u.title, o.dismissed ? 'Bring this back into Action centre' : 'Dismiss (you can undo)', () => { if (o.dismissed) restoreRows(u); else dismissRows(u); })))); };
  const head = (g, n, total) => h('div', { class: 'ax-gh ' + (g.tone || '') }, hico(g.icon, 'ax-gi'), h('span', { class: 'ax-gt' }, g.label, h('em', null, ' · ' + n)), total != null ? h('span', { class: 'ax-gs' }, money(total)) : null);
  const block = (g) => {
    if (!g.list.length) return null;
    const rows = mergeBondDues(g.list);
    const open = acState.more[g.id], cap = g.id === 'later' ? 5 : 8, shown = open ? rows : rows.slice(0, cap);
    return h('div', { class: 'ax-group' },
      head(g, rows.length, sumOf(g.list)),
      h('ul', { class: 'ax-tl' }, shown.map((u, i) => line(u, g, i === 0 || shown[i - 1].date !== u.date))),
      rows.length > cap ? h('button', { type: 'button', class: 'ax-more', onclick: () => { acState.more[g.id] = !open; rerender(); } }, open ? 'Show less' : `Show all ${rows.length}`) : null);
  };
  const emiName = (u) => u.title.replace(/ EMI( due| \((overdue|due today)\))?$/, '');
  const emiAlert = (u) => h('li', { class: 'ax-alert warn', tabindex: 0, onclick: () => { location.hash = '#/fixed/loans'; } },
    hico('alert', 'ax-ev'),
    h('div', { class: 'ax-main' }, h('b', null, `${emiName(u)} EMI ` + (u.days === 0 ? 'due today' : u.days === 1 ? 'due tomorrow' : `due in ${u.days} days`)), h('span', { class: 'ax-meta' }, `${shortDate(u.date)} · Loan EMI · −${money(u.amount)}`)),
    axBtn('close', 'Dismiss: ' + u.title, 'Dismiss (you can undo)', () => dismissRows(u)));
  const alertN = nt.shown.length + soonEmi.length;
  const alerts = alertN ? h('div', { class: 'ax-group' },
    head({ label: 'Alerts', tone: 'warn', icon: 'bell' }, alertN, null),
    h('ul', { class: 'ax-alerts' }, soonEmi.map(emiAlert), nt.shown.map((o) => h('li', { class: 'ax-alert ' + (o.tone || ''), tabindex: 0, onclick: () => { location.hash = o.href; } },
      hico(o.tone === 'neg' ? 'alert' : 'bell', 'ax-ev'),
      h('div', { class: 'ax-main' }, h('b', null, o.title), o.sub ? h('span', { class: 'ax-meta' }, o.sub) : null),
      axBtn('close', 'Hide until tomorrow: ' + o.title, 'Hide until tomorrow (you can undo)', () => { setDismissed({ ...nt.hid, [o.title]: today }); toast('Alert hidden until tomorrow', '', { label: 'Undo', onClick: () => setDismissed(nt.hid) }); }))))) : null;
  // On All each item shows once: an EMI that is already an alert is left out of the dated groups there (it stays in Next 7 days).
  const noAlerts = groups.map((g) => ({ ...g, list: g.list.filter((u) => !promoted.has(u)) }));
  const pickGroups = acState.tab === 'overdue' ? [groups[0]] : acState.tab === 'week' ? [groups[1], groups[2]] : acState.tab === 'later' ? [groups[3]] : acState.tab === 'alerts' || acState.tab === 'dismissed' ? [] : noAlerts;
  const dismissedBlock = () => {
    const rows = mergeBondDues(dis), g = { id: 'dis', tone: '' };
    return h('div', { class: 'ax-group' },
      h('div', { class: 'ax-gh' }, hico('clock', 'ax-gi'), h('span', { class: 'ax-gt' }, 'Dismissed', h('em', null, ' · ' + rows.length)), h('button', { type: 'button', class: 'ax-dismiss sm ax-restore', onclick: () => restoreRows(dis) }, hico('undo', 'ax-xi'), 'Restore all')),
      h('ul', { class: 'ax-tl' }, rows.map((u, i) => line(u, g, i === 0 || rows[i - 1].date !== u.date, { dismissed: true }))),
      h('p', { class: 'note' }, 'Hidden from Action centre on this device only. Restore brings one back where it was.'));
  };
  const body = [...pickGroups.map(block), acState.tab === 'all' || acState.tab === 'alerts' ? alerts : null, acState.tab === 'dismissed' ? dismissedBlock() : null].filter(Boolean);
  const kpi = (cls, ik, label, val) => h('div', { class: 'ax-kpi ' + cls }, h('span', { class: 'ax-kl' }, hico(ik, 'ax-ki'), label), h('b', null, val));
  // What needs a look: overdue items and alerts (EMI due soon, price alerts, old prices, loan interest). Dismissing one takes it out of this count, so the red goes once nothing is left.
  const attn = od.length + alertN, soonN = week.length;
  const summary = attn ? `${attn} need${attn === 1 ? 's' : ''} attention` + (od.length ? ` · ${od.length} overdue` : '') + (alertN ? ` · ${alertN} alert${alertN === 1 ? '' : 's'}` : '')
    : soonN ? `Nothing urgent · ${soonN} due this week` : 'All clear';
  const toggle = () => { acState.open = !acState.open; rerender(); };
  return h('section', { class: 'card ax' + (acState.open ? ' is-open' : ' is-closed') + (attn ? ' needs' : '') },
    h('button', { type: 'button', class: 'ax-top ax-toggle', 'aria-expanded': String(acState.open), 'aria-label': 'Action centre. ' + summary + (acState.open ? '. Tap to collapse' : '. Tap to open'), onclick: toggle },
      h('span', { class: 'ax-bellwrap' }, hico('bell', 'ax-logo'), attn ? h('span', { class: 'ax-badge' }, String(attn)) : null),
      h('div', { class: 'ax-ttl' }, h('h2', null, 'Action centre'), h('p', { class: 'ax-sub' }, summary)),
      hico('chev', 'ax-chev')),
    !acState.open ? null : h('div', { class: 'ax-panel' },
      h('div', { class: 'ax-kpis' },
        kpi(od.length ? 'bad' : '', 'alert', 'Overdue', od.length ? money(sumOf(od)) : '–'),
        kpi('up', 'cal', 'Next 7 days', week.length ? money(sumOf(week)) : '–'),
        kpi('', 'cal', 'Next 60 days', items.length ? money(sumOf(items.filter((u) => u.days >= 0))) : '–')),
      h('nav', { class: 'ax-tabs', role: 'tablist', 'aria-label': 'Action centre' }, tabs.map(([k, l, n]) => h('a', { href: 'javascript:void 0', role: 'tab', class: (acState.tab === k ? 'on' : '') + (k === 'dismissed' ? ' ax-chip-dis' : ''), 'aria-selected': String(acState.tab === k), onclick: (e) => { e.preventDefault(); acState.tab = k; acState.chosen = true; rerender(); } }, l, h('span', { class: 'ax-n' }, String(n))))),
      body.length ? h('div', { class: 'ax-body' }, body) : h('p', { class: 'empty' }, acState.tab === 'all' ? 'All clear: nothing overdue and nothing falls due in the next 60 days.' : 'Nothing here.'),
    nt.hidden ? h('p', { class: 'note' }, `${nt.hidden} alert${nt.hidden === 1 ? '' : 's'} hidden until tomorrow. `, h('a', { href: '#', onclick: (e) => { e.preventDefault(); setDismissed({}); } }, 'Show again')) : null));
}

function riskState(all) {
  // risk groups and limits come from the settings on the Wealth outlook > Risk limits tab
  const cfg = R.riskCfg(S.data), ev = R.evaluate(cfg, R.stateNow(S.data, all));
  const pc1 = (x) => (Math.round(x * 1000) / 10) + '%';
  const ofw = (b) => (b.kind === 'item' ? ' ' + R.ofText(b.base) : b.of && b.of !== 'total' ? ' ' + R.ofText(b.of) : '');
  const lim = (b) => [b.max != null ? pc1(b.max) : null, b.maxAmt != null ? money(b.maxAmt) : null].filter(Boolean).join(' or ');
  const kindWord = (b) => (b.kind === 'item' ? 'single holding' : b.kind === 'bucket' ? 'risk group' : 'kind of holding');
  const flags = ev.breaches.map((b) => ({ title: b.name, sub: `${kindWord(b)}, limit ${lim(b)}`, value: h('span', { class: 'neg' }, 'over by ' + money(b.excess)), valueSub: h('span', { class: 'neg' }, pc1(b.pct) + ofw(b)), tone: 'neg' }));
  const nears = ev.near.map((b) => ({ title: b.name, sub: `${kindWord(b)}, limit ${lim(b)}`, value: h('span', { class: 'warn' }, Math.round(b.used * 100) + '% used'), valueSub: h('span', { class: 'warn' }, `${money(b.room || 0)} left`) }));
  return { cfg, ev, pc1, lim, flags, nears };
}

/** Where the money is, grouped by kind of investment (Debts, Gold, Equity, Others) or by risk. Tap a group in the chart or list to see what is inside it. */
function allocation(all) {
  const { cfg, ev } = riskState(all);
  return section('Allocation & risk', allocationBody(cfg, ev));
}

/** Over-limit and close-to-limit holdings, against the limits set under Risk. */
function riskAlerts(all) {
  const { flags, nears } = riskState(all);
  return section('Risk alerts', h('div', null,
    flags.length ? [h('p', { class: 'mini-title neg' }, `${flags.length} over your limit${flags.length > 1 ? 's' : ''}`), rowList(flags.slice(0, 5))] : null,
    nears.length ? [h('p', { class: 'mini-title warn' }, `${nears.length} close to a limit`), rowList(nears.slice(0, 5))] : null,
    !flags.length && !nears.length ? h('p', { class: 'note' }, '✓ Everything is within the limits you set.') : null,
    h('p', null, h('a', { href: '#/risk' }, 'See all'), ' · ', h('a', { href: '#/risk/limits' }, 'Set limits'), ' · ', h('a', { href: '#/risk/whatif' }, 'Try a what-if'))));
}

function earningBody(all, fold) {
  const cf = all.cfTotal, ln = all.loans;
  const rows = all.cashflow.filter((r) => r.capital > 0).sort((a, b) => b.perDay - a.perDay);
  const max = Math.max(1, ...rows.map((r) => r.perDay));
  const out = ln.monthlyInterest / 30;
  const list = rowList(rows.map((r) => ({
    title: r.name, sub: `${compact(r.capital)} invested · ${pct(r.yield, 1)} a year`,
    value: money(r.perDay) + ' /day', valueSub: money(r.perMonth) + ' a month',
    extra: h('span', { class: 'rl-bar' }, h('span', { style: { width: Math.max(2, (r.perDay / max) * 100) + '%' } })),
  })).concat(out > 0 ? [{ title: 'Loan interest you pay', sub: `${money(ln.total)} borrowed · ${pct(ln.avgRate, 1)} a year`, value: h('span', { class: 'neg' }, '− ' + money(out) + ' /day'), valueSub: h('span', { class: 'neg' }, '− ' + money(ln.monthlyInterest) + ' a month') }] : []));
  return h('div', null,
    h('div', { class: 'trio' },
      h('div', null, h('span', { class: 'mini-title' }, 'a day'), h('b', { class: 'pos' }, money(cf.perDay))),
      h('div', null, h('span', { class: 'mini-title' }, 'a month'), h('b', { class: 'pos' }, money(cf.perMonth))),
      h('div', null, h('span', { class: 'mini-title' }, 'a year'), h('b', { class: 'pos' }, compact(cf.perYear)))),
    h('p', { class: 'summary-line' }, out > 0 ? [h('span', { class: 'neg' }, 'Loan interest − ' + money(out) + ' a day · ' + money(ln.monthlyInterest) + ' a month'), h('br')] : null, 'After loan interest ', h('b', { class: tone(cf.perDay - out) }, money(cf.perDay - out) + ' a day')),
    fold ? h('details', { class: 'more' }, h('summary', null, `Show the ${rows.length} sources`), list) : list,
    h('p', { class: 'note' }, 'Covers EPF, PPF, chits, RD and LIC, bonds, fixed deposits and private lending. Shares, funds and gold pay no fixed interest, so they are not counted.'));
}


function returnsCard(data, all, rets, cov) {
  const groupOf = (r) => (r.name === 'Gold' ? 'gold' : /^(Stocks|Mutual)/.test(r.name) ? 'equity' : /^(Bonds|FDs|Private lending|EPF|Chits|Insurance)/.test(r.name) ? 'debt' : 'other');
  const showRet = (r) => !(r.ret == null || r.name.includes('lending') || r.name === 'Bonds');
  const xirrTxt = (r) => (r.xirr == null ? null : `XIRR ${r.estimated ? '≈ ' : ''}${pct(r.xirr)}`);
  const parent = (g) => {
    const it = rets.filter((r) => groupOf(r) === g.id);
    const invested = it.reduce((a, r) => a + r.invested, 0), value = it.reduce((a, r) => a + r.value, 0), gain = value - invested;
    // the group's XIRR comes from all its rows' dated cash flows together; estimates from an assumed rate stay out
    const gx = C.groupXirr(it), x = gx.xirr;
    return { it, invested, value, gain, x, approx: gx.approx, partial: gx.count < it.length, ret: invested ? gain / invested : null };
  };
  const rows = GROUPS.map((g) => ({ g, p: parent(g) })).filter((x) => x.p.it.length);
  const tbl = h('div', { class: 'rets' }, rows.map(({ g, p }, i) => h('details', { class: 'ret-grp', open: false },
    h('summary', null, h('span', { class: 'rg-name' }, h('i', { class: 'dot', style: { background: color(i) } }), h('b', null, g.label)), h('span', { class: 'rg-flow' }, `${compact(p.invested)} in → ${compact(p.value)} now`),
      h('span', { class: 'rg-gain ' + tone(p.gain) }, `${p.gain >= 0 ? '▲' : '▼'} ${compact(Math.abs(p.gain))}`),
      h('span', { class: 'rg-x' }, [p.ret != null && g.id !== 'debt' ? 'Return ' + pct(p.ret) : null, p.x == null ? null : `XIRR ${p.approx ? '≈ ' : ''}${pct(p.x)}${p.partial ? '*' : ''}`].filter(Boolean).join(' · ') || '–')),
    rowList(p.it.map((r) => ({
      title: r.name, sub: `${compact(r.invested)} in → ${compact(r.value)} now`,
      value: h('span', { class: tone(r.gain) }, `${r.gain >= 0 ? '▲' : '▼'} ${compact(Math.abs(r.gain))}`),
      valueSub: [showRet(r) ? 'Return ' + pct(r.ret) : null, xirrTxt(r), r.xirrSuspect ? 'XIRR hidden: imported trades do not add up' : null].filter(Boolean).join(' · ') || null,
    }))))));
  return section('How your investments did', h('div', null, tbl,
    h('p', { class: 'note' }, '“Return” is the plain gain on the money put in; XIRR is the yearly return that accounts for when each rupee went in, so the two are different numbers. It needs dated cash flows, so shares and funds show plain return until buy dates are added. XIRR rows cover ' + pct(cov.coverage, 0) + ' of your assets.' + (cov.xirr != null ? ' Overall XIRR across everything with dates is ' + pct(cov.xirr, 1) + (cov.xirrNoPf != null ? ' (' + pct(cov.xirrNoPf, 1) + ' without EPF and PPF)' : '') + '. It is money-weighted: long-held money, such as EPF at a steady rate, counts for more than newer money.' : '') + ' Bond and lending XIRR assume coupons arrive on schedule. “≈” marks an estimate from an assumed rate (chits and savings); it is left out of the overall figure until the chit is closed with the real amount. A group’s XIRR is worked out from all its rows’ dated cash flows together; * means some rows are left out because they have no dates or are only estimates. Tap a group to see its rows.')));
}

/**
 * What one expense line of a month is made of, added up by description. A popup on a computer, a bottom sheet on a phone.
 * `cats` are the ledger categories behind the line (the Groceries line is one category, the clothes line is four).
 */
function expenseDrill(month, label, cats) {
  const want = new Set((cats || []).map((c) => String(c).toLowerCase()));
  const rows = C.monthLedger(S.data, month).filter((e) => e.debit > 0 && want.has((e.category || '').toLowerCase()));
  const total = rows.reduce((a, r) => a + r.debit, 0), sp = N.needSplit(S.data, rows);
  const one = (cats || []).length === 1 ? cats[0] : '*';
  // the split by need: a stacked bar, and a key whose lines filter the list below (tap again to show everything)
  const parts = [['must', 'Must'], ['choice', 'Choice'], ['avoid', 'Avoidable'], ['none', 'Not tagged']];
  let flt = null;
  const listHost = h('div'), note = h('p', { class: 'note' });
  const mini = (ps) => { const t = ps.reduce((a, x) => a + x.value, 0); return t > 0 ? h('span', { class: 'nd-mini', 'aria-hidden': 'true' }, ps.map((x) => h('i', { class: 'nd-' + x.key, style: { width: (x.value / t * 100) + '%' }, title: `${x.label}: ${money(x.value)}` }))) : null; };
  const keys = parts.filter(([k]) => sp[k].count > 0).map(([k, l]) => h('button', { type: 'button', class: 'nd-key', 'aria-pressed': 'false', onclick: () => { flt = flt === k ? null : k; paint(); } },
    h('i', { class: 'nd-dot nd-' + k }), h('span', null, l, h('small', null, `${sp[k].count} ${sp[k].count === 1 ? 'entry' : 'entries'} · ${pct(sp[k].amount / (total || 1), 0)}`)), h('b', null, money(sp[k].amount))));
  const paint = () => {
    const sel = flt ? N.entriesWith(S.data, rows, flt === 'none' ? null : flt) : rows, list = C.byDescription(sel, 'debit');
    listHost.replaceChildren(list.length ? rowList(list.map((r) => ({ title: r.desc, sub: h('span', null, `${r.count} ${r.count === 1 ? 'entry' : 'entries'} · last ${shortDate(r.last)}`, mini(N.descParts(S.data, sel, r.desc))), value: h('span', { class: 'neg' }, money(r.amount)), valueSub: pct(r.share, 0) }))) : h('p', { class: 'empty' }, 'No entries in this month.'));
    keys.forEach((el, i) => { const k = parts.filter(([x]) => sp[x].count > 0)[i][0]; el.setAttribute('aria-pressed', flt === k ? 'true' : 'false'); el.classList.toggle('on', flt === k); });
    note.textContent = flt ? `Showing ${parts.find((x) => x[0] === flt)[1]} only. Tap it again to show everything.` : 'Added up by description. Money paid out only; transfers are left out. Tap a line above to see just that kind. Change tags in Month in detail.';
  };
  const bar = h('div', { class: 'nd-bar', role: 'img', 'aria-label': parts.map(([k, l]) => `${l} ${money(sp[k].amount)}`).join(', ') }, parts.map(([k, l]) => (sp[k].amount > 0 ? h('i', { class: 'nd-seg nd-' + k, style: { width: (sp[k].amount / (total || 1) * 100).toFixed(2) + '%' }, title: `${l}: ${money(sp[k].amount)}` }) : null)));
  paint();
  const body = h('div', null,
    h('p', { class: 'summary-line' }, `${monthLabel(month, true)} · `, h('b', { class: 'neg' }, money(total)), ` · ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`),
    rows.length ? h('div', null, bar, h('div', { class: 'nd-legend' }, keys)) : null,
    listHost, note,
    h('p', null, h('a', { href: `#/flow/detail?cat=${encodeURIComponent(one)}&dir=debit&m=${month}&view=${one === '*' ? 'cat' : 'desc'}` }, one === '*' ? 'See all expenses of this month' : 'See every entry')));
  if (window.matchMedia('(max-width: 700px)').matches) openInfo(label, body);
  else { const d = dialog(label, body, [{ label: 'Done', class: 'primary', onclick: (c) => c() }]); d.el.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('a[href]')) d.close(); }); }
}

/**
 * Current month only, under Income: the cross-check of this month's bond interest against the
 * bank's Income Bond credits, in total (nothing is matched bond by bond; a difference under ₹300 is ignored).
 */
function toReceiveExtras(data, all, mc) {
  const month = C.monthKey(all.asOf);
  const bankGap = C.bondBankGap(mc, month, all.asOf);
  return h('div', { class: 'to-receive' },
    bankGap ? (bankGap.short
      ? h('div', { class: 'bank-gap' }, rowList([{ title: 'Income Bond · not in the bank yet', sub: `due so far ${money(bankGap.due)}, bank shows ${money(bankGap.credited)} · tap for details`, onClick: () => bankGapDialog(bankGap), value: h('span', { class: 'warn' }, money(bankGap.gap)), valueSub: h('span', { class: 'warn' }, 'to check') }]))
      : h('p', { class: 'note bank-ok' }, '✓ Bank check: ', money(bankGap.due), ' of bond interest due so far, ', money(bankGap.credited), ' credited. ', h('a', { href: 'javascript:void 0', onclick: (e) => { e.preventDefault(); bankGapDialog(bankGap); } }, 'Details'))) : null);
}
let budgetSub = 'monthly';   // Budget list: monthly budgets or yearly pools (kept for this visit)
let monthTab = 'expenses';   // which list shows under the month summary on Home (kept for this visit)
function thisMonth(data, all, months) {
  const mc = C.monthCashflow(data, all, selMonth);
  const isCur = selMonth === C.monthKey(all.asOf);
  const spend = mc.spend.filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
  const spent = mc.totalSpent, exp = mc.totalExpected, rec = mc.totalReceived;
  const bud = mc.budget, manual = mc.budgetSource === 'manual';   // the budget: interest income expected, or the amount fixed in Categories & budgets
  const poolS = mc.poolSpent || 0, spentB = spent;   // the same spending and budget as Month in detail: yearly pool payments are money out of the month too
  const pend = Math.max(0, exp - rec), left = bud - spentB;
  const got = exp ? Math.min(1, rec / exp) : 0;
  const bar = (v, of, cls) => h('div', { class: 'pbar ' + (cls || '') }, h('span', { style: { width: (of > 0 ? Math.min(100, Math.max(0, (v / of) * 100)) : 0).toFixed(1) + '%' } }));
  const asOf = new Date(all.asOf), day = asOf.getUTCDate(), dim = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() + 1, 0)).getUTCDate();
  const pace = bud ? bud * (day / dim) : 0;
  // the usual pace for this month (see spendpace.js); null when the month is over or there is not enough history
  const up = isCur && day < dim - 3 ? usualPace(data, mc, selMonth, day) : null;
  const pos = (v) => (bud > 0 ? Math.min(100, Math.max(0, (v / bud) * 100)).toFixed(1) + '%' : '0%');
  const fillCls = spentB > bud ? 'bad' : spentB > rec ? 'warn' : '';
  const budget = h('div', { class: 'md-hero' },
    h('span', { class: 'md-lab' }, left >= 0 ? 'Left to spend' : 'Over budget by'),
    h('b', { class: 'md-big ' + tone(left) }, money(Math.abs(left))),
    h('div', { class: 'md-track', role: 'img', 'aria-label': `Spent ${money(spentB)} of ${money(bud)} budget` + (up ? `; usually ${money(up.expectedNow)} by now` : '') },
      bar(spentB, bud, fillCls),
      up && bud > 0 ? h('i', { class: 'md-tick', style: { left: pos(up.expectedNow) }, title: `Usual by day ${day}: ${money(up.expectedNow)}` }) : null),
    h('div', { class: 'md-sub' }, h('span', null, `Spent ${money(spentB)}`, bud ? ` · ${pct(spentB / bud, 0)}` : '', poolS > 0.5 ? h('small', { title: 'Includes payments from yearly pools, the same as Month in detail' }, ` incl. ${money(poolS)} yearly pools`) : null), h('span', { title: manual ? 'Budget set by you in Categories & budgets' : 'Budget: the interest income expected this month' }, `Budget ${money(bud)}`, manual ? h('small', null, ' (set)') : null)),
    h('div', { class: 'md-stats' },
      h('div', null, h('small', null, 'Received'), h('b', { class: 'pos' }, money(rec))),
      pend > 0 ? h('div', null, h('small', null, 'To receive'), h('b', { class: 'warn' }, money(pend))) : null,
      up ? h('div', null, h('small', null, 'Month end'), h('b', null, money(up.projected))) : null),
    paceNote());
  function paceNote() {
    if (!isCur || day >= dim - 3) return null;
    if (up) {
      const ahead = up.spent > up.expectedNow * 1.15 && up.spent - up.expectedNow > 500;
      return h('div', { class: 'md-pace' },
        h('span', { class: 'md-chip ' + (ahead ? 'warn' : 'good') }, ahead ? `▲ ${money(up.spent - up.expectedNow)} ahead of usual pace` : '✓ On your usual pace'),
        h('a', { href: 'javascript:void 0', onclick: (e) => { e.preventDefault(); paceDialog(up); } }, 'By line ›'));
    }
    return bud && spent > pace * 1.15 ? h('div', { class: 'md-pace' }, h('span', { class: 'md-chip warn', title: `Spread evenly, the budget would allow about ${money(pace)} by day ${day}` }, `▲ Ahead of an even pace (${money(pace)} by now)`)) : null;
  }
  function paceDialog(up) {
    const kindText = { early: 'usually paid early in the month', steady: 'spread through the month', oneoff: 'not in most months: a one-off' };
    dialog('Spending by line vs your usual pace', h('div', null,
      h('p', { class: 'summary-line' }, paceSentence(up, money, day)),
      h('p', { class: 'note' }, `Usual = the middle value of your last ${up.months} months, measured to day ${day}. A line that shows up in fewer than half of your months is treated as a one-off, so it is not expected.`),
      rowList(up.lines.map((l) => ({ title: l.name, sub: `${kindText[l.kind]} · usual by now ${money(l.usualNow)} · usual for the month ${money(l.usualMonth)}`, value: money(l.spent), valueSub: h('span', { class: l.diff > 0.5 ? 'neg' : l.diff < -0.5 ? 'pos' : 'muted' }, l.diff > 0.5 ? '+' + money(l.diff) : l.diff < -0.5 ? '−' + money(-l.diff) : 'on pace') }))),
      h('p', { class: 'summary-line' }, `By now ${money(up.spent)} against a usual ${money(up.expectedNow)}. Month end at this rate: about ${money(up.projected)} (usual month ${money(up.expectedMonth)}).`)), [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
  }
  const review = () => {
    const ed = canEdit(), lines = mc.lines.filter((l) => l.amount > 0.5), picks = new Map(lines.map((l) => [l.key, l.counted]));
    const box = (l) => h('label', { class: 'check-inline', style: { display: 'flex', gap: '8px', alignItems: 'center' } }, h('input', { type: 'checkbox', checked: l.counted, disabled: !ed, onchange: (e) => picks.set(l.key, e.target.checked) }), ' count in Spent');
    dialog('What counts in ' + monthLabel(selMonth), h('div', null,
      h('p', { class: 'note' }, 'Choose which spending adds up in Spent. Each line is on its own: groceries, outside food, medical, travel, rent, utilities, clothes, entertainment, vacation, gifts, and any other payment from your bank entries. Investments, transfers and income are never counted as spending. The same choice is used in Month in detail.'),
      rowList(lines.map((l) => ({ title: l.name, sub: l.other ? `other payment · ${l.count} ${l.count === 1 ? 'entry' : 'entries'}` : '', value: money(l.amount), valueSub: ed ? box(l) : (l.counted ? 'counted' : 'not counted') }))),
      ed ? null : h('p', { class: 'note' }, 'Only the owner can change this.')),
      ed ? [{ label: 'Cancel', onclick: (c) => c() }, { label: 'Save', class: 'primary', onclick: (c) => { c(); mutate((d) => {
        d.settings = d.settings || {};
        const off = new Set((d.settings.homeSpendOff || []).map((x) => String(x).toLowerCase())), on = new Set((d.settings.homeSpendExtra || []).map((x) => String(x).toLowerCase()));
        for (const l of lines) { const k = String(l.key).toLowerCase(), v = picks.get(l.key); if (l.other) { v ? on.add(k) : on.delete(k); } else { v ? off.delete(k) : off.add(k); } }
        d.settings.homeSpendOff = [...off]; d.settings.homeSpendExtra = [...on];
      }); } }] : [{ label: 'Done', class: 'primary', onclick: (c) => c() }]);
  };
  const others = h('div', { class: 'md-other' }, h('span', null, mc.notCounted > 0 ? `${money(mc.notCounted)} not counted in Spent` : 'Everything is counted in Spent'), h('a', { href: 'javascript:void 0', onclick: (e) => { e.preventDefault(); review(); } }, 'What counts ›'));
  const incomePanel = h('div', { class: 'md-panel md-income' }, h('h3', { class: 'md-ph' }, 'Income'),
    h('p', { class: 'big-line' }, h('b', null, money(rec)), h('span', { class: 'muted' }, ` of ${money(exp)} expected`)),
    bar(rec, exp, 'good'),
    rowList(mc.income.map((r) => ({
      title: r.name, sub: 'expected ' + money(r.expected) + (r.bonds || (r.payments && isCur) ? ' · tap for details' : r.since ? ' · lent ' + dateStr(r.since) : ''), value: money(r.received),
      onClick: r.bonds ? () => pendingBonds(r.bonds, selMonth) : r.payments && isCur ? () => lendingPayments(r.name, selMonth)
        : isCur && canEdit() && (r.expected - r.received > 1 || ((data.manualMonthlyIncome || []).find((x) => x.name === r.name) || {}).paidMonths?.includes(selMonth)) ? () => fixIncome(r.name, selMonth) : null,
      valueSub: r.expected - r.received > 0 ? h('span', { class: 'warn' }, money(r.expected - r.received) + ' pending') : '✓ received',
    }))),
    isCur ? toReceiveExtras(data, all, mc) : null);
  // what each line usually is by this day (this month) or over the whole month (a finished month), from the earlier months
  const ref = usualPace(data, mc, selMonth, isCur ? day : dim), usualBy = new Map(ref ? ref.lines.map((l) => [l.name, l]) : []);
  const monthDebits = data.ledger.filter((e) => e.debit > 0 && (e.date || '').slice(0, 7) === selMonth);
  const expensePanel = h('div', { class: 'md-panel md-expense' }, h('h3', { class: 'md-ph' }, 'Expenses'),
    h('p', { class: 'big-line' }, h('b', null, money(spent)), h('span', { class: 'muted' }, ' spent'), poolS > 0.5 ? h('span', { class: 'muted', title: 'Yearly pools are also judged against the whole year, under Budget → Yearly' }, ` · incl. ${money(poolS)} from yearly pools`) : null),
    spend.length ? hbars(spend.map((s) => { const u = usualBy.get(s.name), tone = u ? lineTone(s.amount, u.usualNow, u.kind) : null; return { label: s.name, value: s.amount, cats: s.cats, segs: N.rowParts(data, monthDebits, s.cats), mark: u && u.usualNow > 0 ? u.usualNow : 0, tone, note: u ? (u.usualNow > 0 ? `${s.name}: ${money(s.amount)} against a usual ${money(u.usualNow)}${isCur ? ' by day ' + day : ''}` : `${s.name}: ${money(s.amount)}, not usual in most months`) : null }; }), { fmt: money, colorIndex: 1, onClick: (x) => expenseDrill(selMonth, x.label, x.cats) }) : h('p', { class: 'empty' }, 'No expenses recorded in this month.'),
    spend.length ? needKey(usualBy.size ? (isCur ? 'usual by now' : 'usual') : null) : null,
    spend.length ? h('p', { class: 'md-hint' }, 'Tap a bar for details · ', h('a', { href: '#/flow' }, 'See where it went ›')) : null);
  // budget spending: only the categories that have a MONTHLY budget (Expenses → Categories), this month's spending against it.
  // Yearly budgets are not spread over 12 months here; they stay on Income & expenses → Budget → Yearly.
  let br = null, bl = [];
  try {
    br = monthReport(data, selMonth, all.asOf);
    bl = budgetLines(data, br.lines.map((l) => ({ category: l.name, amount: l.spent }))).map((l) => {
      const expected = l.budget * br.frac;
      return { ...l, status: statusOf(l.used), expected, ahead: br.frac > 0 && br.frac < 1 && l.spent > expected * 1.1 && l.spent > 0 };
    });
  } catch (e) { br = null; bl = []; }
  const poolList = yearPools(data, all.asOf);
  const hasBudgets = bl.length > 0 || poolList.length > 0;
  const poolBlock = poolList.length ? h('div', { class: 'md-pools' }, h('h4', { class: 'md-sub-h' }, 'Yearly pools · ' + all.asOf.slice(0, 4)),
    rowList(poolList.map((p) => ({ title: p.name, sub: `${money(p.spent)} of ${money(p.budget)} used · ${pct(p.used, 0)}`, value: p.left >= 0 ? money(p.left) : money(-p.left), tone: p.used > 1 ? 'neg' : '', valueSub: p.left >= 0 ? h('span', { class: p.used >= 0.8 ? 'warn' : 'pos' }, 'left this year') : h('span', { class: 'neg' }, 'over for the year'),
      extra: h('span', { class: 'md-bmeter ' + (p.used > 1 ? 'bad' : p.used >= 0.8 ? 'warn' : 'good') }, h('i', { style: { width: Math.min(100, p.used * 100).toFixed(1) + '%' } })), onClick: () => expenseDrill(selMonth, p.name, [p.name]) }))),
    h('p', { class: 'md-hint' }, 'Spend these any time in the year. They are not divided by month and are not part of the monthly budget.')) : null;
  const budgetPanel = hasBudgets ? (() => {
    if (!bl.length) return h('div', { class: 'md-panel md-budget' }, h('h3', { class: 'md-ph' }, 'Budget'), poolBlock, h('p', { class: 'md-hint' }, h('a', { href: '#/flow/categories' }, 'Edit budgets ›')));
    const tb = bl.reduce((a, l) => a + l.budget, 0), ts = bl.reduce((a, l) => a + l.spent, 0), used = tb ? ts / tb : 0, left = tb - ts;
    const nOver = bl.filter((l) => l.status === 'over').length, nNear = bl.filter((l) => l.status === 'near').length;
    const tone2 = statusOf(used) === 'over' ? 'bad' : statusOf(used) === 'near' ? 'warn' : 'good';
    const pastDay = isCur ? Math.min(day, br.days) : null;
    const inList = new Set(bl.map((l) => l.name.toLowerCase()));
    const noMonthly = [...br.lines.filter((l) => !inList.has(l.name.toLowerCase()) && !l.yearlyOnly).map((l) => ({ name: l.name, spent: l.spent })), ...br.unbudgeted].filter((x) => x.spent > 0.5).sort((x, y) => y.spent - x.spent);
    const noMonthlyTotal = noMonthly.reduce((a, x) => a + x.spent, 0);
    const monthlyEls = [
      h('p', { class: 'big-line' }, h('b', { class: left < 0 ? 'neg' : '' }, money(ts)), h('span', { class: 'muted' }, ` of ${money(tb)} monthly budgets · ${pct(used, 0)} used`)),
      bar(ts, tb, tone2),
      h('p', { class: 'md-bsum' }, left >= 0 ? h('span', { class: 'pos' }, `${money(left)} left`) : h('span', { class: 'neg' }, `over by ${money(-left)}`),
        nOver ? h('span', { class: 'md-chip warn' }, `${nOver} over`) : null,
        nNear ? h('span', { class: 'md-chip warn' }, `${nNear} near`) : null,
        !nOver && !nNear ? h('span', { class: 'md-chip good' }, '✓ all within') : null),
      rowList(bl.map((l) => ({
        title: l.name,
        sub: `budget ${money(l.budget)} · ${pct(l.used, 0)} used` + (isCur && l.ahead ? ` · ahead of pace (${money(l.expected)} by day ${pastDay})` : ''),
        value: money(l.spent),
        tone: l.status === 'over' ? 'neg' : '',
        valueSub: l.left < 0 ? h('span', { class: 'neg' }, 'over by ' + money(-l.left)) : h('span', { class: l.status === 'near' ? 'warn' : 'pos' }, money(l.left) + ' left'),
        extra: h('span', { class: 'md-bmeter ' + (l.status === 'over' ? 'bad' : l.status === 'near' ? 'warn' : 'good') }, h('i', { style: { width: Math.min(100, l.used * 100).toFixed(1) + '%' } })),
        onClick: () => expenseDrill(selMonth, l.name, [l.name]),
      }))),
      noMonthlyTotal > 0.5 ? h('p', { class: 'md-hint' }, `${money(noMonthlyTotal)} went on categories with no monthly budget (${noMonthly.slice(0, 3).map((u) => u.name).join(', ')}${noMonthly.length > 3 ? ' and more' : ''}).`) : null,
    ];
    const both = !!poolBlock, sub = both && budgetSub === 'yearly' ? 'yearly' : 'monthly', pTot = poolList.reduce((a, x) => a + x.budget, 0);
    const subBtn = (id, text, val) => h('button', { type: 'button', role: 'tab', class: 'md-stab' + (sub === id ? ' on' : ''), 'aria-selected': String(sub === id), onclick: () => { budgetSub = id; rerender(); } }, text, h('small', null, val));
    return h('div', { class: 'md-panel md-budget' }, h('h3', { class: 'md-ph' }, 'Budget'),
      both ? h('div', { class: 'md-stabs', role: 'tablist' }, subBtn('monthly', 'Monthly', pct(used, 0)), subBtn('yearly', 'Yearly', pct(pTot ? poolList.reduce((a, x) => a + x.spent, 0) / pTot : 0, 0))) : null,
      ...(sub === 'yearly' ? [poolBlock] : monthlyEls),
      h('p', { class: 'md-hint' }, 'Tap a line for details · ', h('a', { href: '#/flow/categories' }, 'Edit budgets ›')));
  })() : null;
  if (!hasBudgets && monthTab === 'budget') monthTab = 'expenses';
  const tabBtn = (id, text, val) => h('button', { type: 'button', role: 'tab', class: 'md-tab md-tab-' + id + (monthTab === id ? ' on' : ''), 'aria-selected': monthTab === id ? 'true' : 'false', onclick: () => { monthTab = id; rerender(); } }, text, h('small', null, val));
  // phones: one list at a time under the tabs (Income, Expenses, Budget); wide screens: summary and Income on the left, Expenses | Budget as sub tabs on the right (Expenses first)
  return section(isCur ? 'This month in detail' : monthLabel(selMonth) + ' in detail', h('div', { class: 'md' + (hasBudgets ? ' has-budget' : ''), 'data-tab': monthTab },
    h('div', { class: 'md-left' }, h('div', { class: 'md-sum' }, budget, others),
    h('div', { class: 'md-tabs', role: 'tablist' }, tabBtn('income', 'Income', compact(rec)), tabBtn('expenses', 'Expenses', compact(spent)), hasBudgets ? tabBtn('budget', 'Budget', bl.length ? pct(bl.reduce((a, l) => a + l.spent, 0) / bl.reduce((a, l) => a + l.budget, 0), 0) : 'Pools') : null),
    incomePanel), h('div', { class: 'md-right' },
      hasBudgets ? h('div', { class: 'md-rtabs', role: 'tablist' }, [['expenses', 'Expenses', compact(spent)], ['budget', 'Budget', bl.length ? pct(bl.reduce((a, l) => a + l.spent, 0) / bl.reduce((a, l) => a + l.budget, 0), 0) : 'Pools']].map(([id, text, val]) => h('button', { type: 'button', role: 'tab', class: 'md-rtab' + ((monthTab === 'budget') === (id === 'budget') ? ' on' : ''), 'aria-selected': String((monthTab === 'budget') === (id === 'budget')), onclick: () => { monthTab = id; rerender(); } }, text, h('small', null, val)))) : null,
      expensePanel, budgetPanel)),
    [monthPicker(months, selMonth, (m) => { selMonth = m; rerender(); })]);
}

/** This year: interest income against spending, the shortfall, and ways to earn more interest. Read-only. */
function yearCard(data, all) {
  let o, ideas = [];
  try { o = yearOutlook(data, all); ideas = interestIdeas(data, all, o); } catch (e) { return null; }
  if (!(o.interest > 0) && !(o.spending > 0)) return null;
  const short = o.gap > 0, scale = Math.max(o.interest, o.spending, 1), w = (v) => Math.max(0, (v / scale) * 100).toFixed(2) + '%';
  const seg = (cls, v, label) => (v > 0.5 ? h('i', { class: 'yc-seg ' + cls, style: { width: w(v) }, title: `${label}: ${money(v)}` }) : null);
  const mon = (m) => monthLabel ? monthLabel(m) : m;
  const sheetInterest = () => ({ title: `${o.year}: interest income`, note: `${money(o.interestSoFar)} received so far plus ${money(o.interestToCome)} still expected this year.`, rows: [
    { group: 'By source', v: money(o.interest), tone: 'inc', rows: o.bySource.map((g) => ({ l: g.name, v: money(g.received + g.toCome), n: `${money(g.received)} received · ${money(g.toCome)} to come` })) },
    { group: 'Received so far', v: money(o.interestSoFar), tone: 'inc', open: false, rows: o.byMonth.filter((x) => x.received > 0).map((x) => ({ l: mon(x.month), v: money(x.received) })) },
    { group: 'Still to come', v: money(o.interestToCome), open: false, rows: o.byMonth.filter((x) => x.toCome > 0).map((x) => ({ l: mon(x.month), v: money(x.toCome) })) },
  ], foot: 'Expected interest comes from your bonds, lending, deposits and other fixed income lines, month by month.' });
  const sheetSpending = () => ({ title: `${o.year}: spending`, note: `${money(o.spentSoFar)} spent so far, plus ${money(o.regularLeft)} for the regular months left and ${money(o.poolLeft)} still unspent in yearly pools.`, rows: [
    { group: 'Spent so far, by category', v: money(o.spentSoFar), tone: 'exp', rows: o.byCat.map((c) => ({ l: c.name, v: money(c.amount) })) },
    { group: 'Spent so far, by month', v: money(o.spentSoFar), tone: 'exp', open: false, rows: o.byMonth.filter((x) => x.spent > 0).map((x) => ({ l: mon(x.month), v: money(x.spent) })) },
    { group: 'Regular months left', v: money(o.regularLeft), open: false, rows: [{ l: 'A usual regular month', v: money(o.usual), n: o.hasHistory ? 'middle of your earlier months, yearly pools left out' : 'rough: too little history yet' }, { l: 'Months left', v: String(o.monthsLeft) }, { l: 'Rest of this month', v: money(Math.max(0, o.usual - o.curRegular)) }] },
    o.poolLeft > 0.5 ? { group: 'Yearly pools still unspent', v: money(o.poolLeft), open: false, rows: o.pools.filter((p) => p.left > 0.5).map((p) => ({ l: p.name, v: money(p.left), n: `${money(p.spent)} of ${money(p.budget)} used` })) } : null,
  ].filter(Boolean), foot: 'Counts the lines switched on for spending (Settings). Investments, transfers, claims and income are not spending.' });
  const row = (label, total, sub, build, ...segs) => tapSheet(h('div', { class: 'yc-row' }, h('div', { class: 'yc-head' }, h('b', null, label, h('span', { class: 'yc-go', 'aria-hidden': 'true' }, ' ›')), h('b', null, money(total))), h('div', { class: 'yc-track', role: 'img', 'aria-label': `${label} ${money(total)}. ${sub}` }, ...segs), h('small', { class: 'yc-sub' }, sub)), build);
  const top = ideas.filter((i) => i.short).sort((a, b) => (b.gain || 0) - (a.gain || 0)).slice(0, 2);
  return section(`${o.year}: interest income vs spending`, h('div', { class: 'yc' },
    h('p', { class: 'big-line' }, h('b', { class: short ? 'neg' : 'pos' }, money(Math.abs(o.gap))), h('span', { class: 'muted' }, short ? ' short this year' : ' to spare this year'), h('span', { class: 'muted' }, ` · interest covers ${pct(Math.min(o.covered, 9.99), 0)}`)),
    row('Interest', o.interest, `${money(o.interestSoFar)} received · ${money(o.interestToCome)} to come`, sheetInterest, seg('yc-in', o.interestSoFar, 'Received so far'), seg('yc-in-l', o.interestToCome, 'Still to come'), short ? seg('yc-gap', o.gap, 'Shortfall') : null),
    row('Spending', o.spending, `${money(o.spentSoFar)} spent · ${money(o.regularLeft + o.poolLeft)} still to spend`, sheetSpending, seg('yc-sp', o.spentSoFar, 'Spent so far'), seg('yc-sp-l', o.regularLeft, 'Regular months left'), seg('yc-sp-p', o.poolLeft, 'Unspent in yearly pools'), !short ? seg('yc-spare', -o.gap, 'To spare') : null),
    h('div', { class: 'yc-key', 'aria-hidden': 'true' }, h('span', null, h('i', { class: 'k-in' }), 'interest'), h('span', null, h('i', { class: 'k-sp' }), 'spending'), h('span', null, h('i', { class: 'k-l' }), 'still to come'), o.poolLeft > 0.5 ? h('span', null, h('i', { class: 'k-p' }), 'yearly pools') : null, h('span', null, h('i', { class: short ? 'k-gap' : 'k-spare' }), short ? 'shortfall' : 'to spare')),
    top.length ? h('ul', { class: 'yc-ideas' }, top.map((i) => h('li', null, i.short))) : null,
    h('details', { class: 'yc-more' }, h('summary', null, 'How this is worked out' + (ideas.length ? ' and all ideas' : '')),
      h('p', { class: 'note' }, `Spending for the rest of the year = ${money(o.usual)} a regular month × ${o.monthsLeft} ${o.monthsLeft === 1 ? 'month' : 'months'} left${o.poolLeft > 0.5 ? ` + ${money(o.poolLeft)} still unspent in yearly pools` : ''}.` + (o.hasHistory ? '' : ' Too little history yet, so the usual month is rough.')),
      ideas.length ? h('ul', { class: 'hc-moves' }, ideas.map((i) => h('li', null, h('b', null, i.title), ' ', i.text))) : null,
      ideas.length ? h('p', { class: 'note' }, 'Rule-based ideas from your own holdings, not investment advice. Check safety and lock-in before moving money.') : null)));
}

/** Money paid for a company or a friend that has not come back yet. Not spending; shown only while something is due. */
function claimCard(data) {
  const sum = claimSummary(data);
  if (!sum.people.length) return null;
  const n = sum.people.reduce((a, p) => a + p.count, 0);
  return section('To claim back · ' + money(sum.total), h('div', null,
    rowList(sum.people.slice(0, 6).map((p) => ({ title: p.from, sub: `${p.count} ${p.count === 1 ? 'claim' : 'claims'} · since ${dateStr(p.oldest)}`, value: money(p.pending), tone: 'warn', onClick: () => { location.hash = '#/cash/claims'; } }))),
    h('p', { class: 'note' }, `${n} ${n === 1 ? 'payment' : 'payments'} you made for others. They are not counted as spending or in budgets.`)));
}
export function render() {
  const { all, data } = S;
  const months = C.ledgerMonths(data);
  const cur = C.monthKey(all.asOf);
  if (!selMonth || !months.includes(selMonth)) selMonth = months.includes(cur) ? cur : months[months.length - 1];
  const series = C.netWorthSeries(data, all);
  const rets = C.returns(data, all), ox = C.overallXirr(data, all, rets);
  let plan = null; try { plan = monthPlan(data, all, P.cfg(data).outlooks); } catch (e) { plan = null; }
  const place = (el, ...cls) => { if (el) el.classList.add(...cls); return el; };
  const root = h('div', { class: 'page dash' });
  const parts = [
    hero(all, series, ox), tiles(all, data, C.monthCashflow(data, all, C.monthKey(all.asOf)), plan),
    place(actionCentre(data, all), 'span-12'),
    place(thisMonth(data, all, months), 'span-12'),
    place(yearCard(data, all), 'span-12'),
    place(claimCard(data), 'span-12'),
    place(investCard(data, all, plan), 'span-12'),
    place(allocation(all), 'span-7'), place(riskAlerts(all), 'span-5'),
    place(returnsCard(data, all, rets, ox), 'span-12'),
    place(netWorthHistory(data, all), 'span-12')];
  root.append(...parts.filter(Boolean));
  return root;
}
