const { calculatePurchaseTotals } = require('../../../src/modules/purchase/purchase.calc');
const { buildBillJournalLines } = require('../../../src/modules/purchaseBill/purchaseBill.journal');
const { snapshotOf, expandOrderLine } = require('../../../src/modules/paymentTerm/paymentTerm.schedule');
const {
  RETENTION_STATE,
  releasableFromOf,
  reminderDateOf,
  daysUntil,
  withholdingRateOf,
  releaseAmounts,
  buildReleaseJournalLines,
  retentionStateOf,
  releaseDateError,
} = require('../../../src/modules/purchase/purchase.retention');

const M = 1000000;

// kontrak Rp1 M, DP 20%, termin 30/40/30, retensi 5%, PPN 11%, PPh 2,65%: the termin lines are what is left after the DP
const termin = (netDpp, retentionAmount) =>
  calculatePurchaseTotals({
    items: [{ quantity: 1, unitPrice: netDpp, taxRate: 11, retentionAmount }],
    withholdingType: 'percentage',
    withholdingValue: 2.65,
  });

describe('termin bill with retention', () => {
  test.each([
    ['termin 1', 240 * M, 15 * M, 26.4 * M, 5962500, 245437500],
    ['termin 2', 320 * M, 20 * M, 35.2 * M, 7950000, 327250000],
    ['termin 3', 240 * M, 15 * M, 26.4 * M, 5962500, 245437500],
  ])('%s matches the specification', (name, dpp, retention, vat, pph, payable) => {
    const result = termin(dpp, retention);
    expect(result.taxAmount).toBe(vat);
    expect(result.retentionAmount).toBe(retention);
    expect(result.withholdingAmount).toBe(pph);
    expect(result.finalAmount).toBe(payable);
  });

  test('without retention nothing changes: PPh on the whole base', () => {
    const result = termin(100 * M, 0);
    expect(result.retentionAmount).toBe(0);
    expect(result.withholdingAmount).toBe(2650000);
    expect(result.finalAmount).toBe(100 * M + 11 * M - 2650000);
  });

  test('the retention never exceeds the base', () => {
    const result = termin(10 * M, 50 * M);
    expect(result.retentionAmount).toBe(10 * M);
    expect(result.withholdingAmount).toBe(0);
    expect(result.finalAmount).toBe(1100000);
  });
});

test('single-bill settlement retains 5% of the whole order after a 20% DP', () => {
  const snapshot = snapshotOf({
    advanceType: 'partial',
    defaultAdvancePercent: 20,
    billingSplit: 'single',
    hasRetention: true,
    defaultRetentionPercent: 5,
    defaultMaintenanceMonths: 0,
    hasDueTerm: false,
  }).value;
  const [, settlement] = expandOrderLine({ description: 'Kontrak', quantity: 1, unitPrice: 1000 }, snapshot);
  const priced = calculatePurchaseTotals({
    items: [
      {
        quantity: settlement.quantity,
        unitPrice: settlement.unitPrice,
        retentionAmount: settlement.schedule.retentionAmount,
      },
    ],
  });
  expect(priced).toMatchObject({ subtotal: 800, retentionAmount: 50, finalAmount: 750 });
  const journal = buildBillJournalLines({
    items: [{ expenseAccount: 'COST', amount: 800, taxAmount: 0, discountAmount: 0, accrualCleared: 0 }],
    accounts: { payable: 'AP', retention: 'RET' },
    amounts: priced,
    description: 'Pelunasan',
  });
  expect(journal.find((line) => line.account === 'RET').credit).toBe(50);
  expect(journal.find((line) => line.account === 'AP').credit).toBe(750);
});

describe('termin bill journal', () => {
  const accounts = { payable: 'AP', discount: 'DISC', withholding: 'PPH', accrual: 'ACC', retention: 'RET' };
  const lines = (dpp, retention) => {
    const priced = termin(dpp, retention);
    return buildBillJournalLines({
      items: [
        {
          expenseAccount: 'COST',
          taxAccount: 'VAT',
          amount: priced.items[0].amount,
          discountAmount: 0,
          taxAmount: priced.items[0].taxAmount,
          capitalizeDiscount: false,
          accrualCleared: 0,
        },
      ],
      accounts,
      amounts: priced,
      description: 'Termin',
    });
  };

  test('credits Hutang Retensi and balances', () => {
    const result = lines(240 * M, 15 * M);
    const of = (account) => result.find((l) => l.account === account);
    expect(of('COST').debit).toBe(240 * M);
    expect(of('VAT').debit).toBe(26.4 * M);
    expect(of('RET').credit).toBe(15 * M);
    expect(of('PPH').credit).toBe(5962500);
    expect(of('AP').credit).toBe(245437500);
  });

  test('a missing retention account is refused', () => {
    expect(() =>
      buildBillJournalLines({
        items: [{ expenseAccount: 'COST', taxAccount: 'VAT', amount: 100, taxAmount: 0 }],
        accounts: { ...accounts, retention: null },
        amounts: { finalAmount: 90, withholdingAmount: 0, retentionAmount: 10 },
        description: 'x',
      })
    ).toThrow(/hutang retensi/);
  });
});

