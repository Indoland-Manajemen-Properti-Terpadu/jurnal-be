/**
 * Money fields of the stock screens (Gudang, Mutasi Stok, kartu stok, Pindah barang). A role without the
 * `STOCK_VALUE` right gets responses without these fields at all, not zeros: a zero would read as "worth nothing".
 * Pure (no mongoose) so it can be unit tested.
 */
const VALUE_KEYS = new Set([
  'inventoryValue',
  'value',
  'avgCost',
  'unitCost',
  'balanceValue',
  'costBreakdown',
  'inValue',
  'outValue',
  'stockValue',
  'ledgerValue',
  // the reconciliation compares stock value with the ledger: nothing of it is left without the values
  'reconciliation',
]);

const isPlain = (value) => {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/** A copy of a response body without the money fields, at any depth. Dates, ids and other objects are kept. */
const omitValueFields = (value) => {
  if (Array.isArray(value)) return value.map(omitValueFields);
  if (!isPlain(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !VALUE_KEYS.has(key))
      .map(([key, inner]) => [key, omitValueFields(inner)])
  );
};

module.exports = { VALUE_KEYS, omitValueFields };
