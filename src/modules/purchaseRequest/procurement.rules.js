/**
 * Pure procurement rules of a purchase request (FPPBJ) (no mongoose, unit tested): quotation totals, how many
 * quotations a bidding needs, quotation scoring and what must be filled before the procurement goes to approval.
 */
const { calculatePurchaseTotals, AMOUNT_TYPE, allocate } = require('../purchase/purchase.calc');
const { scheduleOf } = require('../paymentTerm/paymentTerm.schedule');
const { quoteSubmitErrors } = require('../purchase/purchase.required');
const { quotationFreight } = require('../purchase/purchase.freight');
const { round } = require('../../utils/math');
const {
  PROCUREMENT_ROUTE,
  ITEM_KIND,
  PROCUREMENT_STATUS,
  PROCUREMENT_EDITABLE_STATUSES,
  PROCUREMENT_REJECT_KIND,
} = require('./purchaseRequest.constant');

/** A bidding above this estimated value needs `MIN_QUOTES_HIGH` quotations, otherwise `MIN_QUOTES_LOW`. */
const HIGH_VALUE_LIMIT = 10000000;
const MIN_QUOTES_HIGH = 3;
const MIN_QUOTES_LOW = 2;

/** Weight of each scoring criterion (sums to 100); each criterion is scored 1 (worst) to 5 (best). */
const SCORE_CRITERIA = [
  { key: 'price', label: 'Harga', weight: 45 },
  { key: 'spec', label: 'Spesifikasi', weight: 30 },
  { key: 'delivery', label: 'Waktu penyerahan', weight: 15 },
  { key: 'term', label: 'Termin', weight: 10 },
];

const idOf = (value) => String((value && (value._id || value.id)) || value || '');
const isBlank = (value) => !value || !String(value).trim();
const isRejectedVendor = (procurement, vendor) =>
  !!vendor && ((procurement && procurement.rejectedWinners) || []).some((r) => idOf(r.vendor) === idOf(vendor));

/** The line of a quotation for a request item. */
const quoteLineOf = (quote, itemId) => (quote.lines || []).find((l) => idOf(l.requestItem) === idOf(itemId));

/** The price used for a line: the negotiated final price when there is one. */
const priceOfLine = (line) =>
  line.finalPrice !== null && line.finalPrice !== undefined ? Number(line.finalPrice) : Number(line.unitPrice);

/**
 * The discount of a quotation as `{ type, value }` for `calculatePurchaseTotals`: the typed discount (rupiah or percent),
 * else the older rupiah-only `discountAmount`; null without discount.
 */
const quoteDiscountOf = (quote) => {
  if (quote.discountType && Number(quote.discountValue) > 0) {
    return { type: quote.discountType, value: Number(quote.discountValue) };
  }
  if (Number(quote.discountAmount) > 0) return { type: AMOUNT_TYPE.NOMINAL, value: Number(quote.discountAmount) };
  return null;
};

/** A bidding is decided on the quoted prices: drop any final price from its quotations. */
const clearFinalPrices = (quotes, procurement = {}) => {
  (quotes || []).forEach((quote) => {
    if (isRejectedVendor(procurement, quote.vendor)) return;
    (quote.lines || []).forEach((line) => {
      // eslint-disable-next-line no-param-reassign
      line.finalPrice = null;
    });
  });
  return quotes;
};

/** Whether the quotation prices every item of the request. */
const isQuoteComplete = (items, quote) =>
  items.length > 0 &&
  items.every((item) => {
    const line = quoteLineOf(quote, item._id || item.id);
    return !!line && Number(line.unitPrice) >= 0 && line.unitPrice !== null && line.unitPrice !== undefined;
  });

/**
 * Totals of a quotation over the request items, with the final prices.
 * @param {Array} items - request items `{ _id, quantity }`
 * @param {Object} quote
 * @param {Function} taxRateOf - tax id -> rate in percent
 * @param {number} [precision=2]
 * @returns {{ complete: boolean, subtotal: number, discountAmount: number, taxAmount: number,
 *   shippingAmount: number, total: number }}
 */
