jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: { find: jest.fn() } }));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({ JournalTransactionDetail: { find: jest.fn() } }));
jest.mock('../../../src/modules/journal/journalAuditLog.model', () => ({ JournalAuditLog: { find: jest.fn() } }));
jest.mock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({ AccountingPeriod: { find: jest.fn() } }));

const { PettyCashFund } = require('../../../src/modules/pettyCash/pettyCashFund.model');
const { JournalTransactionDetail } = require('../../../src/modules/journal/journalDetail.model');
const { JournalAuditLog } = require('../../../src/modules/journal/journalAuditLog.model');
const { AccountingPeriod } = require('../../../src/modules/accountingPeriod/accountingPeriod.model');
const { getVoidability } = require('../../../src/modules/journal/journal.service');

const lean = (v) => ({
  lean: () => Promise.resolve(v),
  session() {
    return this;
  },
});

describe('getVoidability petty cash account', () => {
  it('blocks a manual journal that uses an open petty cash fund account', async () => {
    JournalTransactionDetail.find.mockReturnValue(
      lean([
        { _id: 'd1', account: 'acc-kas', isReconciled: false },
        { _id: 'd2', account: 'acc-x', isReconciled: false },
      ])
    );
    JournalAuditLog.find.mockReturnValue(lean([]));
    AccountingPeriod.find.mockReturnValue(lean([]));
    PettyCashFund.find.mockReturnValue(lean([{ code: 'KK1', name: 'Kas', account: 'acc-kas' }]));

    const result = await getVoidability(
      [
        { id: 'j1', status: 'POSTED', transactionDate: new Date(), transactionDetail: ['d1'] },
        { id: 'j2', status: 'POSTED', transactionDate: new Date(), transactionDetail: ['d2'] },
      ],
      'site'
    );
    expect(result.get('j1').canVoid).toBe(false);
    expect(result.get('j1').voidBlockedReason).toMatch(/kas kecil/i);
    expect(result.get('j2').canVoid).toBe(true);
  });
});
