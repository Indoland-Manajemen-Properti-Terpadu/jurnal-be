const { buildMatrix } = require('../../../src/modules/agingReport/agingReport.calc');
const { overviewView, rowsView, invoicesView, exportView } = require('../../../src/modules/agingReport/agingReport.views');

const DAYS = { current: 0, days1to30: 10, days31to60: 40, days61to90: 70, over90: 120 };
const BUCKETS = Object.keys(DAYS);
/** 120 customers with three invoices each; amounts have more decimals than the report shows. */
const invoices = Array.from({ length: 360 }, (_, index) => {
  const party = { id: `c${index % 120}`, name: `Unit ${String(index % 120).padStart(3, '0')}`, contactNumber: '' };
  const agingBucket = BUCKETS[index % 5];
  return {
    id: `i${index}`,
    transactionNumber: `INV/${String(index).padStart(4, '0')}`,
    referenceNumber: '',
    transactionDate: '2026-01-01',
    dueDate: '2026-02-01',
    party,
    unit: index % 2 ? party : null,
    daysPastDue: DAYS[agingBucket],
    agingBucket,
    originalAmount: 1000.126 + index,
    paidAmount: 0,
    returnedAmount: 0,
    creditAppliedAmount: 0,
    remainingAmount: index === 7 ? -50.555 : 1000.126 + index,
  };
});
const position = Object.freeze({ kind: 'receivable', asOf: '2026-09-30', precision: 2, invoices: Object.freeze(invoices) });
const full = buildMatrix(invoices, { precision: 2 });

test('the overview states the totals of the full report and a count per bucket', () => {
  const overview = overviewView({ ...position, signatures: new Map() });
  expect(overview.summary).toEqual(full.summary);
  BUCKETS.forEach((key) => expect(overview.aging[key]).toEqual({ amount: full.totals[key], count: 72 }));
  expect(overview).not.toHaveProperty('signatures');
});

test.each(['party', 'invoice', 'unit'])('the pages by %s together are the full report', (groupBy) => {
  const expected = buildMatrix(invoices, { precision: 2, groupBy });
  const first = rowsView(position, { groupBy });
  const pages = Array.from({ length: first.pagination.totalPages }, (_, index) =>
    rowsView(position, { groupBy, page: index + 1 })
  );
  const rows = pages.flatMap((page) => page.rows);
  expect(first.rows).toHaveLength(Math.min(50, expected.rows.length));
  expect(rows.map(({ id, total }) => [id, total])).toEqual(expected.rows.map(({ id, total }) => [id, total]));
  pages.forEach((page) => expect(page.totals).toEqual(expected.totals));
  expect(rows.every((row) => !row.invoices && Boolean(row.invoice) === (groupBy === 'invoice'))).toBe(true);
});

test('a bucket and a search narrow rows, totals and the opened invoices alike', () => {
  const filter = { bucket: 'over90', search: 'unit 00' };
  const matching = invoices.filter((row) => row.agingBucket === 'over90' && row.party.name.startsWith('Unit 00'));
  const page = rowsView(position, filter);
  expect(page.pagination.total).toBe(new Set(matching.map((row) => row.party.id)).size);
  expect(page.totals.current).toBe(0);
  expect(page.totals.total).toBeCloseTo(
    matching.reduce((sum, row) => sum + row.remainingAmount, 0),
    2
  );
  const opened = page.rows.flatMap((row) => invoicesView(position, { ...filter, groupId: row.id }));
  expect(opened.map((row) => row.id).sort()).toEqual(matching.map((row) => row.id).sort());
});

test('a page past the end is empty and keeps the totals; the unit group without a unit can be opened', () => {
  expect(rowsView(position, { page: 99 })).toMatchObject({ rows: [], totals: full.totals });
  expect(invoicesView(position, { groupBy: 'unit', groupId: 'unassigned' })).toHaveLength(180);
});

test('an export holds every invoice, with the totals of the page', () => {
  const report = exportView({ ...position, reconciliation: { difference: 0 } });
  expect(report.totals).toEqual(full.totals);
  expect(report.rows.flatMap((row) => row.invoices)).toHaveLength(360);
});
