jest.mock('../../../src/modules/companyProfile/companyProfile.service', () => ({ getCompanyForDocuments: jest.fn() }));
jest.mock('../../../src/modules/agingReport/agingReport.service', () => ({ getSnapshot: jest.fn() }));
/* mongoose and the models cannot load under Jest 26 on this Node, so every collaborator is mocked */
const mockSession = {
  startTransaction: jest.fn(),
  commitTransaction: jest.fn().mockResolvedValue(),
  abortTransaction: jest.fn().mockResolvedValue(),
  endSession: jest.fn(),
  inTransaction: jest.fn(() => true),
};

jest.mock('mongoose', () => ({
  startSession: jest.fn(async () => mockSession),
  Types: {
    ObjectId: Object.assign(
      jest.fn((v) => v),
      { isValid: () => true }
    ),
  },
}));

const mockChain = (result) => {
  const chain = {};
  ['setOptions', 'populate', 'select', 'lean'].forEach((m) => {
    chain[m] = jest.fn(() => chain);
  });
  chain.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return chain;
};

jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/salePayment/salePayment.model', () => ({ SalePayment: {} }));
jest.mock('../../../src/modules/saleReturn/saleReturn.model', () => ({ SaleReturn: { exists: jest.fn() } }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: {} }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: {} }));
jest.mock('../../../src/modules/product/product.model', () => ({ Product: {} }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: {} }));
jest.mock('../../../src/models/site.model', () => ({ Site: {} }));
jest.mock('../../../src/modules/paymentTerm/paymentTerm.model', () => ({ PaymentTerm: {} }));
jest.mock('../../../src/modules/pendingChange/pendingChange.model', () => ({ PendingChange: {} }));
jest.mock('../../../src/modules/pendingChange/pendingChange.service', () => ({}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getAccountMappingByKey: jest.fn() }));
jest.mock('../../../src/modules/journal/journal.service', () => ({
  voidJournalTransaction: jest.fn(),
  createJournalTransaction: jest.fn(),
}));
jest.mock('../../../src/modules/medias', () => ({}));
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({ assertPostableAccounts: jest.fn() }));
jest.mock('../../../src/config/config', () => ({}));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const { Sale } = require('../../../src/modules/sale/sale.model');
const { SaleReturn } = require('../../../src/modules/saleReturn/saleReturn.model');
const settingService = require('../../../src/modules/setting/setting.service');
const journalService = require('../../../src/modules/journal/journal.service');
const logger = require('../../../src/config/logger');
const { voidSaleById } = require('../../../src/modules/sale/sale.service');

const makeSale = (overrides = {}) => ({
  _id: 'sale1',
  site: 'site1',
  transactionNumber: 'INV-1',
  status: 'SENT',
  paidAmount: 0,
  lateFeeAmount: 0,
  remainingAmount: 1000,
  items: [{ journalTransaction: 'j1' }, { journalTransaction: { _id: 'j2' } }, {}],
  save: jest.fn().mockResolvedValue(),
  ...overrides,
});

const givenSale = (sale) => Sale.findOne.mockReturnValue(mockChain(sale));

// `exists` is awaited directly outside the transaction and with `.session(...)` inside it
const existsReturning = (value) => {
  const query = Promise.resolve(value);
  query.session = () => Promise.resolve(value);
  return query;
};

