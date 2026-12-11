const moment = require('moment-timezone');
const { timeline } = require('../../fixtures/agingReport.timeline');
const { reportBounds, reconstructInvoices, buildMatrix } = require('../../../src/modules/agingReport/agingReport.calc');
const { computeBalance } = require('../../../src/modules/account/account.hierarchy');

const expected = [1000, 1000, 800, 800, 700, 700, 650, 650, 650, 1150, 1150];
describe.each(['receivable', 'payable'])('%s synthetic month-end reconciliation', (kind) => {
  test.each(expected.map((balance, month) => [month + 1, balance]))('2026 month %s reconciles to %s', (month, balance) => {
    const fixture = timeline(kind);
    const asOf = moment
      .utc([2026, month - 1, 1])
      .endOf('month')
      .format('YYYY-MM-DD');
    const bounds = reportBounds(asOf, new Date('2026-12-11'));
    fixture.postings = fixture.postings.filter((posting) => new Date(posting.transactionDate) <= bounds.end);
    const { invoices } = reconstructInvoices({ ...fixture, bounds });
    const report = buildMatrix(invoices, { precision: 4 });
    const ledger = fixture.postings.reduce(
      (sum, row) => sum + computeBalance(row.debit, row.credit, { category: { isDebit: kind === 'receivable' } }),
      0
    );
    expect(report.totals.total).toBe(balance);
    expect(ledger).toBe(balance);
    expect(report.totals.total - ledger).toBe(0);
  });
});
