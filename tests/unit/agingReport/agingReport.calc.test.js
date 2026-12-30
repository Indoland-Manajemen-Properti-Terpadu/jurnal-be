const {
  idOf,
  reportBounds,
  reconstructInvoices,
  buildMatrix,
} = require('../../../src/modules/agingReport/agingReport.calc');
const { bucketOf, daysBetween } = require('../../../src/modules/purchaseBill/purchaseBill.aging');

const bounds = reportBounds('2026-09-30', new Date('2026-12-10T12:00:00Z'));
const invoice = (extra = {}) => ({
  _id: 'i',
  transactionNumber: 'INV/01',
  customer: 'c',
  vendor: 'c',
  status: 'PAID',
  transactionDate: '2026-01-01',
  dueDate: '2026-09-01',
  remainingAmount: 0,
  finalAmount: 100,
  journalTransaction: 'j',
  items: [{ journalTransaction: 'j' }],
  ...extra,
});
const journal = (id, date, extra = {}) => ({ _id: id, transactionDate: date, ...extra });
const reconstruct = (extra = {}) =>
  reconstructInvoices({
    kind: 'receivable',
    documents: [invoice()],
    payments: [],
    returns: [],
    journals: [journal('j', '2026-01-01')],
    postings: [{ journalId: 'j', account: 'ar', debit: 100, credit: 0 }],
    accountIds: new Set(['ar']),
    contacts: [{ _id: 'c', displayName: 'Pelanggan' }],
    bounds,
    ...extra,
  });

