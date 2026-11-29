const { SCHEDULE_KIND, expandOrderLine } = require('../paymentTerm/paymentTerm.schedule');

/** Split an untouched legacy DP order into a bill-only advance and its original physical line. */
const splitLegacyAdvanceLines = (order, precision = 2) => {
  if (!(order.advanceAmount > 0)) throw new Error('PO/SPK tidak memakai DP');
  if ((order.items || []).some((item) => item.schedule && item.schedule.kind === SCHEDULE_KIND.ADVANCE)) {
    throw new Error('PO/SPK sudah memiliki baris faktur DP');
  }
  if (!(order.items || []).some((item) => !item.billOnly)) throw new Error('PO/SPK tidak memiliki baris fisik');
  return order.items.flatMap((item) => {
    if (item.billOnly) return [item];
    if (!item.schedule || item.schedule.kind !== SCHEDULE_KIND.FULL) {
      throw new Error('Jadwal PO/SPK lama perlu rekonsiliasi manual');
    }
    const [advance, physical] = expandOrderLine(item, order.termSnapshot, { precision });
    if (!physical || advance.schedule.kind !== SCHEDULE_KIND.ADVANCE) {
      throw new Error('Termin PO/SPK tidak menghasilkan faktur DP');
    }
    const { _id, ...newAdvance } = advance;
    return [
      {
        ...newAdvance,
        receivedQty: 0,
        pendingQty: 0,
        billedQty: 0,
        accruedAmount: 0,
        accrualClearedAmount: 0,
        clearedQty: 0,
      },
      { ...physical, _id },
    ];
  });
};

module.exports = { splitLegacyAdvanceLines };
