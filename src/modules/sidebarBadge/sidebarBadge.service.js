const mongoose = require('mongoose');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const menuAccess = require('../../middlewares/menuAccess');
const { isUnrestricted } = require('../../utils/permissionRights');
const approvalEngine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');
const purchaseCommon = require('../purchase/purchase.common');
const pendingChangeService = require('../pendingChange/pendingChange.service');
const purchaseDashboardService = require('../purchaseDashboard/purchaseDashboard.service');
const { purchaseActionCounts } = require('../purchaseDashboard/purchaseDashboard.logic');
const saleService = require('../sale/sale.service');
const saleOrderService = require('../saleOrder/saleOrder.service');
const saleReturnService = require('../saleReturn/saleReturn.service');
const { Budget } = require('../budget/budget.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { BILL_PAYABLE_STATUSES, BILL_TYPE, EXPENSE_STAGE } = require('../purchaseBill/purchaseBill.constant');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const { PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');
const { SaleQuote } = require('../saleQuote/saleQuote.model');
const { REPORT_STATUS } = require('../assetReport/assetReport.constant');
const { AssetReport } = require('../assetReport/assetReport.model');
const assetRules = require('../assetReport/assetReport.rules');
const { StockTransfer } = require('../stock/stockTransfer.model');
const { TRANSFER_STATUS, OPNAME_STATUS } = require('../stock/stock.constant');
const { StockOpname } = require('../stock/stockOpname.model');
const opnameApproval = require('../stock/opname.approval');
const { Warehouse } = require('../warehouse/warehouse.model');
const { WarehouseMinStock } = require('../warehouse/warehouseMinStock.model');
const { StockBalance } = require('../stock/stockBalance.model');
const pettyCash = require('../pettyCash');
const pettyCashCommon = require('../pettyCash/pettyCash.common');
const { PettyCashCashBook } = require('../pettyCash/pettyCashCashBook.model');
const {
  CASH_BOOK_TYPE,
  COUNT_STATUS,
  REIMBURSEMENT_STATUS,
  VOUCHER_STATUS,
  ADVANCE_STATUS,
} = require('../pettyCash/pettyCash.constant');

const read = ACCESS_METHOD.READ;
const update = ACCESS_METHOD.UPDATE;
const create = ACCESS_METHOD.CREATE;
const unrestricted = (actor) => isUnrestricted(actor);
const can = (actor, menu, method = read) => menuAccess.can(actor, menu, method);
const lean = (query) => query.setOptions({ autopopulate: false }).lean();
const countDecidable = (documents, actor, segregation = false) =>
  documents.filter((doc) => approvalEngine.canDecide(doc, actor, { segregation })).length;

const expenseCounts = async (site, actor, segregation) => {
  const canApprove = can(actor, MENU.EXPENSE_APPROVAL, update);
  const canRequestPayment = can(actor, MENU.PURCHASE_PAYMENT_REQUEST, create);
  const canCreateVoucher = can(actor, MENU.PURCHASE_PAYMENT, create);
  if (!can(actor, MENU.EXPENSE) && !can(actor, MENU.EXPENSE_APPROVAL)) return 0;
  if (!canApprove && !canRequestPayment && !canCreateVoucher) return 0;

  const pending = canApprove
    ? await lean(
        PurchaseBill.find({
          site,
          type: BILL_TYPE.EXPENSE,
          expenseStage: { $in: [EXPENSE_STAGE.PENDING_VERIFICATION, EXPENSE_STAGE.PENDING_APPROVAL] },
        }).select('createdBy approvalPlan approvalStage approvals expenseStage')
      )
    : [];
  let legacyPlan = [];
  if (pending.some((doc) => doc.expenseStage === EXPENSE_STAGE.PENDING_VERIFICATION && !doc.approvalPlan?.length)) {
    try {
      legacyPlan = await approvalService.getPlanFor(site, 'EXPENSE');
    } catch (error) {
      if (error.statusCode !== 400) throw error;
    }
  }
  const approvalCount = pending.filter((doc) => {
    if (doc.expenseStage === EXPENSE_STAGE.PENDING_VERIFICATION) {
      const approvalDoc = doc.approvalPlan?.length
        ? doc
        : { ...doc, approvalPlan: legacyPlan, approvalStage: 0, approvals: [] };
      return approvalEngine.canDecide(approvalDoc, actor, { segregation });
    }
    return approvalEngine.canDecide(doc, actor, { segregation });
  }).length;

  if (!canRequestPayment && !canCreateVoucher) return approvalCount;
  const openExpenses = await lean(
    PurchaseBill.find({
      site,
      type: BILL_TYPE.EXPENSE,
      expenseStage: EXPENSE_STAGE.POSTED,
      status: { $in: BILL_PAYABLE_STATUSES },
      remainingAmount: { $gt: 0 },
      paidDirect: null,
    }).select('_id remainingAmount paidDirect')
  );
  if (!openExpenses.length) return approvalCount;

  const activeRequests = await lean(
    PurchasePaymentRequest.find({
      site,
      status: {
        $in: [
          PAYMENT_REQUEST_STATUS.DRAFT,
          PAYMENT_REQUEST_STATUS.PENDING_APPROVAL,
          PAYMENT_REQUEST_STATUS.APPROVED,
          PAYMENT_REQUEST_STATUS.PROCESSED,
        ],
      },
      'items.bill': { $in: openExpenses.map((expense) => expense._id) },
    }).select('status items.bill createdAt')
  );
  const activeByExpense = new Map();
  activeRequests.forEach((request) => {
    (request.items || []).forEach((item) => {
      const id = String(item.bill);
      const current = activeByExpense.get(id);
      if (!current || new Date(request.createdAt) > new Date(current.createdAt)) activeByExpense.set(id, request);
    });
  });
  const superAdmin = unrestricted(actor);
  const paymentCount = openExpenses.filter((expense) => {
    const request = activeByExpense.get(String(expense._id));
    return request
      ? (request.status === PAYMENT_REQUEST_STATUS.APPROVED && canCreateVoucher) || superAdmin
      : canRequestPayment;
  }).length;
  return approvalCount + paymentCount;
};

