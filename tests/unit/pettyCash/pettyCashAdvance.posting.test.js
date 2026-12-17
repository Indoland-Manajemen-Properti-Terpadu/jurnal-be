jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/models/user.model', () => ({ User: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCashAdvance.model', () => ({ PettyCashAdvance: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashVoucher.model', () => ({ PettyCashVoucher: { create: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashSupport.model', () => ({ PettyCashUserRestriction: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCashAttachment.service', () => ({
  listAttachments: jest.fn().mockResolvedValue([]),
}));
jest.mock('../../../src/modules/pettyCash/pettyCashEvidence.service', () => ({ claimEvidence: jest.fn() }));
jest.mock('../../../src/modules/pettyCash/pettyCash.common', () => ({
  PHASE: { VERIFY: 'VERIFY' },
  populateUser: jest.fn(),
  populateAccount: jest.fn(),
  lockFund: jest.fn(),
  runInTransaction: jest.fn(),
  assertStatus: jest.fn(),
  assertFundActive: jest.fn(),
  assertCustodian: jest.fn(),
  assertDifferentUsers: jest.fn(),
  assertNotBlocked: jest.fn(),
  assertAvailable: jest.fn(),
  findPocket: jest.fn(() => ({ code: 'TUNAI' })),
  today: jest.fn(() => '2026-12-10'),
  toDate: jest.fn((date) => new Date(date)),
  assertDateAllowed: jest.fn(),
  mappedAccount: jest.fn(),
  assertAdvanceAccount: jest.fn(),
  postJournal: jest.fn(),
  appendCashBook: jest.fn(),
  audit: jest.fn(),
  submitForApproval: jest.fn(),
  recordApproval: jest.fn(),
  expensePostingLines: jest.fn(),
  assertApprovalLevel: jest.fn(),
  recordRejection: jest.fn(),
  assertBankAccount: jest.fn(),
  canDecide: jest.fn(),
  nextNumber: jest.fn().mockResolvedValue('PCV/1'),
  fail: (status, code, message) => new Error(message),
}));

const common = require('../../../src/modules/pettyCash/pettyCash.common');
const { PettyCashAdvance } = require('../../../src/modules/pettyCash/pettyCashAdvance.model');
const { PettyCashVoucher } = require('../../../src/modules/pettyCash/pettyCashVoucher.model');
const service = require('../../../src/modules/pettyCash/pettyCashAdvance.service');
const calc = require('../../../src/modules/pettyCash/pettyCash.calc');

const session = { id: 'transaction' };
const ctx = { site: 'site', actor: { id: 'finance', name: 'Finance' } };
const fund = { _id: 'fund', site: 'site', account: 'CASH', advanceSettlementDays: 3 };
let advance;

beforeEach(() => {
  jest.clearAllMocks();
  advance = {
    _id: 'advance',
    fund: 'fund',
    site: 'site',
    advanceNumber: 'PCA/1',
    requester: 'staff',
    requesterName: 'Staff',
    purpose: 'Operasional',
    amount: 1000,
    cashSettledNet: 0,
    status: 'APPROVED',
    statusHistory: [],
    cashSettlementJournals: [],
    verifyStage: 0,
    settlement: {
      actualTotal: 800,
      transactionDate: '2026-12-09',
      pphDeclaration: 'NOT_REQUIRED',
      lines: [{ lineNo: 1, expenseAccount: 'EXP', amount: 800 }],
    },
    save: jest.fn(),
    toJSON: () => ({ status: advance.status }),
  };
  PettyCashAdvance.findOne.mockImplementation(() => ({ session: async () => advance, populate: async () => advance }));
  PettyCashVoucher.create.mockResolvedValue([{ _id: 'voucher' }]);
  common.runInTransaction.mockImplementation((fn) => fn(session));
  common.lockFund.mockResolvedValue(fund);
  common.assertStatus.mockImplementation((doc, allowed) => {
    if (!allowed.includes(doc.status)) throw new Error('Status tidak valid');
  });
  common.postJournal
    .mockReset()
    .mockImplementation(async () => ({ _id: `journal-${common.postJournal.mock.calls.length}` }));
  common.mappedAccount
    .mockReset()
    .mockImplementation(async (site, key) => (key === 'petty_cash_advance' ? 'ADV' : 'EMPLOYEE'));
  common.assertDateAllowed.mockReset();
  common.recordApproval.mockResolvedValue(true);
  common.expensePostingLines.mockResolvedValue([{ account: 'EXP', debit: 800 }]);
});

test('disbursement posts and snapshots the mapping, linking the same journal to the cash book', async () => {
  await service.disburseAdvance('advance', {}, ctx);
  expect(common.postJournal).toHaveBeenCalledWith(
    expect.objectContaining({
      date: '2026-12-10',
      lines: [
        { account: 'ADV', debit: 1000 },
        { account: 'CASH', credit: 1000 },
      ],
    }),
    { ...ctx, session }
  );
  expect(advance.advanceAccount).toBe('ADV');
  expect(advance.disbursementJournal).toBe('journal-1');
  expect(common.appendCashBook.mock.calls[0][1][0]).toMatchObject({ amount: 1000, journal: 'journal-1' });
  expect(advance.save).toHaveBeenCalledWith({ session });
  await expect(service.disburseAdvance('advance', {}, ctx)).rejects.toThrow('Status tidak valid');
  expect(common.postJournal).toHaveBeenCalledTimes(1);
});

test('legacy backfill posts only the remaining advance and never repeats physical cash movements or posting', async () => {
  Object.assign(advance, { status: 'CUSTODIAN_VERIFIED', amount: 120000, cashSettledNet: 10000 });
  const body = { date: '2026-12-17', reason: 'PRO-167' };
  await expect(service.backfillLegacyAdvance('advance', body, ctx)).resolves.toMatchObject({ posted: true, amount: 110000 });
  expect(common.postJournal.mock.calls[0][0].lines).toEqual([
    { account: 'ADV', debit: 110000 },
    { account: 'CASH', credit: 110000 },
  ]);
  expect(common.appendCashBook).not.toHaveBeenCalled();
  expect(advance.cashSettledNet).toBe(10000);
  await expect(service.backfillLegacyAdvance('advance', body, ctx)).resolves.toMatchObject({ posted: false });
  expect(common.postJournal).toHaveBeenCalledTimes(1);
});

test('legacy backfill refuses a locked posting date before making writes', async () => {
  advance.status = 'DISBURSED';
  common.assertDateAllowed.mockRejectedValueOnce(new Error('Periode terkunci'));
  await expect(service.backfillLegacyAdvance('advance', { date: '2026-12-17', reason: 'QA' }, ctx)).rejects.toThrow(
    'Periode terkunci'
  );
  expect(common.postJournal).not.toHaveBeenCalled();
  expect(advance.save).not.toHaveBeenCalled();
});

test('missing mapping or failed journal prevents handing out cash', async () => {
  common.mappedAccount.mockRejectedValueOnce(new Error('Mapping belum diatur'));
  await expect(service.disburseAdvance('advance', {}, ctx)).rejects.toThrow('Mapping belum diatur');
  expect(common.appendCashBook).not.toHaveBeenCalled();
  common.postJournal.mockRejectedValueOnce(new Error('Posting gagal'));
  await expect(service.disburseAdvance('advance', {}, ctx)).rejects.toThrow('Posting gagal');
  expect(common.appendCashBook).not.toHaveBeenCalled();
  expect(advance.save).not.toHaveBeenCalled();
});

test('locked disbursement date prevents journals and cash movement', async () => {
  common.assertDateAllowed.mockRejectedValueOnce(new Error('Periode terkunci'));
  await expect(service.disburseAdvance('advance', {}, ctx)).rejects.toThrow('Periode terkunci');
  expect(common.postJournal).not.toHaveBeenCalled();
  expect(common.appendCashBook).not.toHaveBeenCalled();
});

test.each([800, 1200, 0, 1000])('custodian settles actual spending %s against the original mapping', async (actualTotal) => {
  Object.assign(advance, { status: 'SETTLEMENT_SUBMITTED', advanceAccount: 'ORIGINAL', disbursementJournal: 'original' });
  advance.settlement.actualTotal = actualTotal;
  await service.custodianVerify('advance', {}, ctx);
  const delta = 1000 - actualTotal;
  const lines = common.postJournal.mock.calls.flatMap(([posting]) => posting.lines);
  expect(calc.isBalanced(lines)).toBe(true);
  expect(lines.find((line) => line.account === 'ORIGINAL')).toEqual(
    delta ? { account: 'ORIGINAL', [delta > 0 ? 'credit' : 'debit']: Math.abs(delta) } : undefined
  );
  expect(advance.cashSettlementJournals).toEqual(delta ? ['journal-1'] : []);
  expect(common.postJournal).toHaveBeenCalledTimes(delta ? 1 : 0);
  expect(advance.cashSettledNet).toBe(delta);
  expect(common.mappedAccount).not.toHaveBeenCalled();
});

test('rejected settlement resubmission moves only the difference, without reversing the earlier cash movement', async () => {
  Object.assign(advance, { status: 'SETTLEMENT_SUBMITTED', advanceAccount: 'ADV', disbursementJournal: 'original' });
  await service.custodianVerify('advance', {}, ctx);
  await service.financeReject('advance', 'Perbaiki bukti', ctx);
  expect(advance.cashSettledNet).toBe(200);
  advance.status = 'SETTLEMENT_SUBMITTED';
  advance.settlement.actualTotal = 900;
  await service.custodianVerify('advance', {}, ctx);
  expect(common.postJournal.mock.calls[1][0].lines).toEqual([
    { account: 'ADV', debit: 100 },
    { account: 'CASH', credit: 100 },
  ]);
  expect(advance.cashSettledNet).toBe(100);
});

test('only final Finance approval posts expense/VAT and marks the voucher as already posted', async () => {
  Object.assign(advance, {
    status: 'CUSTODIAN_VERIFIED',
    advanceAccount: 'ORIGINAL',
    disbursementJournal: 'original',
    cashSettledNet: 112,
  });
  advance.settlement.actualTotal = 888;
  common.expensePostingLines.mockResolvedValueOnce([
    { account: 'EXP', debit: 800 },
    { account: 'VAT', debit: 88 },
  ]);
  common.recordApproval.mockResolvedValueOnce(false);
  await service.financeVerify('advance', {}, ctx);
  expect(common.postJournal).not.toHaveBeenCalled();
  await service.financeVerify('advance', {}, ctx);
  expect(common.postJournal.mock.calls[0][0]).toMatchObject({
    date: '2026-12-09',
    lines: [
      { account: 'EXP', debit: 800 },
      { account: 'VAT', debit: 88 },
      { account: 'ORIGINAL', credit: 888 },
    ],
  });
  expect(PettyCashVoucher.create.mock.calls[0][0][0]).toMatchObject({
    expenseJournal: 'journal-1',
    status: 'PENDING_REIMBURSE',
    totalAmount: 888,
  });
  expect(PettyCashVoucher.create.mock.calls[0][1]).toEqual({ session });
  expect(advance.settlementJournal).toBe('journal-1');
  expect(common.appendCashBook).not.toHaveBeenCalled();
  await expect(service.financeVerify('advance', {}, ctx)).rejects.toThrow('Status tidak valid');
  expect(common.postJournal).toHaveBeenCalledTimes(1);
});

test('legacy outstanding advance is expensed against cash, never credited to an unrecorded advance', async () => {
  advance.status = 'CUSTODIAN_VERIFIED';
  await service.financeVerify('advance', {}, ctx);
  expect(common.postJournal.mock.calls[0][0].lines).toEqual([
    { account: 'EXP', debit: 800 },
    { account: 'CASH', credit: 800 },
  ]);
  expect(advance.settlementJournal).toBe('journal-1');
});

test('fully returned advance creates neither expense journal nor reimbursement voucher', async () => {
  Object.assign(advance, {
    status: 'CUSTODIAN_VERIFIED',
    advanceAccount: 'ADV',
    disbursementJournal: 'original',
    cashSettledNet: 1000,
  });
  advance.settlement = { actualTotal: 0, lines: [] };
  await service.financeVerify('advance', {}, ctx);
  expect(common.postJournal).not.toHaveBeenCalled();
  expect(PettyCashVoucher.create).not.toHaveBeenCalled();
  expect(advance.status).toBe('SETTLED');
});

test.each([true, false])('receivable conversion clears the correct account (posted disbursement: %s)', async (posted) => {
  Object.assign(advance, {
    status: 'DISBURSED',
    cashSettledNet: 200,
    ...(posted && { advanceAccount: 'ADV', disbursementJournal: 'original' }),
  });
  await service.convertToReceivable('advance', { bankAccountId: 'BANK', date: '2026-12-10', reason: 'Resign' }, ctx);
  const { lines } = common.postJournal.mock.calls[0][0];
  expect(calc.isBalanced(lines)).toBe(true);
  expect(lines).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ account: 'EMPLOYEE', debit: 800 }),
      expect.objectContaining({ account: 'BANK', credit: 800 }),
    ])
  );
  expect(lines.some((line) => line.account === 'ADV')).toBe(posted);
  expect(lines.some((line) => line.account === 'CASH')).toBe(posted);
});

