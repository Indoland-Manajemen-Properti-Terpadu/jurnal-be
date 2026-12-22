const {
  applyLegacyDays,
  normalizePaymentTerm,
  buildSummary,
  optionAppliesTo,
  isGoodsCompatibleTerm,
  SIMPLE_TERM_FILTER,
} = require('../../../src/modules/paymentTerm/paymentTerm.rules');

const ok = (input) => {
  const { value, errors } = normalizePaymentTerm(input);
  expect(errors).toEqual([]);
  return value;
};
const errorsOf = (input) => normalizePaymentTerm(input).errors.join(' | ');

// the 12 example terms from the FE/PM notes
const EXAMPLES = {
  cad: { name: 'CAD', appliesTo: 'goods', hasDueTerm: false },
  dp: { name: 'DP', appliesTo: 'goods', advanceType: 'partial', defaultAdvancePercent: 30, defaultDueDays: 0 },
  cbd: { name: 'CBD', appliesTo: 'goods', advanceType: 'full', defaultDueDays: 0 },
  fullUpfront: { name: 'Bayar penuh di muka', appliesTo: 'service', advanceType: 'full', defaultDueDays: 0 },
  fullAtEnd: { name: 'Bayar penuh di akhir', appliesTo: 'service', defaultDueDays: 14 },
  dpSettle: {
    name: 'DP + pelunasan',
    appliesTo: 'service',
    advanceType: 'partial',
    defaultAdvancePercent: 30,
    defaultDueDays: 0,
  },
  progress: {
    name: 'Termin progres',
    appliesTo: 'service',
    billingSplit: 'milestone',
    defaultInstallments: 3,
    defaultDueDays: 0,
  },
  dpProgress: {
    name: 'DP + termin progres',
    appliesTo: 'service',
    advanceType: 'partial',
    defaultAdvancePercent: 20,
    billingSplit: 'milestone',
    defaultInstallments: 4,
    advanceOutsideInstallments: true,
    defaultDueDays: 30,
  },
  progressRetention: {
    name: 'Termin progres + retensi',
    appliesTo: 'service',
    billingSplit: 'milestone',
    defaultInstallments: 3,
    hasRetention: true,
    defaultRetentionPercent: 5,
    defaultMaintenanceMonths: 3,
    dueBasis: 'receipt_date',
    defaultDueDays: 30,
  },
  recurring: {
    name: 'Berkala',
    appliesTo: 'service',
    billingSplit: 'recurring',
    periodUnit: 'monthly',
    defaultPeriods: 12,
    defaultDueDays: 0,
  },
  recurringUpfront: {
    name: 'Berkala di muka',
    appliesTo: 'service',
    advanceType: 'full',
    billingSplit: 'recurring',
    periodUnit: 'monthly',
    defaultPeriods: 12,
    defaultDueDays: 0,
  },
  usage: { name: 'Berdasarkan pemakaian', appliesTo: 'service', defaultDueDays: 0 },
};

