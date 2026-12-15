jest.mock('mongoose', () => ({ Types: { ObjectId: jest.fn((v) => v) }, models: {} }));
jest.mock('../../../src/modules/cashFlow/cashFlow.model', () => ({}));
jest.mock('../../../src/modules/account/../setting/setting.model', () => ({}));
jest.mock('../../../src/modules/account/../tax/tax.model', () => ({}));
jest.mock('../../../src/modules/account/../product/product.model', () => ({}));
jest.mock('../../../src/modules/account/../paymentMethod/paymentMethod.model', () => ({}));
jest.mock('../../../src/modules/account/../contact/contact.model', () => ({}));
jest.mock('../../../src/modules/account/../sale/sale.model', () => ({}));
jest.mock('../../../src/modules/account/../salePayment/salePayment.model', () => ({}));
jest.mock('../../../src/modules/account/../purchaseOrder/purchaseOrder.model', () => ({}));
jest.mock('../../../src/modules/account/../purchaseBill/purchaseBill.model', () => ({}));
jest.mock('../../../src/modules/account/../purchasePayment/paymentRequest.model', () => ({}));
jest.mock('../../../src/modules/account/../purchasePayment/purchasePayment.model', () => ({}));
jest.mock('../../../src/modules/account/../purchaseReturn/purchaseReturn.model', () => ({}));
jest.mock('../../../src/modules/account/../bankReconciliation/bankStatement.model', () => ({}));
jest.mock('../../../src/modules/account/../pettyCash/pettyCashFund.model', () => ({}));
jest.mock('../../../src/modules/account/../pettyCash/pettyCashReimbursement.model', () => ({}));
jest.mock('../../../src/modules/account/../pettyCash/pettyCashVoucher.model', () => ({}));
jest.mock('../../../src/modules/account/../pettyCash/pettyCashAdvance.model', () => ({}));
jest.mock('../../../src/modules/account/../expense/expense.model', () => ({}));
jest.mock('../../../src/modules/account/../expense/expensePayment.model', () => ({}));
jest.mock('../../../src/modules/account/../budget/budget.model', () => ({}));
jest.mock('../../../src/modules/account/../asset/asset.model', () => ({}));
jest.mock('../../../src/modules/account/../assetReport/assetReport.model', () => ({}));
const mongoose = require('mongoose');
const { findReferencesTo, describeReferences } = require('../../../src/modules/account/account.references');

test('all active-reference queries ignore soft-delete but preserve archived contacts and named entities', async () => {
  const aggregate = jest.fn().mockReturnValue({
    session: jest
      .fn()
      .mockResolvedValue([
        { _id: 'account', count: 1, example: { _id: 'item', displayName: 'Pelanggan Lama', isArchived: true } },
      ]),
  });
  mongoose.models = Object.fromEntries(['Tax', 'Product', 'PaymentMethod', 'Contact'].map((name) => [name, { aggregate }]));
  const references = await findReferencesTo(['account']);
  expect(aggregate).toHaveBeenCalled();
  const pipelines = aggregate.mock.calls.map(([pipeline]) => pipeline);
  const isContact = (pipeline) => Object.keys(pipeline[0].$match).some((field) => field.startsWith('mappingAccount.'));
  pipelines.filter(isContact).forEach((pipeline) => {
    expect(pipeline[0].$match.deleted).toBeUndefined();
    expect(pipeline[pipeline.length - 1].$group.example.$first.isArchived).toBe('$deleted');
  });
  pipelines
    .filter((pipeline) => !isContact(pipeline))
    .forEach((pipeline) => {
      expect(pipeline[0].$match.deleted).toEqual({ $ne: true });
      expect(pipeline[0].$match.isArchived).toBeUndefined();
    });
  expect(describeReferences(references.get('account'))).toMatch(/Kontak: "Pelanggan Lama" \(diarsipkan\)/);
});

test('reference description retains item names and summarizes additional users of the account', () => {
  expect(describeReferences([{ model: 'PaymentMethod', count: 3, example: { name: 'BCA' } }])).toBe(
    'Metode pembayaran: "BCA" dan 2 lainnya'
  );
});

