jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), error: jest.fn() }));
jest.mock('../../../src/modules/saleReturn/saleReturn.model', () => ({ SaleReturn: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: {} }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: {} }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({ assertPostableAccounts: jest.fn() }));
jest.mock('../../../src/modules/setting/setting.service', () => ({
  getDecimalPrecision: jest.fn().mockResolvedValue(2),
  getAccountMappingByKey: jest.fn().mockResolvedValue({ account: 'account' }),
}));
jest.mock('../../../src/modules/purchase/purchase.print', () => ({}));
jest.mock('../../../src/modules/purchase/purchaseNumber', () => ({}));
jest.mock('../../../src/modules/purchase/purchase.common', () => ({
  getSegregationOfDuties: jest.fn().mockResolvedValue(true),
  assertPeriodOpen: jest.fn().mockResolvedValue(),
}));
jest.mock('../../../src/modules/sale/sale.service', () => ({
  resolveDiscountWithholdingAccounts: jest.fn().mockResolvedValue({}),
  legacyWithholdingAmount: jest.fn().mockReturnValue(0),
  resolveSaleTaxAccounts: jest.fn().mockResolvedValue(new Map()),
  resolveSaleLineTaxAccounts: jest.fn().mockResolvedValue(new Map()),
}));
jest.mock('../../../src/modules/approval/approval.service', () => ({ getPlanFor: jest.fn() }));
jest.mock('../../../src/modules/journal/journal.service', () => ({ createJournalTransaction: jest.fn() }));
jest.mock('../../../src/modules/sale/saleDocument.common', () => ({
  idOf: (value) => value && (value._id || value),
  assertNotBefore: jest.fn(),
  runInTransaction: jest.fn(async (run) => run({ transaction: true })),
}));
const { SaleReturn } = require('../../../src/modules/saleReturn/saleReturn.model');
const { Sale } = require('../../../src/modules/sale/sale.model');
const common = require('../../../src/modules/purchase/purchase.common');
const journal = require('../../../src/modules/journal/journal.service');
const approval = require('../../../src/modules/approval/approval.service');
const service = require('../../../src/modules/saleReturn/saleReturn.service');

const actor = { id: 'approver', accessRole: ['finance'] };
const level = (roles = ['finance'], mode = 'ANY') => ({
  name: 'Configured reviewer',
  mode,
  roles: roles.map((role) => ({ role, name: role })),
});
let doc;
let sale;
beforeEach(() => {
  jest.clearAllMocks();
  common.getSegregationOfDuties.mockResolvedValue(true);
  common.assertPeriodOpen.mockResolvedValue();
  doc = {
    _id: 'return',
    id: 'return',
    site: 'site',
    createdBy: 'maker',
    status: 'PENDING_APPROVAL',
    finalAmount: 100,
    transactionDate: new Date('2026-12-16'),
    transactionNumber: 'UJI-1',
    sale: 'invoice',
    settlement: 'REDUCE_INVOICE',
    approvalStage: 0,
    approvalPlan: [level()],
    approvals: [],
    decisionHistory: [],
    items: [{ saleItem: 'line', quantity: 1 }],
    save: jest.fn().mockResolvedValue(),
    toJSON() {
      return { status: this.status, journalTransaction: this.journalTransaction };
    },
  };
  const lines = [{ _id: 'line', quantity: 1, amount: 100, unitPrice: 100, journalTransaction: 'original' }];
  lines.id = (id) => lines.find((line) => line._id === id);
  sale = {
    _id: 'invoice',
    status: 'SENT',
    transactionNumber: 'INV-1',
    items: lines,
    finalAmount: 100,
    remainingAmount: 100,
    paidAmount: 0,
    save: jest.fn().mockResolvedValue(),
  };
  SaleReturn.findOne.mockImplementation(() => ({ session: () => Promise.resolve(doc) }));
  Sale.findOne.mockImplementation(() => ({ session: () => Promise.resolve(sale) }));
  journal.createJournalTransaction.mockResolvedValue({ _id: 'journal' });
  approval.getPlanFor.mockResolvedValue([level()]);
});

test('submission snapshots configuration and never writes a journal or invoice', async () => {
  doc.status = 'DRAFT';
  await service.postSaleReturn('return', 'site', 'maker');
  expect(approval.getPlanFor).toHaveBeenCalledWith('site', 'SALES_RETURN', 100);
  expect(doc.status).toBe('PENDING_APPROVAL');
  expect(doc.approvalPlan[0].name).toBe('Configured reviewer');
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
  expect(sale.save).not.toHaveBeenCalled();
  await service.postSaleReturn('return', 'site', 'maker');
  expect(doc.decisionHistory).toHaveLength(1);
});

test.each([
  [{ id: 'maker', accessRole: ['finance'] }, 403],
  [{ id: 'other', accessRole: ['warehouse'] }, 403],
])('refuses the maker and a user outside the configured role', async (user, code) => {
  await expect(service.approveSaleReturn('return', '', 'site', user, 0)).rejects.toMatchObject({ statusCode: code });
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
});