describe('release of the retention', () => {
  test('matches the specification: 50 jt, PPh 1,325 jt, 48,675 jt to pay', () => {
    const rate = withholdingRateOf(5.3 * M * 0 + 5962500 + 7950000 + 5962500, 225 * M + 300 * M + 225 * M);
    expect(rate).toBeCloseTo(2.65, 10);
    expect(releaseAmounts({ amount: 50 * M, withholdingPercent: rate })).toEqual({
      amount: 50 * M,
      withholdingAmount: 1325000,
      finalAmount: 48675000,
    });
  });

  test('journal: Dr Hutang Retensi, Cr Hutang PPh and Hutang Usaha', () => {
    const lines = buildReleaseJournalLines({
      amount: 50 * M,
      withholdingAmount: 1325000,
      finalAmount: 48675000,
      accounts: { retention: 'RET', withholding: 'PPH', payable: 'AP' },
      description: 'Lepas retensi',
    });
    expect(lines).toEqual([
      { account: 'RET', description: 'Lepas retensi', debit: 50 * M, credit: 0 },
      { account: 'PPH', description: 'Lepas retensi', debit: 0, credit: 1325000 },
      { account: 'AP', description: 'Lepas retensi', debit: 0, credit: 48675000 },
    ]);
  });

  test('a release without PPh has no PPh line', () => {
    const lines = buildReleaseJournalLines({
      amount: 100,
      withholdingAmount: 0,
      finalAmount: 100,
      accounts: { retention: 'RET', payable: 'AP' },
      description: 'x',
    });
    expect(lines.map((l) => l.account)).toEqual(['RET', 'AP']);
  });

  test('no withholding rate when the termin bills withheld nothing', () => {
    expect(withholdingRateOf(0, 100)).toBe(0);
    expect(withholdingRateOf(10, 0)).toBe(0);
  });
});

describe('maintenance period', () => {
  const retention = {
    totalAmount: 50 * M,
    heldAmount: 50 * M,
    releasedAmount: 0,
    maintenanceMonths: 6,
    maintenanceFrom: new Date('2026-01-31T00:00:00Z'),
  };

  test('release date: last termin paid plus the months, month ends stay in the month', () => {
    expect(releasableFromOf(new Date('2026-01-31T00:00:00Z'), 6).toISOString().slice(0, 10)).toBe('2026-07-31');
    expect(releasableFromOf(new Date('2026-08-31T00:00:00Z'), 6).toISOString().slice(0, 10)).toBe('2027-02-28');
    expect(releasableFromOf(null, 6)).toBeNull();
  });

  test('release date follows days and years, including leap days', () => {
    expect(releasableFromOf('2026-01-31', 30, 'day').toISOString().slice(0, 10)).toBe('2026-03-02');
    expect(releasableFromOf('2024-02-29', 1, 'year').toISOString().slice(0, 10)).toBe('2025-02-28');
    expect(
      retentionStateOf(
        { ...retention, maintenanceDuration: 30, maintenanceUnit: 'day' },
        {
          terminPaid: true,
          today: new Date('2026-02-28'),
        }
      ).state
    ).toBe(RETENTION_STATE.MAINTENANCE);
  });

  test('the reminder comes 30 days before', () => {
    const from = releasableFromOf(retention.maintenanceFrom, 6);
    expect(reminderDateOf(from).toISOString().slice(0, 10)).toBe('2026-07-01');
    expect(daysUntil(from, new Date('2026-07-01T10:00:00Z'))).toBe(30);
  });

  test('states: held until the last termin is paid, maintenance, releasable, releasing, released', () => {
    const today = new Date('2026-03-01T00:00:00Z');
    expect(retentionStateOf(retention, { terminPaid: false, today }).state).toBe(RETENTION_STATE.HELD);
    const running = retentionStateOf(retention, { terminPaid: true, today });
    expect(running).toMatchObject({ state: RETENTION_STATE.MAINTENANCE, balance: 50 * M, label: 'Masa pemeliharaan' });
    expect(running.daysLeft).toBeGreaterThan(30);
    expect(retentionStateOf(retention, { terminPaid: true, today: new Date('2026-08-01T00:00:00Z') }).state).toBe(
      RETENTION_STATE.RELEASABLE
    );
    expect(retentionStateOf(retention, { terminPaid: true, releasePending: true, today }).state).toBe(
      RETENTION_STATE.RELEASING
    );
    expect(retentionStateOf({ ...retention, releasedAmount: 50 * M }, { terminPaid: true, today }).state).toBe(
      RETENTION_STATE.RELEASED
    );
    expect(retentionStateOf(null).state).toBe(RETENTION_STATE.NONE);
    expect(retentionStateOf({ totalAmount: 0 }).state).toBe(RETENTION_STATE.NONE);
  });

  test('a release dated before the maintenance period is over is refused', () => {
    const from = releasableFromOf(retention.maintenanceFrom, 6);
    expect(releaseDateError(from, new Date('2026-07-30T00:00:00Z'))).toMatch(/belum selesai/);
    expect(releaseDateError(from, new Date('2026-07-31T00:00:00Z'))).toBeNull();
    expect(releaseDateError(null, new Date())).toMatch(/faktur terakhir/);
  });
});