const quoteTotals = (items, quote, taxRateOf = () => 0, precision = 2) => {
  const lines = items
    .map((item) => ({ item, line: quoteLineOf(quote, item._id || item.id) }))
    .filter(({ line }) => !!line)
    .map(({ item, line }) => ({
      quantity: Number(item.quantity),
      unitPrice: priceOfLine(line),
      taxRules:
        line.taxRules && line.taxRules.length
          ? line.taxRules
          : (line.taxes && line.taxes.length ? line.taxes : [line.tax].filter(Boolean)).map((tax) => {
              const setting = taxRateOf(tax);
              return typeof setting === 'number' ? { tax: idOf(tax), rate: setting, impact: 'add' } : setting;
            }),
    }));
  const totals = calculatePurchaseTotals(
    {
      items: lines,
      isPriceIncludeTax: !!quote.isPriceIncludeTax,
      discountType: (quoteDiscountOf(quote) || {}).type || AMOUNT_TYPE.NOMINAL,
      discountValue: (quoteDiscountOf(quote) || {}).value || 0,
    },
    precision
  );
  const shipping = quotationFreight(quote, precision);
  const shippingAmount = shipping.total;
  const taxDetails = [
    ...totals.items
      .reduce((result, item) => {
        item.taxDetails.forEach((detail) => {
          const key = `${idOf(detail.tax)}:${detail.impact}`;
          const current = result.get(key) || { ...detail, dppAmount: 0, amount: 0 };
          current.dppAmount = round(current.dppAmount + detail.dppAmount, precision);
          current.amount = round(current.amount + detail.amount, precision);
          result.set(key, current);
        });
        return result;
      }, new Map())
      .values(),
  ];
  return {
    complete: isQuoteComplete(items, quote),
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    dpp: round(totals.subtotal - totals.discountAmount, precision),
    taxAmount: totals.taxAmount,
    taxDetails,
    shippingAmount,
    shippingMode: shipping.mode,
    shippingStops: shipping.stops,
    shippingRate: shipping.tariff,
    total: round(totals.total + shippingAmount, precision),
  };
};

/** Preview the payment terms on the order's item base, before PPN and freight. */
const quoteTermSchedule = (quote, totals, precision = 2) => {
  if (!quote.termSnapshot) return null;
  const schedule = scheduleOf(quote.termSnapshot, round(totals.subtotal - totals.discountAmount, precision), { precision });
  const rows = schedule.rows.map((row) => ({ ...row, dpp: row.amount, total: row.amount - (row.retentionAmount || 0) }));
  (totals.taxDetails || []).forEach((detail) => {
    const weights = rows.map((row) => {
      if (detail.impact === 'deduct') return row.withheld ? row.amount : row.amount - (row.retentionAmount || 0);
      return row.withheld ? 0 : row.amount;
    });
    const shares = allocate(Math.abs(detail.amount), weights, precision);
    rows.forEach((row, index) => {
      /* eslint-disable no-param-reassign */ row.total = round(
        row.total + shares[index] * (detail.impact === 'deduct' ? -1 : 1),
        precision
      );
    });
  });
  return { ...schedule, rows, dpp: schedule.amount, total: round(totals.total - totals.shippingAmount, precision) };
};

/**
 * Estimated value of the procurement: the winner's total, else the lowest complete quotation, else 0.
 * @returns {number}
 */
const estimatedValue = (items, procurement, taxRateOf, precision) => {
  const quotes = ((procurement && procurement.quotes) || []).filter((q) => !isRejectedVendor(procurement, q.vendor));
  const complete = quotes.map((q) => ({ q, t: quoteTotals(items, q, taxRateOf, precision) })).filter((x) => x.t.complete);
  if (complete.length === 0) return 0;
  const winner = complete.find((x) => procurement.winner && idOf(x.q.vendor) === idOf(procurement.winner));
  if (winner) return winner.t.total;
  return Math.min(...complete.map((x) => x.t.total));
};

