jest.mock('mongoose', () => ({ models: { Contact: { find: jest.fn() } } }));
jest.mock('../../../src/models/roleMenus/accessRole.model', () => ({ AccessRole: { exists: jest.fn() } }));
jest.mock('../../../src/modules/purchaseRequest/purchaseRequest.model', () => ({ PurchaseRequest: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchaseOrder/purchaseOrder.model', () => ({ PurchaseOrder: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchaseOrder/purchaseOrderPriceChange.model', () => ({
  PurchaseOrderPriceChange: { find: jest.fn() },
}));
jest.mock('../../../src/modules/goodsReceipt/goodsReceipt.model', () => ({ GoodsReceipt: { find: jest.fn() } }));
jest.mock('../../../src/modules/goodsReceipt/goodsReceipt.status', () => ({ getUnbilledReceiptSummary: jest.fn() }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.release', () => ({ getRetentionPayables: jest.fn() }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.report', () => ({
  getOpenPayableBills: jest.fn(),
  getOutstandingVendorCredits: jest.fn(),
}));
jest.mock('../../../src/modules/purchasePayment/paymentRequest.model', () => ({
  PurchasePaymentRequest: { find: jest.fn() },
}));
jest.mock('../../../src/modules/purchasePayment/purchasePayment.model', () => ({ PurchasePayment: { find: jest.fn() } }));
jest.mock('../../../src/modules/agingReport/agingReport.service', () => ({ getSnapshot: jest.fn() }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn() }));
jest.mock('../../../src/modules/purchase/purchase.common', () => ({ getSegregationOfDuties: jest.fn() }));

const mongoose = require('mongoose');
const { MENU } = require('../../../src/constant/roles');
const { AccessRole } = require('../../../src/models/roleMenus/accessRole.model');
const { PurchaseRequest } = require('../../../src/modules/purchaseRequest/purchaseRequest.model');
const { PurchaseOrder } = require('../../../src/modules/purchaseOrder/purchaseOrder.model');
const { PurchaseOrderPriceChange } = require('../../../src/modules/purchaseOrder/purchaseOrderPriceChange.model');
const { GoodsReceipt } = require('../../../src/modules/goodsReceipt/goodsReceipt.model');
const { getUnbilledReceiptSummary } = require('../../../src/modules/goodsReceipt/goodsReceipt.status');
const { PurchaseBill } = require('../../../src/modules/purchaseBill/purchaseBill.model');
const { BILL_TYPE, BILL_PAYABLE_STATUSES } = require('../../../src/modules/purchaseBill/purchaseBill.constant');
const { getRetentionPayables } = require('../../../src/modules/purchaseBill/purchaseBill.release');
const {
  getOpenPayableBills,
  getOutstandingVendorCredits,
} = require('../../../src/modules/purchaseBill/purchaseBill.report');
const { PurchasePaymentRequest } = require('../../../src/modules/purchasePayment/paymentRequest.model');
const { PurchasePayment } = require('../../../src/modules/purchasePayment/purchasePayment.model');
const aging = require('../../../src/modules/agingReport/agingReport.service');
const { reconstructInvoices, reportBounds } = require('../../../src/modules/agingReport/agingReport.calc');
const { AGING_BUCKETS } = require('../../../src/modules/purchaseBill/purchaseBill.aging');
const settings = require('../../../src/modules/setting/setting.service');
const common = require('../../../src/modules/purchase/purchase.common');
const { getActions, getSummary } = require('../../../src/modules/purchaseDashboard/purchaseDashboard.service');
const { purchaseActionCounts } = require('../../../src/modules/purchaseDashboard/purchaseDashboard.logic');

const site = 'site';
const now = new Date('2026-12-28T03:00:00Z');
const superadmin = { id: 'admin', role: 'superadmin' };
const actorWith = (rights) => ({
  id: 'cf',
  role: 'user',
  accessRole: ['chief-finance'],
  mergedPermissions: rights.map(([menuId, methods]) => ({
    menu: { menuId },
    ...Object.fromEntries(methods.map((method) => [method, true])),
  })),
});
const queryOf = (rows) => ({
  select: jest.fn().mockReturnThis(),
  setOptions: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(rows),
});
const models = [
  PurchaseRequest,
  PurchaseOrder,
  PurchaseOrderPriceChange,
  GoodsReceipt,
  PurchaseBill,
  PurchasePaymentRequest,
  PurchasePayment,
  mongoose.models.Contact,
];
const bill = (id, date, amount, extra = {}) => ({
  _id: id,
  vendor: 'vendor',
  transactionNumber: id,
  transactionDate: new Date(date),
  dueDate: new Date(date),
  status: 'VERIFIED',
  type: BILL_TYPE.INVOICE,
  finalAmount: amount,
  remainingAmount: amount,
  items: [],
  ...extra,
});
const useBills = (documents) => {
  PurchaseBill.find.mockImplementation((filter) => {
    if (filter.kind) return queryOf([]); // Monthly DPP is independent of outstanding debt.
    return queryOf(documents.filter((doc) => (filter.type === BILL_TYPE.EXPENSE) === (doc.type === BILL_TYPE.EXPENSE)));
  });
  getOpenPayableBills.mockResolvedValue(documents.filter((doc) => BILL_PAYABLE_STATUSES.includes(doc.status)));
  // Use the actual dated reconstruction, including its draft exclusion, at the snapshot boundary.
  const { invoices } = reconstructInvoices({
    kind: 'payable',
    documents,
    payments: [],
    returns: [],
    journals: [],
    postings: [],
    accountIds: new Set(),
    contacts: [{ _id: 'vendor', displayName: 'Vendor' }],
    bounds: reportBounds('2026-12-28', now),
  });
  aging.getSnapshot.mockResolvedValue({
    rawInvoices: invoices,
    buckets: AGING_BUCKETS,
    asOf: '2026-12-28',
    futureInvoices: { count: 0, amount: 0 },
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  models.forEach((model) => model.find.mockImplementation(() => queryOf([])));
  AccessRole.exists.mockResolvedValue(false);
  common.getSegregationOfDuties.mockResolvedValue(true);
  settings.getDecimalPrecision.mockResolvedValue(4);
  getUnbilledReceiptSummary.mockResolvedValue({ count: 0, amount: 0 });
  getRetentionPayables.mockResolvedValue({ count: 0, total: 0, releasableCount: 0, rows: [] });
  getOutstandingVendorCredits.mockResolvedValue({ advances: [], returns: [] });
  useBills([]);
});

describe('purchase dashboard debt scope', () => {
  beforeEach(() => {
    useBills([
      bill('FKT/2026/11/0028', '2026-11-10', 462037500),
      bill('november', '2026-11-20', 225664139.63),
      bill('december', '2026-12-10', 1000000.0004),
      bill('expense', '2026-12-11', 2081290000.0004, { type: BILL_TYPE.EXPENSE, expenseStage: 'POSTED' }),
      bill('draft-1', '2026-12-12', 560000, { status: 'DRAFT' }),
      bill('draft-2', '2026-12-13', 560000, { status: 'DRAFT' }),
    ]);
  });

  test('all dates includes prior months and posted expenses, excludes drafts', async () => {
    const summary = await getSummary(site, superadmin, now, { period: 'all' });
    expect(summary.period).toMatchObject({ mode: 'all', label: 'Semua tanggal' });
    expect(summary.payables).toMatchObject({ total: 2769991639.6308, billCount: 4, agingAsOf: '2026-12-28' });
    expect(summary.payables.aging.reduce((sum, row) => sum + row.amount, 0)).toBeCloseTo(summary.payables.total, 4);
    expect(summary.outsidePeriod.payables).toEqual({ count: 0, amount: 0 });
    expect(summary.precision).toBe(4);
    expect(settings.getDecimalPrecision).toHaveBeenCalledTimes(1);
    expect(aging.getSnapshot).toHaveBeenCalledWith(site, 'payable', { precision: 4 });
    expect(getOpenPayableBills).toHaveBeenCalledWith(site);
  });

  test.each([undefined, {}, { period: 'this_month' }, { startDate: '2026-12-01', endDate: '2026-12-31' }])(
    'defaults to this month, preserves explicit dates and reports older debt outside them: %p',
    async (query) => {
      const summary = await getSummary(site, superadmin, now, query);
      expect(summary.period).toMatchObject({ startDate: '2026-12-01', endDate: '2026-12-31' });
      expect(summary.payables).toMatchObject({ total: 2082290000.0008, billCount: 2 });
      expect(summary.outsidePeriod.payables).toEqual({ count: 2, amount: 687701639.63 });
      expect(summary.actions.total + summary.outsidePeriod.actions.total).toBe(6);
    }
  );

  test('rounds the raw total once at the site precision', async () => {
    settings.getDecimalPrecision.mockResolvedValue(0);
    const summary = await getSummary(site, superadmin, now, { period: 'all' });
    expect(summary.payables.total).toBe(2769991640);
    expect(aging.getSnapshot).toHaveBeenCalledWith(site, 'payable', { precision: 0 });
  });

  test('does not expose payable amounts without the purchase report right', async () => {
    const summary = await getSummary(site, actorWith([[MENU.PURCHASE, ['read']]]), now, {});
    expect(summary.payables).toBeUndefined();
    expect(summary.outsidePeriod.payables).toBeUndefined();
    expect(aging.getSnapshot).not.toHaveBeenCalled();
  });
});

describe('purchase dashboard DP actions', () => {
  test('offers invoice-first DP billing and never a new legacy DP request, including completed SPKs', async () => {
    const order = {
      transactionDate: new Date('2026-12-01'),
      advanceAmount: 100,
      isService: true,
      items: [],
    };
    PurchaseOrder.find.mockReturnValue(
      queryOf([
        { ...order, _id: 'completed', transactionNumber: 'SPK/2026/12/0006', status: 'COMPLETED' },
        { ...order, _id: 'closed', status: 'CLOSED' },
        { ...order, _id: 'maintenance', status: 'MAINTENANCE' },
        { ...order, _id: 'legacy', status: 'WAITING_ADVANCE' },
        {
          ...order,
          _id: 'invoice-first',
          status: 'WAITING_ADVANCE',
          items: [{ quantity: 1, billedQty: 0, schedule: { kind: 'ADVANCE' } }],
        },
        {
          ...order,
          _id: 'billed-advance',
          status: 'WAITING_ADVANCE',
          items: [{ quantity: 1, billedQty: 1, schedule: { kind: 'ADVANCE' } }],
        },
      ])
    );
    const actions = await getActions(site, superadmin, now, undefined, {});
    expect(actions.items).toEqual([
      expect.objectContaining({
        key: 'fo-invoice-first',
        title: 'Catat faktur dari SPK',
        target: { type: 'purchaseOrder', id: 'invoice-first', transactionDate: order.transactionDate },
      }),
    ]);
    const requestCreator = actorWith([[MENU.PURCHASE_PAYMENT_REQUEST, ['read', 'create']]]);
    expect((await getActions(site, requestCreator, now, undefined, {})).total).toBe(0);
  });

  test('preserves approval of an existing legacy DP request for its assigned role', async () => {
    const actor = actorWith([[MENU.PURCHASE_APPROVAL_PAY, ['read', 'update']]]);
    PurchasePaymentRequest.find.mockReturnValue(
      queryOf([
        {
          _id: 'legacy-request',
          kind: 'DP',
          status: 'PENDING_APPROVAL',
          createdBy: 'someone-else',
          approvalStage: 0,
          approvalPlan: [{ roles: [{ role: 'chief-finance' }] }],
          transactionDate: new Date('2026-11-20'),
        },
      ])
    );
    expect((await getActions(site, actor, now, undefined, { period: 'all' })).items).toEqual([
      expect.objectContaining({ key: 'ar-legacy-request', target: expect.objectContaining({ type: 'paymentRequest' }) }),
    ]);
  });
});

describe('purchase action counter semantics', () => {
  test('sidebar totals equal period actions plus outside-period actions, deduplicated by target', async () => {
    PurchaseOrder.find.mockReturnValue(
      queryOf(
        ['2026-11-20', '2026-12-20'].map((date) => ({
          _id: date,
          status: 'WAITING_RECEIPT',
          transactionDate: new Date(date),
          items: [
            { quantity: 1, receivedQty: 0, billedQty: 0 },
            { quantity: 1, billedQty: 0, schedule: { kind: 'ADVANCE' } },
          ],
        }))
      )
    );
    const sidebarActions = await getActions(site, superadmin, now);
    const httpActions = await getActions(site, superadmin, now, undefined, {});
    const summary = await getSummary(site, superadmin, now, {});
    expect(httpActions.period.mode).toBe('this_month');
    expect(sidebarActions.period.mode).toBe('all');
    expect(httpActions.total).toBe(1);
    expect(httpActions.outsidePeriod.total).toBe(1);
    expect(httpActions.total + httpActions.outsidePeriod.total).toBe(sidebarActions.total);
    expect(summary.actions).toMatchObject({ total: httpActions.total, bySeverity: httpActions.bySeverity });
    expect(summary.outsidePeriod.actions.total).toBe(httpActions.outsidePeriod.total);
    expect(purchaseActionCounts([...httpActions.items, ...httpActions.outsidePeriod.items])).toEqual(
      purchaseActionCounts(sidebarActions.items)
    );
    expect(purchaseActionCounts(sidebarActions.items)).toEqual({
      requests: 0,
      orders: 2,
      receipts: 0,
      bills: 0,
      payments: 0,
    });
    const filtered = await getActions(site, superadmin, now, 'purchaseOrder', { period: 'this_month' });
    expect(filtered.total).toBe(1);
    expect(filtered.outsidePeriod.total).toBe(1);
    expect(filtered.items[0].target.id).toBe('2026-12-20');
    models.forEach((model) => model.find.mock.calls.forEach(([filter]) => expect(filter.site).toBe(site)));
  });

  test('keeps Chief Finance counts limited to the open role and enforces separation of duties', async () => {
    const actor = actorWith([[MENU.PURCHASE_APPROVAL_BAPP, ['read', 'update']]]);
    const receipt = {
      status: 'PENDING_APPROVAL',
      kind: 'SERVICE',
      createdBy: 'requester',
      approvalStage: 0,
      approvalPlan: [{ roles: [{ role: 'chief-finance' }] }],
      transactionDate: new Date('2026-12-20'),
    };
    GoodsReceipt.find.mockReturnValue(
      queryOf([
        { ...receipt, _id: 'december' },
        { ...receipt, _id: 'november', transactionDate: new Date('2026-11-20') },
        { ...receipt, _id: 'own', createdBy: actor.id },
        { ...receipt, _id: 'another-role', approvalPlan: [{ roles: [{ role: 'building-manager' }] }] },
        { ...receipt, _id: 'already-approved', approvals: [{ level: 0, role: 'chief-finance', by: actor.id }] },
      ])
    );
    const actions = await getActions(site, actor, now, undefined, {});
    const summary = await getSummary(site, actor, now, {});
    expect(actions.items.map((item) => item.target.id)).toEqual(['december']);
    expect(actions.outsidePeriod.items.map((item) => item.target.id)).toEqual(['november']);
    expect(summary.actions.total).toBe(1);
    expect(summary.outsidePeriod.actions.total).toBe(1);
    expect(purchaseActionCounts([...actions.items, ...actions.outsidePeriod.items]).receipts).toBe(
      summary.actions.total + summary.outsidePeriod.actions.total
    );
    expect(summary.payables).toBeUndefined();
  });
});
