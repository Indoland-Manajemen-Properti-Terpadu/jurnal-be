/**
 * Pure payment term schedule (no mongoose, unit tested): the copy of a term kept on a quotation, PO and bill
 * (`termSnapshot`), how a PO line is split into termin / periode / retensi lines, the down payment (DP) of an
 * order and how much of it a bill uses, and the due date of a bill.
 *
 * Money is split with `allocate`, so the lines of an item always add up to the item exactly.
 */
const {
  ADVANCE_TYPE,
  BILLING_SPLIT,
  DUE_BASIS,
  PERIOD_UNIT,
  MAINTENANCE_UNIT,
  MAINTENANCE_UNIT_LABEL,
} = require('./paymentTerm.constant');
const { normalizePaymentTerm, isAdvanceBilledApart } = require('./paymentTerm.rules');
const { allocate } = require('../purchase/purchase.calc');
const { round } = require('../../utils/math');

/** Kind of a PO line made from a term. */
const SCHEDULE_KIND = {
  FULL: 'FULL',
  // the down payment when it is billed apart from the instalments (`advanceOutsideInstallments`)
  ADVANCE: 'ADVANCE',
  TERM: 'TERM',
  PERIOD: 'PERIOD',
  RETENTION: 'RETENTION',
};

const PERIOD_MONTHS = {
  [PERIOD_UNIT.MONTHLY]: 1,
  [PERIOD_UNIT.QUARTERLY]: 3,
  [PERIOD_UNIT.SEMIANNUAL]: 6,
  [PERIOD_UNIT.YEARLY]: 12,
};

const PERIOD_NAME = {
  [PERIOD_UNIT.MONTHLY]: 'Bulan',
  [PERIOD_UNIT.QUARTERLY]: 'Triwulan',
  [PERIOD_UNIT.SEMIANNUAL]: 'Semester',
  [PERIOD_UNIT.YEARLY]: 'Tahun',
};

const isNil = (value) => value === null || value === undefined || value === '';
const pick = (override, fallback) => (isNil(override) ? fallback : override);
const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * The copy of a payment term kept on a document. `overrides` are the values agreed for this document
 * (`advancePercent`, `installments`, `installmentPercents`, `dueDays`, `periodUnit`, `periods`, `retentionPercent`,
 * `maintenanceMonths`); the term's `default*` values fill the rest. `periodUnit` only counts for recurring billing. Checked with the rules of the term master.
 * @param {Object} term - PaymentTerm (plain object or document)
 * @param {Object} [overrides]
 * @returns {{ value: Object, errors: string[] }}
 */
const snapshotOf = (term, overrides = {}) => {
  const source = term && term.toObject ? term.toObject() : term || {};
  const legacyOverride = !isNil(overrides.maintenanceMonths) && isNil(overrides.maintenanceDuration);
  const { value: normalized, errors } = normalizePaymentTerm({
    appliesTo: source.appliesTo,
    advanceType: source.advanceType,
    billingSplit: source.billingSplit,
    hasDueTerm: source.hasDueTerm,
    dueBasis: source.dueBasis,
    hasRetention: source.hasRetention,
    advanceOutsideInstallments: source.advanceOutsideInstallments,
    periodUnit:
      source.billingSplit === BILLING_SPLIT.RECURRING ? pick(overrides.periodUnit, source.periodUnit) : source.periodUnit,
    defaultAdvancePercent: pick(overrides.advancePercent, source.defaultAdvancePercent),
    defaultInstallments: pick(
      overrides.installments,
      overrides.documentAppliesTo === 'goods'
        ? source.defaultGoodsInstallments ?? source.defaultInstallments
        : source.defaultInstallments
    ),
    defaultDueDays: pick(overrides.dueDays, source.defaultDueDays),
    defaultPeriods: pick(overrides.periods, source.defaultPeriods),
    defaultRetentionPercent: pick(overrides.retentionPercent, source.defaultRetentionPercent),
    defaultMaintenanceDuration: legacyOverride
      ? overrides.maintenanceMonths
      : pick(overrides.maintenanceDuration, pick(source.defaultMaintenanceDuration, source.defaultMaintenanceMonths)),
    defaultMaintenanceUnit: legacyOverride
      ? MAINTENANCE_UNIT.MONTH
      : pick(overrides.maintenanceUnit, source.defaultMaintenanceUnit),
  });

  const installments = normalized.defaultInstallments || null;
  let installmentPercents = [];
  const askedPercents = Array.isArray(overrides.installmentPercents) && overrides.installmentPercents.length > 0;
  if (askedPercents && !installments) {
    errors.push('Persen tiap termin hanya untuk termin bertahap');
  }
  if (installments && askedPercents) {
    const percents = overrides.installmentPercents.map(Number);
    const total = round(
      percents.reduce((sum, p) => sum + p, 0),
      4
    );
    if (percents.length !== installments || percents.some((p) => !(p > 0)) || total !== 100) {
      errors.push(`Persen tiap termin harus ${installments} angka positif yang berjumlah 100`);
    } else {
      installmentPercents = percents;
    }
  }

  return {
    value: {
      paymentTerm: idOf(source._id || source.id),
      name: source.name || '',
      appliesTo: normalized.appliesTo,
      advanceType: normalized.advanceType,
      billingSplit: normalized.billingSplit,
      hasDueTerm: normalized.hasDueTerm,
      dueBasis: normalized.dueBasis,
      hasRetention: normalized.hasRetention,
      advanceOutsideInstallments: normalized.advanceOutsideInstallments,
      advancePercent: normalized.defaultAdvancePercent || 0,
      installments,
      installmentPercents,
      dueDays: normalized.defaultDueDays || 0,
      periodUnit: normalized.periodUnit,
      periods: normalized.defaultPeriods || null,
      retentionPercent: normalized.defaultRetentionPercent || 0,
      maintenanceMonths: normalized.defaultMaintenanceMonths || 0,
      maintenanceDuration: normalized.defaultMaintenanceDuration || 0,
      maintenanceUnit: normalized.defaultMaintenanceUnit || MAINTENANCE_UNIT.MONTH,
    },
    errors,
  };
};

