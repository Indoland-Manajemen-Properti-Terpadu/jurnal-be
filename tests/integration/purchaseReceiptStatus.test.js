const { performance } = require('perf_hooks');
const { Types } = require('mongoose');
const setupTestDB = require('../utils/setupTestDB');
const { GoodsReceipt } = require('../../src/modules/goodsReceipt/goodsReceipt.model');
const { PurchaseBill } = require('../../src/modules/purchaseBill/purchaseBill.model');
const { PurchaseOrder } = require('../../src/modules/purchaseOrder/purchaseOrder.model');
const { getGoodsReceipts } = require('../../src/modules/goodsReceipt/goodsReceipt.service');
const { receiptStatusFieldsOf, getUnbilledReceiptSummary } = require('../../src/modules/goodsReceipt/goodsReceipt.status');

// The MongoDB driver uses performance, which Jest 26's Node environment does not expose.
beforeAll(() => {
  global.performance = performance;
});

test('a fully prepaid CBD receipt is billed without a second invoice for its zero-value physical line', async () => {
  const site = new Types.ObjectId();
  const orderId = new Types.ObjectId();
  const orderItemId = new Types.ObjectId();
  await PurchaseOrder.collection.insertOne({
    _id: orderId,
    site,
    deleted: false,
    termSnapshot: { advanceType: 'full' },
    items: [{ _id: orderItemId, amount: 0, billOnly: false }],
  });
  const receipt = {
    _id: new Types.ObjectId(),
    site,
    deleted: false,
    kind: 'GOODS',
    status: 'POSTED',
    transactionNumber: 'FPB-CBD-01',
    purchaseOrder: orderId,
    items: [
      {
        _id: new Types.ObjectId(),
        purchaseOrderItem: orderItemId,
        receivedQty: 1,
        billedQty: 1,
        accrualAmount: 0,
        // A partial receipt can still have 0 allocated advance; old data must be classified without a backfill.
        advanceAmount: 0,
      },
    ],
  };
  await GoodsReceipt.collection.insertOne(receipt);

  expect(await receiptStatusFieldsOf(receipt, site)).toMatchObject({ displayStatus: 'BILLED' });
  expect((await getGoodsReceipts(String(site), { status: 'BILLED' })).results).toHaveLength(1);
  expect((await getGoodsReceipts(String(site), { billable: true })).results).toHaveLength(0);
  expect(await getUnbilledReceiptSummary(site)).toEqual({ count: 0, amount: 0 });
});
setupTestDB();

test('FPB/BAPP display filters use verified bills and intersect with available quantity before pagination', async () => {
  const site = new Types.ObjectId();
  const makeReceipt = (transactionNumber, billedQty, status = 'POSTED') => ({
    _id: new Types.ObjectId(),
    site,
    deleted: false,
    kind: 'GOODS',
    status,
    transactionNumber,
    items: [{ _id: new Types.ObjectId(), receivedQty: 1, billedQty }],
  });
  const draft = makeReceipt('FPB-01', 1);
  const available = makeReceipt('FPB-02', 0.5);
  const billed = makeReceipt('FPB-03', 1);
  const pending = makeReceipt('BAPP-01', 0, 'PENDING_APPROVAL');
  await GoodsReceipt.collection.insertMany([draft, available, billed, { ...pending, kind: 'SERVICE' }]);

  const billFor = (receipt, status, quantity) => ({
    site,
    deleted: false,
    status,
    transactionNumber: `${receipt.transactionNumber}-${status}`,
    goodsReceipts: [receipt._id],
    items: [{ goodsReceipt: receipt._id, goodsReceiptItem: receipt.items[0]._id, quantity }],
  });
  await PurchaseBill.collection.insertMany([
    billFor(draft, 'DRAFT', 1),
    billFor(available, 'PARTIAL_PAID', 0.5),
    billFor(billed, 'VERIFIED', 0.4),
    billFor(billed, 'PAID', 0.6),
  ]);

  const list = (query) => getGoodsReceipts(String(site), { sortBy: 'transactionNumber', sortOrder: 'asc', ...query });
  const numbers = (response) => response.results.map((item) => item.transactionNumber);

  expect(await receiptStatusFieldsOf(draft, site)).toMatchObject({ displayStatus: 'UNBILLED' });
  expect(await receiptStatusFieldsOf(billed, site)).toMatchObject({ displayStatus: 'BILLED' });
  expect(numbers(await list({ status: 'BILLED', billable: true }))).toEqual([]);
  expect(numbers(await list({ status: ['BILLED'], billable: true }))).toEqual([]);
  expect(numbers(await list({ status: ['belum_difaktur', 'draf'], billable: true }))).toEqual(['FPB-02']);
  expect(numbers(await list({ status: ['sudah_difaktur', 'draf'] }))).toEqual(['BAPP-01', 'FPB-03']);

  const page = await list({ status: 'UNBILLED', limit: 1, page: 2 });
  expect(numbers(page)).toEqual(['FPB-02']);
  expect(page).toMatchObject({
    totalResults: 2,
    totalPages: 2,
    summary: { total: 4, pendingApproval: 1, unbilled: 2, billed: 1 },
  });
  expect(await list({ search: 'tidak ada', status: 'BILLED', billable: true, kind: 'GOODS' })).toMatchObject({
    results: [],
    totalResults: 0,
    summary: { total: 3, pendingApproval: 0, unbilled: 2, billed: 1 },
  });
});
