const {
  parseImportDate,
  parseImportAmount,
  validateImportRow,
} = require('../../../src/modules/bankReconciliation/bankStatementImport.rules');

const row = (overrides = {}) => ({
  TransactionDate: '20/11/2026',
  Received: '10000',
  Spent: '0',
  Description: 'Setoran',
  ...overrides,
});

describe('parseImportDate', () => {
  it('accepts dd/mm/yyyy (with or without leading zero)', () => {
    expect(parseImportDate('20/11/2026')).toEqual(new Date(2026, 10, 20));
    expect(parseImportDate('1/2/2026')).toEqual(new Date(2026, 1, 1));
  });

  it.each(['2026-11-20', '11/20/2026', '31/02/2026', '2026-11-20T00:00:00.000Z', '', null, undefined])(
    'rejects %p',
    (value) => {
      expect(parseImportDate(value)).toBeNull();
    }
  );
});

describe('parseImportAmount', () => {
  it('accepts plain numbers and numeric strings', () => {
    expect(parseImportAmount('10000')).toEqual({ value: 10000, error: null });
    expect(parseImportAmount('10000.5')).toEqual({ value: 10000.5, error: null });
    expect(parseImportAmount(0)).toEqual({ value: 0, error: null });
  });

  it('flags thousand separators and other text as format errors', () => {
    expect(parseImportAmount('10,000').error).toBe('format');
    expect(parseImportAmount('1.000.000').error).toBe('format');
    expect(parseImportAmount('abc').error).toBe('format');
  });

  it('flags negatives separately from format errors', () => {
    expect(parseImportAmount('-5000').error).toBe('negative');
    expect(parseImportAmount(-5000).error).toBe('negative');
  });

  it('flags blanks as required', () => {
    expect(parseImportAmount('').error).toBe('required');
    expect(parseImportAmount(null).error).toBe('required');
  });
});

describe('validateImportRow', () => {
  it('accepts a valid row', () => {
    const result = validateImportRow(row());
    expect(result.isValid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.amount).toBe(10000);
    expect(result.description).toBe('Setoran');
  });

  it('computes outflow amount as negative', () => {
    expect(validateImportRow(row({ Received: '0', Spent: '6500' })).amount).toBe(-6500);
  });

  // QA PRO-100 temuan 2
  it('rejects a yyyy-mm-dd date', () => {
    const result = validateImportRow(row({ TransactionDate: '2026-11-20' }));
    expect(result.isValid).toBe(false);
    expect(result.isDateValid).toBe(false);
    expect(result.errors.join()).toMatch(/dd\/mm\/yyyy/);
  });

  it('rejects an empty Description', () => {
    const result = validateImportRow(row({ Description: '  ' }));
    expect(result.isValid).toBe(false);
    expect(result.isDescriptionValid).toBe(false);
    expect(result.errors).toContain('Description wajib diisi');
  });

  it('rejects a negative amount with a negative-specific message', () => {
    const result = validateImportRow(row({ Received: '-5000' }));
    expect(result.isValid).toBe(false);
    expect(result.isReceivedValid).toBe(false);
    expect(result.errors.join()).toMatch(/tidak boleh negatif/);
    expect(result.errors.join()).not.toMatch(/pemisah ribuan/);
  });

  it('rejects both sides filled and both sides zero', () => {
    expect(validateImportRow(row({ Received: '100', Spent: '100' })).isValid).toBe(false);
    expect(validateImportRow(row({ Received: '0', Spent: '0' })).isValid).toBe(false);
  });

  it('rejects missing columns and unexpected columns', () => {
    const missing = validateImportRow({ TransactionDate: '20/11/2026', Received: '100', Description: 'x' });
    expect(missing.isSpentValid).toBe(false);
    const extra = validateImportRow(row({ Saldo: '1' }));
    expect(extra.errors.join()).toMatch(/Saldo/);
  });

  it('rejects descriptions over 999 characters', () => {
    expect(validateImportRow(row({ Description: 'a'.repeat(1000) })).isDescriptionValid).toBe(false);
    expect(validateImportRow(row({ Description: 'a'.repeat(999) })).isValid).toBe(true);
  });
});