/** Quotations a bidding needs for this estimated value. */
const minQuotesFor = (value) => (value > HIGH_VALUE_LIMIT ? MIN_QUOTES_HIGH : MIN_QUOTES_LOW);

/**
 * Weighted score of a quotation, 1 to 5, or null while a criterion is not scored.
 * @param {Object} scores - `{ price, spec, delivery, term }`
 */
const scoreOf = (scores) => {
  if (!scores) return null;
  if (SCORE_CRITERIA.some((c) => !(Number(scores[c.key]) >= 1 && Number(scores[c.key]) <= 5))) return null;
  const weights = SCORE_CRITERIA.reduce((sum, c) => sum + c.weight, 0);
  return round(SCORE_CRITERIA.reduce((sum, c) => sum + Number(scores[c.key]) * c.weight, 0) / weights, 2);
};

/** Every active bidding vendor needs all four scores before a winner can be chosen or submitted. */
const biddingScoreErrors = (procurement) => {
  if (!procurement || procurement.route !== PROCUREMENT_ROUTE.BIDDING) return [];
  return (procurement.quotes || []).flatMap((quote, index) => {
    if (isRejectedVendor(procurement, quote.vendor)) return [];
    const missing = SCORE_CRITERIA.filter(
      ({ key }) => !(Number(quote.scores && quote.scores[key]) >= 1 && Number(quote.scores && quote.scores[key]) <= 5)
    );
    return missing.length
      ? [
          `Penilaian vendor pada penawaran ${index + 1} belum lengkap: ${missing
            .map((criterion) => criterion.label)
            .join(', ')}`,
        ]
      : [];
  });
};

/** The quotation of the winning vendor. */
const winnerQuote = (procurement) => {
  if (!procurement || !procurement.winner) return null;
  return (procurement.quotes || []).find((q) => idOf(q.vendor) === idOf(procurement.winner)) || null;
};

/**
 * The winner after the procurement is saved: the one sent (null clears it); else none when the route changes
 * (a winner picked on one route is not a choice made on the other), else the saved one.
 * @param {*} saved - the saved winner
 * @param {{fromRoute?: string, toRoute?: string, winner?: *}} change - `winner` undefined when not sent
 */
const winnerAfterUpdate = (saved, { fromRoute, toRoute, winner }) => {
  if (winner !== undefined) return winner || null;
  if (toRoute !== undefined && toRoute !== fromRoute) return null;
  return saved || null;
};

const stableValue = (value) =>
  value ? JSON.parse(JSON.stringify(value, (key, entry) => (key === '_id' || key === 'id' ? undefined : entry))) : null;

const quoteSnapshot = (quote) => ({
  vendor: idOf(quote.vendor),
  quotationNumber: quote.quotationNumber || '',
  validUntil: quote.validUntil ? new Date(quote.validUntil).toISOString() : null,
  description: quote.description || '',
  attachments: (quote.attachments || []).map(idOf),
  paymentTerm: idOf(quote.paymentTerm),
  termSnapshot: stableValue(quote.termSnapshot),
  leadDays: Number(quote.leadDays) || 0,
  warranty: quote.warranty || '',
  withReceipt: quote.withReceipt !== false,
  isPriceIncludeTax: !!quote.isPriceIncludeTax,
  discountType: quote.discountType || null,
  discountValue: Number(quote.discountValue) || 0,
  discountAmount: Number(quote.discountAmount) || 0,
  shippingAmount: Number(quote.shippingAmount) || 0,
  shippingMode: quote.shippingMode || 'once',
  shippingStops: quote.shippingStops || 1,
  lines: (quote.lines || []).map((line) => ({
    requestItem: idOf(line.requestItem),
    unitPrice: Number(line.unitPrice),
    finalPrice: line.finalPrice == null ? null : Number(line.finalPrice),
    specification: line.specification || '',
    tax: idOf(line.tax),
    taxes: (line.taxes || []).map(idOf),
    taxRules: (line.taxRules || []).map((rule) => ({
      tax: idOf(rule.tax),
      name: rule.name,
      account: idOf(rule.account),
      rate: rule.rate,
      dppNumerator: rule.dppNumerator,
      dppDenominator: rule.dppDenominator,
      impact: rule.impact,
    })),
  })),
  scores: stableValue(quote.scores),
});