/** Percent of the order paid before the work: 100 for a full advance, the agreed percent for a partial one. */
const advancePercentOf = (snapshot) => {
  if (!snapshot) return 0;
  if (snapshot.advanceType === ADVANCE_TYPE.FULL) return 100;
  if (snapshot.advanceType === ADVANCE_TYPE.PARTIAL) return Number(snapshot.advancePercent) || 0;
  return 0;
};

/**
 * A key that is equal for two snapshots with the same mechanism and values: documents can be billed together
 * only when their terms are the same.
 */
const termKey = (snapshot) => {
  if (!snapshot) return 'none';
  return JSON.stringify([
    snapshot.advanceType,
    snapshot.billingSplit,
    !!snapshot.advanceOutsideInstallments,
    !!snapshot.hasRetention,
    !!snapshot.hasDueTerm,
    snapshot.dueBasis,
    advancePercentOf(snapshot),
    snapshot.installments || null,
    snapshot.periodUnit || null,
    snapshot.periods || null,
    snapshot.retentionPercent || 0,
    snapshot.maintenanceDuration == null ? snapshot.maintenanceMonths || 0 : snapshot.maintenanceDuration,
    snapshot.maintenanceUnit || MAINTENANCE_UNIT.MONTH,
    snapshot.dueDays || 0,
  ]);
};

/** Equal percents per instalment, rounded to 0.1 with the rest on the last one (as the prototype shows them). */
const equalPercents = (count) => {
  const each = Math.floor((100 / count) * 10) / 10;
  return Array.from({ length: count }, (v, index) => (index === count - 1 ? round(100 - each * (count - 1), 1) : each));
};

const addMonths = (date, months) => {
  const d = new Date(date);
  const result = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate()));
  // 31 Jan + 1 month: stay in the target month
  if (result.getUTCDate() !== d.getUTCDate()) result.setUTCDate(0);
  return result;
};

const addDays = (date, days) => new Date(new Date(date).getTime() + days * 86400000);

/**
 * The PO lines of one item under a term. A single bill keeps the item as it is (`FULL`), with retention held from
 * that bill or its settlement after a separately billed DP. Milestones give one
 * `TERM` line per instalment (holding back its share of the retention, `retentionAmount`, which is released after the
 * maintenance months) and recurring billing one `PERIOD` line per period (with its dates). A down payment billed apart from the instalments
 * gives an `ADVANCE` line first. Split lines have quantity 1 and the share as unit price.
 * @param {Object} item - `{ description, quantity, unitPrice, ... }` (other fields are copied)
 * @param {Object} snapshot - see `snapshotOf`
 * @param {Object} [options]
 * @param {Date|string} [options.startDate] - first day of the first period
 * @param {number} [options.precision=2]
 * @returns {Array<Object>} lines with `schedule: { kind, seq, of, percent, periodFrom, periodTo, retentionAmount }`
 */
