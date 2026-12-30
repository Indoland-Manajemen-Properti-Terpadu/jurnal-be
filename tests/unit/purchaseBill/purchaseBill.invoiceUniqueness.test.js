jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.invoiceLock.model', () => ({
  PurchaseBillInvoiceLock: { updateOne: jest.fn() },
}));

const { PurchaseBill } = require('../../../src/modules/purchaseBill/purchaseBill.model');
const { PurchaseBillInvoiceLock } = require('../../../src/modules/purchaseBill/purchaseBill.invoiceLock.model');
const { assertUniqueVendorInvoice } = require('../../../src/modules/purchaseBill/purchaseBill.invoiceUniqueness');

const bill = {
  _id: 'bill-0044',
  site: 'site-a',
  vendor: { _id: 'vendor-08' },
  vendorInvoiceNumber: ' retest-vnd-1 ',
};
const session = { transaction: 'unit-only' };
let documents;
let query;

beforeEach(() => {
  jest.clearAllMocks();
  documents = [];
  PurchaseBillInvoiceLock.updateOne.mockResolvedValue({});
  PurchaseBill.findOne.mockImplementation((filter) => {
    query = {
      select: jest.fn(() => query),
      setOptions: jest.fn(() => query),
      session: jest.fn(async () =>
        documents.find(
          (doc) =>
            doc.site === filter.site &&
            doc.vendor === filter.vendor &&
            doc.type !== filter.type.$ne &&
            doc.kind !== filter.kind.$ne &&
            filter.vendorInvoiceNumber.test(doc.vendorInvoiceNumber) &&
            doc.deleted === filter.deleted &&
            doc.status !== filter.status.$ne &&
            (!filter._id || doc._id !== filter._id.$ne)
        )
      ),
    };
    return query;
  });
});

const existing = (extra = {}) => ({
  _id: 'bill-0043',
  site: 'site-a',
  vendor: 'vendor-08',
  vendorInvoiceNumber: 'RETEST-VND-1',
  transactionNumber: 'FKT/2026/12/0043',
  transactionDate: '2026-12-01',
  deleted: false,
  status: 'VERIFIED',
  ...extra,
});

test.each(['DRAFT', 'VERIFIED', 'PARTIAL_PAID', 'PAID'])(
  "rejects Raga's duplicate against an active %s invoice, regardless of date",
  async (status) => {
    documents = [existing({ status })];
    await expect(assertUniqueVendorInvoice(bill, session)).rejects.toMatchObject({
      statusCode: 409,
      data: [
        {
          field: 'vendorInvoiceNumber',
          code: 'DUPLICATE_VENDOR_INVOICE',
          message: expect.stringContaining('FKT/2026/12/0043'),
        },
      ],
    });
    expect(PurchaseBill.findOne).toHaveBeenCalledWith({
      site: bill.site,
      vendor: 'vendor-08',
      type: { $ne: 'biaya' },
      kind: { $ne: 'RETENTION_RELEASE' },
      vendorInvoiceNumber: expect.any(RegExp),
      deleted: false,
      status: { $ne: 'VOID' },
      _id: { $ne: bill._id },
    });
  }
);

test.each([
  { site: 'other-site' },
  { vendor: 'other-vendor' },
  { status: 'VOID' },
  { deleted: true },
  { _id: bill._id },
  { vendorInvoiceNumber: 'RETEST-VND-2' },
  { type: 'biaya' },
  { kind: 'RETENTION_RELEASE' },
])('does not conflict with %p', async (extra) => {
  documents = [existing(extra)];
  await expect(assertUniqueVendorInvoice(bill, session)).resolves.toBeUndefined();
});

test('checks legacy case/whitespace variants without changing the original document', async () => {
  documents = [existing({ vendorInvoiceNumber: '\tReTest \t VND-1 ' })];
  const candidate = { ...bill, vendorInvoiceNumber: 'RETEST VND-1' };
  await expect(assertUniqueVendorInvoice(candidate, session)).rejects.toMatchObject({ statusCode: 409 });
  expect(documents[0].vendorInvoiceNumber).toBe('\tReTest \t VND-1 ');
  expect(candidate.vendorInvoiceNumber).toBe('RETEST VND-1');
});

test('a new document has no self exclusion; its identity cursor is written before the legacy query', async () => {
  const { _id, ...candidate } = bill;
  await assertUniqueVendorInvoice(candidate, session);
  expect(PurchaseBill.findOne.mock.calls[0][0]._id).toBeUndefined();
  expect(PurchaseBillInvoiceLock.updateOne).toHaveBeenCalledWith(
    { _id: JSON.stringify(['site-a', 'vendor-08', 'RETEST-VND-1']) },
    { $inc: { revision: 1 } },
    { upsert: true, session }
  );
  expect(PurchaseBillInvoiceLock.updateOne.mock.invocationCallOrder[0]).toBeLessThan(
    PurchaseBill.findOne.mock.invocationCallOrder[0]
  );
  expect(query.session).toHaveBeenCalledWith(session);
  expect(query.setOptions).toHaveBeenCalledWith({ autopopulate: false });
});

test.each([{ vendorInvoiceNumber: ' \t ' }, { type: 'biaya' }, { kind: 'RETENTION_RELEASE' }])(
  'does not write a cursor or query for %p',
  async (extra) => {
    await assertUniqueVendorInvoice({ ...bill, ...extra }, session);
    expect(PurchaseBillInvoiceLock.updateOne).not.toHaveBeenCalled();
    expect(PurchaseBill.findOne).not.toHaveBeenCalled();
  }
);

test('the duplicate query waits for the transaction cursor write to finish', async () => {
  let release;
  PurchaseBillInvoiceLock.updateOne.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      })
  );
  const pending = assertUniqueVendorInvoice(bill, session);
  expect(PurchaseBill.findOne).not.toHaveBeenCalled();
  release({});
  await pending;
  expect(PurchaseBill.findOne).toHaveBeenCalledTimes(1);
});

test.each([11000, 112])(
  'a concurrent cursor conflict (%s) is a field-level 409 before any uniqueness read',
  async (code) => {
    PurchaseBillInvoiceLock.updateOne.mockRejectedValueOnce(Object.assign(new Error('concurrent write'), { code }));
    await expect(assertUniqueVendorInvoice(bill, session)).rejects.toMatchObject({
      statusCode: 409,
      data: [{ field: 'vendorInvoiceNumber', code: 'VENDOR_INVOICE_CONFLICT', message: expect.any(String) }],
    });
    expect(PurchaseBill.findOne).not.toHaveBeenCalled();
  }
);

test('unrelated database failures propagate', async () => {
  const error = new Error('connection lost');
  PurchaseBillInvoiceLock.updateOne.mockRejectedValueOnce(error);
  await expect(assertUniqueVendorInvoice(bill, session)).rejects.toBe(error);
});