/** Canonical content sent for approval, excluding workflow fields and the revision note itself. */
const submissionSnapshot = (items, procurement) => ({
  items: (items || []).map((item) => ({
    id: idOf(item._id || item.id),
    product: idOf(item.product),
    kind: item.kind,
    description: item.description || '',
    specification: item.specification || '',
    quantity: Number(item.quantity),
    unit: idOf(item.unit),
  })),
  route: procurement.route,
  singleReason: procurement.singleReason || '',
  belowMinQuotesReason: procurement.belowMinQuotesReason || '',
  winner: idOf(procurement.winner),
  reason: procurement.reason || '',
  negotiationNote: procurement.negotiationNote || '',
  negotiationAttachments: (procurement.negotiationAttachments || []).map(idOf),
  quotes: (procurement.quotes || []).map(quoteSnapshot),
});

const lastRejection = (procurement) => (procurement.rejectionHistory || []).slice(-1)[0] || null;

/**
 * Keep the winner of a rejected procurement so it cannot win this request again, and clear the winner: accounting
 * has to choose another vendor. Does not save.
 * @param {Object} procurement
 * @param {{by: *, reason: string, at?: Date}} rejection
 */
const recordRejectedWinner = (procurement, { by, reason, at = new Date() }) => {
  if (!procurement.winner) return procurement;
  /* eslint-disable no-param-reassign */
  if (!isRejectedVendor(procurement, procurement.winner)) {
    procurement.rejectedWinners = [
      ...(procurement.rejectedWinners || []),
      {
        vendor: procurement.winner,
        route: procurement.route,
        amount: procurement.amount || 0,
        reason,
        rejectedAt: at,
        rejectedBy: by,
      },
    ];
  }
  procurement.winner = null;
  /* eslint-enable no-param-reassign */
  return procurement;
};

/** Whether every item is a service: the order is then a work order (SPK) instead of a PO. */
const isServiceOrder = (items) => items.length > 0 && items.every((i) => i.kind === ITEM_KIND.SERVICE);

/**
 * What still blocks sending the procurement to approval, as messages for the user. Empty when it can be sent.
 * - a route must be chosen; a single vendor needs its reason and exactly the one quotation that is used;
 * - a bidding needs the minimum number of complete quotations, or a reason why there are fewer;
 * - the winner must not be a vendor rejected earlier and must have a complete quotation; a winner that is not the cheapest needs the reason;
 * - a final price above the quoted price needs the negotiation note.
 * @returns {string[]}
 */
