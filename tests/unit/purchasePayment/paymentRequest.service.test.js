jest.mock('mongoose', () => ({ startSession: jest.fn(), Types: { ObjectId: jest.fn() } }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/modules/purchasePayment/paymentRequest.model', () => ({
  PurchasePaymentRequest: { findOne: jest.fn(), create: jest.fn(), aggregate: jest.fn() },
}));
jest.mock('../../../src/modules/purchasePayment/purchasePayment.model', () => ({ PurchasePayment: {} }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchaseOrder/purchaseOrder.model', () => ({ PurchaseOrder: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchaseActivity/purchaseActivity.service', () => ({ record: jest.fn() }));
jest.mock('../../../src/modules/purchase/purchaseNumber', () => ({ generatePurchaseNumber: jest.fn() }));
jest.mock('../../../src/modules/approval/approval.service', () => ({ getPlanFor: jest.fn() }));
jest.mock('../../../src/modules/approval/approval.engine', () => ({ submitForApproval: jest.fn() }));
jest.mock('../../../src/modules/purchase/purchase.common', () => ({
  assertStatus: jest.fn(),
  assertComplete: jest.fn(),
  getSupplier: jest.fn(),
}));
jest.mock('../../../src/modules/purchase/purchase.refs', () => ({}));
jest.mock('../../../src/modules/medias', () => ({}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn(async () => 3) }));
jest.mock('../../../src/modules/purchasePayment/paymentRequest.funding', () => ({
  getFundingAccount: jest.fn(),
  assertFundingAvailable: jest.fn(() => ({ balance: 1000 })),
  resolveFundingTransfers: jest.fn(async () => []),
}));
jest.mock('../../../src/modules/saleReturn/saleReturn.refundFlow', () => ({}));

const mongoose = require('mongoose');
const { PurchasePaymentRequest } = require('../../../src/modules/purchasePayment/paymentRequest.model');
const { PurchaseBill } = require('../../../src/modules/purchaseBill/purchaseBill.model');
const { PurchaseOrder } = require('../../../src/modules/purchaseOrder/purchaseOrder.model');
const { Contact } = require('../../../src/modules/contact/contact.model');
const engine = require('../../../src/modules/approval/approval.engine');
const service = require('../../../src/modules/purchasePayment/paymentRequest.service');
const {
  createPaymentRequest,
  updatePaymentRequest,
} = require('../../../src/modules/purchasePayment/paymentRequest.validations');

const bill = (overrides = {}) => ({
  _id: 'bill-1',
  vendor: 'vendor-1',
  transactionNumber: 'FKT/2026/12/0045',
  transactionDate: new Date('2026-12-20T00:00:00Z'),
  dueDate: new Date('2026-12-30T00:00:00Z'),
  status: 'VERIFIED',
  remainingAmount: 100,
  ...overrides,
});
const payload = (overrides = {}) => ({
  kind: 'SETTLEMENT',
  transactionDate: new Date('2026-12-21T00:00:00Z'),
  paymentSchedule: new Date('2026-12-22T00:00:00Z'),
  items: [{ bill: 'bill-1', amount: 100 }],
  ...overrides,
});
let doc;
let session;

beforeEach(() => {
  jest.clearAllMocks();
  session = {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    abortTransaction: jest.fn(),
    endSession: jest.fn(),
  };
  mongoose.startSession.mockResolvedValue(session);
  doc = {
    ...payload(),
    _id: 'request-1',
    status: 'DRAFT',
    vendor: 'vendor-1',
    vendors: ['vendor-1'],
    amount: 100,
    depositAccount: 'bank-1',
    save: jest.fn(),
  };
  PurchasePaymentRequest.findOne.mockReturnValue({ session: jest.fn(async () => doc) });
  PurchasePaymentRequest.aggregate.mockReturnValue({ session: jest.fn(async () => []) });
  PurchasePaymentRequest.create.mockImplementation(async ([data]) => [{ ...data, _id: 'created' }]);
  PurchaseBill.find.mockReturnValue({ session: jest.fn(async () => [bill()]) });
  Contact.find.mockReturnValue({
    setOptions: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    lean: jest.fn(async () => [{ _id: 'vendor-1', bankAccounts: [{ accountNumber: '123' }] }]),
  });
});

