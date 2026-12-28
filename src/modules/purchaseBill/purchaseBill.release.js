/**
 * Release of the retention (pelepasan retensi) of a purchase order or work order, and what the screens show about the
 * retention: the state of an order, the summary, the payables table and the reminders (see `purchase.retention.js`).
 *
 * The release is a vendor bill of its own kind (`RETENTION_RELEASE`), so it appears in Tagihan Vendor and gets a payment
 * request and a payment voucher like any bill. It is posted when it is made:
 *   Dr Hutang Retensi  /  Cr Hutang PPh + Hutang Usaha
 * The PPN is not billed again: it was part of the termin bills.
 */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { PurchaseBill } = require('./purchaseBill.model');
const { BILL_STATUS, BILL_KIND, BILL_SOURCE } = require('./purchaseBill.constant');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PO_STATUS, PO_OPEN_STATUSES } = require('../purchaseOrder/purchaseOrder.constant');
const orderService = require('../purchaseOrder/purchaseOrder.service');
const { Contact } = require('../contact/contact.model');
const journalService = require('../journal/journal.service');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { dueDateFor } = require('../paymentTerm/paymentTerm.schedule');
const common = require('../purchase/purchase.common');
const retention = require('../purchase/purchase.retention');
const { getDecimalPrecision } = require('../setting/setting.service');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Where the retention of each order stands, with what it needs from its bills: a release waiting for payment, the
 * released bill itself.
 * @param {Array<Object>} orders - purchase orders (documents or plain objects) with their `retention`
 * @param {string} site
 * @param {Object} [options] - `{ session, today }`
 * @returns {Promise<Map<string, Object>>} order id -> `retentionStateOf` result plus `releaseBill`
 */
const retentionStatesOf = async (orders, site, { session, today = new Date() } = {}) => {
  const ids = orders.map((o) => o._id);
  const releases = ids.length
    ? await PurchaseBill.find({
        site,
        kind: BILL_KIND.RETENTION_RELEASE,
        'retentionRelease.purchaseOrder': { $in: ids },
        status: { $ne: BILL_STATUS.VOID },
      })
        .setOptions({ autopopulate: false })
        .select('transactionNumber status remainingAmount total retentionRelease transactionDate')
        .session(session || null)
        .lean()
    : [];
  const byOrder = new Map();
  releases.forEach((bill) => byOrder.set(String(bill.retentionRelease.purchaseOrder), bill));
  return new Map(
    orders.map((order) => {
      const release = byOrder.get(String(order._id)) || null;
      const releasePending = !!release && (release.status === BILL_STATUS.DRAFT || (release.remainingAmount || 0) > 0);
      const state = retention.retentionStateOf(order.retention, {
        terminPaid: !!(order.retention && order.retention.maintenanceFrom),
        releasePending,
        today,
      });
      return [String(order._id), { ...state, releaseBill: release ? { id: String(release._id), ...release } : null }];
    })
  );
};

const assertReleasable = (order, state) => {
  if (!order.retention || !(order.retention.totalAmount > 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `${order.transactionNumber} tidak punya retensi`);
  }
  if (state.state === retention.RETENTION_STATE.RELEASING || state.releaseBill) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Retensi ${order.transactionNumber} sudah punya dokumen pelepasan`);
  }
  if (!(state.balance > 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Tidak ada retensi yang ditahan pada ${order.transactionNumber}`);
  }
  if (order.status !== PO_STATUS.MAINTENANCE) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `${order.transactionNumber} belum masuk masa pemeliharaan: faktur terakhir belum lunas`
    );
  }
};

/** The PPh account the termin bills of the order used (the release is withheld to the same account). */
const withholdingAccountOf = async (order, site, session) => {
  const bill = await PurchaseBill.findOne({
    site,
    'items.purchaseOrder': order._id,
    status: { $ne: BILL_STATUS.VOID },
    withholdingAmount: { $gt: 0 },
  })
    .setOptions({ autopopulate: false })
    .sort({ transactionDate: -1 })
    .select('withholdingAccount withholdingTaxCode')
    .session(session || null)
    .lean();
  return {
    account: idOf(bill && bill.withholdingAccount) || idOf(order.withholdingAccount),
    taxCode: (bill && bill.withholdingTaxCode) || order.withholdingTaxCode || '',
  };
};

