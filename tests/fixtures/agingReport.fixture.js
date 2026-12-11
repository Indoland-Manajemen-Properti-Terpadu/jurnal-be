const moment = require('moment-timezone');
const { buildMatrix } = require('../../src/modules/agingReport/agingReport.calc');
const { AGING_BUCKETS } = require('../../src/modules/purchaseBill/purchaseBill.aging');

/** Synthetic export sample; never reads a database. */
const agingReportFixture = (kind = 'receivable', precision = 4, count = 6) => {
  const invoices = Array.from({ length: count }, (_, index) => {
    const remainingAmount = index === 2 ? -1500.1234 : 1234567890.4567 + index;
    const bucket = AGING_BUCKETS[index % AGING_BUCKETS.length].key;
    const days = [0, 15, 45, 75, 120][index % AGING_BUCKETS.length];
    return {
      id: `fixture-${index}`,
      transactionNumber: `SAMPLE-${kind === 'receivable' ? 'INV' : 'FKT'}-${String(index + 1).padStart(4, '0')}`,
      transactionDate: '2026-01-01',
      dueDate: moment.tz('2026-09-30', 'Asia/Jakarta').subtract(days, 'days').format('YYYY-MM-DD'),
      party: { id: `p-${index % 3}`, name: `PT Contoh ${index % 3} (data sintetis)` },
      unit: null,
      daysPastDue: days,
      agingBucket: bucket,
      originalAmount: remainingAmount < 0 ? 1000 : remainingAmount + 100,
      paidAmount: remainingAmount < 0 ? 1000 - remainingAmount : 100,
      returnedAmount: 0,
      creditAppliedAmount: 0,
      remainingAmount,
    };
  });
  const matrix = buildMatrix(invoices, { precision });
  return {
    kind,
    precision,
    asOf: '2026-09-30',
    groupBy: 'party',
    buckets: AGING_BUCKETS,
    ...matrix,
    reconciliation: {
      scope: 'site',
      invoiceBalance: matrix.totals.total,
      ledgerBalance: matrix.totals.total,
      difference: 0,
      status: 'MATCHED',
      accounts: [],
      journals: [],
    },
    outsideAging:
      kind === 'payable'
        ? [
            { accountNumber: '2-10160', label: 'Hutang retensi (tidak termasuk umur)', amount: 12345.6789 },
            { accountNumber: '2-10150', label: 'Barang diterima belum ditagih (tidak termasuk umur)', amount: 54321.9876 },
          ]
        : [],
    warnings: [],
  };
};
module.exports = { agingReportFixture };