describe('PR transfer schedule', () => {
  test('creation rejects a schedule earlier than any selected invoice, across vendors', async () => {
    PurchaseBill.find.mockReturnValue({
      session: jest.fn(async () => [bill(), bill({ _id: 'bill-2', vendor: 'vendor-2', transactionDate: '2026-12-23' })]),
    });
    await expect(
      service.createPaymentRequest(payload({ items: [{ bill: 'bill-1' }, { bill: 'bill-2' }] }), 'site', 'actor')
    ).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/Jadwal.*sebelum tanggal faktur/) });
    expect(PurchasePaymentRequest.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['same Jakarta date', '2026-12-19T17:00:00Z'],
    ['future plan', '2099-01-01T00:00:00Z'],
    ['draft without a schedule', undefined],
  ])('accepts %s while keeping the vendor due date separate', async (label, paymentSchedule) => {
    const dueDate = new Date('2026-12-18');
    const created = await service.createPaymentRequest(payload({ paymentSchedule, dueDate }), 'site', 'actor');
    expect(created.paymentSchedule).toEqual(paymentSchedule || null);
    expect(created.dueDate).toEqual(dueDate);
    expect(session.commitTransaction).toHaveBeenCalledTimes(1);
  });

  test('creation defaults dueDate to the invoice due date, not the transfer schedule', async () => {
    const created = await service.createPaymentRequest(payload(), 'site', 'actor');
    expect(created.dueDate).toEqual(bill().dueDate);
    expect(created.paymentSchedule).toEqual(payload().paymentSchedule);
  });

  test('editing the transfer schedule checks existing invoices', async () => {
    await expect(
      service.updatePaymentRequest(doc._id, { paymentSchedule: new Date('2026-12-19') }, 'site', 'actor')
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(doc.save).not.toHaveBeenCalled();
  });

  test('changing invoices rechecks the retained transfer schedule', async () => {
    PurchaseBill.find.mockReturnValue({
      session: jest.fn(async () => [bill({ _id: 'bill-2', transactionDate: '2026-12-23' })]),
    });
    await expect(
      service.updatePaymentRequest(doc._id, { items: [{ bill: 'bill-2', amount: 100 }] }, 'site', 'actor')
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(doc.save).not.toHaveBeenCalled();
  });

  test('accepts correcting both invoices and schedule together', async () => {
    PurchaseBill.find.mockReturnValue({
      session: jest.fn(async () => [bill({ _id: 'bill-2', transactionDate: '2026-12-23' })]),
    });
    await service.updatePaymentRequest(
      doc._id,
      { items: [{ bill: 'bill-2', amount: 100 }], paymentSchedule: new Date('2026-12-23') },
      'site',
      'actor'
    );
    expect(doc.items).toEqual([{ bill: 'bill-2', amount: 100, vendor: 'vendor-1' }]);
    expect(doc.save).toHaveBeenCalledWith({ session });
  });

  test('submission rechecks dates of drafts saved before the guard existed', async () => {
    doc.paymentSchedule = new Date('2026-12-19');
    await expect(service.submitPaymentRequest(doc._id, 'site', 'actor')).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/Jadwal.*sebelum tanggal faktur/),
    });
    expect(engine.submitForApproval).not.toHaveBeenCalled();
    expect(doc.save).not.toHaveBeenCalled();
  });

  test('a valid scheduled request still enters approval', async () => {
    await service.submitPaymentRequest(doc._id, 'site', 'actor');
    expect(engine.submitForApproval).toHaveBeenCalledTimes(1);
    expect(doc.status).toBe('PENDING_APPROVAL');
    expect(doc.save).toHaveBeenCalledTimes(1);
  });
});

describe('empty invoice selection', () => {
  test('an old empty request cannot enter approval even with funding and a vendor', async () => {
    doc.items = [];
    doc.amount = 0;
    await expect(service.submitPaymentRequest(doc._id, 'site', 'actor')).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/Pilih minimal satu faktur/),
    });
    expect(engine.submitForApproval).not.toHaveBeenCalled();
    expect(doc.save).not.toHaveBeenCalled();
  });

  test('create and update HTTP contracts already reject an empty bill list', () => {
    expect(createPaymentRequest.body.validate(payload({ items: [] })).error).toBeDefined();
    expect(updatePaymentRequest.body.validate({ items: [] }).error).toBeDefined();
  });

  test('raw DP still requires a PO in the HTTP contract', () => {
    expect(createPaymentRequest.body.validate({ kind: 'DP', transactionDate: '2026-12-20' }).error).toBeDefined();
  });

  test('new raw DP requests remain blocked for legacy orders', async () => {
    PurchaseOrder.findOne.mockReturnValue({
      session: jest.fn(async () => ({ _id: 'order-1', advanceAmount: 100, items: [] })),
    });
    await expect(
      service.createPaymentRequest({ kind: 'DP', purchaseOrder: 'order-1', amount: 100 }, 'site', 'actor')
    ).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/wajib dicatat sebagai faktur/) });
    expect(PurchasePaymentRequest.create).not.toHaveBeenCalled();
  });

  test('billed partial DP still requires settlement of its invoice', async () => {
    PurchaseOrder.findOne.mockReturnValue({
      session: jest.fn(async () => ({
        _id: 'order-1',
        advanceAmount: 100,
        items: [{ _id: 'advance-1', schedule: { kind: 'ADVANCE' } }],
      })),
    });
    PurchaseBill.find.mockReturnValue({
      setOptions: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      session: jest.fn().mockReturnThis(),
      lean: jest.fn(async () => [bill()]),
    });
    await expect(
      service.createPaymentRequest({ kind: 'DP', purchaseOrder: 'order-1', amount: 100 }, 'site', 'actor')
    ).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/0045.*SETTLEMENT/) });
    expect(PurchasePaymentRequest.create).not.toHaveBeenCalled();
  });
});