test.each([
  [-1, 'current'],
  [0, 'current'],
  [1, 'days1to30'],
  [30, 'days1to30'],
  [31, 'days31to60'],
  [60, 'days31to60'],
  [61, 'days61to90'],
  [90, 'days61to90'],
  [91, 'over90'],
])('shared aging boundary %s', (days, expected) => expect(bucketOf(days)).toBe(expected));
test('Jakarta midnight, leap day and strict future validation', () => {
  const now = new Date('2026-12-09T17:00:00Z');
  expect(reportBounds(undefined, now).asOf).toBe('2026-12-10');
  expect(() => reportBounds('2026-12-11', now)).toThrow('hari ini');
  expect(() => reportBounds('2026-02-30', now)).toThrow('valid');
  expect(reportBounds('2024-02-29', now).asOf).toBe('2024-02-29');
  expect(daysBetween('2026-09-29T17:00:00Z', '2026-09-30')).toBe(0);
});
test('a currently paid invoice retains its historical balance and ignores payments after cutoff', () => {
  const result = reconstruct({
    payments: [
      { sale: 'i', amount: 20, paymentDate: '2026-09-30T16:59:59Z' },
      { sale: 'i', amount: 80, paymentDate: '2026-09-30T17:00:00Z' },
    ],
  });
  expect(result.invoices[0]).toMatchObject({
    remainingAmount: 80,
    paidAmount: 20,
    agingBucket: 'days1to30',
    daysPastDue: 29,
  });
});
test('future and draft invoices excluded; no remainingAmount shortcut', () => {
  expect(
    reconstruct({ documents: [invoice({ status: 'DRAFT' }), invoice({ transactionDate: '2026-10-01' })] }).invoices
  ).toEqual([]);
  expect(reconstruct().invoices[0].remainingAmount).toBe(100);
});
test('AR returns, credit applications and overpayments use accounting dates', () => {
  const result = reconstruct({
    payments: [{ sale: 'i', amount: 30, overpaymentAmount: 10, paymentDate: '2026-02-01' }],
    returns: [
      {
        sale: 'i',
        status: 'POSTED',
        postedAt: '2026-03-01',
        transactionDate: '2026-03-01',
        appliedToInvoice: 10,
        applications: [
          { sale: 'i', amount: 5, appliedAt: '2026-04-01' },
          { sale: 'i', amount: 50, appliedAt: '2026-10-01' },
        ],
      },
    ],
  });
  expect(result.invoices[0]).toMatchObject({
    paidAmount: 20,
    returnedAmount: 10,
    creditAppliedAmount: 5,
    remainingAmount: 65,
  });
});
test('late fees and adjustments are not pulled backwards from current totals', () => {
  const result = reconstruct({
    documents: [invoice({ finalAmount: 180, lateFeeAmount: 80 })],
    journals: [journal('j', '2026-01-01'), journal('late', '2026-10-01', { sourceType: 'SALE_ADJUSTMENT', sourceId: 'i' })],
    postings: [
      { journalId: 'j', account: 'ar', debit: 100 },
      { journalId: 'late', account: 'ar', debit: 80 },
    ],
  });
  expect(result.invoices[0].originalAmount).toBe(100);
});
test.each([
  ['2026-10-01', 100],
  ['2026-09-01', 0],
])('void follows reversal accounting date %s, not current status', (date, balance) => {
  const result = reconstruct({
    documents: [invoice({ status: 'VOID' })],
    journals: [journal('j', '2026-01-01', { status: 'VOID', reversedBy: 'r' }), journal('r', date)],
    postings: [
      { journalId: 'j', account: 'ar', debit: 100 },
      { journalId: 'r', account: 'ar', credit: 100 },
    ],
  });
  expect(result.invoices.reduce((sum, row) => sum + row.remainingAmount, 0)).toBe(balance);
});
test('AP settles only posted PVs using journal date rather than PR/date-created/paidAt', () => {
  const result = reconstruct({
    kind: 'payable',
    postings: [{ journalId: 'j', account: 'ar', credit: 100 }],
    payments: [
      { status: 'DRAFT', transactionDate: '2026-01-01', items: [{ bill: 'i', amount: 99 }] },
      { journalTransaction: 'p', paidAt: '2026-10-05', items: [{ bill: 'i', amount: 25 }] },
    ],
    journals: [journal('j', '2026-01-01'), journal('p', '2026-09-30')],
  });
  expect(result.invoices[0].remainingAmount).toBe(75);
});
test('voided payment contributes before reversal and not on/after reversal', () => {
  const data = {
    kind: 'payable',
    postings: [{ journalId: 'j', account: 'ar', credit: 100 }],
    payments: [{ status: 'VOID', journalTransaction: 'p', items: [{ bill: 'i', amount: 25 }] }],
    journals: [journal('j', '2026-01-01'), journal('p', '2026-09-01', { reversedBy: 'r' }), journal('r', '2026-10-01')],
  };
  expect(reconstruct(data).invoices[0].remainingAmount).toBe(75);
  expect(
    reconstruct({ ...data, bounds: reportBounds('2026-10-01', new Date('2026-12-10')) }).invoices[0].remainingAmount
  ).toBe(100);
});
test('AP return credits without journals keep their historical void date', () => {
  const result = reconstruct({
    kind: 'payable',
    documents: [
      invoice({ creditApplications: [{ amount: 30, appliedAt: '2026-02-01', voided: true, voidedAt: '2026-10-01' }] }),
    ],
    postings: [{ journalId: 'j', account: 'ar', credit: 100 }],
  });
  expect(result.invoices[0].remainingAmount).toBe(70);
});
test('negative balances are kept in aging, not clamped to zero', () => {
  const result = reconstruct({ payments: [{ sale: 'i', amount: 110, paymentDate: '2026-02-01' }] });
  expect(result.invoices[0].remainingAmount).toBe(-10);
});
test('archived payments before/after cutoff and legacy warnings are explicit', () => {
  expect(
    reconstruct({ payments: [{ sale: 'i', amount: 10, paymentDate: '2026-02-01', deleted: true, deletedAt: '2026-10-01' }] })
      .invoices[0].remainingAmount
  ).toBe(90);
  expect(reconstruct({ journals: [], postings: [] }).warnings[0].code).toBe('MISSING_INVOICE_JOURNAL');
});
const row = (id, value, extra = {}) => ({
  id,
  transactionNumber: id,
  party: { id: 'c', name: 'PT Contoh', contactNumber: 'C01' },
  unit: null,
  transactionDate: '2026-01-01',
  dueDate: '2026-01-01',
  daysPastDue: 100,
  agingBucket: 'over90',
  originalAmount: value,
  paidAmount: 0,
  returnedAmount: 0,
  creditAppliedAmount: 0,
  remainingAmount: value,
  ...extra,
});
test('totals sum raw values, independently from rounded invoice rows', () => {
  const report = buildMatrix([row('1', 0.4), row('2', 0.4), row('3', 0.4)], { precision: 0 });
  expect(report.invoices.map((item) => item.remainingAmount)).toEqual([0, 0, 0]);
  expect(report.totals.total).toBe(1);
  expect(report.summary).toMatchObject({ partyCount: 1, invoiceCount: 3, over90: { amount: 1, percent: 100 } });
});
test('search is literal and unit grouping has an explicit unassigned group', () => {
  const invoices = [row('1', 10), row('2', 20, { unit: { id: 'unit', name: 'A-101' } })];
  expect(buildMatrix(invoices, { precision: 4, search: '.*' }).rows).toEqual([]);
  expect(buildMatrix(invoices, { precision: 4, groupBy: 'unit' }).rows.map((item) => item.name)).toEqual([
    'A-101',
    'Tanpa unit',
  ]);
  expect(buildMatrix(invoices, { precision: 4, groupBy: 'invoice', search: '2' }).rows[0].total).toBe(20);
});

test('BSON ids use hexadecimal strings rather than the internal binary id buffer', () => {
  const bsonId = { id: Buffer.from('binary'), toHexString: () => '507f1f77bcf86cd799439011' };
  expect(idOf(bsonId)).toBe('507f1f77bcf86cd799439011');
  expect(idOf({ _id: bsonId })).toBe('507f1f77bcf86cd799439011');
});