const expandOrderLine = (item, snapshot, { startDate = new Date(), precision = 2 } = {}) => {
  const full = [{ ...item, schedule: { kind: SCHEDULE_KIND.FULL, seq: 1, of: 1 } }];
  if (!snapshot) return full;
  // Planned goods stages never duplicate the physical quantity; invoices follow real FPB quantities.
  if (item.kind === 'GOODS' && snapshot.billingSplit !== BILLING_SPLIT.SINGLE) return full;

  const isRecurring = snapshot.billingSplit === BILLING_SPLIT.RECURRING;
  const isMilestone = snapshot.billingSplit === BILLING_SPLIT.MILESTONE;
  let count = 1;
  if (isMilestone) count = Math.max(snapshot.installments || 1, 1);
  if (isRecurring) count = Math.max(snapshot.periods || 1, 1);
  const retention = snapshot.hasRetention ? Number(snapshot.retentionPercent) || 0 : 0;
  // every DP is billed first; the physical line remains one line for single-bill orders
  const outsideAdvance = isAdvanceBilledApart(snapshot) ? advancePercentOf(snapshot) : 0;
  if (count <= 1 && retention === 0 && outsideAdvance === 0) return full;

  const amount = round(Number(item.quantity) * Number(item.unitPrice), precision);
  if ((!isMilestone && !isRecurring) || outsideAdvance === 100) {
    const retentionAmount = retention > 0 ? round((amount * retention) / 100, precision) : 0;
    if (outsideAdvance === 0) {
      return [{ ...item, schedule: { kind: SCHEDULE_KIND.FULL, seq: 1, of: 1, retentionAmount } }];
    }
    const [advance, remaining] = allocate(amount, [outsideAdvance, 100 - outsideAdvance], precision);
    return [
      {
        ...item,
        description: `${item.description || ''} — Uang muka ${outsideAdvance}%`,
        quantity: 1,
        unitPrice: advance,
        billOnly: true,
        schedule: {
          kind: SCHEDULE_KIND.ADVANCE,
          seq: 0,
          of: 1,
          percent: outsideAdvance,
          retentionAmount: outsideAdvance === 100 ? retentionAmount : 0,
        },
      },
      {
        ...item,
        unitPrice: remaining / Number(item.quantity),
        schedule: {
          kind: SCHEDULE_KIND.FULL,
          seq: 1,
          of: 1,
          percent: 100 - outsideAdvance,
          retentionAmount: outsideAdvance === 100 ? 0 : retentionAmount,
        },
      },
    ];
  }
  const percents =
    snapshot.installmentPercents && snapshot.installmentPercents.length === count
      ? snapshot.installmentPercents
      : equalPercents(count);
  // the retention is not a line of its own: each termin holds back its share of it (`retentionAmount`) and the
  // whole is released after the maintenance months
  const scheduled = 100 - outsideAdvance;
  const weights = [...(outsideAdvance > 0 ? [outsideAdvance] : []), ...percents.map((p) => (scheduled * p) / 100)];
  const retentionTotal = retention > 0 ? round((amount * retention) / 100, precision) : 0;
  const retentionShares = allocate(retentionTotal, percents, precision);
  const shares = allocate(amount, weights, precision);
  // percent of the item each line is, so the lines of an item add up to 100 exactly as their amounts add up to it
  const effective = allocate(100, weights, 2);
  const base = item.description || '';
  const lines = [];
  let index = 0;

  const line = (description, price, schedule) => ({
    ...item,
    description,
    quantity: 1,
    unitPrice: price,
    schedule,
  });

  if (outsideAdvance > 0) {
    lines.push(
      line(`${base} — Uang muka ${outsideAdvance}%`, shares[index], {
        kind: SCHEDULE_KIND.ADVANCE,
        seq: 0,
        of: count,
        percent: effective[index],
      })
    );
    index += 1;
  }

  percents.forEach((_, i) => {
    const seq = i + 1;
    const percent = effective[index];
    if (isRecurring) {
      const months = PERIOD_MONTHS[snapshot.periodUnit] || 1;
      const periodFrom = addMonths(startDate, months * i);
      const periodTo = addDays(addMonths(startDate, months * seq), -1);
      lines.push(
        line(`${base} — ${PERIOD_NAME[snapshot.periodUnit] || 'Periode'} ke-${seq} dari ${count}`, shares[index], {
          kind: SCHEDULE_KIND.PERIOD,
          seq,
          of: count,
          percent,
          periodFrom,
          periodTo,
        })
      );
    } else {
      lines.push(
        line(`${base} — Termin ${seq} dari ${count} · ${percent}%`, shares[index], {
          kind: SCHEDULE_KIND.TERM,
          seq,
          of: count,
          percent,
          // withheld from this termin (Cr Hutang Retensi) and paid out when the retention is released
          retentionAmount: retentionShares[i],
        })
      );
    }
    index += 1;
  });

  return lines;
};