/**
 * What the release of an order would be, without saving anything (the form shows it before "Lepas retensi").
 * @throws {ApiError} 404 / 400
 */
const previewRetentionRelease = async (data, site, { session } = {}) => {
  const order = await PurchaseOrder.findOne({ _id: data.purchaseOrder, site }).session(session || null);
  if (!order) throw new ApiError(httpStatus.NOT_FOUND, 'PO/SPK tidak ditemukan');
  if (!order.retention || !(order.retention.totalAmount > 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `${order.transactionNumber} tidak punya retensi`);
  }
  const state = (await retentionStatesOf([order], site, { session })).get(String(order._id));
  const precision = await common.getPrecision(site);
  const rate = retention.withholdingRateOf(order.retention.withheldWithholding, order.retention.withholdingBase);
  const amounts = retention.releaseAmounts({ amount: state.balance, withholdingPercent: rate }, precision);
  const sourceBills = await PurchaseBill.find({
    site,
    'items.purchaseOrder': order._id,
    status: { $nin: [BILL_STATUS.VOID, BILL_STATUS.DRAFT] },
  })
    .setOptions({ autopopulate: false })
    .session(session || null)
    .lean();
  const taxOf = new Map();
  sourceBills.forEach((bill) =>
    (bill.items || [])
      .filter((line) => String(line.purchaseOrder) === String(order._id))
      .forEach((line) => {
        (line.taxDetails || [])
          .filter((tax) => tax.impact === 'deduct')
          .forEach((tax) => {
            const key = `${tax.tax}:${tax.account}`;
            const held = Number(line.retentionAmount || 0);
            const entry = taxOf.get(key) || { ...tax, dppAmount: 0, amount: 0 };
            entry.dppAmount += (held * Number(tax.dppNumerator || 1)) / Number(tax.dppDenominator || 1);
            taxOf.set(key, entry);
          });
      })
  );
  const taxWithholdings = [...taxOf.values()].map((tax) => ({
    ...tax,
    amount: round((tax.dppAmount * tax.rate) / 100, precision),
  }));
  const itemWithholding = round(
    taxWithholdings.reduce((sum, tax) => sum + tax.amount, 0),
    precision
  );
  amounts.withholdingAmount = round(amounts.withholdingAmount + itemWithholding, precision);
  amounts.finalAmount = round(amounts.amount - amounts.withholdingAmount, precision);
  return {
    order,
    state,
    taxWithholdings,
    legacyWithholdingAmount: round(amounts.withholdingAmount - itemWithholding, precision),
    withholdingPercent: round(rate, 4),
    ...amounts,
    precision,
  };
};

/**
 * Release the retention of an order: a posted bill of kind RETENTION_RELEASE with the final handover (BAST) it needs.
 * The whole balance is released. Refused before the maintenance period is over.
 * @param {Object} data - `{ purchaseOrder, bastNumber, bastDate, releaseDate, memo, tags }`
 * @returns {Promise<PurchaseBill>}
 */
