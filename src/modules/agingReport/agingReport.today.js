const { getReceivableSnapshot } = require('../sale/sale.receivables.snapshot');
const { buildMatrix, reportBounds } = require('./agingReport.calc');
const { AGING_BUCKETS } = require('../purchaseBill/purchaseBill.aging');
const { roundMoney } = require('../../utils/money');
const service = require('./agingReport.service');

/**
 * The receivable report for the page. Today's position comes from the balance each invoice holds, the same source as
 * the receivables workbench, so both pages state one total; the ledger is only summed. What the page shows after a
 * click (the journals behind a difference and the data warnings) is left out here and read with the full report.
 * A past date or a tag filter needs the journals anyway, so it answers with the full report.
 * @param {string} site
 * @param {Object} options asOf, groupBy, search, partyId, tagIds, untagged
 * @returns {Promise<Object>}
 */
const getReceivableSummaryReport = async (site, options = {}) => {
  const today = reportBounds();
  const { asOf = today.asOf, groupBy = 'party', search, partyId, tagIds, untagged } = options;
  if (asOf !== today.asOf || untagged || (tagIds && tagIds.length)) {
    return service.getReport(site, 'receivable', options);
  }
  const [snapshot, ledger] = await Promise.all([getReceivableSnapshot(site), service.getReceivableLedger(site, today)]);
  const { precision, rawInvoices, futureInvoices } = snapshot;
  const { invoices, ...matrix } = buildMatrix(rawInvoices, { groupBy, search, partyId, precision });
  const invoiceBalance = rawInvoices.reduce((sum, invoice) => sum + invoice.remainingAmount, 0);
  const difference = roundMoney(invoiceBalance - ledger.balance, precision);
  return {
    kind: 'receivable',
    asOf: today.asOf,
    precision,
    tagLabels: [],
    groupBy,
    buckets: AGING_BUCKETS,
    ...matrix,
    reconciliation: {
      scope: 'site',
      invoiceBalance: roundMoney(invoiceBalance, precision),
      ledgerBalance: roundMoney(ledger.balance, precision),
      difference,
      status: difference === 0 ? 'MATCHED' : 'DIFFERENCE',
      accounts: ledger.accounts,
      ledgerUrl: service.ledgerUrl(today.asOf, ledger.accounts),
    },
    outsideAging: [],
    futureInvoices: { ...futureInvoices, message: service.FUTURE_RECEIVABLES_MESSAGE },
  };
};

module.exports = { getReceivableSummaryReport };
