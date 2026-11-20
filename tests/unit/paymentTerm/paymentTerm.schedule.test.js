const {
  SCHEDULE_KIND,
  snapshotOf,
  termKey,
  expandOrderLine,
  advanceAmountFor,
  advanceToApply,
  dueDateFor,
} = require('../../../src/modules/paymentTerm/paymentTerm.schedule');

const sumOf = (lines) => Math.round(lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0) * 100) / 100;

const milestone = {
  _id: 'term-1',
  name: 'Termin progres + retensi',
  appliesTo: 'service',
  advanceType: 'none',
  billingSplit: 'milestone',
  hasDueTerm: true,
  dueBasis: 'receipt_date',
  hasRetention: true,
  defaultInstallments: 3,
  defaultRetentionPercent: 5,
  defaultMaintenanceMonths: 6,
  defaultDueDays: 30,
};

describe('snapshotOf', () => {
  test('takes the defaults of the term and the agreed overrides', () => {
    const { value, errors } = snapshotOf(milestone, { installments: 4 });
    expect(errors).toEqual([]);
    expect(value).toMatchObject({
      paymentTerm: 'term-1',
      billingSplit: 'milestone',
      installments: 4,
      retentionPercent: 5,
      maintenanceMonths: 6,
      dueDays: 30,
      advancePercent: 0,
    });
  });

  test('checks the overrides with the rules of the term master', () => {
    expect(snapshotOf(milestone, { installments: 1 }).errors.length).toBeGreaterThan(0);
    expect(snapshotOf({ ...milestone, hasRetention: false }, { installmentPercents: [50, 30, 10] }).errors).toEqual([
      'Persen tiap termin harus 3 angka positif yang berjumlah 100',
    ]);
  });

  test('a full advance is 100 percent', () => {
    const { value } = snapshotOf({ name: 'CBD', advanceType: 'full', hasDueTerm: false });
    expect(value.advancePercent).toBe(100);
  });
});

describe('termKey', () => {
  test('is equal for equal terms and differs when a value differs', () => {
    const a = snapshotOf(milestone).value;
    const b = snapshotOf({ ...milestone, _id: 'other' }).value;
    const c = snapshotOf(milestone, { dueDays: 14 }).value;
    expect(termKey(a)).toBe(termKey(b));
    expect(termKey(a)).not.toBe(termKey(c));
  });
});

describe('expandOrderLine', () => {
  const item = { description: 'Renovasi lobby', quantity: 1, unitPrice: 100000000 };

  test('a single bill keeps the line', () => {
    const lines = expandOrderLine({ description: 'Kertas', quantity: 50, unitPrice: 56000 }, snapshotOf({}).value);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: 50, unitPrice: 56000, schedule: { kind: SCHEDULE_KIND.FULL } });
  });

  test('milestones with retention: terms of what is left and a retention line', () => {
    const lines = expandOrderLine(item, snapshotOf(milestone).value);
    expect(lines.map((l) => l.schedule.kind)).toEqual(['TERM', 'TERM', 'TERM', 'RETENTION']);
    expect(lines[3].unitPrice).toBe(5000000);
    expect(lines[3].schedule.dueAfterMonths).toBe(6);
    expect(sumOf(lines)).toBe(100000000);
  });

  test('a down payment billed apart from the instalments gives an ADVANCE line first', () => {
    const snapshot = snapshotOf({
      name: 'DP + termin',
      advanceType: 'partial',
      billingSplit: 'milestone',
      advanceOutsideInstallments: true,
      defaultAdvancePercent: 20,
      defaultInstallments: 4,
      defaultDueDays: 30,
    }).value;
    const lines = expandOrderLine(item, snapshot);
    expect(lines.map((l) => l.schedule.kind)).toEqual(['ADVANCE', 'TERM', 'TERM', 'TERM', 'TERM']);
    expect(lines[0].unitPrice).toBe(20000000);
    expect(lines[1].unitPrice).toBe(20000000);
    expect(sumOf(lines)).toBe(100000000);
  });

  test('recurring billing gives one line per period with its dates', () => {
    const snapshot = snapshotOf({
      name: 'Berkala',
      billingSplit: 'recurring',
      periodUnit: 'quarterly',
      defaultPeriods: 4,
      defaultDueDays: 30,
    }).value;
    const lines = expandOrderLine({ description: 'Cleaning', quantity: 1, unitPrice: 120000000 }, snapshot, {
      startDate: '2026-01-01',
    });
    expect(lines).toHaveLength(4);
    expect(lines.map((l) => l.unitPrice)).toEqual([30000000, 30000000, 30000000, 30000000]);
    expect(lines[1].schedule.periodFrom.toISOString().slice(0, 10)).toBe('2026-04-01');
    expect(lines[1].schedule.periodTo.toISOString().slice(0, 10)).toBe('2026-06-30');
    expect(lines[1].description).toBe('Cleaning — Triwulan ke-2 dari 4');
  });

  test.each([0, 2])('lines always add up to the item at precision %p', (precision) => {
    const snapshot = snapshotOf({ ...milestone, defaultRetentionPercent: 7 }).value;
    const lines = expandOrderLine({ description: 'X', quantity: 3, unitPrice: 333333.33 }, snapshot, { precision });
    const total = Math.round(3 * 333333.33 * 10 ** precision) / 10 ** precision;
    expect(Math.round(sumOf(lines) * 100)).toBe(Math.round(total * 100));
  });
});

describe('down payment', () => {
  test('amount is the percent of the order', () => {
    expect(advanceAmountFor(12500000, snapshotOf({ advanceType: 'partial', defaultAdvancePercent: 30 }).value)).toBe(
      3750000
    );
  });

  test('every bill uses its share of the order, never more than what is unused', () => {
    expect(advanceToApply({ billAmount: 5000000, orderAmount: 10000000, paid: 3000000, used: 0 })).toBe(1500000);
    expect(advanceToApply({ billAmount: 5000000, orderAmount: 10000000, paid: 3000000, used: 2000000 })).toBe(1000000);
    expect(advanceToApply({ billAmount: 5000000, orderAmount: 10000000, paid: 0 })).toBe(0);
  });

  test('a down payment outside the instalments only settles the advance lines', () => {
    expect(
      advanceToApply({ billAmount: 9000000, orderAmount: 10000000, advanceBillAmount: 0, paid: 2000000, outside: true })
    ).toBe(0);
    expect(
      advanceToApply({
        billAmount: 2000000,
        orderAmount: 10000000,
        advanceBillAmount: 2000000,
        paid: 2000000,
        outside: true,
      })
    ).toBe(2000000);
  });
});

describe('dueDateFor', () => {
  test('counts from the receipt or the invoice date', () => {
    const fromReceipt = snapshotOf(milestone).value;
    expect(dueDateFor(fromReceipt, { invoiceDate: '2026-02-10', receiptDate: '2026-02-01' }).toISOString()).toBe(
      '2026-03-03T00:00:00.000Z'
    );
    const fromInvoice = snapshotOf({ name: 'Net 14', defaultDueDays: 14 }).value;
    expect(dueDateFor(fromInvoice, { invoiceDate: '2026-02-10', receiptDate: '2026-02-01' }).toISOString()).toBe(
      '2026-02-24T00:00:00.000Z'
    );
  });

  test('null without a snapshot', () => {
    expect(dueDateFor(null, { invoiceDate: '2026-02-10' })).toBeNull();
  });
});