const createRetentionRelease = async (data, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const preview = await previewRetentionRelease(data, site, { session });
    const { order, state, precision } = preview;
    assertReleasable(order, state);
    const releaseDate = data.releaseDate || new Date();
    const dateError = retention.releaseDateError(state.releasableFrom, releaseDate);
    if (dateError) throw new ApiError(httpStatus.BAD_REQUEST, dateError);
    await common.assertPeriodOpen(releaseDate, site);

    const vendor = await Contact.findOne({ _id: idOf(order.vendor), site }).session(session);
    const withholding = await withholdingAccountOf(order, site, session);
    const accounts = {
      retention: await common.getMappedAccount(site, 'purchase_retention_payable'),
      payable:
        idOf(vendor && vendor.mappingAccount && vendor.mappingAccount.apAccount) ||
        (await common.getMappedAccount(site, 'accounts_payable')),
      withholding:
        preview.legacyWithholdingAmount > 0
          ? withholding.account || (await common.getMappedAccount(site, 'purchase_withholding_payable'))
          : null,
    };
    const description = `Pelepasan retensi ${order.transactionNumber} (BAST ${data.bastNumber})`;
    let transactionDetail;
    try {
      transactionDetail = retention.buildReleaseJournalLines({
        amount: preview.amount,
        withholdingAmount: preview.withholdingAmount,
        finalAmount: preview.finalAmount,
        accounts,
        taxWithholdings: preview.taxWithholdings,
        legacyWithholdingAmount: preview.legacyWithholdingAmount,
        description,
      });
    } catch (error) {
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, error.message);
    }

    const transactionNumber = await generatePurchaseNumber(site, 'bill', { session });
    const [bill] = await PurchaseBill.create(
      [
        {
          site,
          transactionNumber,
          transactionDate: releaseDate,
          vendor: idOf(order.vendor),
          kind: BILL_KIND.RETENTION_RELEASE,
          source: BILL_SOURCE.ORDER,
          purchaseOrders: [order._id],
          paymentTerm: idOf(order.paymentTerm),
          termSnapshot: order.termSnapshot || null,
          dueDate: dueDateFor(order.termSnapshot, { invoiceDate: releaseDate }) || releaseDate,
          items: [],
          subtotal: preview.amount,
          total: preview.amount,
          withholdingType: preview.withholdingAmount > 0 ? 'nominal' : null,
          withholdingValue: preview.withholdingAmount,
          withholdingAmount: preview.withholdingAmount,
          retentionTaxDetails: preview.taxWithholdings,
          withholdingAccount: withholding.account || null,
          withholdingTaxCode: withholding.taxCode,
          finalAmount: preview.finalAmount,
          remainingAmount: preview.finalAmount,
          retentionRelease: {
            purchaseOrder: order._id,
            bastNumber: data.bastNumber,
            bastDate: data.bastDate || releaseDate,
            withholdingPercent: preview.withholdingPercent,
          },
          payableAccount: accounts.payable,
          status: BILL_STATUS.VERIFIED,
          verifiedAt: new Date(),
          verifiedBy: actor.id,
          tags: data.tags,
          memo: data.memo,
          createdBy: actor.id,
          updatedBy: actor.id,
        },
      ],
      { session }
    );
    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: releaseDate,
        notes: description,
        transactionDetail,
        sourceType: JOURNAL_SOURCE.BILL,
        sourceId: bill._id,
        tags: bill.tags,
      },
      session,
      actor.id
    );
    bill.journalTransaction = journal._id;
    await bill.save({ session });

    order.retention.releasedAmount = round((order.retention.releasedAmount || 0) + preview.amount, precision);
    await order.save({ session });
    await orderService.refreshOrderStatus([order._id], site, session);

    await session.commitTransaction();
    logger.info('Retensi dilepas', { id: bill.id, order: order.transactionNumber, amount: preview.amount });
    return bill;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Take back the release of a voided release document: its amount is held again on the order.
 * Called by `voidPurchaseBill` inside its transaction.
 */
const takeBackRelease = async (bill, site, session) => {
  const order = await PurchaseOrder.findOne({ _id: idOf(bill.retentionRelease.purchaseOrder), site }).session(session);
  if (!order) return;
  order.retention.releasedAmount = Math.max(0, round((order.retention.releasedAmount || 0) - bill.total, 2));
  await order.save({ session });
};

/** Orders whose retention is held or being released (not yet fully released). */
const heldOrdersOf = async (site, { vendor, dateFilter = {} } = {}) =>
  PurchaseOrder.find({
    site,
    ...dateFilter,
    'retention.totalAmount': { $gt: 0 },
    'retention.heldAmount': { $gt: 0 },
    status: { $in: PO_OPEN_STATUSES },
    ...(vendor ? { vendor } : {}),
  })
    .setOptions({ autopopulate: false })
    .select('transactionNumber transactionDate vendor isService status retention')
    .lean();

