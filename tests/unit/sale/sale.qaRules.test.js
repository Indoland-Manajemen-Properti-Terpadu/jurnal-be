jest.mock('../../../src/modules/companyProfile/companyProfile.service', () => ({ getCompanyForDocuments: jest.fn() }));
jest.mock('../../../src/modules/agingReport/agingReport.service', () => ({ getSnapshot: jest.fn() }));
/* QA notes on sales: invoice number, zero total, tax account, status counts. Every collaborator is mocked
   because mongoose cannot load under Jest 26 on this Node. */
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
  ['setOptions', 'populate', 'select', 'lean', 'sort', 'skip', 'limit'].forEach((m) => {
    chain[m] = jest.fn(() => chain);
  });
  chain.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return chain;
};

jest.mock('../../../src/modules/sale/sale.model', () => ({
  Sale: { find: jest.fn(), findOne: jest.fn(), countDocuments: jest.fn() },
}));
jest.mock('../../../src/modules/salePayment/salePayment.model', () => ({ SalePayment: { aggregate: jest.fn() } }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { findById: jest.fn() } }));
jest.mock('../../../src/modules/product/product.model', () => ({ Product: {} }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: {} }));
jest.mock('../../../src/models/site.model', () => ({ Site: {} }));
jest.mock('../../../src/modules/paymentTerm/paymentTerm.model', () => ({ PaymentTerm: {} }));
jest.mock('../../../src/modules/pendingChange/pendingChange.model', () => ({ PendingChange: {} }));
jest.mock('../../../src/modules/pendingChange/pendingChange.service', () => ({}));
jest.mock('../../../src/modules/setting/setting.service', () => ({
  getAccountMappingByKey: jest.fn(),
  generateNextNumber: jest.fn(),
}));
jest.mock('../../../src/modules/journal/journal.service', () => ({ createJournalTransaction: jest.fn() }));
jest.mock('../../../src/modules/medias', () => ({}));
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({ assertPostableAccounts: jest.fn() }));
jest.mock('../../../src/config/config', () => ({}));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const { Sale } = require('../../../src/modules/sale/sale.model');
const { SalePayment } = require('../../../src/modules/salePayment/salePayment.model');
const { Tax } = require('../../../src/modules/tax/tax.model');
const settingService = require('../../../src/modules/setting/setting.service');
const journalService = require('../../../src/modules/journal/journal.service');
const {
  sendSale,
  getSales,
  getSalesForExport,
  getStatusCounts,
  trySendInvoiceEmail,
} = require('../../../src/modules/sale/sale.service');
const { describeEmailError } = require('../../../src/modules/sale/sale.email');

// queued findOne results must not leak into the next test
beforeEach(() => Sale.findOne.mockReset());

const makeDraft = (overrides = {}) => ({
  _id: 'sale1',
  site: 'site1',
  transactionNumber: 'INV-1',
  status: 'DRAFT',
  total: 111,
  finalAmount: 111,
  paidAmount: 0,
  items: [{ tax: { _id: 'tax1' }, amount: 100, taxAmount: 11, product: { name: 'Sewa' } }],
  save: jest.fn().mockResolvedValue(),
  ...overrides,
});

/** first findOne = getSaleById, second = the number uniqueness check */
const givenSale = (sale, duplicate = null) =>
  Sale.findOne.mockReturnValueOnce(mockChain(sale)).mockReturnValueOnce(mockChain(duplicate));

const givenTax = (categoryID) =>
  Tax.find.mockReturnValue(
    mockChain([
      {
        _id: 'tax1',
        name: 'PPN 11%',
        salesAccount: { _id: 'acc-tax', accountNumber: '1-10004', name: 'BCA', category: { categoryID } },
      },
    ])
  );

