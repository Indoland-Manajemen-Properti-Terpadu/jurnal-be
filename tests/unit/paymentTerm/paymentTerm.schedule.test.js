const {
  SCHEDULE_KIND,
  snapshotOf,
  termKey,
  expandOrderLine,
  scheduleOf,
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
  test('stores maintenance duration and unit, while old month terms remain readable', () => {
    const legacy = snapshotOf(milestone).value;
    expect(legacy).toMatchObject({ maintenanceDuration: 6, maintenanceUnit: 'month', maintenanceMonths: 6 });
    const days = snapshotOf(milestone, { maintenanceDuration: 45, maintenanceUnit: 'day' }).value;
    expect(days).toMatchObject({ maintenanceDuration: 45, maintenanceUnit: 'day', maintenanceMonths: 0 });
    expect(termKey(days)).not.toBe(termKey(legacy));
    expect(scheduleOf(days, 100000).rows.find((row) => row.kind === 'RETENTION')).toMatchObject({
      dueAfterDuration: 45,
      dueAfterUnit: 'day',
    });
  });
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

  test('single billing holds retention on the full physical line', () => {
    const term = snapshotOf({
      billingSplit: 'single',
      hasRetention: true,
      defaultRetentionPercent: 5,
      defaultMaintenanceMonths: 0,
      hasDueTerm: false,
    }).value;
    const lines = expandOrderLine({ description: 'Barang', quantity: 10, unitPrice: 100 }, term);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: 10, unitPrice: 100, schedule: { kind: 'FULL', retentionAmount: 50 } });
    expect(scheduleOf(term, 1000).retentionAmount).toBe(50);
  });

  test('a partial DP holds all retention on the settlement bill', () => {
    const term = snapshotOf({
      advanceType: 'partial',
      defaultAdvancePercent: 20,
      billingSplit: 'single',
      hasRetention: true,
      defaultRetentionPercent: 5,
      defaultMaintenanceMonths: 6,
      hasDueTerm: false,
    }).value;
    const lines = expandOrderLine({ description: 'Barang', quantity: 10, unitPrice: 100 }, term);
    expect(lines).toMatchObject([
      { quantity: 1, unitPrice: 200, schedule: { kind: 'ADVANCE', retentionAmount: 0 } },
      { quantity: 10, unitPrice: 80, schedule: { kind: 'FULL', retentionAmount: 50 } },
    ]);
    expect(scheduleOf(term, 1000).rows.map((row) => row.amount)).toEqual([200, 800, 50]);
  });

  test('a full DP holds retention on its advance bill', () => {
    const term = snapshotOf({
      advanceType: 'full',
      billingSplit: 'single',
      hasRetention: true,
      defaultRetentionPercent: 5,
      defaultMaintenanceMonths: 0,
      hasDueTerm: false,
    }).value;
    const lines = expandOrderLine({ description: 'Jasa', quantity: 1, unitPrice: 1000 }, term);
    expect(lines[0].schedule).toMatchObject({ kind: 'ADVANCE', retentionAmount: 50 });
    expect(lines[1].schedule).toMatchObject({ kind: 'FULL', retentionAmount: 0 });
    expect(scheduleOf(term, 1000).retentionAmount).toBe(50);
  });

  test('a shared DP term keeps the full physical quantity on one receivable line', () => {
    const term = snapshotOf({
      name: 'DP + pelunasan',
      appliesTo: 'both',
      advanceType: 'partial',
      defaultAdvancePercent: 30,
      billingSplit: 'single',
      hasDueTerm: false,
    }).value;
    const lines = expandOrderLine({ description: 'Kertas', quantity: 10, unitPrice: 56000 }, term);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ quantity: 1, billOnly: true, schedule: { kind: SCHEDULE_KIND.ADVANCE } });
    expect(lines[1]).toMatchObject({ quantity: 10, schedule: { kind: SCHEDULE_KIND.FULL } });
    expect(lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0)).toBe(560000);
  });

  test('a full DP invoices the whole value while preserving one physical line', () => {
    const term = snapshotOf({ advanceType: 'full', billingSplit: 'single', hasDueTerm: false }).value;
    const lines = expandOrderLine({ description: 'Barang', quantity: 3, unitPrice: 100000 }, term);
    expect(lines).toMatchObject([
      { quantity: 1, unitPrice: 300000, billOnly: true, schedule: { kind: SCHEDULE_KIND.ADVANCE } },
      { quantity: 3, unitPrice: 0, schedule: { kind: SCHEDULE_KIND.FULL } },
    ]);
    const schedule = scheduleOf(term, 300000);
    expect(schedule.rows.map((row) => row.percent)).toEqual([100, 0]);
    expect(schedule.rows.map((row) => row.amount)).toEqual([300000, 0]);
  });

  test('a full DP with retention holds the retention on the advance invoice', () => {
    const term = snapshotOf({
      advanceType: 'full',
      billingSplit: 'milestone',
      defaultInstallments: 2,
      hasRetention: true,
      defaultRetentionPercent: 5,
      defaultMaintenanceMonths: 3,
      hasDueTerm: false,
    }).value;
    const lines = expandOrderLine({ description: 'Jasa', quantity: 1, unitPrice: 100000 }, term);
    expect(lines[0].schedule.retentionAmount).toBe(5000);
    expect(scheduleOf(term, 100000).retentionAmount).toBe(5000);
  });

  test('milestones with retention: every termin holds back its share, there is no retention line', () => {
    const lines = expandOrderLine(item, snapshotOf(milestone).value);
    expect(lines.map((l) => l.schedule.kind)).toEqual(['TERM', 'TERM', 'TERM']);
    // the termin add up to the whole item; the retention (5%) is withheld from them, in proportion
    expect(sumOf(lines)).toBe(100000000);
    const held = lines.map((l) => l.schedule.retentionAmount);
    expect(held.reduce((sum, v) => sum + v, 0)).toBe(5000000);
    expect(held[0]).toBe(1665000);
  });

  test('retention follows the percents of the termin: 30/40/30 holds 15/20/15 of 50', () => {
    const snapshot = snapshotOf(
      { ...milestone, advanceType: 'partial', advanceOutsideInstallments: true, defaultAdvancePercent: 20 },
      { installments: 3, installmentPercents: [30, 40, 30] }
    ).value;
    const lines = expandOrderLine({ description: 'Kontrak', quantity: 1, unitPrice: 1000000000 }, snapshot);
    expect(lines.map((l) => l.unitPrice)).toEqual([200000000, 240000000, 320000000, 240000000]);
    expect(lines.map((l) => l.schedule.retentionAmount)).toEqual([undefined, 15000000, 20000000, 15000000]);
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

describe('down payment with progress terms', () => {
  const dpProgress = {
    name: 'DP + termin',
    advanceType: 'partial',
    billingSplit: 'milestone',
    // stored false on an old term: still billed apart
    advanceOutsideInstallments: false,
    defaultAdvancePercent: 30,
    defaultInstallments: 4,
    defaultDueDays: 30,
  };

  test.each([0, 2])('the terms add up to the quotation less the DP at precision %p', (precision) => {
    const snapshot = snapshotOf(dpProgress, { installmentPercents: [10, 20, 30, 40] }).value;
    const total = 123456789.37;
    const schedule = scheduleOf(snapshot, total, { precision });
    const factor = 10 ** precision;
    const rounded = Math.round(total * factor) / factor;
    expect(schedule.rows.map((r) => r.kind)).toEqual(['ADVANCE', 'TERM', 'TERM', 'TERM', 'TERM']);
    expect(schedule.advancePercent).toBe(30);
    expect(schedule.afterAdvancePercent).toBe(70);
    expect(schedule.percent).toBe(100);
    expect(Math.round((schedule.advanceAmount + schedule.afterAdvanceAmount) * factor)).toBe(Math.round(rounded * factor));
    const terms = schedule.rows.filter((r) => r.kind === 'TERM');
    const termSum = terms.reduce((sum, r) => sum + r.amount, 0);
    expect(Math.round(termSum * factor)).toBe(Math.round(schedule.afterAdvanceAmount * factor));
    expect(Math.round(schedule.afterAdvanceAmount * factor)).toBe(Math.round((rounded - schedule.advanceAmount) * factor));
  });

  test('with retention, the DP and the terms add up to the quotation and the retention is withheld from them', () => {
    const snapshot = snapshotOf(
      { ...dpProgress, hasRetention: true, defaultRetentionPercent: 5, defaultMaintenanceMonths: 6 },
      { installmentPercents: [25, 25, 25, 25] }
    ).value;
    const schedule = scheduleOf(snapshot, 100000000, { precision: 0 });
    expect(schedule.advanceAmount).toBe(30000000);
    expect(schedule.afterAdvanceAmount).toBe(70000000);
    // the retention is withheld from the termin: a last row for the form, outside the totals
    expect(schedule.rows.map((r) => r.amount)).toEqual([30000000, 17500000, 17500000, 17500000, 17500000, 5000000]);
    expect(schedule.rows[5]).toMatchObject({ kind: 'RETENTION', withheld: true });
    expect(schedule.retentionAmount).toBe(5000000);
    expect(schedule.amount).toBe(100000000);
  });

  test('shows 30/70 as shares of the amount after DP while keeping DP and retention separate', () => {
    const snapshot = snapshotOf(
      {
        ...milestone,
        advanceType: 'partial',
        advanceOutsideInstallments: true,
        defaultAdvancePercent: 20,
        defaultInstallments: 2,
        defaultMaintenanceMonths: 1,
      },
      { installmentPercents: [30, 70] }
    ).value;
    const schedule = scheduleOf(snapshot, 4500000, { precision: 0 });

    expect(schedule.rows.map(({ percent, percentOfTotal, amount }) => ({ percent, percentOfTotal, amount }))).toEqual([
      { percent: 20, percentOfTotal: 20, amount: 900000 },
      { percent: 30, percentOfTotal: 24, amount: 1080000 },
      { percent: 70, percentOfTotal: 56, amount: 2520000 },
      { percent: 5, percentOfTotal: 5, amount: 225000 },
    ]);
    expect(schedule.rows[1]).toMatchObject({ label: 'Termin 1 dari 2 · 30%', retentionAmount: 67500 });
    expect(schedule.rows[2]).toMatchObject({ label: 'Termin 2 dari 2 · 70%', retentionAmount: 157500 });
    expect(schedule).toMatchObject({
      amount: 4500000,
      percent: 100,
      advanceAmount: 900000,
      afterAdvanceAmount: 3600000,
      afterAdvancePercent: 80,
      retentionAmount: 225000,
    });
  });

  test('a term without DP has no DP amount', () => {
    const schedule = scheduleOf(snapshotOf(milestone).value, 1000, { precision: 0 });
    expect(schedule.advanceAmount).toBe(0);
    expect(schedule.afterAdvanceAmount).toBe(1000);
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

describe('period unit override and matching totals', () => {
  const recurring = {
    name: 'Sewa berkala',
    billingSplit: 'recurring',
    periodUnit: 'monthly',
    defaultPeriods: 12,
    defaultDueDays: 30,
  };

  test('the period unit can be agreed per quotation for recurring billing', () => {
    const { value, errors } = snapshotOf(recurring, { periodUnit: 'quarterly', periods: 4 });
    expect(errors).toEqual([]);
    expect(value).toMatchObject({ periodUnit: 'quarterly', periods: 4 });
    const lines = expandOrderLine({ description: 'Sewa', quantity: 1, unitPrice: 1000 }, value, { startDate: '2026-01-01' });
    expect(lines[1].description).toBe('Sewa — Triwulan ke-2 dari 4');
    expect(lines[3].schedule.periodTo.toISOString().slice(0, 10)).toBe('2026-12-31');
  });

  test('the period unit is ignored for a term that does not recur', () => {
    expect(snapshotOf(milestone, { periodUnit: 'yearly' }).value.periodUnit).toBeNull();
  });

  test('percents per termin only for milestones, positive, as many as the termin and adding up to 100', () => {
    expect(snapshotOf(recurring, { installmentPercents: [50, 50] }).errors).toHaveLength(1);
    expect(snapshotOf(milestone, { installments: 4, installmentPercents: [25, 25, 25] }).errors).toHaveLength(1);
    expect(snapshotOf(milestone, { installments: 4, installmentPercents: [25, 25, 25, 24.99] }).errors).toHaveLength(1);
    expect(snapshotOf(milestone, { installments: 4, installmentPercents: [10, 20, 30, 40] }).errors).toEqual([]);
  });

  test.each([
    ['4 termin typed, retention 5%', { installments: 4, installmentPercents: [10, 20, 30, 40] }, milestone],
    ['3 equal termin, retention 7%', { retentionPercent: 7 }, milestone],
    ['12 monthly periods', {}, recurring],
    ['7 periods', { periods: 7 }, recurring],
  ])('%s: percents add up to 100 and amounts to the total', (name, overrides, term) => {
    [0, 2].forEach((precision) => {
      const total = precision ? 123456789.37 : 123456789;
      const snapshot = snapshotOf(term, overrides).value;
      const schedule = scheduleOf(snapshot, total, { precision, startDate: '2026-01-01' });
      expect(schedule.percent).toBe(100);
      expect(schedule.amount).toBe(total);
      expect(schedule.rows.every((r) => r.percent > 0 && r.amount > 0)).toBe(true);
    });
  });

  test('a termin line shows its percent of the item; the retention row is withheld, not added', () => {
    const snapshot = snapshotOf(milestone, { installments: 4, installmentPercents: [10, 20, 30, 40] }).value;
    const { rows } = scheduleOf(snapshot, 100000000);
    expect(rows.map((r) => r.percent)).toEqual([10, 20, 30, 40, 5]);
    expect(rows.map((r) => r.amount)).toEqual([10000000, 20000000, 30000000, 40000000, 5000000]);
    expect(rows[0].label).toBe('Termin 1 dari 4 · 10%');
  });

  test('a single bill is one row of 100 percent', () => {
    expect(scheduleOf(snapshotOf({}).value, 5000).rows).toEqual([
      expect.objectContaining({ kind: 'FULL', percent: 100, amount: 5000, label: 'Sekali bayar' }),
    ]);
  });
});
