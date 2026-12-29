/* eslint-disable global-require */
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn(async () => 3) }));
jest.mock('../../../src/modules/companyProfile/companyProfile.service', () => ({
  getCompanyForDocuments: jest.fn(async () => ({ name: 'Demo' })),
}));
jest.mock('../../../src/modules/purchaseRequest/purchaseRequest.service', () => ({ getPurchaseRequests: jest.fn() }));
jest.mock('../../../src/modules/purchaseOrder/purchaseOrder.service', () => ({ getPurchaseOrders: jest.fn() }));
jest.mock('../../../src/modules/goodsReceipt/goodsReceipt.service', () => ({ getGoodsReceipts: jest.fn() }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.service', () => ({ getPurchaseBills: jest.fn() }));
jest.mock('../../../src/modules/purchasePayment/paymentRequest.service', () => ({ getPaymentRequests: jest.fn() }));
jest.mock('../../../src/modules/purchaseReturn/purchaseReturn.service', () => ({ getPurchaseReturns: jest.fn() }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.expense.service', () => ({ getExpenses: jest.fn() }));
jest.mock('../../../src/modules/purchasePayment/purchasePayment.service', () => ({ getPurchasePayments: jest.fn() }));
jest.mock('../../../src/modules/purchasePayment/purchasePayment.model', () => ({ PurchasePayment: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchase/purchase.list.export', () => ({
  toXlsx: jest.fn(async () => Buffer.from('xlsx')),
  toCsv: jest.fn(async () => Buffer.from('csv')),
  toPdf: jest.fn(async () => Buffer.from('pdf')),
}));

const settings = require('../../../src/modules/setting/setting.service');
const { exportPurchaseList, canReadPrices } = require('../../../src/modules/purchase/purchase.list.service');
const builders = require('../../../src/modules/purchase/purchase.list.export');
const { queryList } = require('../../../src/modules/purchase/purchase.listQuery');
const { PurchasePayment } = require('../../../src/modules/purchasePayment/purchasePayment.model');
const { MENU } = require('../../../src/constant/roles');
const requestService = require('../../../src/modules/purchaseRequest/purchaseRequest.service');
const readers = [
  ['requests', requestService.getPurchaseRequests],
  ['orders', require('../../../src/modules/purchaseOrder/purchaseOrder.service').getPurchaseOrders],
  ['receipts', require('../../../src/modules/goodsReceipt/goodsReceipt.service').getGoodsReceipts],
  ['bills', require('../../../src/modules/purchaseBill/purchaseBill.service').getPurchaseBills],
  ['payments', require('../../../src/modules/purchasePayment/paymentRequest.service').getPaymentRequests],
];

const rights = (entries) => ({
  mergedPermissions: entries.map(([menuId, rightsOfMenu]) => ({
    menu: { menuId },
    read: rightsOfMenu.r,
    create: rightsOfMenu.c,
    update: rightsOfMenu.u,
    delete: rightsOfMenu.d,
  })),
});
const actor = rights([[MENU.PURCHASE_FPPBJ, { r: true }]]);

beforeEach(() => {
  jest.clearAllMocks();
  readers.forEach(([, reader]) =>
    reader.mockResolvedValue({
      results: [{ id: 'one', transactionNumber: 'DOC-1', transactionDate: '2026-11-03', status: 'APPROVED', amount: 10 }],
    })
  );
  const chain = {};
  ['setOptions', 'select', 'populate', 'sort'].forEach((key) => {
    chain[key] = jest.fn(() => chain);
  });
  chain.lean = jest.fn(async () => []);
  PurchasePayment.find.mockReturnValue(chain);
});

test.each(readers)('%s exports all matches while preserving filters and resolving precision once', async (kind, reader) => {
  const query = {
    format: 'csv',
    search: 'DOC',
    status: 'APPROVED',
    startDate: '2026-01-01',
    sortBy: 'transactionNumber',
    sortOrder: 'asc',
    page: 9,
    limit: 1,
  };
  const result = await exportPurchaseList(kind, 'site-a', query, actor);
  const args = [
    'site-a',
    { search: 'DOC', status: 'APPROVED', startDate: '2026-01-01', sortBy: 'transactionNumber', sortOrder: 'asc' },
  ];
  if (kind === 'requests') args.push(actor);
  args.push({ all: true, precision: 3 });
  expect(reader).toHaveBeenCalledWith(...args);
  expect(settings.getDecimalPrecision).toHaveBeenCalledTimes(1);
  expect(result.buffer.toString()).toBe('csv');
  expect(builders.toCsv).toHaveBeenCalledWith(expect.objectContaining({ precision: 3, count: 1 }), { name: 'Demo' });
  expect(query.page).toBe(9);
});

test('empty filtered list refuses export before rendering or loading company', async () => {
  requestService.getPurchaseRequests.mockResolvedValue({ results: [] });
  await expect(exportPurchaseList('requests', 'site-a', {}, actor)).rejects.toMatchObject({ statusCode: 400 });
  expect(builders.toXlsx).not.toHaveBeenCalled();
});

test('bill export forwards multiple selected tags and every active scope without pagination', async () => {
  const reader = require('../../../src/modules/purchaseBill/purchaseBill.service').getPurchaseBills;
  const filters = {
    tag: ['507f1f77bcf86cd799439011', '507f1f77bcf86cd799439012'],
    vendor: 'vendor-a',
    search: 'Vendor',
    status: ['VERIFIED', 'PARTIAL_PAID'],
    displayStatus: 'OVERDUE',
    purchaseOrder: 'order-a',
    goodsReceipt: 'receipt-a',
    source: 'RECEIPT',
    period: 'custom',
    startDate: '2026-12-01',
    endDate: '2026-12-28',
    sortBy: 'transactionNumber',
    sortOrder: 'asc',
  };
  await exportPurchaseList('bills', 'site-a', { ...filters, format: 'csv', page: 5, limit: 1 }, actor);
  expect(reader).toHaveBeenCalledWith('site-a', filters, { all: true, precision: 3 });
  expect(settings.getDecimalPrecision).toHaveBeenCalledTimes(1);
});

test('PR export loads voucher approval context before choosing its label', async () => {
  await exportPurchaseList('payments', 'site-a', { format: 'csv' }, actor);
  expect(PurchasePayment.find.mock.results[0].value.select).toHaveBeenCalledWith(
    expect.stringContaining('approvalRequired')
  );
});

test.each(['returns', 'vouchers'])(
  '%s exports use the same filters and selected period with site precision',
  async (kind) => {
    const exportReaders = {
      returns: require('../../../src/modules/purchaseReturn/purchaseReturn.service').getPurchaseReturns,
      vouchers: require('../../../src/modules/purchasePayment/purchasePayment.service').getPurchasePayments,
      expenses: require('../../../src/modules/purchaseBill/purchaseBill.expense.service').getExpenses,
    };
    const reader = exportReaders[kind];
    const documents = [
      {
        transactionNumber: 'DOC-1',
        transactionDate: '2025-06-12',
        finalAmount: 1.2345,
        total: 1.2345,
        remainingAmount: 1.2345,
      },
    ];
    reader.mockResolvedValue(kind === 'expenses' ? { items: documents } : { results: documents });
    await exportPurchaseList(
      kind,
      'site-a',
      { period: 'custom', startDate: '2025-01-01', endDate: '2025-12-31', format: 'csv', page: 5, limit: 1 },
      actor
    );
    expect(reader.mock.calls[0][0]).toBe('site-a');
    expect(reader.mock.calls[0][1]).toEqual({ period: 'custom', startDate: '2025-01-01', endDate: '2025-12-31' });
    expect(reader.mock.calls[0].slice(-1)[0]).toEqual({ all: true, precision: 3 });
    expect(builders.toCsv).toHaveBeenCalledWith(
      expect.objectContaining({ period: '2025-01-01 s.d. 2025-12-31', precision: 3 }),
      { name: 'Demo' }
    );
  }
);

test('warehouse parent read plus receipt CRUD do not grant prices', () => {
  expect(
    canReadPrices(
      rights([
        [MENU.PURCHASE, { r: true }],
        [MENU.PURCHASE_RECEIPT, { r: true, c: true, u: true, d: true }],
      ])
    )
  ).toBe(false);
  expect(canReadPrices(rights([[MENU.PURCHASE, { r: true, u: true }]]))).toBe(true);
  expect(canReadPrices(rights([[MENU.PURCHASE_PAYMENT, { r: true }]]))).toBe(true);
  expect(canReadPrices({ role: 'superadmin' })).toBe(true);
});

test('all-match query retains the original scope and never applies skip or limit', async () => {
  const results = Array.from({ length: 121 }, (_, i) => ({ id: i }));
  const exec = jest.fn(async () => results);
  const sort = jest.fn(() => ({ exec }));
  const Model = { find: jest.fn(() => ({ sort })), paginate: jest.fn() };
  const filter = { site: 'site-a', requester: 'only-my-user', status: { $in: ['SUBMITTED'] } };
  const options = { sortBy: 'transactionNumber:asc', page: 12, limit: 1, autopopulate: true };
  expect((await queryList(Model, filter, options, true)).results).toHaveLength(121);
  expect(Model.find).toHaveBeenCalledWith(filter, {}, { autopopulate: true });
  expect(Model.paginate).not.toHaveBeenCalled();
  await queryList(Model, filter, options);
  expect(Model.paginate).toHaveBeenCalledWith(filter, options);
});
