const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { roundMoney } = require('../../utils/money');
const { runInTransaction } = require('../sale/saleDocument.common');
const { SaleReturn } = require('./saleReturn.model');
const { RETURN_STATUS } = require('./saleReturn.constant');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const { PAYMENT_REQUEST_KIND, PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');
const funding = require('../purchasePayment/paymentRequest.funding');
const { getDecimalPrecision } = require('../setting/setting.service');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const approvalService = require('../approval/approval.service');
const engine = require('../approval/approval.engine');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_DOC_TYPE, ACTIVITY_ACTION } = require('../purchaseActivity/purchaseActivity.constant');

const idOf = (value) => (value && value._id ? value._id : value);

/** Submit a customer credit refund as a PR; reserve the credit without creating a cash journal. */
const requestSaleReturnRefund = async (returnId, data, site, actor) => {
  const precision = await getDecimalPrecision(site);
  const amount = roundMoney(data.amount, precision);
  if (!(amount > 0)) throw new ApiError(httpStatus.BAD_REQUEST, 'Nominal refund harus lebih dari nol');
  if (data.requestKey) {
    const existing = await PurchasePaymentRequest.findOne({ site, requestKey: data.requestKey });
    if (existing) {
      if (String(idOf(existing.saleReturn)) !== String(returnId) || existing.amount !== amount) {
        throw new ApiError(httpStatus.CONFLICT, 'Kunci pengajuan sudah dipakai untuk refund lain');
      }
      return existing;
    }
  }
  const plan = await approvalService.getPlanFor(site, 'PURCHASE_PAYMENT', amount);
  const doc = await runInTransaction(async (session) => {
    const ret = await SaleReturn.findOne({ _id: returnId, site }).session(session);
    if (!ret) throw new ApiError(httpStatus.NOT_FOUND, 'Retur penjualan tidak ditemukan');
    if (ret.status !== RETURN_STATUS.POSTED || amount > ret.creditRemaining) {
      throw new ApiError(httpStatus.CONFLICT, 'Kredit retur tidak cukup atau retur belum terbit');
    }
    if (new Date(data.paymentSchedule) < new Date(ret.transactionDate)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Jadwal refund tidak boleh sebelum tanggal retur');
    }
    const account = await funding.getFundingAccount(data.depositAccount, site, session);
    const balance = funding.assertFundingAvailable(account, amount, precision, 'refund retur');
    const transactionNumber = await generatePurchaseNumber(site, 'paymentRequest', { session });
    const [request] = await PurchasePaymentRequest.create(
      [
        {
          site,
          transactionNumber,
          requestKey: data.requestKey || undefined,
          transactionDate: new Date(),
          kind: PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND,
          vendor: idOf(ret.customer),
          vendors: [idOf(ret.customer)],
          saleReturn: ret._id,
          recipientBank: data.recipientBank,
          amount,
          dueDate: data.paymentSchedule,
          paymentSchedule: data.paymentSchedule,
          depositAccount: data.depositAccount,
          fundingBalanceAtSubmit: balance.balance,
          memo: data.reason,
          status: PAYMENT_REQUEST_STATUS.PENDING_APPROVAL,
          createdBy: actor.id,
          updatedBy: actor.id,
        },
      ],
      { session }
    );
    engine.submitForApproval(request, plan);
    await request.save({ session });
    ret.creditRemaining = roundMoney(ret.creditRemaining - amount, precision);
    ret.refundHeld = roundMoney((ret.refundHeld || 0) + amount, precision);
    ret.refundRequests.push({
      request: request._id,
      requestNumber: transactionNumber,
      amount,
      status: 'PENDING_APPROVAL',
      requestedAt: new Date(),
      requestedBy: actor.id,
    });
    ret.updatedBy = actor.id;
    await ret.save({ session });
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PAYMENT_REQUEST,
        document: request,
        action: ACTIVITY_ACTION.SUBMIT,
        actor: actor.id,
        totalLevels: plan.length,
      },
      { session }
    );
    return request;
  });
  logger.info('Refund retur diajukan sebagai PR', { returnId, requestId: doc.id, amount, by: actor.id });
  return doc;
};

module.exports = { requestSaleReturnRefund };
