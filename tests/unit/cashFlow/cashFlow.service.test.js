jest.mock('mongoose', () => ({
  Types: {
    ObjectId: jest.fn(function (value) {
      this.value = value;
      this.toString = () => value;
    }),
  },
}));
jest.mock('../../../src/config/config', () => ({ incomeTaxAccountNumbers: ['8-20002'] }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/journal/journal.model', () => ({ JournalTransaction: { find: jest.fn() } }));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({
  JournalTransactionDetail: { aggregate: jest.fn() },
}));
jest.mock('../../../src/modules/cashFlow/cashFlow.model', () => ({
  CashFlowConfig: { findOne: jest.fn(), findOneAndUpdate: jest.fn() },
}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getReportNumberFormat: jest.fn() }));
jest.mock('../../../src/modules/cashFlow/cashFlow.sources', () => ({
  attachSources: jest.fn(async (journals) => journals),
}));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));

const service = require('../../../src/modules/cashFlow/cashFlow.service');
const { Account } = require('../../../src/modules/account/account.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const { JournalTransaction } = require('../../../src/modules/journal/journal.model');
const { JournalTransactionDetail } = require('../../../src/modules/journal/journalDetail.model');
const { CashFlowConfig } = require('../../../src/modules/cashFlow/cashFlow.model');
const setting = require('../../../src/modules/setting/setting.service');
const { attachSources } = require('../../../src/modules/cashFlow/cashFlow.sources');

const site = '507f1f77bcf86cd799439011';
const bank = { _id: 'bank', name: 'Bank', accountNumber: '1-10003', category: { categoryID: 'KB' } };
const revenue = { _id: 'revenue', name: 'Revenue', accountNumber: '4-10001', category: { categoryID: 'PDP' } };
const chain = (result) => {
  const query = { lean: jest.fn().mockResolvedValue(result) };
  ['setOptions', 'select', 'populate', 'sort'].forEach((key) => {
    query[key] = jest.fn(() => query);
  });
  return query;
};
const journal = (id, date, extra = {}) => ({
  _id: id,
  transactionNumber: id,
  transactionDate: date,
  status: 'ACTIVE',
  transactionDetail: [
    { account: 'bank', debit: 10, credit: 0 },
    { account: 'revenue', debit: 0, credit: 10 },
  ],
  ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  Account.find.mockReturnValue(chain([bank, revenue]));
  CashFlowConfig.findOne.mockReturnValue(chain(null));
  JournalTransaction.find.mockReturnValue(chain([journal('receipt', '2026-11-15')]));
  JournalTransactionDetail.aggregate.mockImplementation((pipeline) =>
    Promise.resolve(
      pipeline[0].$match.transactionDate.$lt
        ? [{ _id: 'bank', debit: 100, credit: 0 }]
        : [{ _id: { account: 'bank', month: '2026-11' }, debit: 10, credit: 0 }]
    )
  );
  setting.getReportNumberFormat.mockResolvedValue({ precision: 3, negativeFormat: 'minus' });
  assertPostableAccounts.mockReset().mockResolvedValue(undefined);
});

test('report loads site/date-bounded journals and precision once, without saving settings or mappings', async () => {
  const result = await service.getCashFlow({ site, startDate: '2026-11-01', endDate: '2026-12-31', comparison: 'monthly' });
  expect(result).toMatchObject({ method: 'direct', precision: 3, opening: 100, closing: 110, difference: 0 });
  expect(result.months.map((month) => month.closing)).toEqual([110, 110]);
  expect(setting.getReportNumberFormat).toHaveBeenCalledTimes(1);
  expect(setting.getReportNumberFormat).toHaveBeenCalledWith(site);
  const query = JournalTransaction.find.mock.calls[0][0];
  expect(String(query.site)).toBe(site);
  expect(query.deleted).toBe(false);
  expect(query.transactionDate.$gte).toBeInstanceOf(Date);
  expect(query.transactionDate.$lte).toBeInstanceOf(Date);
  const opening = JournalTransactionDetail.aggregate.mock.calls[0][0][0].$match;
  expect(String(opening.site)).toBe(site);
  expect(opening.transactionDate.$lt).toEqual(query.transactionDate.$gte);
  expect(CashFlowConfig.findOneAndUpdate).not.toHaveBeenCalled();
});

test('same-day void pairs are hidden while later-period reversals inherit the source classification', async () => {
  JournalTransaction.find.mockReturnValue(
    chain([
      journal('voided', '2026-11-10', { status: 'VOID', reversedBy: { _id: 'reverse', transactionDate: '2026-11-10' } }),
      journal('reverse', '2026-11-10', { status: 'REVERSAL', reverses: { _id: 'voided', transactionDate: '2026-11-10' } }),
      journal('late-reversal', '2026-11-15', {
        status: 'REVERSAL',
        reverses: {
          _id: 'origin',
          transactionDate: '2026-10-01',
          sourceType: 'PURCHASE_PAYMENT',
          sourceId: 'pv',
        },
      }),
    ])
  );
  await service.getCashFlow({ site, startDate: '2026-11-01', endDate: '2026-11-30' });
  const annotated = attachSources.mock.calls[0][0];
  expect(annotated.slice(0, 2).map((entry) => entry.cancelledPair)).toEqual([true, true]);
  expect(annotated[2]).toMatchObject({ cancelledPair: false, sourceType: 'PURCHASE_PAYMENT', sourceId: 'pv' });
});

test('mapping reads include account flags and exclude heads without creating a settings record', async () => {
  Account.find.mockReturnValue(chain([bank, { ...revenue, _id: 'head', subAccount: ['revenue'] }]));
  const result = await service.getMappings(site);
  expect(result.accounts).toHaveLength(1);
  expect(result.accounts[0]).toMatchObject({
    id: 'bank',
    normalBalance: 'debit',
    isHead: false,
    isPostable: true,
    role: 'cash',
  });
  expect(CashFlowConfig.findOneAndUpdate).not.toHaveBeenCalled();
});

test('saving mappings rejects heads even when the optional posting guard is disabled', async () => {
  Account.find.mockReturnValueOnce(chain([{ _id: 'head' }]));
  assertPostableAccounts.mockRejectedValueOnce(new Error('Akun induk'));
  await expect(service.updateMappings(site, [{ account: 'head' }])).rejects.toThrow('Akun induk');
  expect(assertPostableAccounts).toHaveBeenCalledWith(['head'], { force: true });
  expect(CashFlowConfig.findOneAndUpdate).not.toHaveBeenCalled();
});

test('saving mappings rejects accounts outside the site or archived accounts before writing', async () => {
  Account.find.mockReturnValueOnce(chain([]));
  await expect(service.updateMappings(site, [{ account: 'foreign' }])).rejects.toThrow('site ini');
  expect(Account.find).toHaveBeenCalledWith(expect.objectContaining({ site, isArchived: { $ne: true } }));
  expect(CashFlowConfig.findOneAndUpdate).not.toHaveBeenCalled();
  expect(assertPostableAccounts).not.toHaveBeenCalled();
});

test('empty overrides reset defaults through one atomic write', async () => {
  Account.find.mockReturnValueOnce(chain([]));
  await service.updateMappings(site, []);
  expect(CashFlowConfig.findOneAndUpdate).toHaveBeenCalledTimes(1);
  expect(CashFlowConfig.findOneAndUpdate).toHaveBeenCalledWith(
    { site },
    { $set: { entries: [] } },
    { upsert: true, new: true, runValidators: true }
  );
});

test('independent ledger totals expose orphan details and carry actual balances into the next month', async () => {
  JournalTransactionDetail.aggregate.mockImplementation((pipeline) =>
    Promise.resolve(
      pipeline[0].$match.transactionDate.$lt
        ? [{ _id: 'bank', debit: 100, credit: 0 }]
        : [{ _id: { account: 'bank', month: '2026-11' }, debit: 15, credit: 0 }]
    )
  );
  const result = await service.getCashFlow({ site, startDate: '2026-11-01', endDate: '2026-12-31', comparison: 'monthly' });
  expect(result).toMatchObject({ closing: 110, ledgerClosing: 115, difference: 5 });
  expect(result.months[0]).toMatchObject({ closing: 110, ledgerClosing: 115, difference: 5 });
  expect(result.months[1]).toMatchObject({ opening: 115, closing: 115, ledgerClosing: 115, difference: 0 });
});

test('loads both ranges with independent opening balances and one shared format and account scope', async () => {
  JournalTransaction.find.mockReturnValueOnce(chain([journal('current', '2026-11-02')])).mockReturnValueOnce(chain([]));
  JournalTransactionDetail.aggregate
    .mockResolvedValueOnce([{ _id: 'bank', debit: 100 }])
    .mockResolvedValueOnce([{ _id: { account: 'bank', month: '2026-11' }, debit: 10, credit: 0 }])
    .mockResolvedValueOnce([{ _id: 'bank', debit: 75 }])
    .mockResolvedValueOnce([]);
  const result = await service.getCashFlow({
    site,
    comparison: 'previous_year',
    startDate: '2026-11-01',
    endDate: '2026-11-04',
  });
  expect(result.compare).toMatchObject({ startDate: '2025-11-01', endDate: '2025-11-04', opening: 75, closing: 75 });
  expect(result.summary.openingAsOf).toBe('2026-10-31');
  expect(result.rows.find((row) => row.key === 'closing').values).toEqual([110, 75, 35, 47]);
  expect(result.rows.find((row) => row.key === 'customerReceipts').values).toEqual([10, 0, 10, null]);
  expect(setting.getReportNumberFormat).toHaveBeenCalledTimes(1);
  expect(CashFlowConfig.findOne).toHaveBeenCalledTimes(1);
  expect(Account.find).toHaveBeenCalledTimes(1);
  expect(JournalTransaction.find).toHaveBeenCalledTimes(2);
});

test('yearly ledger is grouped by local calendar year in one query for all columns', async () => {
  JournalTransactionDetail.aggregate
    .mockResolvedValueOnce([{ _id: 'bank', debit: 100 }])
    .mockResolvedValueOnce([{ _id: { account: 'bank', month: '2026' }, debit: 10, credit: 0 }]);
  const result = await service.getCashFlow({ site, comparison: 'yearly', startDate: '2024-01-01', endDate: '2026-12-31' });
  expect(result.years.map((year) => year.closing)).toEqual([100, 100, 110]);
  expect(result.rows.find((row) => row.key === 'opening').values).toEqual([100, 100, 100, 100]);
  expect(result.rows.find((row) => row.key === 'closing').values).toEqual([100, 100, 110, 110]);
  expect(JournalTransaction.find).toHaveBeenCalledTimes(1);
  expect(JournalTransactionDetail.aggregate.mock.calls[1][0][1].$group._id.month.$dateToString).toMatchObject({
    format: '%Y',
    timezone: expect.any(String),
  });
});

test('drill-down returns a group with account filter, site precision, and original journal number', async () => {
  const result = await service.getTransactions({
    site,
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    lineKey: 'customerReceipts',
    accountId: 'revenue',
  });
  expect(result).toMatchObject({ journalCount: 1, precision: 3, total: 10 });
  expect(result.transactions[0]).toMatchObject({
    transactionNumber: 'receipt',
    key: 'iplResidential',
    group: 'customerReceipts',
  });
});
