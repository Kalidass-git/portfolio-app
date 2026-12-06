import { maturityFromTenure as m } from '../js/calc.js';
let bad = 0; const eq = (a, b, t) => { if (a !== b) { bad++; console.log('FAIL', t, a, b); } };
eq(m('2026-12-06', 1, 'Years'), '2027-12-06', '1 year');
eq(m('2026-01-31', 1, 'Months'), '2026-02-28', 'month end clamps');
eq(m('2026-12-06', 90, 'Days'), '2027-03-06', '90 days');
eq(m('2026-12-06', 1.5, 'Years'), '2028-06-06', '1.5 years');
eq(m('2026-12-06', 0, 'Years'), '', 'no tenure');
eq(m('', 2, 'Years'), '', 'no start');
console.log(bad ? 'FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
