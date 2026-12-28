/* eslint-disable global-require */
// Isolate the real service and uniqueness guard from all DB/network dependencies.
[
  '../../../src/modules/product/product.model',
  '../../../src/modules/medias',
  '../../../src/modules/purchaseBill/purchaseBill.credit',
  '../../../src/modules/purchaseOrder/purchaseOrder.model',
  '../../../src/modules/purchaseOrder/purchaseOrder.service',
  '../../../src/modules/goodsReceipt/goodsReceipt.model',
  '../../../src/modules/paymentTerm/paymentTerm.service',
  '../../../src/modules/paymentTerm/paymentTerm.model',
  '../../../src/modules/purchase/purchaseAccounts',
  '../../../src/modules/journal/journal.model',
  '../../../src/modules/journal/journalDetail.model',
  '../../../src/modules/approval/approval.engine',
  '../../../src/modules/setting/setting.service',
  '../../../src/modules/purchase/purchase.journals',
  '../../../src/modules/tax/tax.model',
  '../../../src/modules/tag/tag.model',
  '../../../src/modules/purchaseOrder/purchaseOrderPriceChange.model',
  '../../../src/modules/purchaseOrder/purchaseOrder.priceChange',
].forEach((moduleName) => jest.doMock(moduleName, () => ({})));

jest.mock('mongoose', () => ({ startSession: jest.fn() }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({
  PurchaseBill: { findOne: jest.fn(), create: jest.fn() },
}));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.invoiceLock.model', () => ({
  PurchaseBillInvoiceLock: { updateOne: jest.fn() },
}));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/purchase/purchaseNumber', () => ({ generatePurchaseNumber: jest.fn() }));
jest.mock('../../../src/modules/journal/journal.service', () => ({ createJournalTransaction: jest.fn() }));
jest.mock('../../../src/modules/purchase/purchase.common', () => ({
  assertStatus: jest.fn(),
  assertAccountInSite: jest.fn(),
  assertItemReferences: jest.fn(),
  getSupplier: jest.fn(),
  getPrecision: jest.fn(async () => 3),
  priceDocument: jest.fn(),
}));

const mongoose = require('mongoose');
const { PurchaseBill } = require('../../../src/modules/purchaseBill/purchaseBill.model');
const { PurchaseBillInvoiceLock } = require('../../../src/modules/purchaseBill/purchaseBill.invoiceLock.model');
const { Contact } = require('../../../src/modules/contact/contact.model');
const { generatePurchaseNumber } = require('../../../src/modules/purchase/purchaseNumber');
const journal = require('../../../src/modules/journal/journal.service');
const common = require('../../../src/modules/purchase/purchase.common');
const service = require('../../../src/modules/purchaseBill/purchaseBill.service');

const site = 'site-a';
const actor = { id: 'actor-a' };
const item = { account: 'account-a', description: 'Pembelian', quantity: 1, unitPrice: 100 };
const request = {
  source: 'MANUAL',
  vendor: 'vendor-08',
  vendorInvoiceNumber: 'RETEST-VND-1',
  vendorInvoiceTotal: 100,
  transactionDate: '2026-12-01',
  dueDate: '2026-12-28',
  items: [item],
};
let bill;
let duplicate;
let session;

const query = (result) => {
  const chain = { select: () => chain, setOptions: () => chain, session: async () => result };
  return chain;
};

