const { NUMBER_TYPES, NUMBER_TYPE_CATALOG, numberTypesOf } = require('../../../src/modules/setting/setting.numberTypes');

const NOW = new Date(2026, 10, 25);

describe('number format types', () => {
  test('lists every type a format can be made for, once', () => {
    expect(new Set(NUMBER_TYPES).size).toBe(NUMBER_TYPES.length);
    [
      'invoice',
      'transaction',
      'saleQuote',
      'purchaseRequest',
      'paymentRequest',
      'paymentVoucher',
      'bill',
      'stockOpname',
    ].forEach((type) => expect(NUMBER_TYPES).toContain(type));
    expect(NUMBER_TYPE_CATALOG.every((e) => e.label && e.group)).toBe(true);
  });

  test('a site without formats: the default prefix, an example and when it restarts', () => {
    const types = numberTypesOf([], NOW);
    const byType = Object.fromEntries(types.map((t) => [t.type, t]));
    expect(byType.paymentRequest).toMatchObject({
      defaultPrefix: 'PR',
      defaultExample: 'PR/2026/11/0001',
      restartsEvery: 'MONTH',
      hasDefault: true,
      format: null,
      formatCount: 0,
      groupLabel: 'Pembelian',
    });
    expect(byType.purchaseRequest.defaultExample).toBe('FPPBJ/2026/11/0001');
    expect(byType.saleReturn.defaultExample).toBe('PRO/RTR/202611/00001');
  });

  test('invoice and transaction have no default: the site must set a format', () => {
    const byType = Object.fromEntries(numberTypesOf([], NOW).map((t) => [t.type, t]));
    expect(byType.invoice).toMatchObject({
      hasDefault: false,
      defaultPrefix: null,
      defaultExample: null,
      restartsEvery: null,
    });
  });

  test('the active format of the site, with the next number it gives', () => {
    const types = numberTypesOf(
      [
        { _id: 'f0', type: 'bill', prefix: 'OLD-', suffix: '', status: 'inactive', startNumber: 1, currentNumber: 9 },
        { _id: 'f1', type: 'bill', prefix: 'FKT-', suffix: '/A', status: 'active', startNumber: 1, currentNumber: 12 },
      ],
      NOW
    );
    const bill = types.find((t) => t.type === 'bill');
    expect(bill.formatCount).toBe(2);
    expect(bill.format).toEqual({
      id: 'f1',
      prefix: 'FKT-',
      suffix: '/A',
      status: 'active',
      startNumber: 1,
      currentNumber: 12,
      nextNumber: 'FKT-00012/A',
    });
  });

  test('a site with only an inactive format has none in use', () => {
    const types = numberTypesOf([{ _id: 'f0', type: 'bill', prefix: 'X', status: 'inactive', currentNumber: 1 }], NOW);
    expect(types.find((t) => t.type === 'bill').format).toBeNull();
  });
});
