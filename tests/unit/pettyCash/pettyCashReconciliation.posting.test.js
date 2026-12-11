jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: { find: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashVoucher.model', () => ({ PettyCashVoucher: { find: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashAdvance.model', () => ({ PettyCashAdvance: { find: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashCashBook.model', () => ({ PettyCashCashBook: { aggregate: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashSupport.model', () => ({ PettyCashAuditLog: {} }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn() }));
jest.mock('../../../src/modules/pettyCash/pettyCash.common', () => ({
  populateAccount: jest.fn(),
  toId: (value) => value,
  fundAmounts: jest.fn(),
  pocketsOf: (fund) => fund.pockets,
}));

const { Account } = require('../../../src/modules/account/account.model');
const { PettyCashFund } = require('../../../src/modules/pettyCash/pettyCashFund.model');
const { PettyCashVoucher } = require('../../../src/modules/pettyCash/pettyCashVoucher.model');
const { PettyCashAdvance } = require('../../../src/modules/pettyCash/pettyCashAdvance.model');
const { PettyCashCashBook } = require('../../../src/modules/pettyCash/pettyCashCashBook.model');
const setting = require('../../../src/modules/setting/setting.service');
const common = require('../../../src/modules/pettyCash/pettyCash.common');
const { getReconciliation } = require('../../../src/modules/pettyCash/pettyCashReport.service');

beforeEach(() => {
  jest.clearAllMocks();
  PettyCashFund.find.mockReturnValue({
    populate: async () => [
      { _id: 'fund', account: 'CASH', pagu: 5000.49, cashBalance: 2780.49, pockets: [{ code: 'TUNAI', balance: 2780.49 }] },
    ],
  });
  Account.find.mockReturnValue({ setOptions: async () => [{ _id: 'CASH', amount: 3180.49 }] });
  PettyCashAdvance.find.mockReturnValue({ select: async () => [{ fund: 'fund', amount: 1200, cashSettledNet: 200 }] });
  PettyCashVoucher.find.mockReturnValue({ select: async () => [{ fund: 'fund', totalAmount: 800 }] });
  PettyCashCashBook.aggregate.mockResolvedValue([{ _id: 'fund', total: 2780.49 }]);
  common.fundAmounts.mockResolvedValue(
    new Map([['fund', { pendingVoucherAmount: 900, outstandingAdvanceAmount: 1300, pendingPocketAdjustment: 20 }]])
  );
  setting.getDecimalPrecision.mockResolvedValue(0);
});

test('mixed old and posted items reconcile without requiring GL to equal pagu', async () => {
  const [result] = await getReconciliation('site');
  expect(result).toMatchObject({
    precision: 0,
    glBalance: 3180,
    expectedGlBalance: 3180,
    glDifference: 0,
    isOk: true,
    postedAdvanceAmount: 1000,
    postedVoucherAmount: 800,
    cashBalance: 2780,
  });
  expect(result.pockets[0].balance).toBe(2780);
  expect(setting.getDecimalPrecision).toHaveBeenCalledTimes(1);
  expect(PettyCashAdvance.find.mock.calls[0][0]).toMatchObject({ disbursementJournal: { $ne: null } });
  expect(PettyCashVoucher.find.mock.calls[0][0]).toMatchObject({ expenseJournal: { $ne: null } });
});

test('display precision does not hide an accounting discrepancy from the integrity result', async () => {
  Account.find.mockReturnValue({ setOptions: async () => [{ _id: 'CASH', amount: 3180.5 }] });
  const [result] = await getReconciliation('site');
  expect(result.isOk).toBe(false);
});