const submitErrors = (items, procurement, taxRateOf, precision) => {
  const errors = [];
  const proc = procurement || {};
  const quotes = proc.quotes || [];
  if (!Object.values(PROCUREMENT_ROUTE).includes(proc.route)) return ['Pilih jalur pengadaan (bidding atau vendor tunggal)'];
  if (items.length === 0) return ['Permintaan tidak punya item'];

  const totals = quotes
    .filter((q) => !isRejectedVendor(proc, q.vendor))
    .map((q) => ({ q, t: quoteTotals(items, q, taxRateOf, precision) }));
  const complete = totals.filter((x) => x.t.complete);
  const rejection = lastRejection(proc);
  const eligible = rejection ? complete.filter((x) => quoteSubmitErrors(items, [x.q]).length === 0) : complete;
  errors.push(...biddingScoreErrors(proc));
  if (proc.status === PROCUREMENT_STATUS.REJECTED) {
    if (isBlank(proc.revisionNote)) errors.push('Catatan revisi wajib diisi untuk pengajuan ulang');
    if (
      rejection &&
      rejection.rejectKind === PROCUREMENT_REJECT_KIND.REVISION &&
      !rejection.legacy &&
      JSON.stringify(submissionSnapshot(items, proc)) === JSON.stringify(rejection.snapshot)
    ) {
      errors.push('Belum ada yang diubah dari pengajuan yang ditolak');
    }
  }

  if (proc.route === PROCUREMENT_ROUTE.SINGLE) {
    if (isBlank(proc.singleReason)) errors.push('Alasan vendor tunggal wajib diisi');
    if (quotes.length === 0) errors.push('Isi penawaran dari vendor tunggal');
  } else {
    const needed = minQuotesFor(estimatedValue(items, proc, taxRateOf, precision));
    if (eligible.length < needed && (rejection || isBlank(proc.belowMinQuotesReason))) {
      errors.push(
        rejection
          ? `Butuh ${needed - eligible.length} penawaran lagi dari vendor lain (${eligible.length}/${needed} sah)`
          : `Bidding butuh minimal ${needed} penawaran lengkap, sekarang baru ada ${complete.length}`
      );
    }
  }

  const winner = totals.find((x) => proc.winner && idOf(x.q.vendor) === idOf(proc.winner));
  if (!winner) {
    errors.push(
      proc.winner && isRejectedVendor(proc, proc.winner)
        ? 'Vendor pemenang sudah ditolak pada pengajuan sebelumnya: pilih vendor lain'
        : 'Pilih vendor pemenang'
    );
    return errors;
  }
  if (!winner.t.complete) errors.push('Penawaran pemenang harus berisi harga untuk semua item');

  if (proc.route === PROCUREMENT_ROUTE.BIDDING && complete.length > 0) {
    const cheapest = Math.min(...complete.map((x) => x.t.total));
    if (winner.t.total > cheapest && isBlank(proc.reason)) {
      errors.push('Pemenang bukan penawaran termurah: alasan pemilihan wajib diisi');
    }
  }

  const raised = (winner.q.lines || []).some(
    (l) => l.finalPrice !== null && l.finalPrice !== undefined && Number(l.finalPrice) > Number(l.unitPrice)
  );
  if (raised && isBlank(proc.negotiationNote)) {
    errors.push('Harga final lebih tinggi dari harga penawaran: catatan negosiasi wajib diisi');
  }
  return errors;
};

/**
 * Whether accounting may still change the procurement: a draft or a rejected one, or one that waits for approval
 * while no approver has approved any level yet.
 * @param {Object} doc - the request, with `procurement.status` and the approval fields
 */
const canEditProcurement = (doc) => {
  const status = doc && doc.procurement && doc.procurement.status;
  if (PROCUREMENT_EDITABLE_STATUSES.includes(status)) return true;
  return status === PROCUREMENT_STATUS.SUBMITTED && (doc.approvals || []).length === 0;
};

/**
 * Take back a procurement that waits for approval before it is changed: it becomes a draft again and has to be
 * sent again, so the approval levels follow the new winner and total. Does nothing for a draft or a rejected one.
 * Does not save.
 */
const withdrawProcurement = (doc) => {
  if (!doc.procurement || doc.procurement.status !== PROCUREMENT_STATUS.SUBMITTED) return doc;
  /* eslint-disable no-param-reassign */
  doc.procurement.status = PROCUREMENT_STATUS.DRAFT;
  doc.approvalPlan = [];
  doc.approvalStage = null;
  doc.approvals = [];
  /* eslint-enable no-param-reassign */
  return doc;
};

module.exports = {
  canEditProcurement,
  withdrawProcurement,
  winnerAfterUpdate,
  isRejectedVendor,
  quoteSnapshot,
  submissionSnapshot,
  lastRejection,
  recordRejectedWinner,
  HIGH_VALUE_LIMIT,
  MIN_QUOTES_HIGH,
  MIN_QUOTES_LOW,
  SCORE_CRITERIA,
  quoteLineOf,
  priceOfLine,
  quoteDiscountOf,
  clearFinalPrices,
  isQuoteComplete,
  quoteTotals,
  quoteTermSchedule,
  estimatedValue,
  minQuotesFor,
  scoreOf,
  biddingScoreErrors,
  winnerQuote,
  isServiceOrder,
  submitErrors,
};
