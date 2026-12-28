jest.mock('../../../src/modules/budget/budget.model', () => ({
  Budget: { findOne: jest.fn(), create: jest.fn(), findOneAndUpdate: jest.fn() },
}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));
jest.mock('../../../src/modules/approval/approval.service', () => ({ getPlanFor: jest.fn() }));
jest.mock('../../../src/models/user.model', () => ({ User: { find: jest.fn() } }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn().mockResolvedValue(3) }));
const { Budget } = require('../../../src/modules/budget/budget.model');
const { Account } = require('../../../src/modules/account/account.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const service = require('../../../src/modules/budget/budget.service');

const account = {
  _id: 'income',
  name: 'Pendapatan',
  accountNumber: '4-10001',
  category: { categoryID: 'PDP', isDebit: false },
};
const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});
const line = { account: 'income', month: 1, amount: 10 };
beforeEach(() => {
  jest.clearAllMocks();
  Account.find.mockReturnValue(query([account]));
});
test('saved drafts revalidate account eligibility and duplicate account/month pairs', async () => {
  await expect(service.validateLines('site', [line, line], 3)).rejects.toThrow('tidak boleh diulang');
  Account.find.mockReturnValue(query([{ ...account, subAccount: ['child'] }]));
  await expect(service.validateLines('site', [line], 3)).rejects.toThrow('laba rugi aktif');
  Account.find.mockReturnValue(query([{ ...account, category: { categoryID: 'KSB' } }]));
  await expect(service.validateLines('site', [line], 3)).rejects.toThrow('laba rugi aktif');
  Account.find.mockReturnValue(query([]));
  await expect(service.validateLines('site', [line], 3)).rejects.toThrow('site ini');
});
test.each([-1, 'Rp 1', '1,000', Infinity, 1.2345])(
  'saved drafts reject invalid amount %s at precision three',
  async (amount) => {
    await expect(service.validateLines('site', [{ ...line, amount }], 3)).rejects.toThrow();
  }
);
test('valid imported inputs save through normal creation and retain scaled storage', async () => {
  Budget.create.mockImplementation(async (input) => ({ _id: 'budget', status: 'DRAFT', revision: 1, ...input }));
  const result = await service.create('site', 'maker', { name: 'Tahun 2026', year: 2026, lines: [line] });
  expect(result.lines).toEqual([line]);
  expect(Budget.create).toHaveBeenCalledWith(
    expect.objectContaining({ lines: [{ account: 'income', month: 1, amountUnits: 100000 }] })
  );
  expect(assertPostableAccounts).toHaveBeenCalledWith(['income'], { force: true });
});
test('pending approval blocks draft saving, and concurrent submit is part of the update condition', async () => {
  const old = { _id: 'budget', name: 'Anggaran', createdBy: 'maker', revision: 1, status: 'PENDING_APPROVAL', lines: [] };
  Budget.findOne.mockReturnValue(query(old));
  const input = { name: 'Anggaran', revision: 1, note: '', lines: [line] };
  await expect(service.update('site', { id: 'maker' }, 2026, input)).rejects.toThrow('menunggu persetujuan');
  expect(Budget.findOneAndUpdate).not.toHaveBeenCalled();
  old.status = 'DRAFT';
  Budget.findOneAndUpdate.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
  await expect(service.update('site', { id: 'maker' }, 2026, input)).rejects.toThrow('direvisi pengguna lain');
  expect(Budget.findOneAndUpdate.mock.calls[0][0]).toMatchObject({ revision: 1, status: 'DRAFT' });
});
