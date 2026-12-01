const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { isGoodsCompatibleTerm } = require('../paymentTerm/paymentTerm.rules');

const LEGACY_GOODS_RECEIPT_BLOCK_REASON = 'PO ini memecah kuantitas barang per termin; periksa PO sebelum membuat FPB';

/** Guard old goods orders whose physical quantity was split into billing lines. */
const goodsReceiptBlockReason = (order) => {
  if (order.isService) return null;
  const hasSplitLine = (order.items || []).some(
    (item) => !item.billOnly && item.schedule && item.schedule.kind && item.schedule.kind !== SCHEDULE_KIND.FULL
  );
  return !isGoodsCompatibleTerm(order.termSnapshot) || hasSplitLine ? LEGACY_GOODS_RECEIPT_BLOCK_REASON : null;
};

module.exports = { goodsReceiptBlockReason, LEGACY_GOODS_RECEIPT_BLOCK_REASON };