const inventoryCounts = async (site, actor, segregation) => {
  const superAdmin = unrestricted(actor);
  const [warehouseStock, transfers, opnames] = await Promise.all([
    superAdmin || can(actor, MENU.STOCK, read)
      ? (async () => {
          const warehouses = await lean(Warehouse.find({ site, isActive: true }).select('_id'));
          if (!warehouses.length) return 0;
          const warehouseIds = warehouses.map((warehouse) => warehouse._id);
          const minimums = await lean(
            WarehouseMinStock.find({ site, warehouse: { $in: warehouseIds }, minQty: { $gt: 0 } }).select(
              'warehouse product minQty'
            )
          );
          if (!minimums.length) return 0;
          const balances = await lean(
            StockBalance.find({
              site,
              warehouse: { $in: warehouseIds },
              product: { $in: [...new Set(minimums.map((minimum) => String(minimum.product)))] },
            }).select('warehouse product quantity')
          );
          const quantityByPair = new Map(
            balances.map((balance) => [
              `${String(balance.warehouse)}:${String(balance.product)}`,
              Number(balance.quantity) || 0,
            ])
          );
          return minimums.filter((minimum) => {
            const quantity = quantityByPair.get(`${String(minimum.warehouse)}:${String(minimum.product)}`) || 0;
            return quantity < Number(minimum.minQty);
          }).length;
        })()
      : 0,
    superAdmin || can(actor, MENU.STOCK_TRANSFER_APPROVAL, update)
      ? (async () => {
          const docs = await lean(
            StockTransfer.find({ site, status: TRANSFER_STATUS.PENDING_APPROVAL }).select(
              'createdBy approvalPlan approvalStage approvals'
            )
          );
          return countDecidable(docs, actor, segregation);
        })()
      : 0,
    superAdmin || can(actor, MENU.STOCK_OPNAME_APPROVAL, update)
      ? (async () => {
          const docs = await lean(
            StockOpname.find({ site, status: OPNAME_STATUS.PENDING_APPROVAL }).select('status createdBy history')
          );
          return docs.filter((doc) =>
            opnameApproval.canDecide(doc, actor.id || actor._id, {
              canApprove: can(actor, MENU.STOCK_OPNAME_APPROVAL, update),
              isSuperAdmin: superAdmin,
            })
          ).length;
        })()
      : 0,
  ]);
  return { warehouseStock, transfers, opnames };
};

const PURCHASE_ACTION_MENUS = [
  MENU.PURCHASE,
  MENU.PURCHASE_FPPBJ,
  MENU.PURCHASE_FPPBJ_VERIFY,
  MENU.PURCHASE_RECEIPT,
  MENU.PURCHASE_RETURN,
  MENU.PURCHASE_PAYMENT_REQUEST,
  MENU.PURCHASE_PAYMENT,
  MENU.PURCHASE_APPROVAL_PROC,
  MENU.PURCHASE_APPROVAL_REORDER,
  MENU.PURCHASE_APPROVAL_PRICE,
  MENU.PURCHASE_APPROVAL_BAPP,
  MENU.PURCHASE_APPROVAL_PAY,
  MENU.PURCHASE_REPORT,
];

const purchaseCounts = async (site, actor) => {
  if (!unrestricted(actor) && !PURCHASE_ACTION_MENUS.some((menu) => can(actor, menu, read))) {
    return purchaseActionCounts([]);
  }
  const { items } = await purchaseDashboardService.getActions(site, actor);
  return purchaseActionCounts(items);
};

