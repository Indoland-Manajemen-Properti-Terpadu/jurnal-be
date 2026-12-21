const idOf = (value) => String(value?._id || value?.id || value || '');
const quantity = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 6 });

/** Accepted and rejected quantities remain separate, grouped by unit without adding unlike units. */
const receiptQuantities = (items = [], orderLines = {}) => {
  const groups = new Map();
  items.forEach((item) => {
    const ordered = orderLines[idOf(item.purchaseOrderItem)] || {};
    const unit = item.unit?.name || ordered.unit?.name || 'Tanpa satuan';
    const group = groups.get(unit) || { unit, ordered: 0, received: 0, rejected: 0 };
    group.ordered += Number(ordered.quantity || 0);
    group.received += Number(item.receivedQty || 0);
    group.rejected += Number(item.rejectedQty || 0);
    groups.set(unit, group);
  });
  return [...groups.values()];
};

/** Shared presentation for receipt list, detail and exports. */
const receiptQuantityFields = (items, orderLines) => {
  const quantitySummary = receiptQuantities(items, orderLines);
  const label = (field) => quantitySummary.map((group) => `${quantity(group[field])} ${group.unit}`).join(' / ');
  return {
    quantitySummary,
    orderedQuantityLabel: label('ordered'),
    receivedQuantityLabel: label('received'),
    rejectedQuantityLabel: label('rejected'),
  };
};

module.exports = { receiptQuantities, receiptQuantityFields };
