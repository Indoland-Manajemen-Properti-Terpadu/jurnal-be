const { allocate } = require('../purchase/purchase.calc');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { ADVANCE_TYPE, BILLING_SPLIT } = require('../paymentTerm/paymentTerm.constant');
const { round } = require('../../utils/math');

/** Restore the full order value to its remaining lines when an unbilled DP is cancelled. */
const withoutAdvanceLines = (items, precision = 2) => {
  const lines = items.map((item) => ({ ...item, schedule: { ...item.schedule } }));
  const advances = lines.filter((item) => item.schedule.kind === SCHEDULE_KIND.ADVANCE);
  if (!advances.length) throw new Error('PO/SPK tidak memiliki baris DP yang bisa dibatalkan');

  advances.forEach((advance) => {
    const remaining = lines.filter(
      (item) =>
        item !== advance &&
        item.schedule.kind !== SCHEDULE_KIND.ADVANCE &&
        String(item.requestItem || '') === String(advance.requestItem || '')
    );
    if (!remaining.length || !advance.requestItem) {
      throw new Error('Baris DP tidak mempunyai pasangan tagihan; periksa jadwal PO/SPK');
    }
    const gross = round(
      remaining.reduce((sum, item) => sum + item.quantity * item.unitPrice, advance.quantity * advance.unitPrice),
      precision
    );
    const weights = remaining.map((item) => item.quantity * item.unitPrice);
    const shares = allocate(gross, weights.some((weight) => weight > 0) ? weights : remaining.map(() => 1), precision);
    const percentWeights = remaining.map((item) => item.schedule.percent || item.quantity * item.unitPrice);
    const percents = allocate(100, percentWeights.some((weight) => weight > 0) ? percentWeights : remaining.map(() => 1), 2);
    remaining.forEach((item, index) => {
      // eslint-disable-next-line no-param-reassign
      item.unitPrice = shares[index] / item.quantity;
      // eslint-disable-next-line no-param-reassign
      item.schedule.percent = percents[index];
      if (item.schedule.kind === SCHEDULE_KIND.TERM) {
        // eslint-disable-next-line no-param-reassign
        item.description = item.description.replace(/ · [\d.,]+%$/, ` · ${percents[index]}%`);
      }
    });
  });
  return lines.filter((item) => item.schedule.kind !== SCHEDULE_KIND.ADVANCE);
};

/** The cancelled term keeps non-DP due dates and retention, but has no live DP contract. */
const withoutAdvanceTerm = (snapshot) => ({
  ...snapshot,
  paymentTerm: null,
  name: snapshot.billingSplit === BILLING_SPLIT.SINGLE ? 'Pembayaran di akhir' : 'Termin progres',
  advanceType: ADVANCE_TYPE.NONE,
  advancePercent: 0,
  advanceOutsideInstallments: false,
});

module.exports = { withoutAdvanceLines, withoutAdvanceTerm };
