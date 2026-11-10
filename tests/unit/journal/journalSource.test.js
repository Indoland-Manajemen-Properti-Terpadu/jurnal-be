const { getSourceLabel } = require('../../../src/modules/journal/journal.source');

describe('getSourceLabel', () => {
  test('manual when there is no sourceType', () => {
    expect(getSourceLabel(null)).toBe('Manual');
    expect(getSourceLabel('')).toBe('Manual');
  });

  test.each([
    ['PETTY_CASH_REIMBURSEMENT', 'Kas Kecil'],
    ['PURCHASE_BILL', 'Pembelian'],
    ['ASSET_DEPRECIATION', 'Aset'],
    ['SALE', 'Penjualan'],
    ['SALE_ADJUSTMENT', 'Penjualan'],
    ['SALE_PAYMENT', 'Pembayaran Penjualan'],
    ['BANK_RECONCILIATION', 'Rekonsiliasi Bank'],
    ['OPENING_BALANCE', 'Saldo Awal'],
    ['PERIOD_CLOSING', 'Tutup Periode'],
  ])('%s -> %s', (sourceType, label) => {
    expect(getSourceLabel(sourceType)).toBe(label);
  });

  test('unknown source falls back to the raw value', () => {
    expect(getSourceLabel('FOO_BAR')).toBe('FOO_BAR');
  });
});
