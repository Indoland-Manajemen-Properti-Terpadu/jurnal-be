const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { isGoodsCompatibleTerm } = require('../paymentTerm/paymentTerm.rules');

const LEGACY_GOODS_RECEIPT_BLOCK_REASON = 'PO ini memecah kuantitas barang per termin; periksa PO sebelum membuat FPB';

/** A receipt may account for at most the quantity still open on its order line. */
const receiptQuantityError = (receivedQty, rejectedQty, openQty, description) => {
  if (Math.round((Number(receivedQty || 0) + Number(rejectedQty || 0)) * 10000) <= Math.round(openQty * 10000)) {
    return null;
  }
  return `Jumlah diterima + ditolak melebihi sisa PO/SPK (sisa ${openQty}) untuk item ${description}`;
};

/** Guard old goods orders whose physical quantity was split into billing lines. */
const goodsReceiptBlockReason = (order) => {
  if (order.isService) return null;
  const hasSplitLine = (order.items || []).some(
    (item) => !item.billOnly && item.schedule && item.schedule.kind && item.schedule.kind !== SCHEDULE_KIND.FULL
  );
  return !isGoodsCompatibleTerm(order.termSnapshot) || hasSplitLine ? LEGACY_GOODS_RECEIPT_BLOCK_REASON : null;
};

module.exports = { goodsReceiptBlockReason, receiptQuantityError, LEGACY_GOODS_RECEIPT_BLOCK_REASON };
