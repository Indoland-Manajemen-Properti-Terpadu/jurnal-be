const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

// Exercise real list services without connecting to a database or changing documents.
const queryExec = mongoose.Query.prototype.exec;
const aggregateExec = mongoose.Aggregate.prototype.exec;
mongoose.Query.prototype.exec = async function queryResult() { return []; };
const aggregates = [];
mongoose.Aggregate.prototype.exec = async function aggregateResult() {
  aggregates.push({ model: this._model.modelName, pipeline: this.pipeline() });
  if (this._model.modelName === 'GoodsReceipt' && this.pipeline().some((stage) => stage.$facet)) return [{ rows: [], totals: [], summary: [] }];
  return [];
};
after(() => {
  mongoose.Query.prototype.exec = queryExec;
  mongoose.Aggregate.prototype.exec = aggregateExec;
});

test('summary keeps old debts/actions visible outside the period and includes future documents inside it', async () => {
  const settings = require('../../src/modules/setting/setting.service');
  const aging = require('../../src/modules/agingReport/agingReport.service');
  const common = require('../../src/modules/purchase/purchase.common');
  const priorPrecision = settings.getDecimalPrecision;
  const priorSnapshot = aging.getSnapshot;
  const priorSegregation = common.getSegregationOfDuties;
  const bills = [
    ['old', '2025-06-01', 1.2345], ['current', '2026-05-01', 2.2222], ['future', '2026-05-31', 3.3333],
  ].map(([id, date, amount]) => ({ _id: id, vendor: actor.id, transactionNumber: id, transactionDate: new Date(date), dueDate: new Date(date), remainingAmount: amount, status: 'VERIFIED', items: [] }));
  settings.getDecimalPrecision = async () => 3;
  common.getSegregationOfDuties = async () => false;
  aging.getSnapshot = async () => ({ rawInvoices: bills.slice(0, 2).map((bill) => ({ ...bill, party: { id: actor.id, name: 'Vendor' }, agingBucket: 'current' })), buckets: [{ key: 'current', label: 'Lancar' }], asOf: '2026-05-15', futureInvoices: [] });
  mongoose.Query.prototype.exec = async function summaryFixture() {
    if (this.model.modelName === 'PurchaseBill') {
      const filter = this.getFilter();
      if (filter.type === 'EXPENSE' || filter.kind) return [];
      return bills;
    }
    return [];
  };
  try {
    const { getSummary } = require('../../src/modules/purchaseDashboard/purchaseDashboard.service');
    const result = await getSummary(site, actor, new Date('2026-05-15T00:00:00Z'), { period: 'this_month' });
    assert.equal(result.payables.billCount, 2);
    assert.equal(result.payables.total, 5.556);
    assert.deepEqual(result.outsidePeriod.payables, { count: 1, amount: 1.235 });
    assert.equal(result.actions.total, 2);
    assert.equal(result.outsidePeriod.actions.total, 1);
    assert.equal(result.period.endDate, '2026-05-31');
    const noMoney = await getSummary(site, { ...actor, role: 'user', accessRole: [] }, new Date('2026-05-15T00:00:00Z'), { period: 'this_month' });
    assert.equal(noMoney.payables, undefined);
    assert.equal(noMoney.outsidePeriod.payables, undefined);
  } finally {
    settings.getDecimalPrecision = priorPrecision;
    aging.getSnapshot = priorSnapshot;
    common.getSegregationOfDuties = priorSegregation;
  }
});

const site = '507f1f77bcf86cd799439011';
const actor = { id: '507f1f77bcf86cd799439012', role: 'superadmin' };
const services = [
  ['PurchaseRequest', (query) => require('../../src/modules/purchaseRequest/purchaseRequest.service').getPurchaseRequests(site, query, actor, { precision: 3 })],
  ['PurchaseOrder', (query) => require('../../src/modules/purchaseOrder/purchaseOrder.service').getPurchaseOrders(site, query, { precision: 3 })],
  ['PurchaseBill', (query) => require('../../src/modules/purchaseBill/purchaseBill.service').getPurchaseBills(site, query, { precision: 3 })],
  ['PurchasePaymentRequest', (query) => require('../../src/modules/purchasePayment/paymentRequest.service').getPaymentRequests(site, query, { precision: 3 })],
  ['PurchaseReturn', (query) => require('../../src/modules/purchaseReturn/purchaseReturn.service').getPurchaseReturns(site, query)],
  ['PurchasePayment', (query) => require('../../src/modules/purchasePayment/purchasePayment.service').getPurchasePayments(site, query, actor)],
  ['PurchaseBill', (query) => require('../../src/modules/purchaseBill/purchaseBill.expense.service').getExpenses(site, query, null, { precision: 3 })],
  ['GoodsReceipt', (query) => require('../../src/modules/goodsReceipt/goodsReceipt.service').getGoodsReceipts(site, query, { precision: 3 })],
];

test('all eight list services apply periods, search and pagination consistently to site-scoped queries', async () => {
  // Register the same models as application startup; no connection is opened.
  require('../../src/app');
  for (const [modelName, read] of services) {
    const Model = mongoose.models[modelName];
    let matched;
    const originalPaginate = Model.paginate;
    Model.paginate = async (filter) => {
      matched = filter;
      return { results: [], page: 1, limit: 10, totalResults: 0, totalPages: 0 };
    };
    try {
      for (const query of [{ period: 'last_year' }, { period: 'all' }, { period: 'this_month', search: 'OLD-001' }]) {
        aggregates.length = 0;
        const result = await read(query);
        const filter = modelName === 'GoodsReceipt' ? aggregates.find((item) => item.model === modelName).pipeline[0].$match : matched;
        assert.equal(String(filter.site), site, modelName);
        assert.equal(Boolean(filter.transactionDate), query.period === 'last_year', modelName);
        assert.equal(result.totalResults, 0, modelName);
        assert.equal(result.period.searchAllDates, Boolean(query.search), modelName);
        if (query.search) assert.equal(result.period.mode, 'all', modelName);
        for (const aggregate of aggregates.filter((item) => item.model === modelName)) {
          const summaryFilter = aggregate.pipeline[0].$match;
          assert.equal(Boolean(summaryFilter.transactionDate || summaryFilter.$and?.[0]?.transactionDate), query.period === 'last_year', `${modelName} summary`);
        }
      }
    } finally {
      Model.paginate = originalPaginate;
    }
  }
});
