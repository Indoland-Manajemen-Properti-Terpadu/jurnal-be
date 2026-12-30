const mongoose = require('mongoose');
const { Sale } = require('./sale.model');
const { SALE_STATUS } = require('./sale.constant');
const { Contact } = require('../contact/contact.model');
const settingService = require('../setting/setting.service');
const agingReportService = require('../agingReport/agingReport.service');
const {
  before,
  buildMatrix,
  documentRow,
  filterInvoices,
  futureInvoiceRows,
  reportBounds,
} = require('../agingReport/agingReport.calc');
const { bucketOf, daysBetween } = require('../purchaseBill/purchaseBill.aging');
const { roundMoney } = require('../../utils/money');

const FIELDS = [
  'transactionNumber',
  'customerRefNumber',
  'customer',
  'transactionDate',
  'dueDate',
  'status',
  'finalAmount',
  'paidAmount',
  'returnedAmount',
  'creditAppliedAmount',
  'remainingAmount',
  'lateFeeAmount',
  'lateFeePaidAmount',
  'emails',
  'emailSentAt',
  'saleOrder',
].join(' ');

/**
 * Today's position from the balance each invoice holds, like the invoice list, its export and the sales cards.
 * Rebuilding it from journals misses older data (fines posted without a source, imported paid amounts) and
 * reads every posting of the site.
 */
const openInvoiceSnapshot = async (site, bounds) => {
  const siteId = new mongoose.Types.ObjectId(String(site));
  const [documents, precision] = await Promise.all([
    Sale.find(
      {
        site: siteId,
        deleted: false,
        status: { $nin: [SALE_STATUS.DRAFT, SALE_STATUS.VOID] },
        remainingAmount: { $gt: 0 },
      },
      FIELDS
    )
      .setOptions({ autopopulate: false })
      .lean(),
    settingService.getDecimalPrecision(site),
  ]);
  // Raw read: an archived customer still owes.
  const contacts = await Contact.collection
    .find(
      { site: siteId, _id: { $in: documents.map((doc) => doc.customer).filter(Boolean) } },
      { projection: { displayName: 1, companyName: 1, contactNumber: 1, contactType: 1 } }
    )
    .toArray();
  const contactById = new Map(contacts.map((contact) => [String(contact._id), contact]));
  const rawInvoices = documents
    .filter((doc) => before(doc.transactionDate, bounds.end))
    .map((doc) => {
      const daysPastDue = doc.dueDate ? Math.max(0, daysBetween(doc.dueDate, bounds.start)) : 0;
      return {
        ...documentRow(doc, contactById.get(String(doc.customer))),
        daysPastDue,
        agingBucket: bucketOf(daysPastDue),
      };
    });
  const rawFutureInvoices = futureInvoiceRows(documents, contacts, bounds);
  return {
    asOf: bounds.asOf,
    isToday: true,
    precision,
    summary: buildMatrix(rawInvoices, { precision }).summary,
    futureInvoices: {
      count: rawFutureInvoices.length,
      amount: roundMoney(
        rawFutureInvoices.reduce((sum, row) => sum + row.remainingAmount, 0),
        precision
      ),
    },
    rawInvoices,
    rawFutureInvoices,
  };
};

/**
 * The receivable snapshot for the workbench: invoice balances for today, the ledger rebuild for a past date.
 * `search` and `partyId` narrow the invoice rows only: `summary` stays that of the whole site.
 */
const getReceivableSnapshot = async (site, { asOf, search, partyId } = {}) => {
  const today = reportBounds();
  if (asOf && asOf !== today.asOf) {
    return agingReportService.getSnapshot(site, 'receivable', { asOf, search, partyId });
  }
  const snapshot = await openInvoiceSnapshot(site, today);
  if (!search && !partyId) return snapshot;
  return {
    ...snapshot,
    rawInvoices: filterInvoices(snapshot.rawInvoices, { search, partyId }),
    rawFutureInvoices: filterInvoices(snapshot.rawFutureInvoices, { search, partyId }),
  };
};

module.exports = { getReceivableSnapshot };
