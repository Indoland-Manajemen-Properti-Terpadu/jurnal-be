const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { PurchaseBill } = require('./purchaseBill.model');
const { BILL_PAYABLE_STATUSES, CREDIT_SOURCE } = require('./purchaseBill.constant');
const { billRemaining, billStatusAfterSettlement } = require('./purchaseBill.calc');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const { PAYMENT_REQUEST_KIND, PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');
const { PurchaseReturn } = require('../purchaseReturn/purchaseReturn.model');
const { RETURN_STATUS } = require('../purchaseReturn/purchaseReturn.constant');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const journalService = require('../journal/journal.service');
const common = require('../purchase/purchase.common');

const idOf = (value) => (value && value._id ? value._id : value) || null;
const sameId = (a, b) => String(idOf(a)) === String(idOf(b));

/**
 * Credit a vendor holds for us: paid down payments not used up yet, and what posted returns left as credit.
 * @returns {Promise<{advances: Array, returns: Array, total: number}>}
 */
const getVendorCredits = async (site, vendorId) => {
  const [advances, returns] = await Promise.all([
    PurchasePaymentRequest.find({
      site,
      vendor: vendorId,
      kind: PAYMENT_REQUEST_KIND.DP,
      status: PAYMENT_REQUEST_STATUS.PAID,
    })
      .setOptions({ autopopulate: false })
      .lean(),
    PurchaseReturn.find({ site, vendor: vendorId, status: RETURN_STATUS.POSTED, creditRemaining: { $gt: 0 } })
      .setOptions({ autopopulate: false })
      .lean(),
  ]);
  const advanceRows = advances
    .map((a) => ({
      id: a._id,
      transactionNumber: a.transactionNumber,
      transactionDate: a.transactionDate,
      purchaseOrder: a.purchaseOrder,
      amount: a.amount,
      available: round(a.amount - (a.advanceAppliedAmount || 0), 2),
    }))
    .filter((a) => a.available > 0);
  const returnRows = returns.map((r) => ({
    id: r._id,
    transactionNumber: r.transactionNumber,
    transactionDate: r.transactionDate,
    amount: r.finalAmount,
    available: r.creditRemaining,
  }));
  const total = round(
    [...advanceRows, ...returnRows].reduce((sum, row) => sum + row.available, 0),
    2
  );
  return { advances: advanceRows, returns: returnRows, total };
};

/** Take what the credit gives off the bill: its remaining amount and status follow. */
const settleBill = (bill, userId) => {
  /* eslint-disable no-param-reassign */
  bill.remainingAmount = billRemaining(bill);
  bill.status = billStatusAfterSettlement(bill);
  bill.updatedBy = userId;
  /* eslint-enable no-param-reassign */
};

/**
 * Use a paid down payment on a bill, inside the caller's transaction: `Dr accounts payable, Cr advance account`.
 * Does not save the bill.
 */
const applyAdvance = async (bill, request, amount, date, actorId, session) => {
  const description = `Pemakaian uang muka ${request.transactionNumber} pada faktur ${bill.transactionNumber}`;
  const journal = await journalService.createJournalTransaction(
    {
      site: bill.site,
      transactionDate: date,
      notes: description,
      transactionDetail: [
        { account: idOf(bill.payableAccount), description, debit: amount, credit: 0 },
        { account: idOf(request.advanceAccount), description, debit: 0, credit: amount },
      ],
      sourceType: JOURNAL_SOURCE.ADVANCE_APPLICATION,
      sourceId: bill._id,
    },
    session,
    actorId
  );
  request.advanceAppliedAmount = round(request.advanceAppliedAmount + amount, 2);
  request.updatedBy = actorId;
  await request.save({ session });
  bill.creditApplications.push({
    source: CREDIT_SOURCE.ADVANCE,
    sourceId: request._id,
    amount,
    appliedAt: date,
    appliedBy: actorId,
    journalTransaction: journal._id,
  });
  // eslint-disable-next-line no-param-reassign
  bill.creditAppliedAmount = round(bill.creditAppliedAmount + amount, 2);
  settleBill(bill, actorId);
};

/**
 * Use credit of the vendor on a bill by hand: a paid down payment (with its journal) or the credit of a return
 * (accounts payable was already debited by the return, so there is no journal).
 * @param {Object} data - `{ source: ADVANCE|RETURN, sourceId, amount, transactionDate }`
 */
const applyCredit = async (billId, data, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await PurchaseBill.findOne({ _id: billId, site }).session(session);
    if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Faktur vendor tidak ditemukan');
    common.assertStatus(
      bill,
      BILL_PAYABLE_STATUSES,
      'Kredit hanya bisa dipakai pada faktur yang sudah diverifikasi dan belum lunas'
    );

    const amount = round(data.amount, 2);
    if (amount > billRemaining(bill)) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Jumlah melebihi sisa hutang faktur (sisa ${billRemaining(bill)})`);
    }
    const appliedAt = new Date(data.transactionDate);
    if (appliedAt < new Date(bill.transactionDate)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal alokasi tidak boleh sebelum tanggal faktur');
    }

    if (data.source === CREDIT_SOURCE.ADVANCE) {
      const request = await PurchasePaymentRequest.findOne({
        _id: data.sourceId,
        site,
        kind: PAYMENT_REQUEST_KIND.DP,
        status: PAYMENT_REQUEST_STATUS.PAID,
      }).session(session);
      if (!request) throw new ApiError(httpStatus.NOT_FOUND, 'Uang muka tidak ditemukan atau belum dibayar');
      if (!sameId(request.vendor, bill.vendor)) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Uang muka bukan milik vendor faktur ini');
      }
      const available = round(request.amount - request.advanceAppliedAmount, 2);
      if (amount > available) {
        throw new ApiError(httpStatus.BAD_REQUEST, `Jumlah melebihi sisa uang muka (sisa ${available})`);
      }
      await common.assertPeriodOpen(appliedAt, site);
      await applyAdvance(bill, request, amount, appliedAt, actor.id, session);
    } else {
      const returned = await PurchaseReturn.findOne({ _id: data.sourceId, site, status: RETURN_STATUS.POSTED }).session(
        session
      );
      if (!returned) throw new ApiError(httpStatus.NOT_FOUND, 'Retur tidak ditemukan atau belum diposting');
      if (!sameId(returned.vendor, bill.vendor)) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Retur bukan milik vendor faktur ini');
      }
      if (amount > returned.creditRemaining) {
        throw new ApiError(httpStatus.BAD_REQUEST, `Jumlah melebihi sisa kredit retur (sisa ${returned.creditRemaining})`);
      }
      returned.creditUsed = round(returned.creditUsed + amount, 2);
      returned.creditRemaining = round(returned.creditRemaining - amount, 2);
      returned.updatedBy = actor.id;
      await returned.save({ session });
      bill.creditApplications.push({
        source: data.source,
        sourceId: data.sourceId,
        amount,
        appliedAt,
        appliedBy: actor.id,
        journalTransaction: null,
      });
      bill.creditAppliedAmount = round(bill.creditAppliedAmount + amount, 2);
      settleBill(bill, actor.id);
    }
    await bill.save({ session });

    await session.commitTransaction();
    logger.info('Kredit vendor dialokasikan ke faktur', {
      bill: bill.id,
      source: data.source,
      sourceId: data.sourceId,
      amount,
    });
    return bill;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Undo a credit application inside the caller's transaction: the journal of a down payment is reversed and the
 * credit goes back to its source. Does not save the bill.
 */
const unapplyInSession = async (bill, application, site, userId, session) => {
  if (application.source === CREDIT_SOURCE.ADVANCE) {
    await common.assertPeriodOpen(application.appliedAt, site);
    await journalService.voidJournalTransaction(application.journalTransaction, userId, {
      session,
      bypassSourceBlock: true,
    });
    const request = await PurchasePaymentRequest.findOne({ _id: application.sourceId, site }).session(session);
    if (request) {
      request.advanceAppliedAmount = Math.max(0, round(request.advanceAppliedAmount - application.amount, 2));
      request.updatedBy = userId;
      await request.save({ session });
    }
  } else {
    const returned = await PurchaseReturn.findOne({ _id: application.sourceId, site }).session(session);
    if (returned) {
      returned.creditUsed = Math.max(0, round(returned.creditUsed - application.amount, 2));
      returned.creditRemaining = round(returned.creditRemaining + application.amount, 2);
      returned.updatedBy = userId;
      await returned.save({ session });
    }
  }
  // eslint-disable-next-line no-param-reassign
  application.voided = true;
  // Keep the historical settlement date when a return credit has no journal.
  // eslint-disable-next-line no-param-reassign
  application.voidedAt = new Date();
  // eslint-disable-next-line no-param-reassign
  bill.creditAppliedAmount = Math.max(0, round(bill.creditAppliedAmount - application.amount, 2));
  settleBill(bill, userId);
};

/** Undo a credit application of a bill. */
const unapplyCredit = async (billId, applicationId, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await PurchaseBill.findOne({ _id: billId, site }).session(session);
    if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Faktur vendor tidak ditemukan');
    const application = bill.creditApplications.id(applicationId);
    if (!application || application.voided) throw new ApiError(httpStatus.NOT_FOUND, 'Alokasi kredit tidak ditemukan');
    await unapplyInSession(bill, application, site, actor.id, session);
    await bill.save({ session });
    await session.commitTransaction();
    logger.info('Alokasi kredit vendor dibatalkan', { bill: bill.id, application: String(applicationId), by: actor.id });
    return bill;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

module.exports = { getVendorCredits, applyAdvance, applyCredit, unapplyInSession, unapplyCredit };