const pettyCashCounts = async (site, actor) => {
  const superAdmin = unrestricted(actor);
  const approvals = [
    { menu: MENU.PETTY_CASH_APPROVAL_COUNT, Model: pettyCash.model.PettyCashCount, status: COUNT_STATUS.SUBMITTED },
    {
      menu: MENU.PETTY_CASH_APPROVAL_RMB,
      Model: pettyCash.model.PettyCashReimbursement,
      status: REIMBURSEMENT_STATUS.SUBMITTED,
    },
    { menu: MENU.PETTY_CASH_APPROVAL_VCH, Model: pettyCash.model.PettyCashVoucher, status: VOUCHER_STATUS.PENDING_APPROVAL },
    { menu: MENU.PETTY_CASH_APPROVAL_ADV, Model: pettyCash.model.PettyCashAdvance, status: ADVANCE_STATUS.PENDING_APPROVAL },
  ];
  const active = approvals.filter((item) => superAdmin || can(actor, item.menu, update));
  if (!active.length) return 0;
  const groups = await Promise.all(
    active.map(async ({ menu, Model, status }) => ({
      menu,
      docs: await lean(
        Model.find({ site, status }).select('createdBy submittedBy countedAt fund approvalPlan approvalStage approvals')
      ),
    }))
  );
  const counts = groups.flatMap(({ menu, docs }) => docs.map((doc) => ({ menu, doc })));
  const countDocs = counts.filter(({ menu }) => menu === MENU.PETTY_CASH_APPROVAL_COUNT).map(({ doc }) => doc);
  const latestActivityByFund = new Map();
  if (countDocs.length) {
    const fundIds = [...new Set(countDocs.map((doc) => String(doc.fund)))];
    const latestActivity = await PettyCashCashBook.aggregate([
      {
        $match: {
          site,
          fund: { $in: fundIds.map((id) => new mongoose.Types.ObjectId(id)) },
          type: { $ne: CASH_BOOK_TYPE.VARIANCE_ADJUSTMENT },
        },
      },
      { $group: { _id: '$fund', latest: { $max: '$createdAt' } } },
    ]);
    latestActivity.forEach((row) => latestActivityByFund.set(String(row._id), row.latest));
  }
  return counts.filter(({ menu, doc }) => {
    if (menu === MENU.PETTY_CASH_APPROVAL_COUNT) {
      const latest = latestActivityByFund.get(String(doc.fund));
      if (latest && new Date(latest) > new Date(doc.countedAt)) return false;
    }
    return pettyCashCommon.canDecide(doc, actor);
  }).length;
};

const getSidebarBadgeCounts = async (site, actor) => {
  const segregation = !unrestricted(actor)
    ? await purchaseCommon.getSegregationOfDuties(site, { createIfMissing: false })
    : false;
  const superAdmin = unrestricted(actor);
  const salesEnabled = superAdmin && can(actor, MENU.SALES, read);
  const [pendingChanges, assetDecisions, expenses, budget, inventory, purchases, pettyCashCount] = await Promise.all([
    can(actor, MENU.SETTING_APPROVAL, read) ? pendingChangeService.getPendingChangesCount(site) : 0,
    superAdmin || can(actor, MENU.ASSET_WRITE_OFF_APPROVAL, update)
      ? (async () => {
          const docs = await lean(
            AssetReport.find({ site, status: REPORT_STATUS.PENDING_APPROVAL }).select(
              'createdBy approvalPlan approvalStage approvals'
            )
          );
          return docs.filter((doc) => approvalEngine.canDecide(doc, actor, assetRules.decisionOptions(actor))).length;
        })()
      : 0,
    expenseCounts(site, actor, segregation),
    can(actor, MENU.BUDGET, read) && (superAdmin || can(actor, MENU.BUDGET_APPROVAL, update))
      ? (async () => {
          const docs = await lean(
            Budget.find({ site, status: 'PENDING_APPROVAL' }).select('createdBy approvalPlan approvalStage approvals')
          );
          return superAdmin ? docs.length : countDecidable(docs, actor, segregation);
        })()
      : 0,
    inventoryCounts(site, actor, segregation),
    purchaseCounts(site, actor),
    pettyCashCounts(site, actor),
  ]);

  let sales = { invoices: 0, quotes: 0, orders: 0, returns: 0 };
  if (salesEnabled) {
    const [invoices, quotes, orders, returns] = await Promise.all([
      saleService.getSales(site, { paymentStatus: ['UNPAID', 'OVERDUE'], page: 1, limit: 1 }),
      SaleQuote.countDocuments({ site, status: 'ACCEPTED', order: null }),
      saleOrderService.getSaleOrders(site, { page: 1, limit: 1 }),
      saleReturnService.getSaleReturns(site, { page: 1, limit: 1 }),
    ]);
    sales = {
      invoices: invoices.pagination.total,
      quotes,
      orders: (orders.summary?.ready?.count || 0) + (orders.summary?.partial?.count || 0),
      returns: (returns.summary?.waiting?.count || 0) + (returns.summary?.credit?.count || 0),
    };
  }
  return {
    pendingChanges: Number(pendingChanges.count) || 0,
    assetDecisions,
    expenses,
    budget,
    warehouseStock: inventory.warehouseStock,
    transfers: inventory.transfers,
    opname: inventory.opnames,
    sales,
    purchases,
    pettyCash: pettyCashCount,
  };
};

module.exports = { getSidebarBadgeCounts };