describe('normalizePaymentTerm', () => {
  it('accepts day, month and year maintenance and keeps legacy months', () => {
    const base = { hasRetention: true, defaultRetentionPercent: 5, defaultDueDays: 0 };
    expect(ok({ ...base, defaultMaintenanceMonths: 3 })).toMatchObject({
      defaultMaintenanceDuration: 3,
      defaultMaintenanceUnit: 'month',
      defaultMaintenanceMonths: 3,
    });
    expect(ok({ ...base, defaultMaintenanceDuration: 45, defaultMaintenanceUnit: 'day' })).toMatchObject({
      defaultMaintenanceDuration: 45,
      defaultMaintenanceUnit: 'day',
      defaultMaintenanceMonths: null,
    });
    expect(errorsOf({ ...base, defaultMaintenanceDuration: 1, defaultMaintenanceUnit: 'week' })).toMatch(/Satuan/);
  });
  it.each(Object.entries(EXAMPLES))('accepts the example term %s', (key, input) => {
    expect(normalizePaymentTerm(input).errors).toEqual([]);
  });

  it('fills defaults for a bare term', () => {
    const value = ok({ name: 'Net 30', defaultDueDays: 30 });
    expect(value).toMatchObject({
      appliesTo: 'both',
      advanceType: 'none',
      billingSplit: 'single',
      dueBasis: 'vendor_invoice_date',
      hasDueTerm: true,
      hasRetention: false,
      defaultDueDays: 30,
      days: 30,
    });
  });

  it('sets 100% for a full advance and clears the percent without advance', () => {
    expect(ok(EXAMPLES.cbd).defaultAdvancePercent).toBe(100);
    expect(ok({ ...EXAMPLES.cbd, advanceType: 'none', defaultAdvancePercent: 40 }).defaultAdvancePercent).toBeNull();
  });

  it('requires a 1-99 advance percent for a partial advance', () => {
    expect(errorsOf({ name: 'x', advanceType: 'partial', defaultDueDays: 0 })).toMatch(/Persen uang muka wajib/);
    expect(errorsOf({ name: 'x', advanceType: 'partial', defaultAdvancePercent: 100, defaultDueDays: 0 })).toMatch(
      /1 dan 99/
    );
    expect(errorsOf({ name: 'x', advanceType: 'partial', defaultAdvancePercent: 0, defaultDueDays: 0 })).toMatch(/1 dan 99/);
  });

  it('requires at least 2 instalments for milestones', () => {
    expect(errorsOf({ name: 'x', billingSplit: 'milestone', defaultDueDays: 0 })).toMatch(/Jumlah termin wajib/);
    expect(errorsOf({ name: 'x', billingSplit: 'milestone', defaultInstallments: 1, defaultDueDays: 0 })).toMatch(
      /minimal 2/
    );
  });

  it('requires period unit and at least 1 period for recurring billing', () => {
    const errors = errorsOf({ name: 'x', billingSplit: 'recurring', defaultDueDays: 0 });
    expect(errors).toMatch(/Satuan periode wajib/);
    expect(errors).toMatch(/Jumlah periode wajib/);
    expect(errorsOf({ ...EXAMPLES.recurring, defaultPeriods: 1 })).toBe('');
    expect(errorsOf({ ...EXAMPLES.recurring, defaultPeriods: 0 })).toMatch(/periode minimal 1/);
  });

  it('clears the fields that do not belong to the chosen billing split', () => {
    const single = ok({ ...EXAMPLES.recurring, billingSplit: 'single', defaultInstallments: 3 });
    expect(single).toMatchObject({ periodUnit: null, defaultPeriods: null, defaultInstallments: null });

    const milestone = ok({ ...EXAMPLES.progress, periodUnit: 'monthly', defaultPeriods: 12 });
    expect(milestone).toMatchObject({ periodUnit: null, defaultPeriods: null, defaultInstallments: 3 });

    const recurring = ok({ ...EXAMPLES.recurring, defaultInstallments: 3 });
    expect(recurring.defaultInstallments).toBeNull();
  });

  it('bills every down payment before its later bills', () => {
    expect(ok(EXAMPLES.dpProgress).advanceOutsideInstallments).toBe(true);
    expect(ok({ ...EXAMPLES.dpProgress, advanceOutsideInstallments: false }).advanceOutsideInstallments).toBe(true);
    expect(ok({ ...EXAMPLES.progress, advanceOutsideInstallments: true }).advanceOutsideInstallments).toBe(false);
    expect(ok({ ...EXAMPLES.dpSettle, advanceOutsideInstallments: false }).advanceOutsideInstallments).toBe(true);
  });

  it('allows retention for single billing and milestones, but not recurring bills', () => {
    expect(
      errorsOf({ ...EXAMPLES.recurring, hasRetention: true, defaultRetentionPercent: 5, defaultMaintenanceMonths: 3 })
    ).toMatch(/Retensi belum bisa/);
    expect(errorsOf({ ...EXAMPLES.dp, hasRetention: true, defaultRetentionPercent: 5, defaultMaintenanceMonths: 0 })).toBe(
      ''
    );
    const errors = errorsOf({ ...EXAMPLES.progress, hasRetention: true });
    expect(errors).toMatch(/Persen retensi wajib/);
    expect(errors).toMatch(/Masa pemeliharaan wajib/);
    expect(errorsOf({ ...EXAMPLES.progressRetention, defaultRetentionPercent: 101 })).toMatch(/0 dan 100/);
    expect(
      buildSummary(ok({ ...EXAMPLES.dp, hasRetention: true, defaultRetentionPercent: 5, defaultMaintenanceMonths: 0 }))
        .billingLabel
    ).toBe('Sekali tagih + retensi 5% selama 0 bulan');
    expect(
      errorsOf({ ...EXAMPLES.dp, hasRetention: true, defaultRetentionPercent: 80, defaultMaintenanceMonths: 0 })
    ).toMatch(/sisa pelunasan/);
  });

  it('clears retention values when there is no retention', () => {
    const value = ok({ ...EXAMPLES.progress, defaultRetentionPercent: 5, defaultMaintenanceMonths: 3 });
    expect(value).toMatchObject({ defaultRetentionPercent: null, defaultMaintenanceMonths: null });
  });

  it('uses 0 days without a due term and requires the days with one', () => {
    expect(ok({ ...EXAMPLES.cad, defaultDueDays: 30 })).toMatchObject({ defaultDueDays: 0, days: 0 });
    expect(errorsOf({ name: 'x', hasDueTerm: true })).toMatch(/Tenggat \(hari\) wajib/);
    expect(errorsOf({ name: 'x', defaultDueDays: -1 })).toMatch(/tidak boleh negatif/);
  });

  it('mirrors the due days to `days`', () => {
    expect(ok(EXAMPLES.dpProgress).days).toBe(30);
  });
});