test.each([800, 1200, 1000, 0])('complete lifecycle spends %s exactly once and clears the advance', async (actualTotal) => {
  await service.disburseAdvance('advance', {}, ctx);
  advance.status = 'SETTLEMENT_SUBMITTED';
  advance.settlement.actualTotal = actualTotal;
  advance.settlement.lines = actualTotal ? [{ expenseAccount: 'EXP', amount: actualTotal }] : [];
  common.expensePostingLines.mockResolvedValue([{ account: 'EXP', debit: actualTotal }]);
  await service.custodianVerify('advance', {}, ctx);
  await service.financeVerify('advance', {}, ctx);
  const vouchers = PettyCashVoucher.create.mock.calls.flatMap(([docs]) => docs);
  const funding = actualTotal
    ? calc
        .datedReimbursementJournals({
          vouchers,
          fundAccount: 'CASH',
          bankAccount: 'BANK',
          varianceAmount: 0,
          totalAmount: actualTotal,
          disbursementDate: '2026-12-10',
        })
        .flatMap((entry) => entry.lines)
    : [];
  const net = { ADV: 0, CASH: 0, EXP: 0, BANK: 0 };
  [...common.postJournal.mock.calls.flatMap(([posting]) => posting.lines), ...funding].forEach((line) => {
    net[line.account] += (line.debit || 0) - (line.credit || 0);
  });
  expect(net).toEqual({ ADV: 0, CASH: 0, EXP: actualTotal, BANK: actualTotal ? -actualTotal : 0 });
});