/**
 * Down payment of an order: its percent of the order total (with tax).
 * @param {number} orderTotal
 * @param {Object} snapshot
 * @param {number} [precision=2]
 */
const advanceAmountFor = (orderTotal, snapshot, precision = 2) =>
  round((Number(orderTotal) * advancePercentOf(snapshot)) / 100, precision);

/** Exact payable of the DP lines after discount, tax and freight; legacy orders use the term percentage. */
const advanceAmountOfPriced = (priced, snapshot, precision = 2) => {
  const lines = (priced.items || []).filter((item) => item.schedule && item.schedule.kind === SCHEDULE_KIND.ADVANCE);
  if (lines.length === 0) return advanceAmountFor(priced.total, snapshot, precision);
  return round(
    lines.reduce(
      (sum, item) => sum + item.amount - (item.discountAmount || 0) + (item.taxAmount || 0) + (item.freightAmount || 0),
      0
    ),
    precision
  );
};

/**
 * How much of the paid down payment of an order a bill uses. When the down payment is billed apart from the
 * instalments it settles only the `ADVANCE` lines; otherwise every bill uses its share of the order
 * (bill / order), so the down payment is used up when the order is fully billed. Never more than what is still
 * unused.
 * @param {Object} data
 * @param {number} data.billAmount - what the bill holds of this order (with tax)
 * @param {number} data.orderAmount - order total (with tax)
 * @param {number} data.advanceBillAmount - what the bill holds of the order's `ADVANCE` lines (with tax)
 * @param {number} data.paid - down payment paid for the order
 * @param {number} data.used - down payment already used by other bills
 * @param {boolean} data.outside - `advanceOutsideInstallments`
 * @param {number} [precision=2]
 * @returns {number}
 */
const advanceToApply = ({ billAmount, orderAmount, advanceBillAmount = 0, paid, used = 0, outside }, precision = 2) => {
  const free = round(Math.max((Number(paid) || 0) - (Number(used) || 0), 0), precision);
  if (free <= 0) return 0;
  if (outside) return Math.min(free, round(advanceBillAmount, precision));
  if (!(orderAmount > 0)) return 0;
  const share = round(((Number(paid) || 0) * Number(billAmount)) / Number(orderAmount), precision);
  return Math.min(free, share, round(billAmount, precision));
};

/**
 * Due date of a bill: the receipt date or the vendor invoice date (`dueBasis`) plus the due days. A term without
 * a due term is due on that date. `null` when there is no snapshot (the caller uses its own default).
 * @param {Object} snapshot
 * @param {Object} dates - `{ invoiceDate, receiptDate }`
 * @returns {Date|null}
 */
const dueDateFor = (snapshot, { invoiceDate, receiptDate } = {}) => {
  if (!snapshot || !invoiceDate) return null;
  const base = snapshot.dueBasis === DUE_BASIS.RECEIPT_DATE && receiptDate ? receiptDate : invoiceDate;
  const days = snapshot.hasDueTerm === false ? 0 : Number(snapshot.dueDays) || 0;
  return addDays(base, days);
};

/**
 * The billing schedule of an amount under a term, as the quotation form shows it: one row per DP / termin / periode /
 * retensi with its percent and amount. A termin's `percent` is its agreed share of the amount after DP;
 * `percentOfTotal` is its effective share of the whole quotation. DP and retensi are shown separately.
 * The effective percents add up to 100 and the DP/termin lines add up to `amount` exactly (the same split as the
 * order lines, see `expandOrderLine`).
 * @param {Object} snapshot - see `snapshotOf`
 * @param {number} amount
 * @param {Object} [options] - `{ startDate, precision }`
 * @returns {{rows: Array<{kind: string, seq: number, of: number, label: string, percent: number,
 *   percentOfTotal: number, amount: number, periodFrom?: Date, periodTo?: Date, dueAfterMonths?: number}>,
 *   percent: number, amount: number,
 *   advanceAmount: number, advancePercent: number, afterAdvanceAmount: number, afterAdvancePercent: number}}
 */