describe('voidSaleById', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession.inTransaction.mockReturnValue(true);
    journalService.voidJournalTransaction.mockResolvedValue({});
    journalService.createJournalTransaction.mockResolvedValue({});
    SaleReturn.exists.mockImplementation(() => existsReturning(null));
  });

  test('refuses to void an invoice that has a posted return, and touches nothing', async () => {
    givenSale(makeSale());
    SaleReturn.exists.mockImplementation(() => existsReturning({ _id: 'ret1' }));

    await expect(voidSaleById('sale1', 'site1', 'user1')).rejects.toThrow(/retur/i);

    expect(SaleReturn.exists).toHaveBeenCalledWith({ site: 'site1', sale: 'sale1', status: 'POSTED' });
    expect(journalService.voidJournalTransaction).not.toHaveBeenCalled();
    expect(mockSession.commitTransaction).not.toHaveBeenCalled();
  });

  test('a return posted after the first check is refused inside the transaction', async () => {
    givenSale(makeSale());
    // not there at the first check, there once the transaction runs
    SaleReturn.exists.mockImplementationOnce(() => existsReturning(null));
    SaleReturn.exists.mockImplementationOnce(() => existsReturning({ _id: 'ret1' }));

    await expect(voidSaleById('sale1', 'site1', 'user1')).rejects.toThrow(/retur/i);

    expect(journalService.voidJournalTransaction).not.toHaveBeenCalled();
    expect(mockSession.commitTransaction).not.toHaveBeenCalled();
    expect(mockSession.abortTransaction).toHaveBeenCalled();
  });

  test('voids every item journal in one session, then saves the status and commits', async () => {
    const sale = makeSale();
    givenSale(sale);

    const result = await voidSaleById('sale1', 'site1', 'user1');

    expect(result.status).toBe('VOID');
    expect(result.remainingAmount).toBe(0);
    expect(journalService.voidJournalTransaction).toHaveBeenCalledTimes(2);
    expect(journalService.voidJournalTransaction).toHaveBeenCalledWith('j1', 'user1', {
      session: mockSession,
      bypassSourceBlock: true,
    });
    expect(journalService.voidJournalTransaction).toHaveBeenCalledWith('j2', 'user1', {
      session: mockSession,
      bypassSourceBlock: true,
    });
    expect(sale.save).toHaveBeenCalledWith({ session: mockSession });
    expect(mockSession.commitTransaction).toHaveBeenCalled();
    expect(mockSession.abortTransaction).not.toHaveBeenCalled();
    expect(mockSession.endSession).toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('Sale voided'), expect.anything());
  });

  test('a failing journal void aborts everything and the sale is not saved as VOID', async () => {
    const sale = makeSale();
    givenSale(sale);
    journalService.voidJournalTransaction
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('Jurnal sudah direkonsiliasi'));

    await expect(voidSaleById('sale1', 'site1', 'user1')).rejects.toThrow('Jurnal sudah direkonsiliasi');

    expect(sale.save).not.toHaveBeenCalled();
    expect(sale.status).toBe('SENT');
    expect(sale.remainingAmount).toBe(1000);
    expect(mockSession.abortTransaction).toHaveBeenCalled();
    expect(mockSession.commitTransaction).not.toHaveBeenCalled();
    expect(mockSession.endSession).toHaveBeenCalled();
  });

  test('posts the late fee reversal inside the same session', async () => {
    const sale = makeSale({ lateFeeAmount: 50 });
    givenSale(sale);
    settingService.getAccountMappingByKey.mockImplementation(async (site, key) => ({ account: `acc-${key}` }));

    await voidSaleById('sale1', 'site1', 'user1');

    expect(journalService.createJournalTransaction).toHaveBeenCalledTimes(1);
    const [data, session, by] = journalService.createJournalTransaction.mock.calls[0];
    expect(session).toBe(mockSession);
    expect(by).toBe('user1');
    expect(data.transactionDetail).toEqual([
      expect.objectContaining({ account: 'acc-late_fee_revenue', debit: 50, credit: 0 }),
      expect.objectContaining({ account: 'acc-late_fee_receivable', debit: 0, credit: 50 }),
    ]);
  });

  test('a failing late fee reversal aborts the void', async () => {
    const sale = makeSale({ lateFeeAmount: 50 });
    givenSale(sale);
    settingService.getAccountMappingByKey.mockResolvedValue({ account: 'acc' });
    journalService.createJournalTransaction.mockRejectedValue(new Error('Akun tidak bisa diposting'));

    await expect(voidSaleById('sale1', 'site1', 'user1')).rejects.toThrow('Akun tidak bisa diposting');

    expect(sale.save).not.toHaveBeenCalled();
    expect(sale.status).toBe('SENT');
    expect(mockSession.abortTransaction).toHaveBeenCalled();
  });

  test('missing late fee mappings only warn; the void still completes', async () => {
    const sale = makeSale({ lateFeeAmount: 50 });
    givenSale(sale);
    settingService.getAccountMappingByKey.mockResolvedValue(null);

    const result = await voidSaleById('sale1', 'site1', 'user1');

    expect(result.status).toBe('VOID');
    expect(journalService.createJournalTransaction).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  test('a sale with payments is rejected before anything is written', async () => {
    const sale = makeSale({ paidAmount: 10 });
    givenSale(sale);

    await expect(voidSaleById('sale1', 'site1', 'user1')).rejects.toThrow('has payments');

    expect(journalService.voidJournalTransaction).not.toHaveBeenCalled();
    expect(sale.save).not.toHaveBeenCalled();
  });

  test('an already voided sale is rejected', async () => {
    givenSale(makeSale({ status: 'VOID' }));
    await expect(voidSaleById('sale1', 'site1', 'user1')).rejects.toThrow('already voided');
    expect(journalService.voidJournalTransaction).not.toHaveBeenCalled();
  });

  test('a sale created through the API cannot be voided by a user', async () => {
    givenSale(makeSale({ createdByApi: true }));
    await expect(voidSaleById('sale1', 'site1', 'user1')).rejects.toThrow('integrasi API');
    expect(journalService.voidJournalTransaction).not.toHaveBeenCalled();
  });
});