const retentionRowOf = (order, state, vendorNames) => ({
  purchaseOrder: String(order._id),
  transactionNumber: order.transactionNumber,
  isService: !!order.isService,
  vendor: String(order.vendor),
  vendorName: vendorNames.get(String(order.vendor)) || '',
  status: order.status,
  retentionPercent: order.retention.percent || 0,
  maintenanceMonths: order.retention.maintenanceMonths || 0,
  maintenanceDuration:
    order.retention.maintenanceDuration == null
      ? order.retention.maintenanceMonths || 0
      : order.retention.maintenanceDuration,
  maintenanceUnit: order.retention.maintenanceUnit || 'month',
  totalAmount: order.retention.totalAmount || 0,
  heldAmount: order.retention.heldAmount || 0,
  releasedAmount: order.retention.releasedAmount || 0,
  balance: state.balance,
  state: state.state,
  stateLabel: state.label,
  maintenanceFrom: order.retention.maintenanceFrom || null,
  releasableFrom: state.releasableFrom,
  reminderDate: state.reminderDate,
  daysLeft: state.daysLeft,
  releaseBill: state.releaseBill,
});

const vendorNamesOf = async (orders, site) => {
  const ids = [...new Set(orders.map((o) => String(o.vendor)))];
  const vendors = ids.length
    ? await Contact.find({ _id: { $in: ids }, site })
        .setOptions({ autopopulate: false })
        .select('displayName')
        .lean()
    : [];
  return new Map(vendors.map((v) => [String(v._id), v.displayName]));
};

/**
 * Retention held per order (the table Hutang Retensi and the card Retensi ditahan): total, and one row per order with
 * the days left to its release date. Not part of the accounts payable total.
 * @param {string} site
 * @param {Object} [options] - `{ vendor, today }`
 */
const getRetentionPayables = async (
  site,
  { vendor, today = new Date(), dateFilter = {}, precision: providedPrecision } = {}
) => {
  const orders = await heldOrdersOf(site, { vendor, dateFilter });
  const [states, vendorNames, precision] = await Promise.all([
    retentionStatesOf(orders, site, { today }),
    vendorNamesOf(orders, site),
    providedPrecision ?? getDecimalPrecision(site),
  ]);
  const rows = orders
    .map((order) => retentionRowOf(order, states.get(String(order._id)), vendorNames))
    .filter((row) => row.balance > 0 || row.state === retention.RETENTION_STATE.RELEASING)
    .sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity));
  const total = round(
    rows.reduce((sum, r) => sum + r.balance, 0),
    precision
  );
  const inMaintenance = rows.filter((r) => r.maintenanceFrom);
  return {
    total,
    count: rows.length,
    maintenanceCount: inMaintenance.length,
    releasableCount: rows.filter((r) => r.state === retention.RETENTION_STATE.RELEASABLE).length,
    rows,
    precision,
  };
};

/**
 * The reminders of the retention: 30 days before the maintenance period ends the final handover (BAST) is asked for
 * ("Minta BAST akhir", or "Minta berita acara akhir garansi" for goods); on the day the retention is released
 * ("Lepas retensi").
 * @returns {Promise<Array<{type: string, title: string, dueDate: Date, purchaseOrder: string, ...}>>}
 */
const getRetentionTasks = async (site, { today = new Date(), dateFilter = {} } = {}) => {
  const { rows } = await getRetentionPayables(site, { today, dateFilter });
  const todayDay = retention.daysUntil(today, today);
  return rows
    .filter((row) => row.releasableFrom && row.state !== retention.RETENTION_STATE.RELEASING)
    .flatMap((row) => {
      const base = {
        purchaseOrder: row.purchaseOrder,
        transactionNumber: row.transactionNumber,
        vendorName: row.vendorName,
        balance: row.balance,
        releasableFrom: row.releasableFrom,
        daysLeft: row.daysLeft,
      };
      const tasks = [];
      if (row.daysLeft <= retention.REMINDER_DAYS) {
        tasks.push({
          ...base,
          type: 'REQUEST_FINAL_HANDOVER',
          title: row.isService ? 'Minta BAST akhir' : 'Minta berita acara akhir garansi',
          dueDate: row.reminderDate,
        });
      }
      if (row.daysLeft <= todayDay) {
        tasks.push({ ...base, type: 'RELEASE_RETENTION', title: 'Lepas retensi', dueDate: row.releasableFrom });
      }
      return tasks;
    });
};

module.exports = {
  retentionStatesOf,
  previewRetentionRelease,
  createRetentionRelease,
  takeBackRelease,
  getRetentionPayables,
  getRetentionTasks,
};