describe('sendSale (issue a draft)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    settingService.getAccountMappingByKey.mockImplementation(async (site, key) => ({ account: `map-${key}` }));
    journalService.createJournalTransaction.mockResolvedValue({ _id: 'j1' });
  });

  test('credits the PPN to the account of the tax', async () => {
    givenSale(makeDraft());
    givenTax('KLL');

    await sendSale('sale1', 'site1', 'user1');

    const lines = journalService.createJournalTransaction.mock.calls[0][0].transactionDetail;
    expect(lines).toContainEqual(expect.objectContaining({ account: 'acc-tax', credit: 11 }));
    expect(mockSession.commitTransaction).toHaveBeenCalled();
  });

  test('rejects a tax whose sales account is a cash & bank account, nothing is posted', async () => {
    givenSale(makeDraft());
    givenTax('KB');

    await expect(sendSale('sale1', 'site1', 'user1')).rejects.toThrow('Pajak "PPN 11%" memakai akun penjualan 1-10004');

    expect(journalService.createJournalTransaction).not.toHaveBeenCalled();
    expect(mockSession.abortTransaction).toHaveBeenCalled();
  });

  test('rejects a draft with a total of 0', async () => {
    givenSale(makeDraft({ total: 0, finalAmount: 0 }));

    await expect(sendSale('sale1', 'site1', 'user1')).rejects.toThrow('Total faktur harus lebih dari 0');
    expect(journalService.createJournalTransaction).not.toHaveBeenCalled();
  });

  test('rejects a draft whose number is already used by another invoice', async () => {
    givenSale(makeDraft(), { _id: 'sale2', status: 'PAID' });

    await expect(sendSale('sale1', 'site1', 'user1')).rejects.toThrow('Nomor faktur INV-1 sudah dipakai');
    expect(journalService.createJournalTransaction).not.toHaveBeenCalled();
  });

  test('recipients from the send dialog are saved on an issued invoice', async () => {
    const sale = makeDraft({ status: 'SENT' });
    Sale.findOne.mockReturnValueOnce(mockChain(sale));

    await sendSale('sale1', 'site1', 'user1', { emails: ['a@b.id', ''] });

    expect(sale.emails).toEqual(['a@b.id']);
    expect(sale.save).toHaveBeenCalled();
  });
});

describe('getStatusCounts', () => {
  test('the "Terkirim" count includes void invoices, like the list of that tab', async () => {
    const byStatus = { DRAFT: 5, UNPAID: 1, PAID: 45, OVERDUE: 2715, VOID: 3 };
    Sale.countDocuments.mockImplementation(async ({ $and: [, filter] }) => {
      if (filter.status === 'DRAFT') return byStatus.DRAFT;
      if (filter.status === 'VOID') return byStatus.VOID;
      // the filter-only badges (Dibayar Sebagian, Diretur) are not part of `sent`
      if (filter.paidAmount || filter['items.returnedQty'] || (filter.$or && filter.$or[0].returnedAmount)) return 7;
      if (filter.$or) return byStatus.PAID;
      return filter.dueDate.$lt ? byStatus.OVERDUE : byStatus.UNPAID;
    });

    const counts = await getStatusCounts('site1');

    expect(counts.sent).toBe(2764);
    expect(counts.all).toBe(2769);
    expect(counts.PARTIAL_PAID).toBe(7);
    expect(counts.RETURNED).toBe(7);
  });
});

