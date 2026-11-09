// shared across loads: the service requires journal.service lazily, outside isolateModules
const createJournalTransaction = jest.fn();

const chain = (rows) => ({ session: () => ({ lean: () => Promise.resolve(rows) }) });

const load = ({ accounts, detailsByAccount }) => {
  createJournalTransaction.mockReset().mockResolvedValue({ _id: 'closing-journal' });
  const findByIdAndUpdate = jest.fn().mockResolvedValue({});
  let mod;
  jest.isolateModules(() => {
    jest.doMock('mongoose', () => ({}));
    jest.doMock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({ AccountingPeriod: {} }));
    jest.doMock('../../../src/modules/journal/journalDetail.model', () => ({
      JournalTransactionDetail: { find: ({ account }) => chain(detailsByAccount[account]) },
    }));
    jest.doMock('../../../src/modules/account/account.model', () => ({
      Account: {
        find: () => ({ populate: () => chain(accounts) }),
        findByIdAndUpdate,
      },
    }));
    jest.doMock('../../../src/modules/setting/setting.service', () => ({
      getAccountMappingByKey: jest.fn().mockResolvedValue({ account: 'retained' }),
    }));
    jest.doMock('../../../src/modules/journal/journal.service', () => ({ createJournalTransaction }));
    jest.doMock('../../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
    // eslint-disable-next-line global-require
    mod = require('../../../src/modules/accountingPeriod/accountingPeriod.service');
  });
  return { mod, findByIdAndUpdate };
};

const category = (categoryID, isDebit) => ({ categoryID, isDebit });

describe('processCloseBook', () => {
  const period = { name: 'FY', endDate: '2026-12-31', site: 'site1', save: jest.fn() };

  test('keeps negative balances, closes nominal accounts through the journal service', async () => {
    const accounts = [
      { _id: 'cash', category: category('KAS', true) },
      { _id: 'rev', category: category('PDP', false) },
      { _id: 'exp', category: category('BOP', true) },
    ];
    const detailsByAccount = {
      // cash overdrawn: credit exceeds debit -> negative amount must be preserved
      cash: [{ debit: 100, credit: 250, transactionDate: '2026-03-01' }],
      rev: [{ credit: 1000, transactionDate: '2026-03-01' }],
      exp: [{ debit: 400, transactionDate: '2026-03-01' }],
    };
    const { mod, findByIdAndUpdate } = load({ accounts, detailsByAccount });

    await mod.processCloseBook(period, { createdBy: 'user1' }, null);

    expect(findByIdAndUpdate).toHaveBeenCalledWith('cash', { amount: -150 }, { session: null });

    expect(createJournalTransaction).toHaveBeenCalledTimes(1);
    const [payload, session, performedBy] = createJournalTransaction.mock.calls[0];
    expect(session).toBeNull();
    expect(performedBy).toBe('user1');
    expect(payload.transactionType).toBe('CLOSING');
    const byAccount = Object.fromEntries(payload.transactionDetail.map((d) => [d.account, d]));
    expect(byAccount.rev).toMatchObject({ debit: 1000, credit: 0 });
    expect(byAccount.exp).toMatchObject({ debit: 0, credit: 400 });
    expect(byAccount.retained).toMatchObject({ debit: 0, credit: 600 });
    expect(period.closingJournalId).toBe('closing-journal');
  });

  test('only closes balances up to the end date but resyncs the full amount', async () => {
    const accounts = [{ _id: 'rev', category: category('PDP', false) }];
    const detailsByAccount = {
      rev: [
        { credit: 500, transactionDate: '2026-06-01' },
        { credit: 300, transactionDate: '2027-02-01' },
      ],
    };
    const { mod, findByIdAndUpdate } = load({ accounts, detailsByAccount });

    await mod.processCloseBook({ ...period, save: jest.fn() }, { createdBy: 'u' }, null);

    expect(findByIdAndUpdate).toHaveBeenCalledWith('rev', { amount: 800 }, { session: null });
    const [payload] = createJournalTransaction.mock.calls[0];
    expect(payload.transactionDetail.find((d) => d.account === 'rev').debit).toBe(500);
  });
});