const scheduleOf = (snapshot, amount, { startDate = new Date(), precision = 2 } = {}) => {
  const lines = expandOrderLine({ description: '', quantity: 1, unitPrice: amount }, snapshot, { startDate, precision });
  const rows = lines.map((l) => {
    const { kind, seq, of } = l.schedule;
    const percentOfTotal = l.schedule.percent === undefined ? 100 : l.schedule.percent;
    const agreedPercents =
      kind === SCHEDULE_KIND.TERM &&
      Array.isArray(snapshot.installmentPercents) &&
      snapshot.installmentPercents.length === of
        ? snapshot.installmentPercents
        : equalPercents(of);
    const percent = kind === SCHEDULE_KIND.TERM ? agreedPercents[seq - 1] : percentOfTotal;
    const label =
      kind === SCHEDULE_KIND.TERM
        ? `Termin ${seq} dari ${of} · ${percent}%`
        : l.description.replace(/^ — /, '') || 'Sekali bayar';
    return {
      ...l.schedule,
      label,
      percent,
      percentOfTotal,
      amount: round(l.quantity * l.unitPrice, precision),
    };
  });
  const sumOf = (list, field, digits) =>
    round(
      list.reduce((sum, r) => sum + (r[field] || 0), 0),
      digits
    );
  const advance = rows.filter((r) => r.kind === SCHEDULE_KIND.ADVANCE);
  const rest = rows.filter((r) => r.kind !== SCHEDULE_KIND.ADVANCE);
  // Retention is held from the final single bill or from termin bills, not billed on top.
  const retentionAmount = sumOf(rows, 'retentionAmount', precision);
  const retentionPercent = snapshot && snapshot.hasRetention ? Number(snapshot.retentionPercent) || 0 : 0;
  let retentionSource = 'tiap termin';
  if (snapshot && snapshot.billingSplit === BILLING_SPLIT.SINGLE) {
    retentionSource = 'faktur';
    if (advancePercentOf(snapshot) === 100) retentionSource = 'faktur DP';
    else if (advancePercentOf(snapshot) > 0) retentionSource = 'faktur pelunasan';
  }
  const withheld =
    retentionAmount > 0
      ? [
          {
            kind: SCHEDULE_KIND.RETENTION,
            seq: rows.length + 1,
            of: rows.length + 1,
            label: `Retensi ${retentionPercent}% (ditahan di ${retentionSource}, dilepas setelah pemeliharaan ${
              snapshot.maintenanceDuration == null ? snapshot.maintenanceMonths || 0 : snapshot.maintenanceDuration
            } ${MAINTENANCE_UNIT_LABEL[snapshot.maintenanceUnit] || 'bulan'})`,
            percent: retentionPercent,
            percentOfTotal: retentionPercent,
            amount: retentionAmount,
            dueAfterMonths:
              snapshot.maintenanceUnit === MAINTENANCE_UNIT.MONTH || !snapshot.maintenanceUnit
                ? snapshot.maintenanceMonths || 0
                : 0,
            dueAfterDuration:
              snapshot.maintenanceDuration == null ? snapshot.maintenanceMonths || 0 : snapshot.maintenanceDuration,
            dueAfterUnit: snapshot.maintenanceUnit || MAINTENANCE_UNIT.MONTH,
            withheld: true,
          },
        ]
      : [];
  return {
    rows: [...rows, ...withheld],
    retentionAmount,
    percent: sumOf(rows, 'percentOfTotal', 2),
    amount: sumOf(rows, 'amount', precision),
    // the faktur DP, and the termin / retensi that follow it: they add up to the amount less the DP exactly
    advanceAmount: sumOf(advance, 'amount', precision),
    advancePercent: sumOf(advance, 'percentOfTotal', 2),
    afterAdvanceAmount: sumOf(rest, 'amount', precision),
    afterAdvancePercent: sumOf(rest, 'percentOfTotal', 2),
  };
};

module.exports = {
  SCHEDULE_KIND,
  snapshotOf,
  advancePercentOf,
  termKey,
  equalPercents,
  expandOrderLine,
  scheduleOf,
  advanceAmountFor,
  advanceAmountOfPriced,
  advanceToApply,
  dueDateFor,
  addMonths,
};
