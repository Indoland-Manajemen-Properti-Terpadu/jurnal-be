const { round } = require('../../utils/math');

/**
 * Pure rules of the warehouse master (no mongoose, so they can be unit tested).
 */

const CODE_PATTERN = /^GDG-(\d+)$/i;

/** The next free `GDG-###` code: one above the highest number used, so a deleted code is not handed out again by chance. */
const nextCode = (codes) => {
  const highest = codes.reduce((max, code) => {
    const match = CODE_PATTERN.exec(String(code));
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `GDG-${String(highest + 1).padStart(3, '0')}`;
};

/** `aman` from the minimum up, `di_bawah_minimum` below it, `habis` when nothing is left (empty wins over low). */
const stockStatus = (quantity, minQty) => {
  if (!(quantity > 0)) return 'habis';
  return minQty > 0 && quantity < minQty ? 'di_bawah_minimum' : 'aman';
};

/**
 * Average cost of a product over all warehouses, so moving stock between warehouses never changes its value.
 * @param {Array<{product: string, quantity: number, value: number}>} balances balances of every warehouse
 * @returns {Map<string, number>} product -> average cost per unit
 */
const combinedAverageCosts = (balances) => {
  const totals = new Map();
  balances.forEach(({ product, quantity, value }) => {
    const sum = totals.get(String(product)) || { quantity: 0, value: 0 };
    sum.quantity += quantity;
    sum.value += value;
    totals.set(String(product), sum);
  });
  return new Map([...totals].map(([product, sum]) => [product, sum.quantity > 0 ? sum.value / sum.quantity : 0]));
};

/**
 * Why a warehouse cannot be switched off. All reasons are returned at once, the screen shows them in one dialog.
 * @param {Object} facts
 * @param {boolean} facts.isDefault
 * @param {number} facts.stockedProducts products whose stock here is not zero
 * @param {number} [facts.stockedValue] what that stock is worth; sent as `inventoryValue`, a money field that the stock
 *   routes leave out for a role without Nilai Persediaan (so it is never written into `message`)
 * @param {number} [facts.openPurchaseOrders] purchase orders not yet received into this warehouse
 * @param {Array<{id: string, number: string}>} [facts.openTransfers] transfers that wait for approval
 * @param {{id: string, number: string}|null} [facts.runningOpname] the stock opname that is counting the warehouse
 * @returns {Array<{code: string, message: string, count?: number, opname?: Object, transfers?: Array}>}
 */
const deactivationReasons = ({
  isDefault,
  stockedProducts,
  stockedValue = null,
  openPurchaseOrders = 0,
  openTransfers = [],
  runningOpname = null,
}) => {
  const reasons = [];
  if (isDefault) {
    reasons.push({
      code: 'IS_DEFAULT',
      message: 'Gudang utama tidak bisa dinonaktifkan. Jadikan gudang lain sebagai utama dulu',
    });
  }
  if (stockedProducts > 0) {
    reasons.push({
      code: 'HAS_STOCK',
      count: stockedProducts,
      ...(stockedValue !== null && { inventoryValue: stockedValue }),
      message: `Masih ada stok pada ${stockedProducts} produk. Pindahkan atau sesuaikan stoknya sampai nol`,
    });
  }
  if (openPurchaseOrders > 0) {
    reasons.push({
      code: 'OPEN_PO',
      count: openPurchaseOrders,
      message: `Ada ${openPurchaseOrders} PO yang belum diterima ke gudang ini`,
    });
  }
  if (runningOpname) {
    reasons.push({
      code: 'RUNNING_OPNAME',
      message: `Gudang sedang diopname (${runningOpname.number}). Selesaikan atau batalkan opname dulu`,
      opname: runningOpname,
    });
  }
  if (openTransfers.length > 0) {
    reasons.push({
      code: 'OPEN_TRANSFER',
      count: openTransfers.length,
      message: `Ada ${openTransfers.length} pindah barang yang menunggu persetujuan (${openTransfers
        .map((t) => t.number)
        .join(', ')}). Setujui, tolak, atau batalkan dulu`,
      transfers: openTransfers,
    });
  }
  return reasons;
};

/**
 * Fields that differ between two versions of a warehouse, for the audit log.
 * @returns {Array<{field: string, from: *, to: *}>}
 */
const changedFields = (before, after, fields) =>
  fields
    .filter((field) => String(before[field] ?? '') !== String(after[field] ?? ''))
    .map((field) => ({ field, from: before[field] ?? null, to: after[field] ?? null }));

/** Stock value of a quantity at the combined average cost. */
const stockValue = (quantity, avgCost) => round(quantity * avgCost, 2);

module.exports = { nextCode, stockStatus, combinedAverageCosts, deactivationReasons, changedFields, stockValue };
