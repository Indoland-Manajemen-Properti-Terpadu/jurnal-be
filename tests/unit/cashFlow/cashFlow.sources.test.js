jest.mock('../../../src/modules/purchasePayment/purchasePayment.model', () => ({ PurchasePayment: { find: jest.fn() } }));
jest.mock('../../../src/modules/salePayment/salePayment.model', () => ({ SalePayment: { find: jest.fn() } }));
jest.mock('../../../src/modules/expense/expensePayment.model', () => ({ ExpensePayment: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: { find: jest.fn() } }));
jest.mock('../../../src/modules/expense/expense.model', () => ({ Expense: { find: jest.fn() } }));
jest.mock('../../../src/modules/asset/asset.model', () => ({ Asset: { find: jest.fn() } }));
const { attachSources, purchasePurposes, salePurposes } = require('../../../src/modules/cashFlow/cashFlow.sources');
const { PurchasePayment } = require('../../../src/modules/purchasePayment/purchasePayment.model');
const { SalePayment } = require('../../../src/modules/salePayment/salePayment.model');
const { ExpensePayment } = require('../../../src/modules/expense/expensePayment.model');
const { PurchaseBill } = require('../../../src/modules/purchaseBill/purchaseBill.model');
const { Expense } = require('../../../src/modules/expense/expense.model');
const { Asset } = require('../../../src/modules/asset/asset.model');

const models = [PurchasePayment, SalePayment, ExpensePayment, PurchaseBill, Expense, Asset];
const chain = (data) => {
  const query = { lean: jest.fn().mockResolvedValue(data) };
  ['setOptions', 'populate', 'select'].forEach((key) => {
    query[key] = jest.fn(() => query);
  });
  return query;
};
beforeEach(() => {
  jest.clearAllMocks();
  models.forEach((model) => model.find.mockReturnValue(chain([])));
});

test('direct expense, bill and asset drill-downs show real document numbers and parties with site-scoped batch reads', async () => {
  PurchaseBill.find.mockReturnValue(
    chain([{ _id: 'bill', transactionNumber: 'BILL-1', vendor: { displayName: 'Vendor Bill' } }])
  );
  Expense.find.mockReturnValue(
    chain([{ _id: 'expense', transactionNumber: 'EXP-1', contact: { displayName: 'Vendor Expense' } }])
  );
  Asset.find.mockReturnValue(chain([{ _id: 'asset', code: 'AST-1', vendor: { name: 'Vendor Asset' } }]));
  const result = await attachSources(
    [
      { _id: 'j1', sourceType: 'PURCHASE_BILL', sourceId: 'bill' },
      { _id: 'j2', sourceType: 'EXPENSE', sourceId: 'expense' },
      { _id: 'j3', sourceType: 'ASSET_PURCHASE', sourceId: 'asset' },
    ],
    'site'
  );
  expect(result.map((entry) => entry.party)).toEqual(['Vendor Bill', 'Vendor Expense', 'Vendor Asset']);
  expect(result.map((entry) => entry.documents[0].transactionNumber)).toEqual(['BILL-1', 'EXP-1', 'AST-1']);
  models.forEach((model) => expect(model.find).toHaveBeenCalledWith(expect.objectContaining({ site: 'site' })));
});

test('later reversal inherits voucher purposes and deduplicates repeated source document references', async () => {
  const bill = {
    _id: 'bill',
    payableAccount: 'ap',
    transactionNumber: 'BILL-1',
    items: [{ account: 'asset', amount: 100 }],
  };
  PurchasePayment.find.mockReturnValue(
    chain([
      {
        _id: 'pv',
        journalTransaction: 'origin',
        transactionNumber: 'PV-1',
        vendor: { displayName: 'Vendor' },
        items: [
          { kind: 'SETTLEMENT', amount: 20, bill },
          { kind: 'SETTLEMENT', amount: 30, bill },
        ],
      },
    ])
  );
  const [result] = await attachSources(
    [{ _id: 'reverse', reverses: { _id: 'origin' }, sourceType: 'PURCHASE_PAYMENT', sourceId: 'pv' }],
    'site'
  );
  expect(result.purposes.map((purpose) => purpose.amount)).toEqual([20, 30]);
  expect(result.documents.map((document) => document.type)).toEqual(['PurchasePayment', 'PurchaseBill']);
  expect(result.party).toBe('Vendor');
});

test('retention release without bill items traces purpose to its purchase order using the right document type', () => {
  const [purpose] = purchasePurposes({
    items: [
      {
        amount: 5,
        kind: 'SETTLEMENT',
        bill: {
          _id: 'retention',
          payableAccount: 'ap',
          items: [],
          retentionRelease: {
            purchaseOrder: { _id: 'order', transactionNumber: 'PO-1', items: [{ account: 'asset', amount: 100 }] },
          },
        },
      },
    ],
  });
  expect(purpose).toMatchObject({ account: 'asset', amount: 5, document: { type: 'PurchaseOrder', id: 'order' } });
});

test('older payments without stable item IDs fall back to invoice proportions', () => {
  const result = salePurposes({
    items: [{ productExternalCode: 'legacy-product', amount: 20 }],
    sale: {
      _id: 'sale',
      items: [
        { _id: 'a', accountReceivable: 'ar', salesAccount: 'ipl', amount: 30 },
        { _id: 'b', accountReceivable: 'ar', salesAccount: 'water', amount: 10 },
      ],
    },
  });
  expect(result.map((purpose) => purpose.amount)).toEqual([30, 10]);
});

test('period without journals does not query source collections', async () => {
  expect(await attachSources([], 'site')).toEqual([]);
  models.forEach((model) => expect(model.find).not.toHaveBeenCalled());
});
