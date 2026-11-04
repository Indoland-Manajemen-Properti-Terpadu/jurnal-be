const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { PurchaseReturn } = require('./purchaseReturn.model');
const { RETURN_STATUS } = require('./purchaseReturn.constant');
const { calculateReturn } = require('./purchaseReturn.calc');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { BILL_STATUS, BILL_PAYABLE_STATUSES } = require('../purchaseBill/purchaseBill.constant');
const { billRemaining, billStatusAfterSettlement } = require('../purchaseBill/purchaseBill.calc');
const { buildBillJournalLines } = require('../purchaseBill/purchaseBill.journal');
const { Contact } = require('../contact/contact.model');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { resolveItemAccounts } = require('../purchase/purchaseAccounts');
const { assertDifferentUser } = require('../purchase/purchaseApproval.common');
const journalService = require('../journal/journal.service');
const common = require('../purchase/purchase.common');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'finalAmount'];
// a bill can be returned against once it is verified and until it is void
const RETURNABLE_BILL_STATUSES = [...BILL_PAYABLE_STATUSES, BILL_STATUS.PAID];

const idOf = (value) => (value && value._id ? value._id : value) || null;

const getPurchaseReturnById = async (returnId, site, { session } = {}) => {
  const doc = await PurchaseReturn.findOne({ _id: returnId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Retur pembelian tidak ditemukan');
  return doc;
};

/** `calculateReturn` with its errors answered as 400. */
const compute = (bill, lines) => {
  try {
    return calculateReturn(bill, lines);
  } catch (error) {
    if (error.code) throw new ApiError(httpStatus.BAD_REQUEST, error.message);
    throw error;
  }
};

/** The fields a return stores: its lines (with the bill item's product, unit and description) and the totals. */
const returnFields = (bill, lines) => {
  const result = compute(bill, lines);
  const items = result.items.map((line) => {
    const billItem = bill.items.id(line.billItem);
    return {
      ...line,
      product: idOf(billItem.product),
      description: billItem.description,
      unit: idOf(billItem.unit),
    };
  });
  const { items: ignored, ...totals } = result;
  return { items, ...totals };
};

const getReturnableBill = async (billId, site, session) => {
  const bill = await PurchaseBill.findOne({ _id: billId, site }).session(session || null);
  if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Tagihan vendor tidak ditemukan');
  common.assertStatus(bill, RETURNABLE_BILL_STATUSES, 'Retur hanya bisa dibuat untuk tagihan yang sudah diverifikasi');
  return bill;
};

/**
 * Make a purchase return (debit note) as a draft against a verified bill.
 * @param {Object} data - validated body
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<PurchaseReturn>}
 */
const createPurchaseReturn = async (data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await getReturnableBill(data.bill, site, session);
    const fields = returnFields(bill, data.items);
    const transactionNumber = await generatePurchaseNumber(site, 'purchaseReturn', { session });
    const [doc] = await PurchaseReturn.create(
      [
        {
          site,
          transactionNumber,
          transactionDate: data.transactionDate,
          vendor: idOf(bill.vendor),
          bill: bill._id,
          reason: data.reason,
          memo: data.memo,
          ...fields,
          status: RETURN_STATUS.DRAFT,
          createdBy: userId,
          updatedBy: userId,
        },
      ],
      { session }
    );
    await session.commitTransaction();
    logger.info('Retur pembelian dibuat', { id: doc.id, transactionNumber, bill: bill.id });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * List returns with filters and pagination.
 */
const getPurchaseReturns = async (site, query = {}) => {
  const filter = { site };
  if (query.status) filter.status = query.status;
  if (query.vendor) filter.vendor = query.vendor;
  if (query.bill) filter.bill = query.bill;
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  if (query.withCredit) {
    filter.status = RETURN_STATUS.POSTED;
    filter.creditRemaining = { $gt: 0 };
  }
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  return PurchaseReturn.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true });
};

/** Update a draft return; its amounts are worked out again. */
const updatePurchaseReturn = async (returnId, data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseReturnById(returnId, site, { session });
    common.assertStatus(doc, [RETURN_STATUS.DRAFT], 'Hanya retur berstatus draft yang bisa diubah');
    const bill = await getReturnableBill(doc.bill, site, session);

    const lines = data.items || doc.items.map((i) => ({ billItem: i.billItem, quantity: i.quantity }));
    Object.assign(doc, {
      transactionDate: data.transactionDate ?? doc.transactionDate,
      reason: data.reason ?? doc.reason,
      memo: data.memo ?? doc.memo,
      ...returnFields(bill, lines),
      updatedBy: userId,
    });
    await doc.save({ session });
    await session.commitTransaction();
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Post a return: the amounts are worked out again from the bill as it is now, the debit note journal is made
 * (the bill journal for the returned part, the other way round) and the bill owes less. What the bill cannot
 * take off (it is already paid) stays as credit with the vendor.
 *   Dr accounts payable, purchase discount, withholding payable
 *     Cr expense / inventory, input VAT
 * The poster must be someone other than the maker.
 * @param {string} returnId
 * @param {string} site
 * @param {Object} actor - `req.user`
 * @returns {Promise<PurchaseReturn>}
 */
const postPurchaseReturn = async (returnId, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseReturnById(returnId, site, { session });
    common.assertStatus(doc, [RETURN_STATUS.DRAFT], 'Hanya retur berstatus draft yang bisa diposting');
    assertDifferentUser(
      doc.createdBy,
      actor,
      'Retur harus diposting oleh orang yang berbeda dari pembuatnya',
      await common.getSegregationOfDuties(site)
    );
    await common.assertPeriodOpen(doc.transactionDate, site);

    const bill = await getReturnableBill(doc.bill, site, session);
    const vendor = await Contact.findOne({ _id: idOf(bill.vendor), site }).session(session);
    const fields = returnFields(
      bill,
      doc.items.map((i) => ({ billItem: i.billItem, quantity: i.quantity }))
    );

    // the journal: the bill journal of the returned part, turned round
    const billItems = fields.items.map((line) => {
      const billItem = bill.items.id(line.billItem);
      return {
        product: idOf(billItem.product),
        tax: idOf(billItem.tax),
        taxAmount: line.taxAmount,
        isTaxCreditable: billItem.isTaxCreditable,
      };
    });
    const itemAccounts = await resolveItemAccounts(billItems, site, session);
    const expensedDiscount = round(
      fields.items.reduce((sum, line, index) => sum + (itemAccounts[index].isInventory ? 0 : line.discountAmount), 0),
      2
    );
    const accounts = {
      payable:
        idOf(bill.payableAccount) ||
        idOf(vendor.mappingAccount && vendor.mappingAccount.apAccount) ||
        (await common.getMappedAccount(site, 'accounts_payable')),
      discount: expensedDiscount > 0 ? await common.getMappedAccount(site, 'purchase_discount') : null,
      withholding:
        fields.withholdingAmount > 0
          ? idOf(bill.withholdingAccount) || (await common.getMappedAccount(site, 'purchase_withholding_payable'))
          : null,
      accrual: null,
    };
    const description = `Retur pembelian ${doc.transactionNumber} (tagihan ${bill.transactionNumber})`;
    let transactionDetail;
    try {
      transactionDetail = buildBillJournalLines({
        items: fields.items.map((line, index) => ({
          expenseAccount: itemAccounts[index].expenseAccount,
          taxAccount: itemAccounts[index].taxAccount,
          amount: line.amount,
          discountAmount: line.discountAmount,
          taxAmount: line.taxAmount,
          capitalizeDiscount: itemAccounts[index].isInventory,
          taxCreditable: billItems[index].isTaxCreditable !== false,
          accrualCleared: 0,
        })),
        accounts,
        amounts: fields,
        description,
      }).map((entry) => ({ ...entry, debit: entry.credit, credit: entry.debit }));
    } catch (error) {
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, error.message);
    }

    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: doc.transactionDate,
        notes: description,
        transactionDetail,
        sourceType: JOURNAL_SOURCE.RETURN,
        sourceId: doc._id,
      },
      session,
      actor.id
    );

    // the bill owes less, as far as it still owes anything
    const applied = BILL_PAYABLE_STATUSES.includes(bill.status) ? Math.min(fields.finalAmount, billRemaining(bill)) : 0;
    fields.items.forEach((line) => {
      const billItem = bill.items.id(line.billItem);
      billItem.returnedQty = round(billItem.returnedQty + line.quantity, 4);
    });
    bill.returnedNet = round(bill.returnedNet + fields.net, 2);
    bill.returnedWithholding = round(bill.returnedWithholding + fields.withholdingAmount, 2);
    bill.returnedAmount = round(bill.returnedAmount + applied, 2);
    bill.remainingAmount = billRemaining(bill);
    bill.status = billStatusAfterSettlement(bill);
    bill.updatedBy = actor.id;
    await bill.save({ session });

    Object.assign(doc, fields, {
      appliedToBill: applied,
      creditRemaining: round(fields.finalAmount - applied, 2),
      journalTransaction: journal._id,
      status: RETURN_STATUS.POSTED,
      postedAt: new Date(),
      postedBy: actor.id,
      updatedBy: actor.id,
    });
    await doc.save({ session });

    await session.commitTransaction();
    logger.info('Retur pembelian diposting dan dijurnal', {
      id: doc.id,
      transactionNumber: doc.transactionNumber,
      journal: journal.id,
      finalAmount: doc.finalAmount,
      appliedToBill: applied,
    });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Void a return. A posted one reverses its journal and gives its quantities and amounts back to the bill; it is
 * not possible once its credit has been used on other bills (undo that first).
 * @returns {Promise<PurchaseReturn>}
 */