test('intermediate ANY approval advances one level and a replay cannot approve the next', async () => {
  doc.approvalPlan.push(level(['manager']));
  await service.approveSaleReturn('return', '', 'site', actor, 0);
  expect(doc.approvalStage).toBe(1);
  await service.approveSaleReturn('return', '', 'site', actor, 0);
  expect(doc.approvals).toHaveLength(1);
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
});

test('ALL requires every configured role, not just the first', async () => {
  doc.approvalPlan = [level(['finance', 'manager'], 'ALL')];
  await service.approveSaleReturn('return', '', 'site', actor, 0);
  expect(doc.approvalStage).toBe(0);
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
  await service.approveSaleReturn('return', '', 'site', { id: 'manager-user', accessRole: ['manager'] }, 0);
  expect(doc.status).toBe('POSTED');
  expect(journal.createJournalTransaction).toHaveBeenCalledTimes(1);
});

test('final approval posts one balanced journal and updates invoice in the same session; replay posts nothing', async () => {
  await service.approveSaleReturn('return', '', 'site', actor, 0);
  expect(doc.status).toBe('POSTED');
  expect(doc.journalTransaction).toBe('journal');
  expect(sale.remainingAmount).toBe(0);
  const [body, session] = journal.createJournalTransaction.mock.calls[0];
  expect(body.transactionDetail.reduce((sum, line) => sum + line.debit - line.credit, 0)).toBe(0);
  expect(doc.save).toHaveBeenCalledWith({ session });
  expect(sale.save).toHaveBeenCalledWith({ session });
  await service.approveSaleReturn('return', '', 'site', actor, 0);
  expect(journal.createJournalTransaction).toHaveBeenCalledTimes(1);
});

test('a closed period refuses final approval without saving invoice or approval', async () => {
  common.assertPeriodOpen.mockRejectedValue(new Error('closed'));
  await expect(service.approveSaleReturn('return', '', 'site', actor, 0)).rejects.toThrow('closed');
  expect(doc.save).not.toHaveBeenCalled();
  expect(sale.save).not.toHaveBeenCalled();
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
});

test('a failed journal refuses final approval without saving invoice or return', async () => {
  journal.createJournalTransaction.mockRejectedValue(new Error('journal failed'));
  await expect(service.approveSaleReturn('return', '', 'site', actor, 0)).rejects.toThrow('journal failed');
  expect(doc.save).not.toHaveBeenCalled();
  expect(sale.save).not.toHaveBeenCalled();
});

test('rejects stale decisions and rejected returns can submit a new plan', async () => {
  await expect(service.approveSaleReturn('return', '', 'site', actor, 1)).rejects.toMatchObject({ statusCode: 409 });
  await service.rejectSaleReturn('return', 'UJI revise', 'site', actor);
  expect(doc.status).toBe('REJECTED');
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
  await expect(service.postSaleReturn('return', 'site', 'maker')).rejects.toMatchObject({ statusCode: 400 });
  await service.updateSaleReturn('return', { transactionNumber: 'UJI-EDIT', reason: 'UJI corrected' }, 'site', 'maker');
  expect(doc.status).toBe('DRAFT');
  expect(doc.transactionNumber).toBe('UJI-EDIT');
  await service.postSaleReturn('return', 'site', 'maker');
  expect(doc.status).toBe('PENDING_APPROVAL');
  expect(doc.decisionHistory.map((entry) => entry.type)).toEqual(['REJECTED', 'UPDATED', 'SUBMITTED']);
});

test('unpaid customer credit is refused on submit and final approval', async () => {
  doc.settlement = 'CUSTOMER_CREDIT';
  doc.status = 'DRAFT';
  await expect(service.postSaleReturn('return', 'site', 'maker')).rejects.toMatchObject({ statusCode: 400 });
  doc.status = 'PENDING_APPROVAL';
  await expect(service.approveSaleReturn('return', '', 'site', actor, 0)).rejects.toMatchObject({ statusCode: 400 });
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
  expect(sale.save).not.toHaveBeenCalled();
});
test('paid invoices may keep the return as customer credit', async () => {
  doc.settlement = 'CUSTOMER_CREDIT';
  doc.status = 'DRAFT';
  sale.paidAmount = 20;
  sale.remainingAmount = 80;
  await service.postSaleReturn('return', 'site', 'maker');
  expect(doc.status).toBe('PENDING_APPROVAL');
});

test('zero-balance invoices cannot reduce a non-existent debt on submit or approval', async () => {
  sale.paidAmount = 100;
  sale.remainingAmount = 0;
  doc.status = 'DRAFT';
  await expect(service.postSaleReturn('return', 'site', 'maker')).rejects.toMatchObject({ statusCode: 400 });
  doc.status = 'PENDING_APPROVAL';
  await expect(service.approveSaleReturn('return', '', 'site', actor, 0)).rejects.toMatchObject({ statusCode: 400 });
  expect(journal.createJournalTransaction).not.toHaveBeenCalled();
});
