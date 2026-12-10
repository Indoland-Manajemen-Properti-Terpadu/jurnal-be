jest.mock('../../../src/models/site.model', () => ({ Site: { findById: jest.fn() } }));
jest.mock('mongoose', () => ({
  Types: {
    ObjectId: Object.assign(
      function ObjectId(value) {
        this.value = value;
      },
      { isValid: () => true }
    ),
  },
}));
jest.mock('../../../src/modules/setting/setting.model', () => ({
  AccountMapping: { find: jest.fn(), findOne: jest.fn(), findById: jest.fn(), create: jest.fn() },
}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { findOne: jest.fn(), find: jest.fn() } }));
jest.mock('../../../src/modules/purchaseOrder/purchaseOrder.model', () => ({ PurchaseOrder: {} }));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({ JournalTransactionDetail: {} }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn() }));

const { Site } = require('../../../src/models/site.model');
const { AccountMapping } = require('../../../src/modules/setting/setting.model');
const { Account } = require('../../../src/modules/account/account.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const service = require('../../../src/modules/setting/setting.service');

const query = (value) => Object.assign(Promise.resolve(value), { setOptions: jest.fn().mockReturnThis() });

test('withdrawal destination starts empty and is created for existing sites without changing configured mappings', async () => {
  const configured = [];
  Account.find.mockResolvedValue([]);
  AccountMapping.findOne.mockImplementation(({ key }) => {
    if (key === 'midtrans_withdrawal_destination') return query(null);
    const existing = {
      key,
      group: service.DEFAULT_ACCOUNT_MAPPINGS.find((item) => item.key === key).group,
      account: 'configured-account',
      save: jest.fn(),
    };
    configured.push(existing);
    return query(existing);
  });
  await service.seedAccountMappings('site');
  expect(AccountMapping.create).toHaveBeenCalledWith(
    [
      {
        site: 'site',
        key: 'midtrans_withdrawal_destination',
        label: 'Akun Tujuan Withdrawal Midtrans',
        group: 'other',
        isDebit: true,
        account: null,
      },
    ],
    {}
  );
  configured.forEach((mapping) => expect(mapping.save).not.toHaveBeenCalled());
  expect(assertPostableAccounts).not.toHaveBeenCalled();
});

describe('Midtrans withdrawal account mapping visibility', () => {
  const mappings = [
    { key: 'midtrans_withdrawal_destination', group: 'other', account: { id: 'bank' } },
    { key: 'admin_fee_expense', group: 'other', account: { id: 'expense' } },
    { key: 'sales_revenue', group: 'sales', account: { id: 'revenue' } },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    AccountMapping.find.mockImplementation((filter) => ({
      setOptions: jest.fn().mockReturnThis(),
      populate: jest.fn().mockReturnThis(),
      sort: jest.fn().mockResolvedValue(mappings.filter((mapping) => !filter.key || mapping.key !== filter.key.$ne)),
    }));
  });

  const mockSite = (site) => {
    const select = jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(site) });
    Site.findById.mockReturnValue({ select });
    return select;
  };

  test.each([undefined, null, '', '   ', '\t\n'])(
    'hides Midtrans for external_site_id=%p and keeps other mappings',
    async (externalSiteId) => {
      const select = mockSite({ external_site_id: externalSiteId });
      const data = await service.getAccountMappings('site');
      expect(Site.findById).toHaveBeenCalledWith(expect.objectContaining({ value: 'site' }));
      expect(select).toHaveBeenCalledWith('external_site_id');
      expect(data.other).toEqual([mappings[1]]);
      expect(data.sales).toEqual([mappings[2]]);
      expect(AccountMapping.find).toHaveBeenCalledWith({
        site: expect.objectContaining({ value: 'site' }),
        key: { $ne: 'midtrans_withdrawal_destination' },
      });
    }
  );

  test.each(['proapps-site-123', '  proapps-site-123  ', '0'])(
    'shows Midtrans for external_site_id=%p',
    async (externalSiteId) => {
      mockSite({ external_site_id: externalSiteId });
      const data = await service.getAccountMappings('site');
      expect(data.other).toEqual([mappings[0], mappings[1]]);
      expect(data.sales).toEqual([mappings[2]]);
      expect(AccountMapping.find).toHaveBeenCalledWith({ site: expect.objectContaining({ value: 'site' }) });
    }
  );

  test('does not show Midtrans when the site does not exist', async () => {
    mockSite(null);
    const data = await service.getAccountMappings('missing-site');
    expect(data.other).toEqual([mappings[1]]);
    expect(AccountMapping.find).toHaveBeenCalledWith({
      site: expect.objectContaining({ value: 'missing-site' }),
      key: { $ne: 'midtrans_withdrawal_destination' },
    });
  });
});
