const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { PurchaseBill } = require('./purchaseBill.model');
const { BILL_PAYABLE_STATUSES, CREDIT_SOURCE } = require('./purchaseBill.constant');
const { billRemaining, billStatusAfterSettlement } = require('./purchaseBill.calc');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { PAYMENT_STATUS, PAYMENT_TYPE } = require('../purchasePayment/purchasePayment.constant');
const { PurchaseReturn } = require('../purchaseReturn/purchaseReturn.model');
const { RETURN_STATUS } = require('../purchaseReturn/purchaseReturn.constant');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const journalService = require('../journal/journal.service');
const common = require('../purchase/purchase.common');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Credit a vendor holds for us: advances that were paid and not used up, and what posted returns left over after
 * the bill they were made against.
 * @param {string} site
 * @param {string} vendorId
 * @returns {Promise<{advances: Array, returns: Array, total: number}>}
 */
const getVendorCredits = async (site, vendorId) => {
  const [advances, returns] = await Promise.all([
    PurchasePayment.find({ site, vendor: vendorId, type: PAYMENT_TYPE.ADVANCE, status: PAYMENT_STATUS.PAID })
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
      amount: a.totalAmount,
      available: round(a.totalAmount - (a.advanceAppliedAmount || 0), 2),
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

/** Take what the credit gives off the bill: its settled amount, remaining amount and status follow. */
const settleBill = (bill, userId) => {
  // eslint-disable-next-line no-param-reassign
  bill.remainingAmount = billRemaining(bill);
  // eslint-disable-next-line no-param-reassign
  bill.status = billStatusAfterSettlement(bill);
  // eslint-disable-next-line no-param-reassign
  bill.updatedBy = userId;
};

/**
 * Use credit of the vendor on a bill, which then owes less.
 *  - An advance (uang muka): `Dr accounts payable, Cr advance account` moves it from asset to settling the bill.
 *  - The credit of a return: accounts payable was already debited by the return, so there is no journal.
 * @param {string} billId
 * @param {Object} data - `{ source: ADVANCE|RETURN, sourceId, amount, transactionDate }`
 * @param {string} site
 * @param {Object} actor - `req.user`
 * @returns {Promise<PurchaseBill>}
 */
const applyCredit = async (billId, data, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await PurchaseBill.findOne({ _id: billId, site }).session(session);
    if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Tagihan vendor tidak ditemukan');
    common.assertStatus(
      bill,
      BILL_PAYABLE_STATUSES,
      'Kredit hanya bisa dipakai pada tagihan yang sudah diverifikasi dan belum lunas'
    );

    const amount = round(data.amount, 2);
    if (amount > billRemaining(bill)) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Jumlah melebihi sisa hutang tagihan (sisa ${billRemaining(bill)})`);
    }
    const appliedAt = new Date(data.transactionDate);
    if (appliedAt < new Date(bill.transactionDate)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal alokasi tidak boleh sebelum tanggal tagihan');
    }

    let journalTransaction = null;
    if (data.source === CREDIT_SOURCE.ADVANCE) {
      const advance = await PurchasePayment.findOne({
        _id: data.sourceId,
        site,
        type: PAYMENT_TYPE.ADVANCE,
        status: PAYMENT_STATUS.PAID,
      }).session(session);
      if (!advance) throw new ApiError(httpStatus.NOT_FOUND, 'Uang muka tidak ditemukan atau belum dibayar');
      if (String(idOf(advance.vendor)) !== String(idOf(bill.vendor))) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Uang muka bukan milik vendor tagihan ini');
      }
      const available = round(advance.totalAmount - advance.advanceAppliedAmount, 2);
      if (amount > available) {
        throw new ApiError(httpStatus.BAD_REQUEST, `Jumlah melebihi sisa uang muka (sisa ${available})`);
      }
      await common.assertPeriodOpen(appliedAt, site);

      const description = `Pemakaian uang muka ${advance.transactionNumber} pada tagihan ${bill.transactionNumber}`;
      const journal = await journalService.createJournalTransaction(
        {
          site,
          transactionDate: appliedAt,
          notes: description,
          transactionDetail: [
            { account: idOf(bill.payableAccount), description, debit: amount, credit: 0 },
            { account: idOf(advance.advanceAccount), description, debit: 0, credit: amount },
          ],
          sourceType: JOURNAL_SOURCE.ADVANCE_APPLICATION,
          sourceId: bill._id,
        },
        session,
        actor.id
      );
      journalTransaction = journal._id;
      advance.advanceAppliedAmount = round(advance.advanceAppliedAmount + amount, 2);
      advance.updatedBy = actor.id;
      await advance.save({ session });
    } else {
      const returned = await PurchaseReturn.findOne({ _id: data.sourceId, site, status: RETURN_STATUS.POSTED }).session(
        session
      );
      if (!returned) throw new ApiError(httpStatus.NOT_FOUND, 'Retur tidak ditemukan atau belum diposting');
      if (String(idOf(returned.vendor)) !== String(idOf(bill.vendor))) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Retur bukan milik vendor tagihan ini');
      }
      if (amount > returned.creditRemaining) {
        throw new ApiError(httpStatus.BAD_REQUEST, `Jumlah melebihi sisa kredit retur (sisa ${returned.creditRemaining})`);
      }
      returned.creditUsed = round(returned.creditUsed + amount, 2);
      returned.creditRemaining = round(returned.creditRemaining - amount, 2);
      returned.updatedBy = actor.id;
      await returned.save({ session });
    }

    bill.creditApplications.push({
      source: data.source,
      sourceId: data.sourceId,
      amount,
      appliedAt,
      appliedBy: actor.id,
      journalTransaction,
    });
    bill.creditAppliedAmount = round(bill.creditAppliedAmount + amount, 2);
    settleBill(bill, actor.id);
    await bill.save({ session });

    await session.commitTransaction();
    logger.info('Kredit vendor dialokasikan ke tagihan', {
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
 * Undo a credit application: the journal of an advance is reversed and the credit goes back to its source.
 * @returns {Promise<PurchaseBill>}
 */
const unapplyCredit = async (billId, applicationId, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await PurchaseBill.findOne({ _id: billId, site }).session(session);
    if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Tagihan vendor tidak ditemukan');
    const application = bill.creditApplications.id(applicationId);
    if (!application || application.voided) throw new ApiError(httpStatus.NOT_FOUND, 'Alokasi kredit tidak ditemukan');

    if (application.source === CREDIT_SOURCE.ADVANCE) {
      await common.assertPeriodOpen(application.appliedAt, site);
      await journalService.voidJournalTransaction(application.journalTransaction, actor.id, {
        session,
        bypassSourceBlock: true,
      });
      const advance = await PurchasePayment.findOne({ _id: application.sourceId, site }).session(session);
      advance.advanceAppliedAmount = Math.max(0, round(advance.advanceAppliedAmount - application.amount, 2));
      advance.updatedBy = actor.id;
      await advance.save({ session });
    } else {
      const returned = await PurchaseReturn.findOne({ _id: application.sourceId, site }).session(session);
      returned.creditUsed = Math.max(0, round(returned.creditUsed - application.amount, 2));
      returned.creditRemaining = round(returned.creditRemaining + application.amount, 2);
      returned.updatedBy = actor.id;
      await returned.save({ session });
    }

    application.voided = true;
    bill.creditAppliedAmount = Math.max(0, round(bill.creditAppliedAmount - application.amount, 2));
    settleBill(bill, actor.id);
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

module.exports = { getVendorCredits, applyCredit, unapplyCredit };
