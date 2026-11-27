const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { PurchaseOrder } = require('./purchaseOrder.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { PAYMENT_REQUEST_KIND, PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');
const paymentService = require('../purchasePayment/purchasePayment.service');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_ACTION, ACTIVITY_DOC_TYPE } = require('../purchaseActivity/purchaseActivity.constant');
const orderService = require('./purchaseOrder.service');
const { cancellationBlockReason } = require('./purchaseOrder.advanceCancellation.rules');

const idOf = (value) => String((value && value._id) || value || '');

/** Cancel an unbilled, unpaid DP request of a PO/SPK and its unpaid exclusive voucher in one transaction. */
const cancelOrderAdvance = async (orderId, requestId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const order = await PurchaseOrder.findOne({ _id: orderId, site }).session(session);
    if (!order) throw new ApiError(httpStatus.NOT_FOUND, 'PO/SPK tidak ditemukan');
    // Serialize cancellation with a concurrent bill that also changes the order's billed quantities.
    await PurchaseOrder.updateOne({ _id: order._id, site }, { $set: { updatedBy: userId } }, { session });
    const request = await PurchasePaymentRequest.findOne({ _id: requestId, purchaseOrder: order._id, site }).session(
      session
    );
    if (!request || request.kind !== PAYMENT_REQUEST_KIND.DP) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Payment request DP untuk PO/SPK ini tidak ditemukan');
    }
    const voucherIds = [...new Set([request.paymentVoucher, ...(request.paymentVouchers || [])].filter(Boolean).map(idOf))];
    if (voucherIds.length > 1) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'DP terhubung ke beberapa voucher. Batalkan voucher satu per satu');
    }
    let voucher = null;
    if (voucherIds.length) {
      voucher = await PurchasePayment.findOne({ _id: voucherIds[0], site }).session(session);
      if (!voucher) throw new ApiError(httpStatus.BAD_REQUEST, 'Voucher DP tidak ditemukan');
    }
    const hasBill = await PurchaseBill.exists({ site, 'items.purchaseOrder': order._id }).session(session);
    const paidVoucher = await PurchasePayment.exists({
      site,
      paymentRequests: request._id,
      paidAt: { $exists: true, $ne: null },
    }).session(session);
    const blocked = cancellationBlockReason({ request, voucher, order, hasBill: !!hasBill, wasPaid: !!paidVoucher });
    if (blocked) throw new ApiError(httpStatus.BAD_REQUEST, blocked);
    if (voucher) {
      voucher = await paymentService.voidPurchasePaymentInSession(voucher._id, reason, site, userId, session);
    }
    const current = await PurchasePaymentRequest.findOne({ _id: request._id, site }).session(session);
    if (current.paymentVoucher || (current.paymentVouchers || []).length > 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Payment request masih terhubung ke voucher');
    }
    current.status = PAYMENT_REQUEST_STATUS.CANCELLED;
    current.approvalStage = null;
    current.paidAt = null;
    current.cancelReason = reason;
    current.updatedBy = userId;
    await current.save({ session });
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PAYMENT_REQUEST,
        document: current,
        action: ACTIVITY_ACTION.CANCEL,
        actor: userId,
        note: reason,
      },
      { session }
    );
    await orderService.refreshOrderStatus([order._id], site, session);
    await session.commitTransaction();
    logger.info('DP pembelian dibatalkan', { orderId, requestId, voucherId: voucher && voucher.id, by: userId });
    return { purchaseOrder: orderId, paymentRequest: current, paymentVoucher: voucher };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

module.exports = { cancelOrderAdvance };
