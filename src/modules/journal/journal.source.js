/**
 * Pure helpers for the "Sumber" (source) of a journal. No mongoose, so they can be unit tested.
 * `sourceType` is written by the module that posts the journal automatically; null/empty = manual journal.
 */

/** `sourceType` of auto journals created by modules that did not have their own constant yet. */
const JOURNAL_SOURCE = {
  SALE: 'SALE',
  SALE_PAYMENT: 'SALE_PAYMENT',
  SALE_ADJUSTMENT: 'SALE_ADJUSTMENT',
  BANK_RECONCILIATION: 'BANK_RECONCILIATION',
  OPENING_BALANCE: 'OPENING_BALANCE',
  PERIOD_CLOSING: 'PERIOD_CLOSING',
};

const MODULE_LABEL = {
  PETTY_CASH: 'Kas Kecil',
  PURCHASE: 'Pembelian',
  ASSET: 'Aset',
  SALE: 'Penjualan',
  SALE_PAYMENT: 'Pembayaran Penjualan',
  SALE_ADJUSTMENT: 'Penjualan',
  BANK_RECONCILIATION: 'Rekonsiliasi Bank',
  OPENING_BALANCE: 'Saldo Awal',
  PERIOD_CLOSING: 'Tutup Periode',
};

// longest key first so `SALE_PAYMENT` wins over `SALE`
const KEYS = Object.keys(MODULE_LABEL).sort((a, b) => b.length - a.length);

/**
 * Name of the module that posted the journal, or 'Manual' when a user created it.
 * @param {String|null} sourceType
 * @returns {String}
 */
const getSourceLabel = (sourceType) => {
  if (!sourceType) return 'Manual';
  const value = String(sourceType);
  const key = KEYS.find((k) => value === k || value.startsWith(`${k}_`));
  return key ? MODULE_LABEL[key] : value;
};

module.exports = { JOURNAL_SOURCE, MODULE_LABEL, getSourceLabel };
