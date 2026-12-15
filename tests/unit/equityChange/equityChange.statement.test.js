const XLSX = require('xlsx');
const { toXlsx } = require('../../../src/modules/equityChange/equityChange.export');

jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));
const { buildStatement } = require('../../../src/modules/equityChange/equityChange.statement');

const accounts = [
  ['opening', '3-10000', 'EKU'],
  ['capital', '3-10003', 'EKU'],
  ['reserve', '3-10001', 'EKU'],
  ['retained', '3-10002', 'EKU'],
  ['income', '4-10001', 'PDP'],
].map(([id, accountNumber, categoryID]) => ({ _id: id, name: id, accountNumber, category: { categoryID, isDebit: false } }));
const line = (account, credit, debit, journal, memo = '') => ({ account, credit, debit, journal, memo });
const make = (extra = {}) =>
  buildStatement({
    accounts,
    mappings: {},
    precision: 2,
    lang: 'id',
    nonprofit: false,
    startDate: '2026-11-01',
    endDate: '2026-11-04',
    openingById: new Map([
      ['capital', { credit: 950 }],
      ['reserve', { credit: 10 }],
      ['retained', { credit: 35 }],
    ]),
    periodById: new Map(),
    entries: [],
    closingById: new Map(),
    sheet: { totals: { equity: { compareBalance: 995 } }, totalEquity: 995 },
    ...extra,
  });
const entries = [
  { ...line('capital', 55, 0, 'deposit'), equityMovement: 'capital_contribution' },
  { ...line('capital', 0, 5, 'withdrawal'), equityMovement: 'owner_distribution' },
  line('reserve', 6.25, 0, 'allocation'),
  line('retained', 0, 6.25, 'allocation'),
  line('reserve', 0, 2.25, 'release'),
  line('retained', 2.25, 0, 'release'),
];
const posted = new Map([
  ['capital', { credit: 55, debit: 5 }],
  ['reserve', { credit: 6.25, debit: 2.25 }],
  ['retained', { credit: 2.25, debit: 6.25 }],
  ['income', { credit: 10, debit: 0 }],
]);
test('separates deposits and withdrawals on the same account, internal transfers total zero', () => {
  const r = make({ entries, periodById: posted, sheet: { totals: { equity: { compareBalance: 995 } }, totalEquity: 1055 } });
  expect(r.tables.matrix.rows.find((x) => x.key === 'deposit').values.at(-1)).toBe(55);
  expect(r.tables.matrix.rows.find((x) => x.key === 'withdrawal').values.at(-1)).toBe(-5);
  ['allocation', 'release'].forEach((key) => expect(r.tables.matrix.rows.find((x) => x.key === key).values.at(-1)).toBe(0));
  expect(r.closing).toBe(1055);
  expect(Object.values(r.checks)).toEqual([0, 0, 0, 0]);
});
test('nonprofit separates owner activity from surplus and preserves reserve balances', () => {
  const r = make({
    nonprofit: true,
    entries,
    periodById: posted,
    sheet: { totals: { equity: { compareBalance: 995 } }, totalEquity: 1055 },
  });
  expect(r.hasOwner).toBe(true);
  expect(r.profit).toBe(10);
  expect(r.reserve).toBe(14);
  expect(r.tables.summary.rows.find((x) => x.kind === 'review').values).toEqual([50, 0, 50]);
  expect(r.tables.summary.rows.at(-1).values).toEqual([1041, 14, 1055]);
});
test('closing journals transfer results without doubling equity, including account details', () => {
  const r = make({
    periodById: new Map([['income', { credit: 10, debit: 0 }]]),
    closingById: new Map([['retained', { credit: 10 }]]),
    sheet: { totals: { equity: { compareBalance: 995 } }, totalEquity: 1005 },
  });
  expect(r.profit).toBe(10);
  expect(r.closing).toBe(1005);
  expect(r.checks.details).toBe(0);
  expect(r.tables.accounts.rows.find((x) => x.id === 'retained').values).toEqual([35, 0, 10, 45]);
  expect(r.tables.accounts.rows.find((x) => x.code === '–').values).toEqual([0, 10, 10, 0]);
});
test('no activity and no sinking fund retains opening balances and creates no reserve income', () => {
  const r = make({ nonprofit: true, openingById: new Map([['capital', { credit: 995 }]]) });
  expect(r.hasReserve).toBe(false);
  expect(r.profit).toBe(0);
  expect(r.closing).toBe(995);
  expect(r.tables.summary.rows.at(-1).values).toEqual([995, 0, 995]);
});

test('never infers a distribution from a debit, account name or free-text description', () => {
  const sourceEntries = [line('capital', 0, 5, 'correction', 'prive dividen owner draw')];
  const r = make({
    entries: sourceEntries,
    periodById: new Map([['capital', { debit: 5, credit: 0 }]]),
    sheet: { totals: { equity: { compareBalance: 995 } }, totalEquity: 990 },
  });
  expect(r.hasOwner).toBe(false);
  expect(r.owner).toBe(0);
  expect(r.unclassifiedCount).toBe(1);
  expect(r.tables.summary.rows.find((row) => row.key === 'unclassified').values).toEqual([-5]);
  expect(r.sources[0]).toMatchObject({ classification: 'unclassified', debit: 5, code: '3-10003', journalId: 'correction' });
  expect(r.checks.closing).toBe(0);
});
test('reversing a tagged contribution reverses its classification without creating a distribution', () => {
  const sourceEntries = [
    { ...line('capital', 55, 0, 'original'), equityMovement: 'capital_contribution' },
    { ...line('capital', 0, 55, 'reversal'), equityMovement: 'capital_contribution' },
  ];
  const r = make({ entries: sourceEntries, periodById: new Map([['capital', { debit: 55, credit: 55 }]]) });
  expect(r.tables.matrix.rows.find((row) => row.key === 'deposit').values.at(-1)).toBe(0);
  expect(r.tables.matrix.rows.find((row) => row.key === 'withdrawal').values.at(-1)).toBe(0);
  expect(r.closing).toBe(995);
  expect(r.unclassifiedCount).toBe(0);
});

test('exports source evidence and aligns an unclassified row across periods where it is absent', () => {
  const empty = make();
  const unknown = make({
    entries: [{ ...line('capital', 0, 5, 'source-id', 'Correction'), transactionDate: '2026-11-02', journalNumber: 42 }],
    periodById: new Map([['capital', { debit: 5, credit: 0 }]]),
    sheet: { totals: { equity: { compareBalance: 995 } }, totalEquity: 990 },
  });
  const report = { ...unknown, lang: 'id', precision: 2, view: 'summary', breakdown: 'month', periods: [empty, unknown] };
  const workbook = XLSX.read(toXlsx(report, 'Example'), { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1 });
  expect(rows.find((row) => row[0] === 'Perubahan ekuitas belum diklasifikasikan')).toEqual([
    'Perubahan ekuitas belum diklasifikasikan',
    0,
    -5,
  ]);
  expect(rows.find((row) => row[0] === 'Ekuitas akhir periode')).toEqual(['Ekuitas akhir periode', 995, 990]);
  expect(rows.find((row) => row[0] === '42')).toEqual([
    '42',
    '02/11/2026',
    '3-10003 capital',
    'Perubahan ekuitas belum diklasifikasikan',
    5,
    0,
    'Correction',
  ]);
});