beforeEach(() => {
  jest.clearAllMocks();
  duplicate = { transactionNumber: 'FKT/2026/12/0043' };
  bill = {
    ...request,
    _id: 'bill-0044',
    site,
    status: 'DRAFT',
    taxAmount: 0,
    variances: [],
    purchaseOrders: [],
    attachments: ['vendor-file'],
    attachmentKinds: [{ media: 'vendor-file', kind: 'VENDOR_INVOICE' }],
    items: [{ ...item, toObject: () => ({ ...item }) }],
    save: jest.fn(),
  };
  session = {
    startTransaction: jest.fn(),
    withTransaction: jest.fn(async (callback) => callback()),
    commitTransaction: jest.fn(),
    abortTransaction: jest.fn(),
    endSession: jest.fn(),
  };
  mongoose.startSession.mockResolvedValue(session);
  PurchaseBillInvoiceLock.updateOne.mockResolvedValue({});
  PurchaseBill.findOne.mockImplementation((filter) => query(typeof filter._id === 'string' ? bill : duplicate));
  PurchaseBill.create.mockImplementation(async ([data]) => [{ ...bill, ...data }]);
  Contact.findOne.mockImplementation(() => query({ _id: 'vendor-08' }));
  generatePurchaseNumber.mockResolvedValue('FKT/2026/12/0044');
  common.priceDocument.mockImplementation(async (data) => ({ ...data, total: 100, finalAmount: 100 }));
});

test.each([false, true])('create with post=%p rejects a duplicate before saving or posting', async (post) => {
  await expect(service.createPurchaseBill({ ...request, post }, site, actor)).rejects.toMatchObject({ statusCode: 409 });
  expect(PurchaseBill.create).not.toHaveBeenCalled();
  expect(generatePurchaseNumber).not.toHaveBeenCalled();
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalledTimes(1);
});

test('changing a draft number rejects the duplicate before changing totals or saving', async () => {
  bill.vendorInvoiceNumber = 'PREVIOUS';
  await expect(
    service.updatePurchaseBill(bill._id, { vendorInvoiceNumber: ' retest-vnd-1 ' }, site, actor.id)
  ).rejects.toMatchObject({
    statusCode: 409,
  });
  expect(bill.vendorInvoiceNumber).toBe('PREVIOUS');
  expect(common.priceDocument).not.toHaveBeenCalled();
  expect(bill.save).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
});

test.each([{ memo: 'Updated note' }, { vendorInvoiceNumber: ' retest-vnd-1 ' }])(
  'an unchanged legacy identity can still be saved with %p',
  async (changes) => {
    await expect(service.updatePurchaseBill(bill._id, changes, site, actor.id)).resolves.toMatchObject(changes);
    expect(PurchaseBillInvoiceLock.updateOne).not.toHaveBeenCalled();
    expect(bill.save).toHaveBeenCalledWith({ session });
    expect(bill.vendorInvoiceTotal).toBe(100);
    expect(session.commitTransaction).toHaveBeenCalledTimes(1);
  }
);

test('verify rechecks legacy drafts and rejects a duplicate before any journal is posted', async () => {
  await expect(service.verifyPurchaseBill(bill._id, {}, site, actor)).rejects.toMatchObject({ statusCode: 409 });
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
  expect(bill.save).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
  expect(session.commitTransaction).not.toHaveBeenCalled();
});

test('missing vendor/tax invoice files retain their field errors before duplicate validation', async () => {
  bill.attachmentKinds = [];
  bill.taxAmount = 11;
  await expect(service.verifyPurchaseBill(bill._id, {}, site, actor)).rejects.toMatchObject({
    statusCode: 400,
    data: [
      { field: 'vendorInvoiceFile', message: expect.any(String) },
      { field: 'taxInvoiceFile', message: expect.any(String) },
    ],
  });
  expect(PurchaseBillInvoiceLock.updateOne).not.toHaveBeenCalled();
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
});

test('successful create keeps idempotent replay ahead of the uniqueness check', async () => {
  duplicate = null;
  const data = { ...request, idempotencyKey: 'test-replay' };
  const created = await service.createPurchaseBill(data, site, actor);
  PurchaseBill.findOne.mockImplementation((filter) => query(filter.idempotencyKey ? created : duplicate));
  PurchaseBillInvoiceLock.updateOne.mockClear();
  await expect(service.createPurchaseBill(data, site, actor)).resolves.toBe(created);
  expect(PurchaseBill.create).toHaveBeenCalledTimes(1);
  expect(PurchaseBillInvoiceLock.updateOne).not.toHaveBeenCalled();
});
