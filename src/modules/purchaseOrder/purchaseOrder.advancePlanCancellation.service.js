const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { PurchaseOrder } = require('./purchaseOrder.model');
const { PurchaseOrderPriceChange } = require('./purchaseOrderPriceChange.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { GoodsReceipt } = require('../goodsReceipt/goodsReceipt.model');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const { PO_WAITING_STATUSES } = require('./purchaseOrder.constant');
const { initialOrderStatus } = require('./purchaseOrder.status');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const common = require('../purchase/purchase.common');
const settingService = require('../setting/setting.service');
const { calculatePurchaseTotals } = require('../purchase/purchase.calc');
const { round } = require('../../utils/math');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_ACTION, ACTIVITY_DOC_TYPE } = require('../purchaseActivity/purchaseActivity.constant');
const approvalService = require('../approval/approval.service');
const engine = require('../approval/approval.engine');
const { withoutAdvanceLines, withoutAdvanceTerm } = require('./purchaseOrder.advancePlanCancellation');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/** Request a DP waiver, or apply it after the configured approver's final decision. */
const cancelAdvancePlan = async (orderId, reason, site, userId, { actor = null, note = '' } = {}) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const order = await PurchaseOrder.findOne({ _id: orderId, site }).session(session);
    if (!order) throw new ApiError(httpStatus.NOT_FOUND, 'PO/SPK tidak ditemukan');
    if (order.advanceCancellation && order.advanceCancellation.canceledAt) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'DP PO/SPK sudah dibatalkan');
    }
    if (!actor && order.advanceCancellation && order.advanceCancellation.status === 'PENDING_APPROVAL') {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pembatalan DP sudah menunggu persetujuan');
    }
    if (
      !PO_WAITING_STATUSES.includes(order.status) ||
      !order.items.some((item) => item.schedule && item.schedule.kind === SCHEDULE_KIND.ADVANCE)
    ) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'PO/SPK tidak memiliki DP aktif yang bisa dibatalkan');
    }
    // Serialize against bill/receipt creation, which also writes the order's billed/received quantities.
    await PurchaseOrder.updateOne({ _id: order._id, site }, { $set: { updatedBy: userId } }, { session });
    if (
      order.items.some(
        (item) =>
          item.billedQty > 0 || item.receivedQty > 0 || item.pendingQty > 0 || item.clearedQty > 0 || item.accruedAmount > 0
      ) ||
      order.advancePostedAmount > 0 ||
      order.advanceRecognizedAmount > 0
    ) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'DP sudah diproses. Batalkan faktur dan penerimaan terkait terlebih dahulu'
      );
    }
    const billFilter = { site, 'items.purchaseOrder': order._id };
    const activeBill = await PurchaseBill.findOne({ ...billFilter, status: { $ne: 'VOID' } })
      .select('transactionNumber')
      .session(session);
    if (activeBill) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Batalkan faktur ${activeBill.transactionNumber} terlebih dahulu`);
    }
    const activeReceipt = await GoodsReceipt.findOne({ site, purchaseOrder: order._id, status: { $ne: 'VOID' } })
      .select('transactionNumber')
      .session(session);
    if (activeReceipt) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Batalkan penerimaan ${activeReceipt.transactionNumber} terlebih dahulu`);
    }
    const bills = await PurchaseBill.find(billFilter).select('_id').session(session);
    const activeRequest = await PurchasePaymentRequest.findOne({
      site,
      status: { $ne: 'CANCELLED' },
      $or: [{ purchaseOrder: order._id }, { 'items.bill': { $in: bills.map((bill) => bill._id) } }],
    })
      .select('transactionNumber')
      .session(session);
    if (activeRequest) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Batalkan payment request ${activeRequest.transactionNumber} terlebih dahulu`
      );
    }
    const pendingPriceChange = await PurchaseOrderPriceChange.exists({
      site,
      purchaseOrder: order._id,
      status: 'PENDING_APPROVAL',
    }).session(session);
    if (pendingPriceChange) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Selesaikan persetujuan perubahan harga PO/SPK terlebih dahulu');
    }

    if (!actor) {
      order.advanceCancellation = { status: 'PENDING_APPROVAL', requestedAt: new Date(), createdBy: userId, reason };
      engine.submitForApproval(order.advanceCancellation, await approvalService.getPlanFor(site, 'PURCHASE_DP_WAIVER'));
      order.updatedBy = userId;
      await order.save({ session });
      await activity.record(
        {
          site,
          documentType: ACTIVITY_DOC_TYPE.PURCHASE_ORDER,
          document: order,
          action: ACTIVITY_ACTION.SUBMIT,
          actor: userId,
          note: `Pembatalan DP diajukan: ${reason}`,
        },
        { session }
      );
      await session.commitTransaction();
      logger.info('Pembatalan DP PO/SPK diajukan', { orderId, by: userId });
      return order;
    }
    if (!order.advanceCancellation || order.advanceCancellation.status !== 'PENDING_APPROVAL') {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pembatalan DP tidak sedang menunggu persetujuan');
    }
    const waiver = order.advanceCancellation;
    const isLast = engine.recordApproval(waiver, actor, note, {
      segregation: await common.getSegregationOfDuties(site),
    });
    if (!isLast) {
      order.updatedBy = userId;
      await order.save({ session });
      await activity.record(
        {
          site,
          documentType: ACTIVITY_DOC_TYPE.PURCHASE_ORDER,
          document: order,
          action: ACTIVITY_ACTION.APPROVE,
          actor: userId,
          note,
        },
        { session }
      );
      await session.commitTransaction();
      return order;
    }

    const originalItems = order.items.map((item) => item.toObject({ depopulate: true }));
    const originalTermSnapshot = order.termSnapshot && order.termSnapshot.toObject({ depopulate: true });
    if (!originalTermSnapshot) throw new ApiError(httpStatus.BAD_REQUEST, 'Jadwal pembayaran PO/SPK tidak ditemukan');
    const precision = await settingService.getDecimalPrecision(site);
    let lines;
    try {
      lines = withoutAdvanceLines(originalItems, precision);
    } catch (error) {
      throw new ApiError(httpStatus.BAD_REQUEST, error.message);
    }
    const linesWithTax = await common.withTaxRates(
      lines.map((item) => ({
        ...item,
        tax: idOf(item.tax),
        taxes: (item.taxes || []).map(idOf),
        taxRules: (item.taxDetails || []).map((detail) => ({
          tax: idOf(detail.tax),
          account: idOf(detail.account),
          rate: detail.rate,
          dppNumerator: detail.dppNumerator,
          dppDenominator: detail.dppDenominator,
          impact: detail.impact,
        })),
      })),
      site
    );
    const priced = calculatePurchaseTotals(
      {
        items: linesWithTax,
        isPriceIncludeTax: order.isPriceIncludeTax,
        discountType: order.discountType,
        discountValue: order.discountValue,
        freightAmount: order.freightAmount,
        withholdingType: order.withholdingType,
        withholdingValue: order.withholdingValue,
      },
      precision
    );
    if (
      round(priced.total, precision) !== round(order.total, precision) ||
      round(priced.finalAmount, precision) !== round(order.finalAmount, precision)
    ) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Nilai pesanan berubah saat DP dibatalkan; jadwal perlu ditinjau manual');
    }
    order.advanceCancellation = {
      ...waiver.toObject({ depopulate: true }),
      status: 'APPROVED',
      canceledAt: new Date(),
      canceledBy: userId,
      reason: waiver.reason,
      originalPaymentTerm: idOf(order.paymentTerm),
      originalTermSnapshot,
      originalItems,
    };
    order.items = priced.items.map(({ taxRate, taxRules, retentionAmount, ...item }) => item);
    order.paymentTerm = null;
    order.termSnapshot = withoutAdvanceTerm(originalTermSnapshot);
    order.advanceAmount = 0;
    order.subtotal = priced.subtotal;
    order.discountAmount = priced.discountAmount;
    order.taxAmount = priced.taxAmount;
    order.total = priced.total;
    order.withholdingAmount = priced.withholdingAmount;
    order.finalAmount = priced.finalAmount;
    order.status = initialOrderStatus(order);
    order.updatedBy = userId;
    await order.save({ session });
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PURCHASE_ORDER,
        document: order,
        action: ACTIVITY_ACTION.APPROVE,
        actor: userId,
        note,
      },
      { session }
    );
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PURCHASE_ORDER,
        document: order,
        action: ACTIVITY_ACTION.CANCEL,
        actor: userId,
        note: `DP dibatalkan setelah persetujuan: ${waiver.reason}`,
      },
      { session }
    );
    await session.commitTransaction();
    logger.info('Jadwal DP PO/SPK dibatalkan', { orderId, by: userId });
    return order;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Reject a pending waiver; the PO and its DP remain unchanged. */
const rejectAdvancePlan = async (orderId, reason, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const order = await PurchaseOrder.findOne({ _id: orderId, site }).session(session);
    if (!order || !order.advanceCancellation || order.advanceCancellation.status !== 'PENDING_APPROVAL') {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pembatalan DP tidak sedang menunggu persetujuan');
    }
    engine.recordRejection(order.advanceCancellation, actor, reason, {
      segregation: await common.getSegregationOfDuties(site),
    });
    order.advanceCancellation.status = 'REJECTED';
    order.updatedBy = actor.id;
    await order.save({ session });
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PURCHASE_ORDER,
        document: order,
        action: ACTIVITY_ACTION.REJECT,
        actor: actor.id,
        note: reason,
      },
      { session }
    );
    await session.commitTransaction();
    return order;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

module.exports = { cancelAdvancePlan, rejectAdvancePlan };
