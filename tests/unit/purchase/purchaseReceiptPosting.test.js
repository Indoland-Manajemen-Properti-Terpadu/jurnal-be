jest.mock('mongoose', () => ({ startSession: jest.fn() }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/modules/goodsReceipt/goodsReceipt.model', () => ({ GoodsReceipt: jest.fn() }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: {} }));
jest.mock('../../../src/modules/purchaseOrder/purchaseOrder.model', () => ({ PurchaseOrder: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/purchaseOrder/purchaseOrder.service', () => ({
  assertAdvancePaid: jest.fn(),
  refreshOrderStatus: jest.fn(),
}));
jest.mock('../../../src/modules/purchaseActivity/purchaseActivity.service', () => ({ record: jest.fn() }));
jest.mock('../../../src/modules/purchase/purchase.period', () => ({}));
jest.mock('../../../src/modules/purchase/purchase.journals', () => ({}));
jest.mock('../../../src/modules/purchase/purchaseNumber', () => ({ generatePurchaseNumber: jest.fn() }));
jest.mock('../../../src/modules/purchase/purchaseAccounts', () => ({ resolveItemAccounts: jest.fn() }));
jest.mock('../../../src/modules/journal/journal.service', () => ({ createJournalTransaction: jest.fn() }));
jest.mock('../../../src/modules/approval/approval.service', () => ({}));
jest.mock('../../../src/modules/medias', () => ({}));
jest.mock('../../../src/modules/warehouse/warehouse.model', () => ({ Warehouse: {} }));
jest.mock('../../../src/modules/warehouse/warehouse.service', () => ({ resolveWarehouse: jest.fn() }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getGeneralSetting: jest.fn() }));
jest.mock('../../../src/modules/stock/stock.service', () => ({ receive: jest.fn() }));
jest.mock('../../../src/modules/purchase/purchase.common', () => ({
  getPrecision: jest.fn(),
  assertStatus: jest.fn(),
  assertComplete: jest.fn(),
  getMappedAccount: jest.fn(),
  assertPeriodOpen: jest.fn(),
}));

const mongoose = require('mongoose');
const { GoodsReceipt } = require('../../../src/modules/goodsReceipt/goodsReceipt.model');
const { PurchaseOrder } = require('../../../src/modules/purchaseOrder/purchaseOrder.model');
const { generatePurchaseNumber } = require('../../../src/modules/purchase/purchaseNumber');
const { resolveItemAccounts } = require('../../../src/modules/purchase/purchaseAccounts');
const journal = require('../../../src/modules/journal/journal.service');
const stock = require('../../../src/modules/stock/stock.service');
const warehouse = require('../../../src/modules/warehouse/warehouse.service');
const setting = require('../../../src/modules/setting/setting.service');
const common = require('../../../src/modules/purchase/purchase.common');
const { createGoodsReceipt } = require('../../../src/modules/goodsReceipt/goodsReceipt.service');

beforeEach(() => {
  jest.clearAllMocks();
  mongoose.startSession.mockResolvedValue({
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    abortTransaction: jest.fn(),
    endSession: jest.fn(),
  });
  common.getPrecision.mockResolvedValue(3);
  common.getMappedAccount.mockImplementation(async (_, key) => key);
  generatePurchaseNumber.mockResolvedValue('FPB/UNIT');
  resolveItemAccounts.mockResolvedValue([{ expenseAccount: '1-10300', isInventory: true }]);
  journal.createJournalTransaction.mockResolvedValue({ _id: 'journal' });
  warehouse.resolveWarehouse.mockResolvedValue({ _id: 'warehouse' });
  GoodsReceipt.mockImplementation((data) => ({ ...data, _id: 'receipt', save: jest.fn() }));
});

test.each([
  ['capitalize', 1130000, 26000],
  ['expense', 1104000, 0],
])('posts matching net inventory and stock with %s freight', async (policy, expectedCost, capitalizedFreight) => {
  const item = {
    _id: 'item',
    product: 'product',
    kind: 'GOODS',
    quantity: 10,
    unitPrice: 120000,
    amount: 1200000,
    discountAmount: 96000,
    freightAmount: 26000,
    receivedQty: 0,
    accruedAmount: 0,
  };
  const items = [item];
  items.id = (id) => items.find((entry) => entry._id === id);
  const order = { _id: 'order', items, termSnapshot: {}, save: jest.fn() };
  PurchaseOrder.findOne.mockReturnValue({ session: async () => order });
  setting.getGeneralSetting.mockResolvedValue({ purchaseFreightPolicy: policy });
  const receipt = await createGoodsReceipt(
    {
      purchaseOrder: 'order',
      transactionDate: new Date('2026-12-01'),
      deliveryNote: 'SJ/UNIT',
      items: [{ purchaseOrderItem: 'item', receivedQty: 10 }],
    },
    'site',
    'user'
  );
  expect(receipt.items[0]).toMatchObject({ accrualAmount: 1130000, freightAmount: 26000, capitalizeDiscount: true });
  expect(item.accruedAmount).toBe(1130000);
  const { transactionDetail } = journal.createJournalTransaction.mock.calls[0][0];
  expect(transactionDetail.find((line) => line.account === '1-10300').debit).toBe(expectedCost);
  expect(transactionDetail.reduce((sum, line) => sum + line.debit - line.credit, 0)).toBe(0);
  expect(stock.receive).toHaveBeenCalledWith(
    expect.objectContaining({
      quantity: 10,
      value: expectedCost,
      costBreakdown: { dpp: 1104000, freight: capitalizedFreight, vat: 0 },
    })
  );
});