test('voucher reference carries its document number from aggregation into the account usage label', async () => {
  const voucherNumber = 'PCV/2026/12/0012';
  const aggregate = jest.fn().mockReturnValue({
    session: jest
      .fn()
      .mockResolvedValue([{ _id: 'account', count: 2, example: { _id: '6b0f913dce8cbba710d8ab71', voucherNumber } }]),
  });
  mongoose.models = { PettyCashVoucher: { aggregate } };
  const references = await findReferencesTo(['account']);
  const [pipeline] = aggregate.mock.calls[0];
  expect(pipeline[pipeline.length - 1].$group.example.$first.voucherNumber).toBe('$voucherNumber');
  expect(describeReferences(references.get('account'))).toBe(`Voucher kas kecil: "${voucherNumber}" dan 1 lainnya`);
});

test('old vouchers without a document number retain an identifiable fallback', () => {
  expect(
    describeReferences([
      {
        model: 'PettyCashVoucher',
        count: 1,
        example: {
          _id: '6b0f913dce8cbba710d8ab71',
          voucherNumber: null,
        },
      },
    ])
  ).toBe('Voucher kas kecil: "6b0f913dce8cbba710d8ab71"');
});

test.each([
  ['PurchaseBill', 'transactionNumber', 'BILL/2026/12/0012', 'Tagihan vendor'],
  ['PettyCashAdvance', 'advanceNumber', 'PCA/2026/12/0012', 'Kasbon kas kecil'],
  ['PettyCashReimbursement', 'reimbursementNumber', 'PCR/2026/12/0012', 'Pengisian kas kecil'],
  ['Sale', 'transactionNumber', 'INV/2026/12/0012', 'Penjualan'],
  ['SalePayment', 'transactionNumber', 'SP/2026/12/0012', 'Pembayaran penjualan'],
  ['PurchaseOrder', 'transactionNumber', 'PO/2026/12/0012', 'Purchase order'],
  ['PurchasePaymentRequest', 'transactionNumber', 'PR/2026/12/0012', 'Payment request pembelian'],
  ['PurchasePayment', 'transactionNumber', 'PV/2026/12/0012', 'Payment voucher pembelian'],
  ['PurchaseReturn', 'transactionNumber', 'RET/2026/12/0012', 'Retur pembelian'],
  ['Expense', 'transactionNumber', 'EXP/2026/12/0012', 'Biaya'],
  ['AssetReport', 'number', 'BA/2026/12/0012', 'Berita acara aset'],
])('%s account reference uses its document number rather than ObjectId', async (model, field, value, label) => {
  const aggregate = jest.fn().mockReturnValue({
    session: jest
      .fn()
      .mockResolvedValue([{ _id: 'account', count: 1, example: { _id: '6b0f913dce8cbba710d8ab71', [field]: value } }]),
  });
  mongoose.models = { [model]: { aggregate } };
  const references = await findReferencesTo(['account']);
  aggregate.mock.calls.forEach(([pipeline]) => {
    expect(pipeline[pipeline.length - 1].$group.example.$first[field]).toBe(`$${field}`);
  });
  expect(describeReferences(references.get('account'))).toBe(`${label}: "${value}"`);
});

test('vendor bill uses the internal document number, not the vendor invoice or tax invoice', () => {
  expect(
    describeReferences([
      {
        model: 'PurchaseBill',
        count: 1,
        example: {
          _id: 'internal-id',
          transactionNumber: 'BILL/2026/12/0012',
          vendorInvoiceNumber: 'VENDOR-1',
          taxInvoiceNumber: 'TAX-1',
        },
      },
    ])
  ).toBe('Tagihan vendor: "BILL/2026/12/0012"');
});

test('cash flow mappings protect the referenced account in each live site configuration', async () => {
  const session = jest.fn().mockResolvedValue([{ _id: 'account', count: 1, example: { _id: 'config' } }]);
  const aggregate = jest.fn(() => ({ session }));
  mongoose.models = { CashFlowConfig: { aggregate } };
  const references = await findReferencesTo(['account']);
  const [pipeline] = aggregate.mock.calls[0];
  expect(pipeline[0].$match).toMatchObject({ deleted: { $ne: true }, 'entries.account': { $in: expect.any(Array) } });
  expect(pipeline[1]).toEqual({ $unwind: '$entries' });
  expect(pipeline[2].$match['entries.account']).toEqual(pipeline[0].$match['entries.account']);
  expect(pipeline[3].$group._id).toBe('$entries.account');
  expect(describeReferences(references.get('account'))).toContain('Pemetaan arus kas');
});
