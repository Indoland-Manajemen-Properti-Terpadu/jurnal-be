const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { PERIOD_UNIT_LABEL } = require('../paymentTerm/paymentTerm.constant');

const idOf = (value) => (value && value._id ? value._id : value) || null;
const keyOf = (value) => String(idOf(value) || '');

const labelOf = (kind, sequence, sequenceCount, periodUnit) => {
  if (kind === SCHEDULE_KIND.FULL) return 'Pelunasan';
  if (kind === SCHEDULE_KIND.ADVANCE) return 'Uang muka';
  if (kind === SCHEDULE_KIND.TERM) return `Termin ${sequence} dari ${sequenceCount}`;
  if (kind === SCHEDULE_KIND.PERIOD) {
    const unitLabel = PERIOD_UNIT_LABEL[periodUnit] || 'Periode';
    return `${unitLabel[0].toUpperCase()}${unitLabel.slice(1)} ke-${sequence} dari ${sequenceCount}`;
  }
  if (kind === SCHEDULE_KIND.RETENTION) return 'Retensi';
  return null;
};

const mergeStages = (stages) => {
  const merged = new Map();
  stages.filter(Boolean).forEach((stage) => {
    const key = `${stage.purchaseOrder}:${stage.kind}:${stage.sequence}:${stage.periodFrom || ''}:${stage.periodTo || ''}`;
    const current = merged.get(key) || { ...stage, purchaseOrderItems: [] };
    (stage.purchaseOrderItems || [stage.purchaseOrderItem]).forEach((itemId) => {
      if (itemId && !current.purchaseOrderItems.includes(itemId)) current.purchaseOrderItems.push(itemId);
    });
    merged.set(key, current);
  });
  return [...merged.values()];
};

/** Payment-term stage stored on one PO/SPK line, ready for related purchase documents. */
const paymentStageOf = (order, orderItemId) => {
  const itemId = keyOf(orderItemId);
  const item = (order && order.items ? order.items : []).find((line) => keyOf(line) === itemId);
  const schedule = item && item.schedule;
  if (!order || !item || !schedule) return null;
  // A FULL row with a percentage is the balance after a separately billed DP. A regular single-payment row has no
  // percentage and does not need a separate label.
  if (schedule.kind === SCHEDULE_KIND.FULL && !(Number(schedule.percent) > 0 && Number(schedule.percent) < 100)) return null;

  const sequence = Number(schedule.seq) || 1;
  const sequenceCount = Number(schedule.of) || 1;
  const periodUnit = (order.termSnapshot && order.termSnapshot.periodUnit) || null;
  const label = labelOf(schedule.kind, sequence, sequenceCount, periodUnit);
  if (!label) return null;

  return {
    purchaseOrder: String(idOf(order)),
    purchaseOrderNumber: order.transactionNumber || '',
    purchaseOrderItem: itemId,
    kind: schedule.kind,
    sequence,
    sequenceCount,
    percent: schedule.percent == null ? null : Number(schedule.percent),
    periodUnit,
    periodFrom: schedule.periodFrom || null,
    periodTo: schedule.periodTo || null,
    label,
  };
};

/** Stages represented by linked order lines; repeated PO items are returned once. */
const paymentStagesForLines = (lines, ordersById) => {
  const stages = [];
  (lines || []).forEach((line) => {
    const orderId = keyOf(line.purchaseOrder);
    const order = ordersById.get(orderId);
    const stage = order && paymentStageOf(order, line.purchaseOrderItem);
    if (stage) stages.push(stage);
  });
  return mergeStages(stages);
};

/** Stages represented by an order's scheduled lines (used for down-payment documents). */
const paymentStagesForOrder = (order, kinds) => {
  if (!order) return [];
  const allowed = kinds ? new Set(kinds) : null;
  return mergeStages(
    (order.items || [])
      .map((item) => paymentStageOf(order, item))
      .filter((stage) => stage && (!allowed || allowed.has(stage.kind)))
  );
};

module.exports = { paymentStageOf, paymentStagesForLines, paymentStagesForOrder, mergePaymentStages: mergeStages };
