jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashVoucher.model', () => ({ PettyCashVoucher: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashEvidence.model', () => ({
  PettyCashEvidence: { updateMany: jest.fn(), create: jest.fn() },
}));
const { PurchaseBill } = require('../../../src/modules/purchaseBill/purchaseBill.model');
const { PettyCashVoucher } = require('../../../src/modules/pettyCash/pettyCashVoucher.model');
const { PettyCashEvidence } = require('../../../src/modules/pettyCash/pettyCashEvidence.model');
const { claimEvidence } = require('../../../src/modules/pettyCash/pettyCashEvidence.service');

const request = {
  site: 'site-a',
  ownerType: 'EXPENSE',
  ownerId: 'expense-a',
  receiptNumber: ' INV-01 ',
  taxInvoiceNumber: 'TAX-01',
  expenseIdentity: { vendor: 'vendor-a', transactionDate: '2026-11-01T00:00:00+07:00' },
};
beforeEach(() => {
  jest.clearAllMocks();
  PurchaseBill.findOne.mockImplementation(() => ({ session: async () => null }));
  PettyCashVoucher.findOne.mockImplementation(() => ({ session: async () => null }));
  PettyCashEvidence.create.mockResolvedValue([]);
});
test('PRO-202 expense receipt claims use recipient, invoice number and Jakarta date; tax invoices remain global', async () => {
  await claimEvidence(request, 'session');
  const [claims] = PettyCashEvidence.create.mock.calls[0];
  expect(claims[0].normalized).toBe(JSON.stringify(['INV-01', 'vendor-a', '2026-11-01']));
  expect(claims[1].normalized).toBe('TAX-01');
  expect(PurchaseBill.findOne.mock.calls[0][0]).toMatchObject({
    vendor: 'vendor-a',
    transactionDate: { $gte: new Date('2026-10-31T17:00:00Z'), $lte: new Date('2026-11-01T16:59:59.999Z') },
    expenseStage: { $nin: ['DRAFT', 'REJECTED', 'CANCELLED'] },
    status: { $ne: 'VOID' },
  });
  expect(PurchaseBill.findOne.mock.calls[1][0].vendor).toBeUndefined();
  await claimEvidence(
    { ...request, expenseIdentity: { ...request.expenseIdentity, transactionDate: '2026-12-01' } },
    'session'
  );
  expect(PettyCashEvidence.create.mock.calls[1][0][0].normalized).not.toBe(claims[0].normalized);
});
test('petty cash receipts retain their global claims and cross-document duplicate detection', async () => {
  await claimEvidence({ ...request, ownerType: 'PETTY_CASH_VOUCHER', expenseIdentity: undefined }, 'session');
  expect(PettyCashEvidence.create.mock.calls[0][0][0].normalized).toBe('INV-01');
  expect(PurchaseBill.findOne.mock.calls[0][0].vendor).toBeUndefined();
  PettyCashVoucher.findOne.mockImplementation(() => ({ session: async () => ({ id: 'existing' }) }));
  await expect(claimEvidence(request, 'session')).rejects.toMatchObject({ statusCode: 409 });
});
test('concurrent receipt uniqueness errors still reject the transaction', async () => {
  PettyCashEvidence.create.mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: 11000 }));
  await expect(claimEvidence(request, 'session')).rejects.toMatchObject({ statusCode: 409 });
});