test('AP return of a paid bill remains a negative invoice until refund or transfer', () => {
  const base = {
    kind: 'payable',
    documents: [invoice()],
    payments: [{ journalTransaction: 'paid', items: [{ bill: 'i', amount: 100 }] }],
    returns: [
      {
        _id: 'ret',
        bill: 'i',
        status: 'POSTED',
        postedAt: '2026-03-01',
        transactionDate: '2026-03-01',
        finalAmount: 30,
        appliedToBill: 0,
        journalTransaction: 'r',
      },
    ],
    journals: [journal('j', '2026-01-01'), journal('paid', '2026-02-01'), journal('r', '2026-03-01')],
    postings: [{ journalId: 'j', account: 'ar', credit: 100 }],
  };
  expect(reconstruct(base).invoices[0].remainingAmount).toBe(-30);
  const refunded = {
    ...base,
    returns: [{ ...base.returns[0], refundAmount: 10, refundJournal: 'refund', refundDate: '2026-04-01' }],
    journals: [...base.journals, journal('refund', '2026-04-01')],
  };
  expect(reconstruct(refunded).invoices[0].remainingAmount).toBe(-20);
  const transferred = {
    ...base,
    documents: [
      invoice(),
      invoice({
        _id: 'other',
        transactionNumber: 'INV/02',
        journalTransaction: 'other-j',
        creditApplications: [{ source: 'RETURN', sourceId: 'ret', amount: 20, appliedAt: '2026-05-01' }],
      }),
    ],
    journals: [...base.journals, journal('other-j', '2026-04-01')],
    postings: [...base.postings, { journalId: 'other-j', account: 'ar', credit: 100 }],
  };
  const rows = reconstruct(transferred).invoices;
  expect(rows.find((entry) => entry.id === 'i').remainingAmount).toBe(-10);
  expect(rows.find((entry) => entry.id === 'other').remainingAmount).toBe(80);
  expect(rows.reduce((sum, entry) => sum + entry.remainingAmount, 0)).toBe(70);
});
describe('older invoices that are not fully journaled (PRO-192)', () => {
  const imported = (extra = {}) =>
    invoice({ journalTransaction: undefined, items: [], isLegacy: true, initialPaidAmount: 40, ...extra });
  const noJournals = { journals: [], postings: [] };

  test('an imported invoice owes its total less the paid amount it was imported with', () => {
    const result = reconstruct({ ...noJournals, documents: [imported()] });
    expect(result.invoices[0]).toMatchObject({ originalAmount: 100, paidAmount: 40, remainingAmount: 60 });
    expect(result.contributions.reduce((sum, { amount }) => sum + amount, 0)).toBe(60);
  });
  test('an imported invoice settled by a later receipt is open before the receipt and gone after it', () => {
    const settledOn = (paymentDate) =>
      reconstruct({ ...noJournals, documents: [imported()], payments: [{ sale: 'i', amount: 60, paymentDate }] });
    expect(settledOn('2026-09-30').invoices).toEqual([]);
    expect(settledOn('2026-10-01').invoices[0].remainingAmount).toBe(60);
  });

  const fine = (id, date, description, amount, extra = {}) => ({
    journals: [journal('j', '2026-01-01'), journal(id, date, extra)],
    postings: [
      { journalId: 'j', account: 'ar', debit: 100 },
      { journalId: id, account: 'ar', debit: Math.max(amount, 0), credit: Math.max(-amount, 0), description },
    ],
  });
  test.each([
    ['Penambahan Denda Keterlambatan Invoice INV/01', 25, 125],
    ['Koreksi Pengurangan AR Denda Invoice INV/01', -25, 75],
    ['Penyesuaian Penambahan Piutang Invoice INV/01', 25, 125],
    ['Penyesuaian Pengurangan Piutang Air Bersih - Invoice INV/01', -25, 75],
  ])('a journal without a source belongs to the invoice it names: %s', (description, amount, balance) => {
    const result = reconstruct(fine('f', '2026-05-01', description, amount));
    expect(result.invoices[0].remainingAmount).toBe(balance);
    expect(result.contributions).toContainEqual(expect.objectContaining({ journalId: 'f', amount }));
  });
  test('it counts from its own date, once, and only when the system wrote it for a known invoice', () => {
    const text = 'Penambahan Denda Keterlambatan Invoice INV/01';
    const balance = (...args) => reconstruct(fine(...args)).invoices[0].remainingAmount;
    expect(balance('f', '2026-10-01', text, 25)).toBe(100);
    expect(balance('f', '2026-05-01', text, 25, { sourceType: 'SALE_ADJUSTMENT', sourceId: 'i' })).toBe(125);
    expect(balance('f', '2026-05-01', 'Penambahan Denda Keterlambatan Invoice INV/99', 25)).toBe(100);
    expect(balance('f', '2026-05-01', 'Koreksi manual Invoice INV/01', 25)).toBe(100);
  });
  test('an invoice journal after the report date is not a mapping problem', () => {
    const result = reconstruct({
      documents: [invoice({ transactionDate: '2026-10-05' })],
      journals: [journal('j', '2026-10-05')],
      postings: [],
    });
    expect(result.warnings).toEqual([]);
  });
});
