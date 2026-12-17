const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { BILLING_SPLIT } = require('../paymentTerm/paymentTerm.constant');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { PO_STATUS } = require('./purchaseOrder.constant');

const isShipping = (item) => item.billOnly && item.account && !item.requestItem && !item.product;

/** Eligibility is based on the archived order and schedule, including orders saved before term snapshots. */
const reorderBlockReasonOf = (order) => {
  if (order.status !== PO_STATUS.COMPLETED) return 'Hanya PO/SPK selesai yang bisa dipesan ulang';
  const split = order.termSnapshot?.billingSplit;
  if (
    [BILLING_SPLIT.MILESTONE, BILLING_SPLIT.RECURRING].includes(split) ||
    order.items.some((item) => item.schedule?.kind && item.schedule.kind !== SCHEDULE_KIND.FULL)
  ) {
    return 'Kontrak bertermin atau berkala harus dipesan lewat permintaan baru';
  }
  if (!order.items.some((item) => !isShipping(item))) return 'PO/SPK tidak memiliki item yang bisa dipesan ulang';
  return null;
};

const idOf = (value) => value?._id || value || null;

/** Build fresh lines from the selected source rows. Preserve any system-generated freight line. */
const reorderItemsOf = (source, choices) => {
  const allowed = new Map(source.items.filter((item) => !isShipping(item)).map((item) => [String(item._id), item]));
  const selected = new Map();
  choices.forEach(({ sourceItemId, quantity, unitPrice }) => {
    const key = sourceItemId.toLowerCase();
    if (!allowed.has(key) || selected.has(key)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Item harus berasal dari PO/SPK sumber dan tidak boleh duplikat');
    }
    selected.set(key, { quantity, unitPrice });
  });
  if (![...selected.values()].some((item) => item.quantity > 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih minimal satu item dengan qty lebih dari nol');
  }
  return source.items.flatMap((item) => {
    const shipping = isShipping(item);
    const choice = shipping ? item : selected.get(String(item._id));
    if (!choice || choice.quantity === 0) return [];
    return [
      {
        kind: item.kind,
        reorderSourceItem: item._id,
        previousUnitPrice: item.unitPrice,
        requestItem: item.requestItem,
        product: idOf(item.product),
        account: idOf(item.account),
        description: item.description,
        specification: item.specification,
        quantity: choice.quantity,
        unit: idOf(item.unit),
        unitPrice: choice.unitPrice,
        tax: idOf(item.tax),
        taxes: (item.taxes || []).map(idOf),
        taxRules: (item.taxDetails || []).map((detail) => ({
          tax: idOf(detail.tax),
          account: idOf(detail.account),
          name: detail.name,
          rate: detail.rate,
          dppNumerator: detail.dppNumerator,
          dppDenominator: detail.dppDenominator,
          impact: detail.impact,
        })),
        billOnly: item.billOnly,
        schedule: { kind: SCHEDULE_KIND.FULL, seq: 1, of: 1 },
      },
    ];
  });
};

module.exports = { reorderBlockReasonOf, reorderItemsOf, isShipping };
