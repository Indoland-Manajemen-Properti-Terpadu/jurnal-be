const {
  getSourceLabel,
  isSaleReturnSource,
  isSaleInvoiceSource,
  isSalePaymentSource,
  journalSourceType,
  isOpeningBalanceJournal,
  getModuleFilter,
} = require('../../../src/modules/journal/journal.source');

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

describe('isSaleReturnSource', () => {
  test('only the journal of a sale return', () => {
    expect(isSaleReturnSource('SALE_RETURN')).toBe(true);
    expect(isSaleReturnSource('SALE')).toBe(false);
    expect(isSaleReturnSource('SALE_PAYMENT')).toBe(false);
    expect(isSaleReturnSource(null)).toBe(false);
    expect(isSaleReturnSource(undefined)).toBe(false);
  });
});

describe('isSaleInvoiceSource / isSalePaymentSource', () => {
  test('match only their own source', () => {
    expect(isSaleInvoiceSource('SALE')).toBe(true);
    expect(isSaleInvoiceSource('SALE_PAYMENT')).toBe(false);
    expect(isSalePaymentSource('SALE_PAYMENT')).toBe(true);
    expect(isSalePaymentSource('SALE')).toBe(false);
    expect(isSalePaymentSource(null)).toBe(false);
  });
});

describe('opening balance source compatibility', () => {
  test('legacy reversals are opening balances even when sourceType was not stored', () => {
    expect(journalSourceType({ transactionType: 'OPENING_BALANCE', sourceType: null, status: 'REVERSAL' })).toBe(
      'OPENING_BALANCE'
    );
    expect(isOpeningBalanceJournal({ sourceType: 'OPENING_BALANCE' })).toBe(true);
    expect(journalSourceType({ transactionType: 'DEFAULT', sourceType: null })).toBeNull();
    expect(getModuleFilter('opening_balance').$or).toContainEqual({ transactionType: 'OPENING_BALANCE' });
  });
});
