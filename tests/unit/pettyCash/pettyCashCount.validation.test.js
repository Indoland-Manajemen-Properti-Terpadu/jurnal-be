jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/modules/pettyCash/pettyCashCount.model', () => ({ PettyCashCount: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashCashBook.model', () => ({ PettyCashCashBook: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCash.common', () => ({
  populateUser: jest.fn(),
  runInTransaction: jest.fn(),
  lockFund: jest.fn(),
  assertFundActive: jest.fn(),
  fail: (status, code, message) => new Error(message),
}));

const common = require('../../../src/modules/pettyCash/pettyCash.common');
const { PettyCashCount } = require('../../../src/modules/pettyCash/pettyCashCount.model');
const { createCount } = require('../../../src/modules/pettyCash/pettyCashCount.service');

test.each(['DRAFT', 'SUBMITTED'])('another %s count blocks a new count under the fund lock', async (status) => {
  const session = {};
  common.runInTransaction.mockImplementation((fn) => fn(session));
  common.lockFund.mockResolvedValue({ _id: 'fund' });
  PettyCashCount.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue({ status, countNumber: 'PCO/OLD' }) });
  await expect(createCount({ fundId: 'fund' }, { site: 'site', actor: { id: 'counter' } })).rejects.toMatchObject({
    statusCode: 409,
    message: expect.stringContaining('PCO/OLD'),
  });
  expect(PettyCashCount.findOne).toHaveBeenCalledWith({
    site: 'site',
    fund: 'fund',
    status: { $in: ['DRAFT', 'SUBMITTED'] },
  });
});
