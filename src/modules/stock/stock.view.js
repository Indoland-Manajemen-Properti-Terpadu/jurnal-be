const { round } = require('../../utils/math');

/**
 * Pure helpers of the Mutasi Stok page (no mongoose, so they can be unit tested).
 */

/**
 * One row per product with its quantity in every warehouse. The value of a product is the sum of its balances, which
 * is the same as quantity x the average cost over all warehouses, so moving stock never changes it.
 * @param {Array<{product: string, warehouse: string, quantity: number, value: number}>} balances
 * @param {Map<string, Object>} products product id -> `{ id, name, sku, unit }`
 * @returns {Array<Object>} products with stock, by name
 */
const buildBalanceRows = (balances, products) => {
  const rows = new Map();
  balances.forEach(({ product, warehouse, quantity, value }) => {
    const id = String(product);
    const row = rows.get(id) || { quantities: {}, totalQty: 0, value: 0 };
    row.quantities[String(warehouse)] = (row.quantities[String(warehouse)] || 0) + quantity;
    row.totalQty += quantity;
    row.value += value;
    rows.set(id, row);
  });
  return [...rows]
    .filter(([, row]) => row.totalQty > 0)
    .map(([id, row]) => ({
      ...(products.get(id) || { id, name: '-' }),
      quantities: row.quantities,
      totalQty: round(row.totalQty, 4),
      avgCost: row.totalQty > 0 ? row.value / row.totalQty : 0,
      value: row.value,
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
};

/** Products below their minimum in at least one warehouse (a minimum of 0 is not watched). */
const productsBelowMin = (balances, mins) => {
  const qty = new Map(balances.map((b) => [`${b.product}:${b.warehouse}`, b.quantity]));
  return new Set(
    mins
      .filter((m) => m.minQty > 0 && (qty.get(`${m.product}:${m.warehouse}`) || 0) < m.minQty)
      .map((m) => String(m.product))
  );
};

/**
 * Compare the stock value with the ledger, account by account. Differences below half a unit of the last shown
 * decimal are rounding, not a mismatch.
 * @param {Array<{account: string, stockValue: number, ledgerValue: number}>} accounts
 * @param {number} precision
 */
const reconcile = (accounts, precision = 2) => {
  const tolerance = 0.5 / 10 ** precision;
  const rows = accounts.map((a) => ({
    ...a,
    difference: round(a.stockValue - a.ledgerValue, precision),
    matches: Math.abs(a.stockValue - a.ledgerValue) < tolerance,
  }));
  return {
    matches: rows.every((r) => r.matches),
    stockValue: rows.reduce((sum, r) => sum + r.stockValue, 0),
    ledgerValue: rows.reduce((sum, r) => sum + r.ledgerValue, 0),
    accounts: rows,
  };
};

module.exports = { buildBalanceRows, productsBelowMin, reconcile };
