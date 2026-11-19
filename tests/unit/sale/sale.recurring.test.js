const {
  MAX_CUSTOMERS,
  lineDescription,
  buildRecurringSale,
  summarizeBatch,
  recurringKey,
} = require('../../../src/modules/sale/sale.recurring');

describe('lineDescription', () => {
  test('product name with the period', () => {
    expect(lineDescription('Iuran Pengelolaan Lingkungan', '2026-11')).toBe('Iuran Pengelolaan Lingkungan - 2026-11');
  });
  test('only the name without a period', () => {
    expect(lineDescription('Iuran', '')).toBe('Iuran');
    expect(lineDescription('Iuran', '   ')).toBe('Iuran');
    expect(lineDescription('Iuran', undefined)).toBe('Iuran');
  });
});

describe('recurringKey', () => {
  test('one key per charge and period, however the period is written', () => {
    expect(recurringKey('p1', '2026-11')).toBe('p1|2026-11');
    expect(recurringKey('p1', ' 2026-11 ')).toBe('p1|2026-11');
    expect(recurringKey('p1', '11/2026')).toBe('p1|2026-11');
    expect(recurringKey('p1', '11-2026')).toBe('p1|2026-11');
    expect(recurringKey('p1', '1/2026')).toBe('p1|2026-01');
  });

  test('other words are compared without case or extra spaces', () => {
    expect(recurringKey('p1', 'Triwulan  I')).toBe(recurringKey('p1', 'triwulan i'));
  });

  test('another charge or period is another key', () => {
    expect(recurringKey('p1', '2026-11')).not.toBe(recurringKey('p2', '2026-11'));
    expect(recurringKey('p1', '2026-11')).not.toBe(recurringKey('p1', '2026-12'));
  });

  test('no period, no key', () => {
    expect(recurringKey('p1', '')).toBeNull();
    expect(recurringKey('p1', undefined)).toBeNull();
  });
});

describe('buildRecurringSale', () => {
  const batch = {
    productId: 'p1',
    productName: 'Iuran',
    tax: 't1',
    period: '2026-11',
    unitPrice: 300000,
    transactionDate: '2026-11-04',
    dueDate: '2026-11-05',
  };

  test('one draft invoice of one line for the customer', () => {
    expect(buildRecurringSale(batch, { id: 'c1', emails: ['a@b.id'] }, 'site1')).toEqual({
      site: 'site1',
      customer: 'c1',
      emails: ['a@b.id'],
      transactionDate: '2026-11-04',
      dueDate: '2026-11-05',
      status: 'DRAFT',
      recurringKey: 'p1|2026-11',
      items: [{ product: 'p1', description: 'Iuran - 2026-11', quantity: 1, unitPrice: 300000, tax: 't1' }],
    });
  });

  test('no tax and no emails when the product and contact have none', () => {
    const sale = buildRecurringSale({ ...batch, tax: null }, { id: 'c1' }, 'site1');
    expect(sale.items[0].tax).toBeUndefined();
    expect(sale.emails).toEqual([]);
  });
});

describe('summarizeBatch', () => {
  test('counts each outcome', () => {
    expect(
      summarizeBatch([{ status: 'created' }, { status: 'created' }, { status: 'skipped' }, { status: 'failed' }])
    ).toEqual({ created: 2, skipped: 1, failed: 1 });
  });
});

test('a batch is limited', () => {
  expect(MAX_CUSTOMERS).toBe(200);
});
