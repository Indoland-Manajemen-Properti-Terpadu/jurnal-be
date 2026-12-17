jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/models/user.model', () => ({ User: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCashCashBook.model', () => ({ PettyCashCashBook: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCashVoucher.model', () => ({ PettyCashVoucher: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCashAdvance.model', () => ({ PettyCashAdvance: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCashReimbursement.model', () => ({ PettyCashReimbursement: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCashCount.model', () => ({ PettyCashCount: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCash.common', () => ({
  sameId: (a, b) => !!a && !!b && String(a) === String(b),
  populateUser: jest.fn(),
  populateAccount: jest.fn(),
  runInTransaction: jest.fn(),
  fail: (status, code, message) => Object.assign(new Error(message), { status, code }),
}));

const common = require('../../../src/modules/pettyCash/pettyCash.common');
const { createFund } = require('../../../src/modules/pettyCash/pettyCashFund.service');

test('funding from the same account returns a clear validation error before any writes', async () => {
  await expect(
    createFund({ accountId: 'CASH', fundingBankAccountId: 'CASH', pagu: 500000 }, { site: 'site' })
  ).rejects.toMatchObject({ status: 400, code: 'INVALID_BANK_ACCOUNT', message: expect.stringContaining('berbeda') });
  expect(common.runInTransaction).not.toHaveBeenCalled();
});
