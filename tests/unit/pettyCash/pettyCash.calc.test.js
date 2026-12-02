const calc = require('../../../src/modules/pettyCash/pettyCash.calc');
const { VARIANCE_TYPE } = require('../../../src/modules/pettyCash/pettyCash.constant');

const PAGU = 5000000;
const VOUCHERS = 900000; // bensin 150rb + konsumsi 350rb + ATK 400rb (PRD v3.0 section 3)

describe('petty cash formulas', () => {
  describe('daily recipient control and evidence', () => {
    test('split vouchers require approval once their combined amount reaches the threshold', () => {
      const result = calc.dailyRecipientDecision({
        priorAmount: 60000,
        currentAmount: 50000,
        limit: 200000,
        approvalThreshold: 100000,
      });
      expect(result).toEqual({ dailyTotal: 110000, exceedsLimit: false, needsApproval: true });
    });

    test('combined vouchers above the daily limit are rejected even below the single-voucher limit', () => {
      const result = calc.dailyRecipientDecision({
        priorAmount: 90000,
        currentAmount: 90000,
        limit: 150000,
        approvalThreshold: 200000,
      });
      expect(result).toEqual({ dailyTotal: 180000, exceedsLimit: true, needsApproval: false });
    });

    test('receipt and tax invoice numbers normalize case and whitespace', () => {
      expect(calc.normalizeEvidenceNumber('  ab   123  ')).toBe('AB 123');
      expect(calc.normalizeEvidenceNumber(null)).toBe('');
    });
  });

  describe('cash count and reimbursement (PRD K4-K6)', () => {
    test('K4: no variance, the fund is refilled by the voucher total', () => {
      const count = calc.countResult({ pagu: PAGU, pendingVoucherTotal: VOUCHERS, physicalCash: 4100000 });
      expect(count).toEqual({ expectedCash: 4100000, varianceAmount: 0, varianceType: VARIANCE_TYPE.BALANCED });
      expect(calc.reimbursementTotal(VOUCHERS, count.varianceAmount)).toBe(900000);
    });

    test('K5: short 20.000 is added to the bank amount and the cash goes back to the pagu', () => {
      const count = calc.countResult({ pagu: PAGU, pendingVoucherTotal: VOUCHERS, physicalCash: 4080000 });
      expect(count.varianceAmount).toBe(-20000);
      expect(count.varianceType).toBe(VARIANCE_TYPE.SHORT);
      const total = calc.reimbursementTotal(VOUCHERS, count.varianceAmount);
      expect(total).toBe(920000);
      expect(4080000 + total).toBe(PAGU);
    });

    test('K6: over 10.000 is taken off the bank amount and the cash goes back to the pagu', () => {
      const count = calc.countResult({ pagu: PAGU, pendingVoucherTotal: VOUCHERS, physicalCash: 4110000 });
      expect(count.varianceAmount).toBe(10000);
      expect(count.varianceType).toBe(VARIANCE_TYPE.OVER);
      const total = calc.reimbursementTotal(VOUCHERS, count.varianceAmount);
      expect(total).toBe(890000);
      expect(4110000 + total).toBe(PAGU);
    });

    test('a count takes cash advances still out into account (no false short)', () => {
      const count = calc.countResult({
        pagu: PAGU,
        pendingVoucherTotal: VOUCHERS,
        outstandingAdvanceTotal: 500000,
        physicalCash: 3600000,
      });
      expect(count.varianceType).toBe(VARIANCE_TYPE.BALANCED);
    });
  });

  describe('count per pocket (cash + non-cash)', () => {
    test('variance per pocket; total matches the pagu formula', () => {
      // pagu 5jt split: cash 4jt, bank 1jt; vouchers 900rb paid in cash; bank shows 1jt; cash short 20rb
      const result = calc.pocketCountResult([
        { pocket: 'TUNAI', bookBalance: 3100000, unsettledVariance: 0, counted: 3080000 },
        { pocket: 'BCA-KK', bookBalance: 1000000, unsettledVariance: 0, counted: 1000000 },
      ]);
      expect(result.pockets.map((p) => p.variance)).toEqual([-20000, 0]);
      expect(result.varianceAmount).toBe(-20000);
      expect(result.varianceType).toBe(VARIANCE_TYPE.SHORT);
      expect(result.totalCounted).toBe(4080000);
      const single = calc.countResult({ pagu: PAGU, pendingVoucherTotal: VOUCHERS, physicalCash: 4080000 });
      expect(result.expectedCash).toBe(single.expectedCash);
    });

    test('a bank fee shows as a short on the bank pocket only', () => {
      const result = calc.pocketCountResult([
        { pocket: 'TUNAI', bookBalance: 3100000, unsettledVariance: 0, counted: 3100000 },
        { pocket: 'BCA-KK', bookBalance: 1000000, unsettledVariance: 0, counted: 993500 },
      ]);
      expect(result.pockets[1].variance).toBe(-6500);
      expect(result.varianceAmount).toBe(-6500);
    });

    test('a variance already in the cash book is not counted twice', () => {
      // an earlier approved count (not yet reimbursed) already took the 20rb short out of the cash book
      const result = calc.pocketCountResult([
        { pocket: 'TUNAI', bookBalance: 3080000, unsettledVariance: -20000, counted: 3080000 },
      ]);
      expect(result.expectedCash).toBe(3100000);
      expect(result.varianceAmount).toBe(-20000);
    });
  });

  describe('reimbursement journal', () => {
    const expenses = [
      { account: 'bensin', amount: 150000 },
      { account: 'konsumsi', amount: 350000 },
      { account: 'atk', amount: 400000 },
    ];

    test('K5: short is a debit on Selisih Kas, bank credited 920.000', () => {
      const lines = calc.reimbursementJournalLines({
        expenses,
        taxes: [],
        varianceAmount: -20000,
        varianceAccount: 'selisih',
        bankAccount: 'bank',
        totalAmount: 920000,
      });
      expect(lines).toContainEqual({ account: 'selisih', debit: 20000, credit: 0 });
      expect(lines).toContainEqual({ account: 'bank', debit: 0, credit: 920000 });
      expect(calc.isBalanced(lines)).toBe(true);
    });

    test('K6: over is a credit on Selisih Kas, bank credited 890.000', () => {
      const lines = calc.reimbursementJournalLines({
        expenses,
        taxes: [],
        varianceAmount: 10000,
        varianceAccount: 'selisih',
        bankAccount: 'bank',
        totalAmount: 890000,
      });
      expect(lines).toContainEqual({ account: 'selisih', debit: 0, credit: 10000 });
      expect(lines).toContainEqual({ account: 'bank', debit: 0, credit: 890000 });
      expect(calc.isBalanced(lines)).toBe(true);
    });

    test('input VAT is debited separately from the expense (DPP)', () => {
      const lines = calc.reimbursementJournalLines({
        expenses: [{ account: 'atk', amount: 100000 }],
        taxes: [{ account: 'ppn-masukan', amount: calc.lineTax(100000, 11) }],
        varianceAmount: 0,
        varianceAccount: null,
        bankAccount: 'bank',
        totalAmount: 111000,
      });
      expect(lines).toEqual([
        { account: 'atk', debit: 100000, credit: 0 },
        { account: 'ppn-masukan', debit: 11000, credit: 0 },
        { account: 'bank', debit: 0, credit: 111000 },
      ]);
      expect(calc.isBalanced(lines)).toBe(true);
    });

    test('a booked bank fee is replenished without posting the expense twice', () => {
      const total = calc.reimbursementTotal(900000, 0, 6500);
      expect(total).toBe(906500);
      const lines = calc.reimbursementJournalLines({
        expenses: [{ account: 'atk', amount: 900000 }],
        taxes: [],
        varianceAmount: 0,
        varianceAccount: null,
        bankAccount: 'bank',
        fundAccount: 'kas-kecil',
        pendingPocketAdjustment: 6500,
        totalAmount: total,
      });
      expect(lines).toContainEqual({ account: 'kas-kecil', debit: 6500, credit: 0 });
      expect(lines).toContainEqual({ account: 'bank', debit: 0, credit: 906500 });
      expect(calc.isBalanced(lines)).toBe(true);
    });

    test('a bank fee can be reimbursed even when there are no vouchers', () => {
      const total = calc.reimbursementTotal(0, 0, 6500);
      const lines = calc.reimbursementJournalLines({
        expenses: [],
        taxes: [],
        varianceAmount: 0,
        varianceAccount: null,
        bankAccount: 'bank',
        fundAccount: 'kas-kecil',
        pendingPocketAdjustment: 6500,
        totalAmount: total,
      });
      expect(total).toBe(6500);
      expect(lines).toEqual([
        { account: 'kas-kecil', debit: 6500, credit: 0 },
        { account: 'bank', debit: 0, credit: 6500 },
      ]);
      expect(calc.isBalanced(lines)).toBe(true);
    });

    test('booked interest reduces the next transfer and restores the pagu', () => {
      const total = calc.reimbursementTotal(900000, 0, -1000);
      expect(total).toBe(899000);
      const balances = calc.fundBalances({
        pagu: PAGU,
        cashBalance: PAGU - 900000 + 1000,
        pendingVoucherAmount: 900000,
        pendingPocketAdjustment: -1000,
      });
      expect(balances.isBalanced).toBe(true);
      expect(balances.replenishmentAmount).toBe(total);
      expect(balances.cashBalance + total).toBe(PAGU);
    });

    test('sweeping excess interest restores the fund without a reimbursement', () => {
      const afterInterest = calc.fundBalances({ pagu: PAGU, cashBalance: PAGU + 1000, pendingPocketAdjustment: -1000 });
      const afterSweep = calc.fundBalances({
        pagu: PAGU,
        cashBalance: afterInterest.cashBalance - 1000,
        pendingPocketAdjustment: 0,
      });
      expect(afterInterest.isBalanced).toBe(true);
      expect(afterSweep.cashBalance).toBe(PAGU);
      expect(afterSweep.replenishmentAmount).toBe(0);
      expect(afterSweep.isBalanced).toBe(true);
    });

    test('balance is compared in cents, not floats', () => {
      expect(
        calc.isBalanced([
          { debit: 0.1, credit: 0 },
          { debit: 0.2, credit: 0 },
          { debit: 0, credit: 0.3 },
        ])
      ).toBe(true);
    });
  });

  describe('fund balances', () => {
    test('imprest invariant holds with vouchers, advances and an unsettled short', () => {
      // pagu 5jt; vouchers 900rb; advance 500rb out; count found 20rb short
      const balances = calc.fundBalances({
        pagu: PAGU,
        cashBalance: 3580000,
        pendingVoucherAmount: VOUCHERS,
        outstandingAdvanceAmount: 500000,
        unsettledVariance: -20000,
      });
      expect(balances.isBalanced).toBe(true);
      // advances still out are not replenished
      expect(balances.replenishmentAmount).toBe(920000);
    });

    test('available cash excludes amounts waiting for approval', () => {
      const balances = calc.fundBalances({ pagu: PAGU, cashBalance: 1000000, reservedAmount: 600000 });
      expect(balances.availableCash).toBe(400000);
    });

    test('needs replenishment at or below the warning threshold', () => {
      expect(calc.fundBalances({ pagu: PAGU, cashBalance: 1000000, warningThresholdPct: 20 }).needsReplenishment).toBe(true);
      expect(calc.fundBalances({ pagu: PAGU, cashBalance: 1000001, warningThresholdPct: 20 }).needsReplenishment).toBe(
        false
      );
    });
  });

  describe('cash advance settlement', () => {
    test('immediate bank refill after conversion restores cash to pagu without future reimbursement', () => {
      const outstanding = calc.advanceOutstanding(500000, 0);
      const before = calc.fundBalances({
        pagu: PAGU,
        cashBalance: PAGU - outstanding,
        outstandingAdvanceAmount: outstanding,
      });
      const after = calc.fundBalances({ pagu: PAGU, cashBalance: before.cashBalance + outstanding });
      expect(before.isBalanced).toBe(true);
      expect(after.cashBalance).toBe(PAGU);
      expect(after.replenishmentAmount).toBe(0);
      expect(after.isBalanced).toBe(true);
    });

    test('leftover cash comes back to the fund', () => {
      expect(calc.settlementCashDelta(500000, 420000, 0)).toBe(80000);
      expect(calc.advanceOutstanding(500000, 80000)).toBe(420000);
    });

    test('the custodian pays the extra spent', () => {
      expect(calc.settlementCashDelta(500000, 600000, 0)).toBe(-100000);
      expect(calc.advanceOutstanding(500000, -100000)).toBe(600000);
    });

    test('a resubmitted settlement only moves the difference with the earlier verification', () => {
      // first verified at 420rb (80rb returned), sent back, then resubmitted at 450rb
      expect(calc.settlementCashDelta(500000, 450000, 80000)).toBe(-30000);
    });

    test('voucher of the settlement keeps the invariant: cash + voucher = pagu', () => {
      const cashAfterDisburse = PAGU - 500000;
      const delta = calc.settlementCashDelta(500000, 420000, 0);
      expect(cashAfterDisburse + delta + 420000).toBe(PAGU);
    });
  });

  describe('advance due date (Asia/Jakarta)', () => {
    // Friday 30 October 2026, 10:00 WIB
    const friday = '2026-10-30T03:00:00.000Z';
    const endOfDayWib = (day) => new Date(`${day}T16:59:59.999Z`);

    test('calendar days', () => {
      expect(calc.advanceDueDate(friday, { days: 2 })).toEqual(endOfDayWib('2026-11-01'));
    });

    test('0 days = end of the disbursement day', () => {
      expect(calc.advanceDueDate(friday, { days: 0 })).toEqual(endOfDayWib('2026-10-30'));
    });

    test('skip Saturday', () => {
      expect(calc.advanceDueDate(friday, { days: 2, excludeSaturday: true })).toEqual(endOfDayWib('2026-11-02'));
    });

    test('skip Sunday', () => {
      expect(calc.advanceDueDate(friday, { days: 2, excludeSunday: true })).toEqual(endOfDayWib('2026-11-02'));
    });

    test('skip Saturday and Sunday', () => {
      expect(calc.advanceDueDate(friday, { days: 2, excludeSaturday: true, excludeSunday: true })).toEqual(
        endOfDayWib('2026-11-03')
      );
    });

    test('a disbursement late in the evening WIB counts from that WIB day', () => {
      // 23:30 WIB on Friday is still Friday in Jakarta (16:30 UTC)
      expect(calc.advanceDueDate('2026-10-30T16:30:00.000Z', { days: 1 })).toEqual(endOfDayWib('2026-10-31'));
    });
  });

  describe('money helpers', () => {
    test('denominations total', () => {
      expect(
        calc.totalDenominations({
          100000: 30,
          50000: 14,
          20000: 12,
          10000: 10,
          5000: 4,
          2000: 5,
          1000: 10,
          coins: { 1000: 5, 500: 6 },
        })
      ).toBe(3000000 + 700000 + 240000 + 100000 + 20000 + 10000 + 10000 + 5000 + 3000);
    });

    test('round2 and sumMoney avoid float noise', () => {
      expect(calc.round2(1.005)).toBe(1.01);
      expect(calc.round2(-1.005)).toBe(-1.01);
      expect(calc.sumMoney([0.1, 0.2])).toBe(0.3);
    });

    test('line tax', () => {
      expect(calc.lineTax(150000, 11)).toBe(16500);
      expect(calc.splitInclusiveTax(111000, 11)).toEqual({ amount: 100000, taxAmount: 11000 });
    });
  });

  describe('reimbursement journal dates', () => {
    test('expense and VAT use voucher date while bank transfer uses disbursement date', () => {
      const entries = calc.datedReimbursementJournals({
        vouchers: [
          {
            transactionDate: '2026-11-30',
            lines: [{ expenseAccount: 'EXP', amount: 100000, taxAccount: 'VAT', taxAmount: 11000 }],
          },
        ],
        fundAccount: 'CASH',
        bankAccount: 'BANK',
        varianceAmount: 0,
        varianceAccount: null,
        totalAmount: 111000,
        disbursementDate: '2026-12-02',
      });
      expect(entries.map((entry) => [entry.date, entry.kind])).toEqual([
        ['2026-11-30', 'VOUCHER'],
        ['2026-12-02', 'FUNDING'],
      ]);
      expect(entries[0].lines).toEqual([
        { account: 'EXP', debit: 100000, credit: 0 },
        { account: 'VAT', debit: 11000, credit: 0 },
        { account: 'CASH', debit: 0, credit: 111000 },
      ]);
      expect(entries[1].lines).toEqual([
        { account: 'CASH', debit: 111000, credit: 0 },
        { account: 'BANK', debit: 0, credit: 111000 },
      ]);
      expect(entries.every((entry) => calc.isBalanced(entry.lines))).toBe(true);
    });

    test('short cash count posts to variance expense and keeps every journal balanced', () => {
      const entries = calc.datedReimbursementJournals({
        vouchers: [{ transactionDate: '2026-12-01', lines: [{ expenseAccount: 'EXP', amount: 100, taxAmount: 0 }] }],
        fundAccount: 'CASH',
        bankAccount: 'BANK',
        varianceAmount: -20,
        varianceAccount: 'SHORT',
        totalAmount: 120,
        disbursementDate: '2026-12-02',
      });
      expect(entries.map((entry) => entry.kind)).toEqual(['VOUCHER', 'VARIANCE', 'FUNDING']);
      expect(entries.every((entry) => calc.isBalanced(entry.lines))).toBe(true);
      expect(entries[1].lines[0]).toEqual({ account: 'SHORT', debit: 20, credit: 0 });
    });
  });
});
