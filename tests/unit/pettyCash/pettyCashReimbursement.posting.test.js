jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: { find: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashVoucher.model', () => ({
  PettyCashVoucher: { find: jest.fn(), updateMany: jest.fn() },
}));
jest.mock('../../../src/modules/pettyCash/pettyCashReimbursement.model', () => ({
  PettyCashReimbursement: { findOne: jest.fn() },
}));
jest.mock('../../../src/modules/pettyCash/pettyCashCount.model', () => ({ PettyCashCount: { updateMany: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashCashBook.model', () => ({
  PettyCashCashBook: { updateMany: jest.fn() },
}));
jest.mock('../../../src/modules/pettyCash/pettyCashCount.service', () => ({ isStale: jest.fn() }));
jest.mock('../../../src/modules/pettyCash/pettyCash.common', () => ({
  populateAccount: jest.fn(),
  populateUser: jest.fn(),
  readFund: jest.fn(),
  lockFund: jest.fn(),
  assertStatus: jest.fn(),
  assertBankAccount: jest.fn(),
  fundBalances: jest.fn(),
  assertDateAllowed: jest.fn(),
  today: () => '2026-12-10',
  toDate: (date) => new Date(date),
  toId: (value) => value && (value._id || value),
  sameId: (a, b) => a === b,
  oid: (value) => value,
  runInTransaction: jest.fn(),
  assertDifferentUsers: jest.fn(),
  postJournal: jest.fn(),
  appendCashBook: jest.fn(),
  audit: jest.fn(),
  withApprovalView: (doc) => doc,
  findPocket: () => ({ code: 'TUNAI' }),
  fail: (status, code, message) => new Error(message),
}));

const { Account } = require('../../../src/modules/account/account.model');
const { Tax } = require('../../../src/modules/tax/tax.model');
const { PettyCashVoucher } = require('../../../src/modules/pettyCash/pettyCashVoucher.model');
const { PettyCashReimbursement } = require('../../../src/modules/pettyCash/pettyCashReimbursement.model');
const common = require('../../../src/modules/pettyCash/pettyCash.common');
const service = require('../../../src/modules/pettyCash/pettyCashReimbursement.service');

const query = (value) => ({
  session: jest.fn().mockResolvedValue(value),
  setOptions: jest.fn().mockReturnThis(),
  populate: jest.fn().mockResolvedValue(value),
});
const ctx = { site: 'site', actor: { id: 'finance' } };
const session = { id: 'transaction' };
const fund = { _id: 'fund', site: 'site', account: 'CASH', cashBalance: 4000 };
let vouchers;
let reimbursement;

beforeEach(() => {
  jest.clearAllMocks();
  vouchers = [
    {
      _id: 'posted',
      expenseJournal: 'journal',
      totalAmount: 888,
      transactionDate: '2026-11-30',
      lines: [{ expenseAccount: 'POSTED_EXP', amount: 800, tax: 'OLD_TAX', taxAmount: 88 }],
    },
  ];
  reimbursement = {
    _id: 'reimbursement',
    site: 'site',
    fund: 'fund',
    status: 'APPROVED',
    submittedBy: 'custodian',
    items: [{ voucher: 'posted' }],
    save: jest.fn(),
    toJSON: () => ({ status: reimbursement.status, journal: reimbursement.journal }),
  };
  common.readFund.mockResolvedValue(fund);
  common.lockFund.mockResolvedValue(fund);
  common.fundBalances.mockResolvedValue({ unsettledVariance: 0, pendingPocketAdjustment: 0 });
  common.assertBankAccount.mockResolvedValue({ _id: 'BANK' });
  common.runInTransaction.mockImplementation((fn) => fn(session));
  common.assertStatus.mockImplementation((doc, allowed) => {
    if (!allowed.includes(doc.status)) throw new Error('Status tidak valid');
  });
  common.postJournal
    .mockReset()
    .mockImplementation(async () => ({ _id: `journal-${common.postJournal.mock.calls.length}` }));
  PettyCashVoucher.find.mockImplementation(() => query(vouchers));
  PettyCashReimbursement.findOne.mockImplementation(() => query(reimbursement));
  Tax.find.mockReturnValue(query([]));
  Account.find.mockReturnValue(
    query(['CASH', 'BANK', 'EXP', 'VAT'].map((id) => ({ _id: id, accountNumber: id, name: id })))
  );
});

test('preview of already posted expense/VAT requires no old tax mapping and shows funding only', async () => {
  const preview = await service.previewReimbursement({ fundId: 'fund', voucherIds: ['posted'], bankAccountId: 'BANK' }, ctx);
  expect(preview.voucherTotal).toBe(888);
  expect(preview.totalAmount).toBe(888);
  expect(preview.expenseBreakdown).toEqual([]);
  expect(preview.taxBreakdown).toEqual([]);
  expect(Tax.find).toHaveBeenCalledWith({ _id: { $in: [] } });
  expect(preview.journalPreview).toEqual([
    { account: 'CASH - CASH', debit: 888, credit: 0 },
    { account: 'BANK - BANK', debit: 0, credit: 888 },
  ]);
  expect(preview.datedJournalPreview.map((entry) => entry.kind)).toEqual(['FUNDING']);
  expect(common.assertDateAllowed).toHaveBeenCalledTimes(1);
  expect(common.assertDateAllowed).toHaveBeenCalledWith('2026-12-10', 'site');
  expect(preview.isBalanced).toBe(true);
});

test('mixed preview posts direct/legacy expenses once and funds the full amount', async () => {
  vouchers.push({
    _id: 'legacy',
    totalAmount: 111,
    transactionDate: '2026-12-09',
    lines: [{ expenseAccount: 'EXP', amount: 100, tax: 'TAX', taxAmount: 11 }],
  });
  Tax.find.mockReturnValue(query([{ _id: 'TAX', purchaseAccount: 'VAT' }]));
  const preview = await service.previewReimbursement(
    { fundId: 'fund', voucherIds: ['posted', 'legacy'], bankAccountId: 'BANK' },
    ctx
  );
  expect(preview.totalAmount).toBe(999);
  expect(preview.isBalanced).toBe(true);
  expect(preview.expenseBreakdown).toEqual([{ accountId: 'EXP', account: 'EXP - EXP', amount: 100 }]);
  expect(preview.taxBreakdown).toEqual([{ accountId: 'VAT', account: 'VAT - VAT', amount: 11 }]);
  expect(preview.datedJournalPreview.map((entry) => [entry.date, entry.kind])).toEqual([
    ['2026-12-09', 'VOUCHER'],
    ['2026-12-10', 'FUNDING'],
  ]);
  expect(preview.journalPreview).toContainEqual({ account: 'CASH - CASH', debit: 888, credit: 0 });
});

test('receiving reimbursement creates only funding and preserves the transaction for status and cash book', async () => {
  await service.disburseReimbursement(
    'reimbursement',
    { disbursementDate: '2026-12-10', bankAccountId: 'BANK', expectedTotalAmount: 888 },
    ctx
  );
  expect(common.postJournal).toHaveBeenCalledTimes(1);
  expect(common.postJournal).toHaveBeenCalledWith(
    expect.objectContaining({
      lines: [
        { account: 'CASH', debit: 888, credit: 0, description: 'Reimbursement undefined' },
        { account: 'BANK', debit: 0, credit: 888, description: 'Reimbursement undefined' },
      ],
    }),
    { ...ctx, session }
  );
  expect(reimbursement.status).toBe('DISBURSED');
  expect(reimbursement.journals).toEqual(['journal-1']);
  expect(common.appendCashBook.mock.calls[0][1][0]).toMatchObject({ amount: 888, journal: 'journal-1' });
  expect(reimbursement.save).toHaveBeenCalledWith({ session });
  expect(PettyCashVoucher.updateMany.mock.calls[0][2]).toEqual({ session });
  await expect(
    service.disburseReimbursement('reimbursement', { disbursementDate: '2026-12-10', bankAccountId: 'BANK' }, ctx)
  ).rejects.toThrow('Status tidak valid');
  expect(common.postJournal).toHaveBeenCalledTimes(1);
});

test('failed funding journal prevents voucher status and cash-book writes', async () => {
  common.postJournal.mockRejectedValueOnce(new Error('Posting gagal'));
  await expect(
    service.disburseReimbursement('reimbursement', { disbursementDate: '2026-12-10', bankAccountId: 'BANK' }, ctx)
  ).rejects.toThrow('Posting gagal');
  expect(PettyCashVoucher.updateMany).not.toHaveBeenCalled();
  expect(common.appendCashBook).not.toHaveBeenCalled();
  expect(reimbursement.save).not.toHaveBeenCalled();
});
