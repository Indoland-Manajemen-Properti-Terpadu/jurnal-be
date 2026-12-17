const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { roundMoney } = require('../../utils/money');
const { SaleReturn } = require('./saleReturn.model');

const same = (left, right) => String((left && left._id) || left) === String((right && right._id) || right);

const findRefund = (ret, requestId) => (ret.refundRequests || []).find((row) => same(row.request, requestId));

const load = async (request, site, session) => {
  const ret = await SaleReturn.findOne({ _id: request.saleReturn, site }).session(session);
  if (!ret) throw new ApiError(httpStatus.NOT_FOUND, 'Retur sumber refund tidak ditemukan');
  const row = findRefund(ret, request._id);
  if (!row) throw new ApiError(httpStatus.CONFLICT, 'Pengajuan refund tidak terhubung ke retur sumber');
  return { ret, row };
};

/** Release a rejected or cancelled refund request back to available customer credit. */
const releaseRefund = async (request, site, actorId, session, precision) => {
  const { ret, row } = await load(request, site, session);
  if (row.status === 'RELEASED') return ret;
  if (row.status === 'PAID') throw new ApiError(httpStatus.CONFLICT, 'Refund yang sudah dibayar tidak dapat dilepas');
  ret.refundHeld = roundMoney(ret.refundHeld - row.amount, precision);
  ret.creditRemaining = roundMoney(ret.creditRemaining + row.amount, precision);
  row.status = 'RELEASED';
  ret.updatedBy = actorId;
  await ret.save({ session });
  return ret;
};

/** Mark a fully approved PR without changing the held amount. */
const approveRefund = async (request, site, actorId, session) => {
  const { ret, row } = await load(request, site, session);
  row.status = 'APPROVED';
  ret.updatedBy = actorId;
  await ret.save({ session });
};

/** Keep the voucher reference on its source return for the credit history. */
const linkRefundVoucher = async (request, voucher, site, actorId, session) => {
  const { ret, row } = await load(request, site, session);
  row.voucher = voucher._id;
  row.voucherNumber = voucher.transactionNumber;
  row.status = 'PV_PROCESSING';
  ret.updatedBy = actorId;
  await ret.save({ session });
};

/** A voucher payment converts held credit to paid credit in the same transaction as its journal. */
const payRefund = async (request, voucher, site, actorId, session, precision) => {
  const { ret, row } = await load(request, site, session);
  if (row.status !== 'PV_PROCESSING') throw new ApiError(httpStatus.CONFLICT, 'Refund ini tidak sedang diproses oleh PV');
  ret.refundHeld = roundMoney(ret.refundHeld - row.amount, precision);
  ret.creditUsed = roundMoney(ret.creditUsed + row.amount, precision);
  ret.refundAmount = roundMoney((ret.refundAmount || 0) + row.amount, precision);
  row.status = 'PAID';
  row.paidAt = voucher.paidAt;
  row.paidBy = actorId;
  ret.updatedBy = actorId;
  await ret.save({ session });
};

/** A voided voucher restores the request to approved and reserves the credit for a replacement PV. */
const unlinkRefundVoucher = async (request, voucher, site, actorId, session, precision) => {
  const { ret, row } = await load(request, site, session);
  if (row.status === 'PAID') {
    ret.refundHeld = roundMoney(ret.refundHeld + row.amount, precision);
    ret.creditUsed = roundMoney(ret.creditUsed - row.amount, precision);
    ret.refundAmount = roundMoney(ret.refundAmount - row.amount, precision);
  }
  if (same(row.voucher, voucher._id)) {
    row.voucher = undefined;
    row.voucherNumber = undefined;
  }
  row.status = 'APPROVED';
  row.paidAt = undefined;
  row.paidBy = undefined;
  ret.updatedBy = actorId;
  await ret.save({ session });
};

module.exports = { releaseRefund, approveRefund, linkRefundVoucher, payRefund, unlinkRefundVoucher };