describe('sales list payment date (PRO-178)', () => {
  const paymentDate = new Date('2026-12-18T03:00:00.000Z');
  const saleRow = (id, fields = {}) => ({
    _id: { toString: () => id },
    toJSON: () => ({ id, transactionNumber: `INV-${id}`, ...fields }),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    Sale.countDocuments.mockResolvedValue(4);
    SalePayment.aggregate.mockResolvedValue([]);
  });

  test('returns paymentDate for paid and partially paid invoices, preserving the sale response fields', async () => {
    const paid = { status: 'PAID', externalId: 'proapps-123', displayStatus: { code: 'PAID', label: 'Lunas' } };
    const partial = { status: 'PARTIAL_PAID', isPartiallyPaid: true };
    Sale.find.mockReturnValue(
      mockChain([
        saleRow('paid', paid),
        saleRow('partial', partial),
        saleRow('unpaid', { status: 'SENT' }),
        saleRow('credit-only', { status: 'PAID' }),
      ])
    );
    SalePayment.aggregate.mockResolvedValue([
      { _id: { toString: () => 'partial' }, paymentDate },
      { _id: { toString: () => 'paid' }, paymentDate },
    ]);

    const result = await getSales('site1');

    expect(result.data).toEqual([
      { id: 'paid', transactionNumber: 'INV-paid', ...paid, paymentDate },
      { id: 'partial', transactionNumber: 'INV-partial', ...partial, paymentDate },
      { id: 'unpaid', transactionNumber: 'INV-unpaid', status: 'SENT', paymentDate: null },
      { id: 'credit-only', transactionNumber: 'INV-credit-only', status: 'PAID', paymentDate: null },
    ]);
    expect(JSON.parse(JSON.stringify(result)).data[0].paymentDate).toBe('2026-12-18T03:00:00.000Z');
  });

  test('exports the full filtered invoice list without loading unrelated details or payment dates', async () => {
    const rows = [{ transactionNumber: 'FQ/01' }];
    const query = mockChain(rows);
    Sale.find.mockReturnValue(query);
    const result = await getSalesForExport('site1', {
      paymentStatus: 'RETURNED',
      sortBy: 'transactionNumber',
      sortOrder: 'asc',
      page: 2,
      limit: 10,
    });
    expect(result).toEqual(rows);
    expect(Sale.find.mock.calls[0][0]).toMatchObject({
      deleted: false,
      $and: [expect.objectContaining({ $or: [{ returnedAmount: { $gt: 0 } }, { 'items.returnedQty': { $gt: 0 } }] })],
    });
    expect(query.sort).toHaveBeenCalledWith({ transactionNumber: 1, _id: 1 });
    expect(query.skip).not.toHaveBeenCalled();
    expect(query.limit).not.toHaveBeenCalled();
    expect(SalePayment.aggregate).not.toHaveBeenCalled();
    expect(Sale.countDocuments).not.toHaveBeenCalled();
  });

  test('loads the latest non-deleted payment date once for only this site and page', async () => {
    const rows = [saleRow('sale11'), saleRow('sale12')];
    const query = mockChain(rows);
    Sale.find.mockReturnValue(query);
    Sale.countDocuments.mockResolvedValue(25);

    const result = await getSales('site1', { customer: 'customer1', page: 2, limit: 10 });

    expect(query.skip).toHaveBeenCalledWith(10);
    expect(query.limit).toHaveBeenCalledWith(10);
    expect(SalePayment.aggregate).toHaveBeenCalledTimes(1);
    const [match, group] = SalePayment.aggregate.mock.calls[0][0];
    const { site } = Sale.find.mock.calls[0][0];
    expect(match.$match).toEqual({ site, sale: { $in: rows.map((sale) => sale._id) }, deleted: false });
    expect(match.$match.site).toBe(site);
    expect(group.$group).toEqual({ _id: '$sale', paymentDate: { $max: '$paymentDate' } });
    expect(result.pagination).toEqual({ total: 25, page: 2, limit: 10, totalPages: 3 });
  });

  test('reads dates again after cancellations, falling back to the remaining payment or null', async () => {
    Sale.find.mockReturnValue(mockChain([saleRow('paid', { status: 'PAID' })]));
    const earlierDate = new Date('2026-12-15T03:00:00.000Z');
    SalePayment.aggregate
      .mockResolvedValueOnce([{ _id: 'paid', paymentDate }])
      .mockResolvedValueOnce([{ _id: 'paid', paymentDate: earlierDate }])
      .mockResolvedValueOnce([]);

    expect((await getSales('site1')).data[0].paymentDate).toEqual(paymentDate);
    expect((await getSales('site1')).data[0].paymentDate).toEqual(earlierDate);
    expect((await getSales('site1')).data[0].paymentDate).toBeNull();
  });

  test('does not query payments for an empty page', async () => {
    Sale.find.mockReturnValue(mockChain([]));
    Sale.countDocuments.mockResolvedValue(0);

    const result = await getSales('site1');

    expect(result.data).toEqual([]);
    expect(SalePayment.aggregate).not.toHaveBeenCalled();
  });
});

describe('invoice email errors', () => {
  test('no recipient: says where to fill in the email', async () => {
    Sale.findOne.mockReturnValueOnce(mockChain(makeDraft({ status: 'SENT', emails: [], customer: null })));
    // eslint-disable-next-line global-require
    const { Contact } = require('../../../src/modules/contact/contact.model');
    Contact.findById = jest.fn(() => mockChain({ emails: [] }));

    const result = await trySendInvoiceEmail('sale1', 'site1');
    expect(result).toEqual({ emailSent: false, emailError: expect.stringContaining('Tidak ada alamat email penerima') });
  });

  test('SMTP not configured is reported as such, not as a missing customer email', async () => {
    Sale.findOne.mockReturnValueOnce(mockChain(makeDraft({ status: 'SENT', emails: ['a@b.id'] })));

    const result = await trySendInvoiceEmail('sale1', 'site1');
    expect(result.emailError).toContain('SMTP) belum dikonfigurasi');
  });

  test.each([
    [{ code: 'EAUTH', message: 'Invalid login' }, 'Login ke server email'],
    [{ code: 'ETIMEDOUT', message: 'timeout' }, 'tidak dapat dihubungi'],
    [{ code: 'EENVELOPE', message: 'x', rejected: ['x@y.id'] }, 'ditolak server email: x@y.id'],
    [{ responseCode: 550, response: '550 mailbox unavailable', message: 'x' }, '550 mailbox unavailable'],
    [{ message: 'boom' }, 'Email gagal dikirim: boom'],
    [{ statusCode: 400, message: 'pesan sendiri' }, 'pesan sendiri'],
  ])('describeEmailError %#', (error, expected) => {
    expect(describeEmailError(Object.assign(new Error(error.message), error))).toContain(expected);
  });
});