const voidPurchaseReturn = async (returnId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseReturnById(returnId, site, { session });
    common.assertStatus(doc, [RETURN_STATUS.DRAFT, RETURN_STATUS.POSTED], 'Retur sudah dibatalkan');

    if (doc.status === RETURN_STATUS.POSTED) {
      if (doc.creditUsed > 0) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          'Kredit retur sudah dipakai pada tagihan lain. Batalkan alokasi kredit itu terlebih dahulu'
        );
      }
      await common.assertPeriodOpen(doc.transactionDate, site);
      await journalService.voidJournalTransaction(doc.journalTransaction, userId, { session, bypassSourceBlock: true });

      const bill = await PurchaseBill.findOne({ _id: doc.bill, site }).session(session);
      doc.items.forEach((line) => {
        const billItem = bill.items.id(line.billItem);
        billItem.returnedQty = Math.max(0, round(billItem.returnedQty - line.quantity, 4));
      });
      bill.returnedNet = Math.max(0, round(bill.returnedNet - doc.net, 2));
      bill.returnedWithholding = Math.max(0, round(bill.returnedWithholding - doc.withholdingAmount, 2));
      bill.returnedAmount = Math.max(0, round(bill.returnedAmount - doc.appliedToBill, 2));
      bill.remainingAmount = billRemaining(bill);
      bill.status = billStatusAfterSettlement(bill);
      bill.updatedBy = userId;
      await bill.save({ session });
    }

    doc.status = RETURN_STATUS.VOID;
    doc.voidReason = reason;
    doc.creditRemaining = 0;
    doc.updatedBy = userId;
    await doc.save({ session });

    await session.commitTransaction();
    logger.info('Retur pembelian dibatalkan', { id: doc.id, by: userId });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Add uploaded files to a return that is not void. */
const addPurchaseReturnAttachments = async (returnId, files, site) => {
  const doc = await getPurchaseReturnById(returnId, site);
  if (doc.status === RETURN_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada retur yang dibatalkan');
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  getPurchaseReturnById,
  createPurchaseReturn,
  getPurchaseReturns,
  updatePurchaseReturn,
  postPurchaseReturn,
  voidPurchaseReturn,
  addPurchaseReturnAttachments,
};