describe('applyLegacyDays', () => {
  it('reads the old `days` field as the due days', () => {
    expect(applyLegacyDays({ name: 'Net 15', days: 15 })).toEqual({ name: 'Net 15', defaultDueDays: 15, hasDueTerm: true });
    expect(applyLegacyDays({ name: 'COD', days: 0 })).toEqual({ name: 'COD', defaultDueDays: 0, hasDueTerm: false });
  });

  it('lets the new fields win over `days`', () => {
    expect(applyLegacyDays({ days: 15, defaultDueDays: 30, hasDueTerm: true })).toEqual({
      defaultDueDays: 30,
      hasDueTerm: true,
    });
  });
});

describe('buildSummary', () => {
  const summary = (input) => buildSummary(ok(input));

  it('labels the advance payment', () => {
    expect(summary(EXAMPLES.cad).paymentLabel).toBe('Tanpa uang muka');
    expect(summary(EXAMPLES.dp).paymentLabel).toBe('Uang muka 30%');
    expect(summary(EXAMPLES.cbd).paymentLabel).toBe('Penuh di muka (100%)');
  });

  it('labels the billing split', () => {
    expect(summary(EXAMPLES.usage).billingLabel).toBe('Sekali tagih');
    expect(summary(EXAMPLES.progress).billingLabel).toBe('3 termin');
    expect(summary(EXAMPLES.dpProgress).billingLabel).toBe('4 termin (di luar uang muka)');
    expect(summary(EXAMPLES.progressRetention).billingLabel).toBe('3 termin + retensi 5% selama 3 bulan');
    expect(summary(EXAMPLES.recurring).billingLabel).toBe('12 periode bulanan');
  });

  it('labels the due term', () => {
    expect(summary(EXAMPLES.cad).dueLabel).toBe('Tanpa tenggat');
    expect(summary(EXAMPLES.progressRetention).dueLabel).toBe('30 hari dari penerimaan');
    expect(summary(EXAMPLES.dpProgress).dueLabel).toBe('30 hari dari faktur vendor');
  });
});

describe('optionAppliesTo', () => {
  it('shows terms for both types in each dropdown', () => {
    expect(optionAppliesTo('goods')).toEqual(['goods', 'both']);
    expect(optionAppliesTo('service')).toEqual(['service', 'both']);
    expect(optionAppliesTo()).toBeNull();
  });
});

describe('goods payment terms', () => {
  it('keeps single billing and DP plus settlement available for goods and mixed requests', () => {
    expect(isGoodsCompatibleTerm(ok(EXAMPLES.cad))).toBe(true);
    expect(isGoodsCompatibleTerm(ok(EXAMPLES.dp))).toBe(true);
    expect(isGoodsCompatibleTerm(ok({ ...EXAMPLES.dp, appliesTo: 'both' }))).toBe(true);
    expect(isGoodsCompatibleTerm({ appliesTo: 'both' })).toBe(true);
    expect(
      isGoodsCompatibleTerm(
        ok({
          ...EXAMPLES.dp,
          appliesTo: 'both',
          hasRetention: true,
          defaultRetentionPercent: 5,
          defaultMaintenanceMonths: 0,
        })
      )
    ).toBe(true);
  });

  it('allows receipt-based goods stages without DP or retention', () => {
    expect(isGoodsCompatibleTerm(ok({ ...EXAMPLES.progress, appliesTo: 'both' }))).toBe(true);
    expect(isGoodsCompatibleTerm(ok({ ...EXAMPLES.recurring, appliesTo: 'both' }))).toBe(true);
    expect(isGoodsCompatibleTerm(ok(EXAMPLES.progressRetention))).toBe(false);
  });
});

describe('sale context', () => {
  it('words the due date from the invoice date, whatever dueBasis says', () => {
    const term = ok({ name: 'Net 30', defaultDueDays: 30 });
    expect(buildSummary(term).dueLabel).toBe('30 hari dari faktur vendor');
    expect(buildSummary(term, 'sale').dueLabel).toBe('30 hari dari tanggal faktur');
    expect(buildSummary(ok({ name: 'COD', hasDueTerm: false }), 'sale').dueLabel).toBe('Tanpa tenggat');
  });

  it('keeps only one-bill, no-advance, no-retention terms (legacy terms without the fields count as simple)', () => {
    expect(SIMPLE_TERM_FILTER).toEqual({
      advanceType: { $in: ['none', null] },
      billingSplit: { $in: ['single', null] },
      hasRetention: { $ne: true },
    });
  });
});
