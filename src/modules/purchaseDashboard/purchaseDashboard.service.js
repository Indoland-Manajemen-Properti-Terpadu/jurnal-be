const moment = require('moment-timezone');
const mongoose = require('mongoose');
const { roundMoney } = require('../../utils/money');
const { resolvePeriod, periodFilter, inPeriod } = require('../purchase/purchase.period');
const agingReportService = require('../agingReport/agingReport.service');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD, ACCESS_ROLE_DEFAULT } = require('../../constant/roles');
const { AccessRole } = require('../../models/roleMenus/accessRole.model');
const { isUnrestricted } = require('../../utils/permissionRights');
const { round } = require('../../utils/math');
const {
  SLA_DAYS,
  buildActionSummary,
  payablesSummary,
  daysBetween,
  purchaseMonthPeriods,
  purchaseMonthSummary,
} = require('./purchaseDashboard.logic');
const { PurchaseRequest } = require('../purchaseRequest/purchaseRequest.model');
const {
  PR_STATUS,
  PROCUREMENT_STATUS,
  PROCUREMENT_ROUTE,
  PROCUREMENT_STATUS_LABEL,
  PROCUREMENT_ROUTE_LABEL,
} = require('../purchaseRequest/purchaseRequest.constant');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PurchaseOrderPriceChange } = require('../purchaseOrder/purchaseOrderPriceChange.model');
const { getRetentionPayables } = require('../purchaseBill/purchaseBill.release');
const {
  PO_STATUS,
  PO_RECEIVABLE_STATUSES,
  PO_BILLABLE_STATUSES,
  REORDER_INACTIVE_STATUSES,
} = require('../purchaseOrder/purchaseOrder.constant');
const { isBillOnly } = require('../purchaseOrder/purchaseOrder.status');
const { GoodsReceipt } = require('../goodsReceipt/goodsReceipt.model');
const { GR_STATUS, GR_KIND } = require('../goodsReceipt/goodsReceipt.constant');
const { getUnbilledReceiptSummary } = require('../goodsReceipt/goodsReceipt.status');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const {
  BILL_STATUS,
  BILL_KIND,
  BILL_PAYABLE_STATUSES,
  BILL_TYPE,
  EXPENSE_STAGE,
} = require('../purchaseBill/purchaseBill.constant');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const {
  PAYMENT_REQUEST_STATUS,
  PAYMENT_REQUEST_KIND,
  PAYMENT_REQUEST_OPEN_STATUSES,
  PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES,
} = require('../purchasePayment/paymentRequest.constant');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { PAYMENT_STATUS } = require('../purchasePayment/purchasePayment.constant');
const { getOpenPayableBills, getOutstandingVendorCredits } = require('../purchaseBill/purchaseBill.report');
const { RETURN_SETTLEMENT } = require('../purchaseReturn/purchaseReturn.constant');
const { canDecide } = require('../approval/approval.engine');
const common = require('../purchase/purchase.common');
const settingService = require('../setting/setting.service');
const { buildPurchaseChainFlow } = require('./purchaseDashboard.chain');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { paymentStagesForLines, paymentStagesForOrder, mergePaymentStages } = require('../purchase/paymentStage');

const { CREATE, READ, UPDATE } = ACCESS_METHOD;
const lean = (query) => query.setOptions({ autopopulate: false }).lean();
const nameOf = (contact) => (contact ? contact.companyName || contact.displayName || '' : '');
const sum = (list, pick) => list.reduce((total, item) => total + (pick(item) || 0), 0);

/** Names of the vendors of the documents, for the subtitles. */
const vendorNames = async (site, docs) => {
  const ids = [...new Set(docs.map((d) => d.vendor && String(d.vendor)).filter(Boolean))];
  if (ids.length === 0) return new Map();
  const { Contact } = mongoose.models;
  const contacts = await Contact.find({ _id: { $in: ids }, site }, { displayName: 1, companyName: 1 })
    .setOptions({ autopopulate: false })
    .lean();
  return new Map(contacts.map((c) => [String(c._id), nameOf(c)]));
};

/** Approval progress of a document as `(done/total)`. */
const progressOf = (doc) => {
  const total = (doc.approvalPlan || []).length;
  const done = doc.approvalStage === null || doc.approvalStage === undefined ? total : doc.approvalStage;
  return total > 0 ? ` (${done + 1}/${total})` : '';
};

/**
 * What waits for the actor across the purchase flow, as far as their rights reach: the late ones first. Each
 * item names the document to open (`target`).
 * @param {string} site
 * @param {Object} actor - `req.user`
 * @param {Date} [now]
 * @param {string} [targetType] - Restrict results to one `target.type`.
 */
const getActions = async (site, actor, now = new Date(), targetType, query = { period: 'all' }) => {
  const period = resolvePeriod(query, now);
  const can = (menu, method) => menuAccess.can(actor, menu, method);
  const segregation = await common.getSegregationOfDuties(site, { createIfMissing: false });
  const decides = (doc) => canDecide(doc, actor, { segregation });
  const me = String(actor.id || actor._id);
  const items = [];
  const add = (item) => items.push(item);
  const open = (type, doc) => ({ type, id: String(doc._id), transactionDate: doc.transactionDate });

  // requests
  const requests = await lean(
    PurchaseRequest.find({
      site,
      status: {
        $in: [PR_STATUS.DRAFT, PR_STATUS.RETURNED, PR_STATUS.SUBMITTED, PR_STATUS.VERIFIED, PR_STATUS.IN_PROCUREMENT],
      },
    })
  );
  requests.forEach((r) => {
    const sub = `${r.transactionNumber} · ${r.purpose || ''}`.trim();
    const mine = String(r.requester) === me || String(r.createdBy) === me;
    if (mine && can(MENU.PURCHASE_FPPBJ, UPDATE)) {
      if (r.status === PR_STATUS.RETURNED) {
        add({
          key: `k-${r._id}`,
          title: 'Permintaan dikembalikan',
          subtitle: `${r.transactionNumber} · ${r.returnNote}`,
          cta: 'Buka',
          target: open('purchaseRequest', r),
          since: r.returnedAt || r.transactionDate,
          limit: SLA_DAYS.returned,
        });
      }
      if (r.status === PR_STATUS.DRAFT) {
        add({
          key: `dr-${r._id}`,
          title: 'Draf permintaan belum diajukan',
          subtitle: r.transactionNumber,
          cta: 'Buka',
          target: open('purchaseRequest', r),
          since: r.transactionDate,
          limit: SLA_DAYS.draft,
        });
      }
    }
    if (r.status === PR_STATUS.SUBMITTED && can(MENU.PURCHASE_FPPBJ_VERIFY, UPDATE) && decides(r.requestApproval || {})) {
      add({
        key: `v-${r._id}`,
        title: 'Verifikasi permintaan',
        subtitle: sub,
        cta: 'Verifikasi',
        target: open('purchaseRequest', r),
        since: r.submittedOn || r.transactionDate,
        limit: SLA_DAYS.verify,
      });
    }
    if (r.status === PR_STATUS.VERIFIED && can(MENU.PURCHASE, UPDATE)) {
      add({
        key: `j-${r._id}`,
        title: 'Pilih jalur pengadaan',
        subtitle: sub,
        cta: 'Pilih jalur',
        target: open('purchaseRequest', r),
        since: r.verifiedAt || r.transactionDate,
        limit: SLA_DAYS.route,
      });
    }
    const proc = r.procurement || {};
    if (r.status === PR_STATUS.IN_PROCUREMENT) {
      if ([PROCUREMENT_STATUS.DRAFT, PROCUREMENT_STATUS.REJECTED].includes(proc.status) && can(MENU.PURCHASE, UPDATE)) {
        add({
          key: `p-${r._id}`,
          title: proc.status === PROCUREMENT_STATUS.REJECTED ? 'Revisi pengadaan (ditolak)' : 'Lengkapi pengadaan',
          subtitle: `${r.transactionNumber} · ${(proc.quotes || []).length} penawaran`,
          cta: 'Buka',
          target: open('purchaseRequest', r),
          since: proc.routedAt || r.verifiedAt || r.transactionDate,
          limit: SLA_DAYS.quotes,
        });
      }
      if (proc.status === PROCUREMENT_STATUS.SUBMITTED && can(MENU.PURCHASE_APPROVAL_PROC, UPDATE) && decides(r)) {
        add({
          key: `ap-${r._id}`,
          title: `Approval ${proc.route === PROCUREMENT_ROUTE.SINGLE ? 'vendor tunggal' : 'bidding'}${progressOf(r)}`,
          subtitle: sub,
          cta: 'Tinjau',
          target: open('purchaseRequest', r),
          since: r.submittedAt || proc.routedAt,
          limit: SLA_DAYS.approve,
        });
      }
      if (proc.status === PROCUREMENT_STATUS.APPROVED && can(MENU.PURCHASE, CREATE)) {
        add({
          key: `g-${r._id}`,
          title: 'Buat PO',
          subtitle: sub,
          cta: 'Buat',
          target: open('purchaseRequest', r),
          since: proc.approvedAt || r.submittedAt,
          limit: SLA_DAYS.po,
        });
      }
    }
  });

  // orders
  const orders = await lean(
    PurchaseOrder.find({
      site,
      status: {
        $in: can(MENU.PURCHASE_APPROVAL_REORDER, UPDATE)
          ? [...PO_BILLABLE_STATUSES, PO_STATUS.PENDING_APPROVAL]
          : PO_BILLABLE_STATUSES,
      },
    })
  );
  const advanceRequests = await lean(
    PurchasePaymentRequest.find({
      site,
      kind: PAYMENT_REQUEST_KIND.DP,
      status: { $in: [...PAYMENT_REQUEST_OPEN_STATUSES, PAYMENT_REQUEST_STATUS.PAID] },
    })
  );
  const withAdvance = new Set(advanceRequests.map((r) => String(r.purchaseOrder)));
  const receipts = await lean(
    GoodsReceipt.find({ site, status: { $in: [GR_STATUS.POSTED, GR_STATUS.PENDING_APPROVAL, GR_STATUS.REJECTED] } })
  );
  const bills = await lean(
    PurchaseBill.find({
      site,
      status: { $in: [BILL_STATUS.DRAFT, ...BILL_PAYABLE_STATUSES] },
      $or: [{ type: BILL_TYPE.INVOICE }, { type: { $exists: false } }],
    })
  );
  const expenses = await lean(
    PurchaseBill.find({
      site,
      type: BILL_TYPE.EXPENSE,
      $or: [
        {
          expenseStage: {
            $in: [
              EXPENSE_STAGE.DRAFT,
              EXPENSE_STAGE.RETURNED,
              EXPENSE_STAGE.PENDING_VERIFICATION,
              EXPENSE_STAGE.PENDING_APPROVAL,
            ],
          },
        },
        {
          expenseStage: EXPENSE_STAGE.POSTED,
          status: { $in: BILL_PAYABLE_STATUSES },
          remainingAmount: { $gt: 0 },
        },
      ],
    })
  );
  const payRequests = await lean(
    PurchasePaymentRequest.find({
      site,
      status: {
        $in: [PAYMENT_REQUEST_STATUS.PENDING_APPROVAL, PAYMENT_REQUEST_STATUS.APPROVED, ...PAYMENT_REQUEST_OPEN_STATUSES],
      },
    })
  );
  const vouchers = await lean(
    PurchasePayment.find({
      site,
      status: {
        $in: [PAYMENT_STATUS.DRAFT, PAYMENT_STATUS.PENDING_APPROVAL, PAYMENT_STATUS.APPROVED, PAYMENT_STATUS.ISSUED],
      },
    })
  );
  const names = await vendorNames(site, [...orders, ...receipts, ...bills, ...expenses, ...payRequests, ...vouchers]);
  const vendor = (doc) => names.get(String(doc.vendor)) || '';
  const actorRoleIds = (actor.accessRole || []).map((role) => (role && role._id ? role._id : role)).filter(Boolean);
  const actorIsAccountant =
    isUnrestricted(actor) ||
    (actorRoleIds.length > 0 &&
      !!(await AccessRole.exists({
        _id: { $in: actorRoleIds },
        name: ACCESS_ROLE_DEFAULT.ACCOUNTANT,
      })));

  orders.forEach((o) => {
    if (o.status === PO_STATUS.PENDING_APPROVAL) {
      if (decides(o)) {
        const increased = o.reorder && (o.reorder.priceIncreased || o.reorder.totalIncreased);
        add({
          key: `ou-${o._id}`,
          title: increased ? 'Setujui pesan ulang, harga naik' : 'Setujui pesan ulang',
          subtitle: `${o.transactionNumber} · ${vendor(o)}${progressOf(o)}`,
          cta: 'Buka',
          target: open('purchaseOrder', o),
          since: o.submittedAt,
          limit: SLA_DAYS.approve,
        });
      }
      return;
    }
    const label = o.isService ? 'SPK' : 'PO';
    if (o.advanceAmount > 0 && !withAdvance.has(String(o._id)) && can(MENU.PURCHASE_PAYMENT_REQUEST, CREATE)) {
      add({
        key: `d-${o._id}`,
        title: 'Ajukan DP / CBD',
        subtitle: `${o.transactionNumber} · ${vendor(o)}`,
        cta: 'Buka',
        target: open('purchaseOrder', o),
        since: o.sentAt || o.transactionDate,
        limit: SLA_DAYS.prDp,
      });
    }
    const receivable = o.withReceipt !== false && PO_RECEIVABLE_STATUSES.includes(o.status);
    const toReceive = (o.items || []).some((i) => !isBillOnly(i) && i.quantity - i.receivedQty - (i.pendingQty || 0) > 0);
    if (receivable && toReceive && can(MENU.PURCHASE_RECEIPT, CREATE)) {
      add({
        key: `r-${o._id}`,
        title: o.isService ? 'Catat BAPP' : 'Catat penerimaan barang',
        subtitle: `${o.transactionNumber} · ${vendor(o)}`,
        cta: 'Catat',
        target: open('purchaseOrder', o),
        due: o.expectedDate,
      });
    }
    const toBill = (o.items || []).some((i) => (o.withReceipt === false || isBillOnly(i)) && i.quantity - i.billedQty > 0);
    if (toBill && can(MENU.PURCHASE, CREATE)) {
      add({
        key: `fo-${o._id}`,
        title: `Catat faktur dari ${label}`,
        subtitle: `${o.transactionNumber} · ${vendor(o)}`,
        cta: 'Buka',
        target: open('purchaseOrder', o),
        since: o.sentAt || o.transactionDate,
        limit: SLA_DAYS.invoice,
      });
    }
  });

  if (can(MENU.PURCHASE_APPROVAL_PRICE, UPDATE)) {
    const pendingPriceChanges = await lean(PurchaseOrderPriceChange.find({ site, status: 'PENDING_APPROVAL' }));
    const orderById = new Map(orders.map((order) => [String(order._id), order]));
    pendingPriceChanges.forEach((change) => {
      const order = orderById.get(String(change.purchaseOrder));
      if (!order || !decides(change)) return;
      add({
        key: `pc-${change._id}`,
        title: 'Setujui perubahan harga PO/SPK',
        subtitle: `${order.transactionNumber} · ${vendor(order)}${progressOf(change)}`,
        cta: 'Tinjau',
        target: open('purchaseOrder', order),
        since: change.createdAt,
        limit: SLA_DAYS.approve,
      });
    });
  }

  receipts.forEach((g) => {
    const doc = g.kind === GR_KIND.SERVICE ? 'BAPP' : 'FPB';
    if (g.status === GR_STATUS.PENDING_APPROVAL && can(MENU.PURCHASE_APPROVAL_BAPP, UPDATE) && decides(g)) {
      add({
        key: `ba-${g._id}`,
        title: `Setujui BAPP${progressOf(g)}`,
        subtitle: `${g.transactionNumber} · ${vendor(g)}`,
        cta: 'Tinjau',
        target: open('goodsReceipt', g),
        since: g.submittedAt || g.transactionDate,
        limit: SLA_DAYS.bapp,
      });
    }
    if (g.status === GR_STATUS.REJECTED && can(MENU.PURCHASE_RECEIPT, UPDATE)) {
      add({
        key: `br-${g._id}`,
        title: 'Perbaiki BAPP yang ditolak',
        subtitle: `${g.transactionNumber} · ${g.rejectionReason || ''}`,
        cta: 'Buka',
        target: open('goodsReceipt', g),
        since: g.rejectedAt || g.transactionDate,
        limit: SLA_DAYS.returned,
      });
    }
    const toBill = (g.items || []).some((i) => i.receivedQty - i.billedQty > 0);
    if (g.status === GR_STATUS.POSTED && toBill && can(MENU.PURCHASE, CREATE)) {
      add({
        key: `f-${g._id}`,
        title: `Catat faktur dari ${doc}`,
        subtitle: `${g.transactionNumber} · ${vendor(g)}`,
        cta: 'Buka',
        target: open('goodsReceipt', g),
        since: g.transactionDate,
        limit: SLA_DAYS.invoice,
      });
    }
  });

  const held = new Map();
  payRequests
    .filter((r) => r.kind === PAYMENT_REQUEST_KIND.SETTLEMENT && PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES.includes(r.status))
    .forEach((r) => (r.items || []).forEach((i) => held.set(String(i.bill), (held.get(String(i.bill)) || 0) + i.amount)));
  bills.forEach((b) => {
    if (b.status === BILL_STATUS.DRAFT && can(MENU.PURCHASE, UPDATE)) {
      add({
        key: `vb-${b._id}`,
        title: 'Verifikasi faktur',
        subtitle: `${b.transactionNumber} · ${vendor(b)}`,
        cta: 'Buka',
        target: open('purchaseBill', b),
        since: b.transactionDate,
        limit: SLA_DAYS.invoice,
      });
    }
    const free = round((b.remainingAmount || 0) - (held.get(String(b._id)) || 0), 2);
    if (BILL_PAYABLE_STATUSES.includes(b.status) && free > 0 && can(MENU.PURCHASE_PAYMENT_REQUEST, CREATE)) {
      add({
        key: `b-${b._id}`,
        title: 'Ajukan pembayaran faktur',
        subtitle: `${b.transactionNumber} · ${vendor(b)}`,
        cta: 'Buka',
        target: open('purchaseBill', b),
        due: b.dueDate,
      });
    }
  });

  expenses.forEach((expense) => {
    const subtitle = `${expense.transactionNumber} · ${vendor(expense)}`;
    if (expense.expenseStage === EXPENSE_STAGE.DRAFT && String(expense.createdBy) === me && can(MENU.EXPENSE, UPDATE)) {
      add({
        key: `ed-${expense._id}`,
        title: 'Lengkapi & ajukan draf biaya',
        subtitle,
        cta: 'Lengkapi & ajukan',
        target: open('expense', expense),
        since: expense.updatedAt || expense.transactionDate,
        limit: SLA_DAYS.draft,
      });
    }
    if (expense.expenseStage === EXPENSE_STAGE.RETURNED && String(expense.createdBy) === me && can(MENU.EXPENSE, UPDATE)) {
      add({
        key: `er-${expense._id}`,
        title: 'Perbaiki biaya yang dikembalikan',
        subtitle: `${subtitle} · ${expense.expenseReturnNote || ''}`,
        cta: 'Buka',
        target: open('expense', expense),
        since: expense.updatedAt || expense.transactionDate,
        limit: SLA_DAYS.returned,
      });
    }
    if (expense.expenseStage === EXPENSE_STAGE.PENDING_VERIFICATION && actorIsAccountant && can(MENU.EXPENSE, UPDATE)) {
      add({
        key: `ev-${expense._id}`,
        title: 'Verifikasi biaya',
        subtitle,
        cta: 'Verifikasi',
        target: open('expense', expense),
        since: expense.submittedAt || expense.transactionDate,
        limit: SLA_DAYS.verify,
      });
    }
    if (expense.expenseStage === EXPENSE_STAGE.PENDING_APPROVAL && can(MENU.EXPENSE_APPROVAL, UPDATE) && decides(expense)) {
      add({
        key: `ea-${expense._id}`,
        title: `Persetujuan biaya${progressOf(expense)}`,
        subtitle,
        cta: 'Tinjau',
        target: open('expense', expense),
        since: expense.verifiedAt || expense.submittedAt || expense.transactionDate,
        limit: SLA_DAYS.approve,
      });
    }
    if (expense.expenseStage === EXPENSE_STAGE.POSTED && can(MENU.PURCHASE_PAYMENT_REQUEST, CREATE)) {
      const free = round((expense.remainingAmount || 0) - (held.get(String(expense._id)) || 0), 2);
      if (BILL_PAYABLE_STATUSES.includes(expense.status) && free > 0) {
        add({
          key: `ep-${expense._id}`,
          title: 'Ajukan pembayaran biaya',
          subtitle,
          cta: 'Buka',
          target: open('expense', expense),
          due: expense.dueDate,
        });
      }
    }
  });

  payRequests.forEach((r) => {
    if (r.status === PAYMENT_REQUEST_STATUS.PENDING_APPROVAL && can(MENU.PURCHASE_APPROVAL_PAY, UPDATE) && decides(r)) {
      add({
        key: `ar-${r._id}`,
        title: `Approval Payment Request ${r.kind === PAYMENT_REQUEST_KIND.DP ? 'DP' : 'pelunasan'}${progressOf(r)}`,
        subtitle: `${r.transactionNumber} · ${vendor(r)}`,
        cta: 'Tinjau',
        target: open('paymentRequest', r),
        since: r.submittedAt || r.transactionDate,
        limit: SLA_DAYS.prApprove,
      });
    }
    if (r.status === PAYMENT_REQUEST_STATUS.APPROVED && can(MENU.PURCHASE_PAYMENT, CREATE)) {
      add({
        key: `fp-${r._id}`,
        title: 'Buat Payment Voucher',
        subtitle: `${r.transactionNumber} · ${vendor(r)}`,
        cta: 'Buat',
        target: open('paymentRequest', r),
        since: r.approvedAt || r.transactionDate,
        limit: SLA_DAYS.pv,
        due: r.dueDate,
      });
    }
  });
  vouchers.forEach((v) => {
    const canUpdate = can(MENU.PURCHASE_PAYMENT, UPDATE);
    const waiting = v.status === PAYMENT_STATUS.PENDING_APPROVAL && can(MENU.PURCHASE_APPROVAL_PV, UPDATE) && decides(v);
    const draft = v.status === PAYMENT_STATUS.DRAFT && v.approvalRequired && canUpdate;
    const approved = v.status === PAYMENT_STATUS.APPROVED && canUpdate;
    const payable =
      (v.status === PAYMENT_STATUS.ISSUED || (v.status === PAYMENT_STATUS.DRAFT && !v.approvalRequired)) && canUpdate;
    if (waiting || draft || approved || payable) {
      let title = 'Catat pembayaran';
      let cta = 'Bayar';
      if (waiting) {
        title = `Approval Payment Voucher${progressOf(v)}`;
        cta = 'Tinjau';
      } else if (draft) {
        title = 'Ajukan Payment Voucher';
        cta = 'Ajukan';
      } else if (approved) {
        title = 'Terbitkan Payment Voucher';
        cta = 'Terbitkan';
      }
      add({
        key: `pv-${v._id}`,
        title,
        subtitle: `${v.transactionNumber} · ${vendor(v)}`,
        cta,
        target: open('purchasePayment', v),
        since: v.submittedAt || v.transactionDate,
        limit: payable ? SLA_DAYS.pay : SLA_DAYS.pv,
      });
    }
  });

  const matching = items.filter((item) => inPeriod(item.target.transactionDate, period));
  const outside = items.filter((item) => !inPeriod(item.target.transactionDate, period));
  return {
    ...buildActionSummary(matching, now, targetType),
    period,
    outsidePeriod: buildActionSummary(outside, now, targetType),
  };
};

/**
 * The purchase summary: documents open at each stage of the flow, procurement routes, what is ready to pay and,
 * for users who may read the purchase report, the payables with aging.
 */
const getSummary = async (site, actor, now = new Date(), query = {}) => {
  const period = resolvePeriod(query, now);
  const dateFilter = periodFilter(query, now);
  const canReadReport = menuAccess.can(actor, MENU.PURCHASE_REPORT, READ);
  const [precision, requests, orders, unbilled, allBills, allPayRequests, actions] = await Promise.all([
    settingService.getDecimalPrecision(site),
    lean(
      PurchaseRequest.find({
        site,
        ...dateFilter,
        status: {
          $in: [PR_STATUS.DRAFT, PR_STATUS.SUBMITTED, PR_STATUS.VERIFIED, PR_STATUS.RETURNED, PR_STATUS.IN_PROCUREMENT],
        },
        'purchaseOrders.0': { $exists: false },
      }).select('procurement.route requiredDate')
    ),
    lean(
      PurchaseOrder.find({
        site,
        ...dateFilter,
        status: {
          $in: [
            PO_STATUS.WAITING_ADVANCE,
            PO_STATUS.WAITING_RECEIPT,
            PO_STATUS.WAITING_BILL,
            PO_STATUS.PARTIAL_RECEIVED,
            PO_STATUS.RECEIVED,
          ],
        },
      }).select('status withReceipt items')
    ),
    getUnbilledReceiptSummary(site, dateFilter),
    getOpenPayableBills(site),
    lean(
      PurchasePaymentRequest.find({ site, status: { $in: PAYMENT_REQUEST_OPEN_STATUSES } }).select(
        'status kind amount items.bill transactionDate'
      )
    ),
    getActions(site, actor, now, undefined, query),
  ]);

  const bills = allBills.filter((bill) => inPeriod(bill.transactionDate, period));
  const payRequests = allPayRequests.filter((request) => inPeriod(request.transactionDate, period));
  const awaitingReceipt = (order) =>
    order.withReceipt !== false &&
    [PO_STATUS.WAITING_ADVANCE, ...PO_RECEIVABLE_STATUSES].includes(order.status) &&
    (order.items || []).some((line) => !isBillOnly(line) && round(line.quantity - (line.receivedQty || 0), 4) > 0);
  const ordersToReceive = orders.filter(awaitingReceipt);
  const ordersToBill = orders.filter(
    (order) =>
      !awaitingReceipt(order) &&
      (order.items || []).some(
        (line) => (order.withReceipt === false || isBillOnly(line)) && round(line.quantity - (line.clearedQty || 0), 4) > 0
      )
  );
  const requestedBills = new Set(
    allPayRequests
      .filter((request) => request.kind === PAYMENT_REQUEST_KIND.SETTLEMENT)
      .flatMap((request) => (request.items || []).map((item) => String(item.bill)))
  );
  const ready = payRequests.filter((r) => r.status === PAYMENT_REQUEST_STATUS.APPROVED);
  const bidding = requests.filter((r) => r.procurement?.route === PROCUREMENT_ROUTE.BIDDING).length;
  const single = requests.filter((r) => r.procurement?.route === PROCUREMENT_ROUTE.SINGLE).length;
  const summary = {
    precision,
    period,
    outsidePeriod: { actions: actions.outsidePeriod },
    flow: [
      { key: 'request', label: 'Permintaan', count: requests.length },
      { key: 'order', label: 'Menunggu barang/jasa', count: ordersToReceive.length },
      { key: 'receipt', label: 'Menunggu faktur', count: unbilled.count + ordersToBill.length },
      {
        key: 'bill',
        label: 'Faktur belum diajukan',
        count: bills.filter((bill) => !requestedBills.has(String(bill._id))).length,
      },
      {
        key: 'payment',
        label: 'Pembayaran diproses',
        count: payRequests.filter((r) =>
          [
            PAYMENT_REQUEST_STATUS.PENDING_APPROVAL,
            PAYMENT_REQUEST_STATUS.APPROVED,
            PAYMENT_REQUEST_STATUS.PROCESSED,
          ].includes(r.status)
        ).length,
      },
    ],
    procurement: {
      count: requests.length,
      bidding,
      single,
      unassigned: requests.length - bidding - single,
      pastRequiredDate: requests.filter((r) => r.requiredDate && daysBetween(r.requiredDate, now) > 0).length,
    },
    readyToPay: {
      count: ready.length,
      amount: round(
        sum(ready, (r) => r.amount),
        precision
      ),
    },
    unbilledReceipts: { count: unbilled.count, ...(canReadReport ? { amount: round(unbilled.amount, precision) } : {}) },
    actions: { total: actions.total, late: actions.late, bySeverity: actions.bySeverity, oldest: actions.oldest },
  };

  if (canReadReport) {
    const periods = purchaseMonthPeriods(now);
    if (period.startDate || period.endDate) {
      const bounds = dateFilter.transactionDate;
      const startDate = bounds.$gte || new Date(0);
      const endDate = bounds.$lte || moment(now).tz('Asia/Jakarta').endOf('year').toDate();
      const previousEnd = moment(startDate).subtract(1, 'millisecond');
      const previousStart = moment(startDate).subtract(moment(endDate).diff(startDate, 'days') + 1, 'days');
      periods.current = { startDate, endDate };
      periods.previousMonth = { startDate: previousStart.toDate(), endDate: previousEnd.toDate() };
      periods.previousComparable = periods.previousMonth;
    }
    const [names, held, { advances, returns }, monthlyBills] = await Promise.all([
      vendorNames(site, allBills),
      getRetentionPayables(site, { today: now, dateFilter, precision }),
      getOutstandingVendorCredits(site, undefined, dateFilter),
      lean(
        PurchaseBill.find({
          site,
          kind: { $ne: BILL_KIND.RETENTION_RELEASE },
          status: { $in: [...BILL_PAYABLE_STATUSES, BILL_STATUS.PAID] },
          transactionDate: { $gte: periods.previousMonth.startDate, $lte: periods.current.endDate },
        }).select('transactionDate items.amount items.discountAmount items.freightAmount items.advanceCost')
      ),
    ]);
    const agingReport = await agingReportService.getSnapshot(site, 'payable', { precision });
    agingReport.rawInvoices.forEach((invoice) => names.set(invoice.party.id, invoice.party.name));
    // The dated aging snapshot intentionally excludes future invoices. Operational period cards include them.
    const todayEnd = moment(now).tz('Asia/Jakarta').endOf('day').toDate();
    const payableInvoices = [
      ...agingReport.rawInvoices,
      ...allBills
        .filter((bill) => bill.transactionDate > todayEnd)
        .map((bill) => ({
          transactionDate: bill.transactionDate,
          dueDate: bill.dueDate,
          remainingAmount: bill.remainingAmount,
          party: { id: String(bill.vendor) },
          agingBucket: 'current',
        })),
    ];
    summary.payables = payablesSummary(
      payableInvoices
        .filter((invoice) => inPeriod(invoice.transactionDate, period))
        .map((invoice) => ({
          vendor: invoice.party.id,
          remainingAmount: invoice.remainingAmount,
          dueDate: invoice.dueDate,
        })),
      now,
      precision,
      names,
      true
    );
    summary.payables.aging = agingReport.buckets.map(({ key, label }) => ({
      key,
      label,
      amount: roundMoney(
        sum(
          payableInvoices.filter((invoice) => inPeriod(invoice.transactionDate, period) && invoice.agingBucket === key),
          (invoice) => invoice.remainingAmount
        ),
        precision
      ),
    }));
    const outsideBills = payableInvoices.filter((invoice) => !inPeriod(invoice.transactionDate, period));
    summary.outsidePeriod.payables = {
      count: outsideBills.length,
      amount: roundMoney(
        sum(outsideBills, (invoice) => invoice.remainingAmount),
        precision
      ),
    };
    summary.payables.agingAsOf = agingReport.asOf;
    summary.payables.agingTotal = summary.payables.total;
    summary.payables.futureInvoices = agingReport.futureInvoices;
    summary.purchaseMonth = purchaseMonthSummary(monthlyBills, periods, precision);
    const creditOf = (rows) => ({
      count: sum(rows, (r) => r.count),
      amount: round(
        sum(rows, (r) => r.amount),
        precision
      ),
    });
    summary.vendorCredits = {
      advances: creditOf(advances),
      returnCredits: creditOf(returns.filter((r) => r._id.settlement !== RETURN_SETTLEMENT.REFUND)),
      pendingRefunds: creditOf(returns.filter((r) => r._id.settlement === RETURN_SETTLEMENT.REFUND)),
    };
    // retention held back from the vendors until the maintenance period ends: not part of the payables above
    summary.retention = {
      total: held.total,
      count: held.count,
      releasableCount: held.releasableCount,
      orders: held.rows.map((r) => ({
        purchaseOrder: r.purchaseOrder,
        transactionNumber: r.transactionNumber,
        vendorName: r.vendorName,
        balance: r.balance,
        state: r.state,
        stateLabel: r.stateLabel,
        releasableFrom: r.releasableFrom,
        daysLeft: r.daysLeft,
      })),
    };
  }
  return summary;
};

module.exports = { getActions, getSummary };

const CHAIN_TYPES = {
  purchaseRequest: 'PurchaseRequest',
  purchaseOrder: 'PurchaseOrder',
  goodsReceipt: 'GoodsReceipt',
  purchaseBill: 'PurchaseBill',
  paymentRequest: 'PurchasePaymentRequest',
  purchasePayment: 'PurchasePayment',
  purchaseReturn: 'PurchaseReturn',
};

const idsOf = (list) => [...new Set(list.filter(Boolean).map(String))];
const refList = (docs, extra = () => ({})) =>
  docs
    .map((d) => ({ id: String(d._id), transactionNumber: d.transactionNumber, status: d.status, ...extra(d) }))
    .sort((a, b) => a.transactionNumber.localeCompare(b.transactionNumber));

/**
 * Every document linked to one purchase document ("Alur pembelian"): its request, orders, receipts, bills, payment
 * requests, vouchers and returns, as numbers and statuses. A bill without order starts its own chain.
 * @param {string} site
 * @param {{type: string, id: string}} start - type is a key of CHAIN_TYPES
 */
const getChain = async (site, { type, id }) => {
  const find = (Model, filter, select) => lean(Model.find({ site, ...filter }).select(select));
  const start = await lean(mongoose.models[CHAIN_TYPES[type]].findOne({ _id: id, site }));
  if (!start) return null;

  // walk up to the requests and orders the document belongs to
  let requestIds = [];
  let orderIds = [];
  let billIds = [];
  if (type === 'purchaseRequest') requestIds = [id];
  if (type === 'purchaseOrder') orderIds = [id];
  if (type === 'goodsReceipt') orderIds = [start.purchaseOrder];
  if (type === 'purchaseBill') billIds = [id];
  if (type === 'purchaseReturn') billIds = [start.bill];
  let payRequestIds = [];
  if (type === 'paymentRequest') payRequestIds = [id];
  if (type === 'purchasePayment') payRequestIds = start.paymentRequests || [];
  if (payRequestIds.length) {
    const requests = await find(PurchasePaymentRequest, { _id: { $in: payRequestIds } }, 'purchaseOrder items');
    orderIds = [...orderIds, ...requests.map((r) => r.purchaseOrder)];
    billIds = [...billIds, ...requests.flatMap((r) => (r.items || []).map((i) => i.bill))];
  }
  if (billIds.length) {
    const startBills = await find(
      PurchaseBill,
      { _id: { $in: billIds } },
      'purchaseOrders retentionRelease items.purchaseOrder'
    );
    orderIds = [
      ...orderIds,
      ...startBills.flatMap((b) => [
        ...(b.purchaseOrders || []),
        b.retentionRelease && b.retentionRelease.purchaseOrder,
        ...(b.items || []).map((item) => item.purchaseOrder),
      ]),
    ];
  }
  if (orderIds.length) {
    const startOrders = await find(PurchaseOrder, { _id: { $in: idsOf(orderIds) } }, 'purchaseRequest');
    requestIds = [...requestIds, ...startOrders.map((o) => o.purchaseRequest)];
  }

  // A request shows all of its orders. Any other document follows only its own order(s),
  // so a reorder sharing the original FPPBJ never inherits the source PO's receipts or payments.
  const requests = await find(
    PurchaseRequest,
    { _id: { $in: idsOf(requestIds) } },
    'transactionNumber status purpose procurement.route procurement.status'
  );
  const orderFilter =
    type === 'purchaseRequest'
      ? { purchaseRequest: { $in: requests.map((request) => request._id) } }
      : { _id: { $in: idsOf(orderIds) } };
  const orders = await find(
    PurchaseOrder,
    orderFilter,
    // The ADVANCE schedule must retain its item id to match bill.items.purchaseOrderItem.
    'transactionNumber status isService total purchaseRequest reorder.sourceOrder approvalStage approvalPlan rejectionReason advanceAmount termSnapshot.periodUnit items._id items.schedule retention.heldAmount'
  );
  const orderObjectIds = orders.map((o) => o._id);
  const [receipts, bills] = await Promise.all([
    find(
      GoodsReceipt,
      { purchaseOrder: { $in: orderObjectIds } },
      'transactionNumber status kind purchaseOrder transactionDate items.purchaseOrderItem'
    ),
    find(
      PurchaseBill,
      {
        $or: [
          { _id: { $in: idsOf(billIds) } },
          { purchaseOrders: { $in: orderObjectIds } },
          { 'items.purchaseOrder': { $in: orderObjectIds } },
          { 'retentionRelease.purchaseOrder': { $in: orderObjectIds } },
        ],
      },
      'transactionNumber transactionDate status finalAmount remainingAmount source kind purchaseOrders goodsReceipts retentionRelease.purchaseOrder items.purchaseOrder items.purchaseOrderItem items.goodsReceipt'
    ),
  ]);
  const billObjectIds = bills.map((b) => b._id);
  const [payRequests, returns] = await Promise.all([
    find(
      PurchasePaymentRequest,
      { $or: [{ purchaseOrder: { $in: orderObjectIds } }, { 'items.bill': { $in: billObjectIds } }] },
      'transactionNumber status kind amount purchaseOrder items.bill'
    ),
    find(
      mongoose.models.PurchaseReturn,
      { bill: { $in: billObjectIds } },
      'transactionNumber status settlement finalAmount'
    ),
  ]);
  const vouchers = await find(
    PurchasePayment,
    { paymentRequests: { $in: payRequests.map((r) => r._id) } },
    'transactionNumber status totalAmount paidAt paymentRequests items.kind items.bill items.purchaseOrder'
  );

  const ordersById = new Map(orders.map((order) => [String(order._id), order]));
  const billsById = new Map(bills.map((bill) => [String(bill._id), bill]));
  const paymentStagesForRequest = (request) =>
    request.kind === PAYMENT_REQUEST_KIND.DP
      ? paymentStagesForOrder(ordersById.get(String(request.purchaseOrder)), [SCHEDULE_KIND.ADVANCE])
      : mergePaymentStages(
          (request.items || []).flatMap((item) => {
            const bill = billsById.get(String(item.bill));
            return bill ? paymentStagesForLines(bill.items, ordersById) : [];
          })
        );
  const paymentStagesForVoucher = (voucher) =>
    mergePaymentStages(
      (voucher.items || []).flatMap((item) => {
        if (item.bill) {
          const bill = billsById.get(String(item.bill));
          return bill ? paymentStagesForLines(bill.items, ordersById) : [];
        }
        if (item.purchaseOrder) {
          return paymentStagesForOrder(ordersById.get(String(item.purchaseOrder)), [SCHEDULE_KIND.ADVANCE]);
        }
        return [];
      })
    );

  const refs = {
    purchaseRequests: refList(
      requests.map((request) => {
        const active = orders.some(
          (order) =>
            order.reorder?.sourceOrder &&
            String(order.purchaseRequest) === String(request._id) &&
            !REORDER_INACTIVE_STATUSES.includes(order.status)
        );
        return active && request.status === PR_STATUS.COMPLETED ? { ...request, status: PR_STATUS.IN_PROCUREMENT } : request;
      }),
      (d) => {
        const proc = d.procurement || {};
        const requestStages = mergePaymentStages(
          orders
            .filter((order) => String(order.purchaseRequest) === String(d._id))
            .flatMap((order) => paymentStagesForOrder(order))
        );
        return {
          purpose: d.purpose,
          paymentStages: requestStages,
          procurement: proc.route
            ? {
                route: proc.route,
                routeLabel: PROCUREMENT_ROUTE_LABEL[proc.route],
                status: proc.status,
                statusLabel: PROCUREMENT_STATUS_LABEL[proc.status],
              }
            : null,
        };
      }
    ),
    purchaseOrders: refList(orders, (d) => ({
      isService: d.isService,
      total: d.total,
      paymentStages: paymentStagesForOrder(d),
      ...(d.reorder?.sourceOrder
        ? {
            reorderSource: String(d.reorder.sourceOrder),
            reorderApproval: {
              label: 'Approval pesan ulang',
              status: d.status === PO_STATUS.PENDING_APPROVAL || d.status === PO_STATUS.REJECTED ? d.status : 'APPROVED',
              approvalStage: d.approvalStage,
              totalLevels: d.approvalPlan.length,
              rejectionReason: d.rejectionReason,
            },
          }
        : {}),
    })),
    goodsReceipts: refList(receipts, (d) => ({
      kind: d.kind,
      paymentStages: paymentStagesForLines(
        (d.items || []).map((item) => ({ ...item, purchaseOrder: d.purchaseOrder })),
        ordersById
      ),
    })),
    purchaseBills: refList(bills, (d) => ({
      source: d.source,
      finalAmount: d.finalAmount,
      remainingAmount: d.remainingAmount,
      paymentStages: paymentStagesForLines(d.items, ordersById),
    })),
    paymentRequests: refList(payRequests, (d) => ({
      kind: d.kind,
      amount: d.amount,
      paymentStages: paymentStagesForRequest(d),
    })),
    purchasePayments: refList(vouchers, (d) => ({
      totalAmount: d.totalAmount,
      paidAt: d.paidAt,
      paymentStages: paymentStagesForVoucher(d),
    })),
    purchaseReturns: refList(returns, (d) => ({ settlement: d.settlement, finalAmount: d.finalAmount })),
  };

  return {
    start: { type, id: String(id) },
    ...refs,
    flow: buildPurchaseChainFlow({ requests, orders, receipts, bills, payRequests, vouchers, refs }),
  };
};

/**
 * Settings the purchase screens need, readable by anyone in the purchase flow (the general settings are not): the
 * decimal precision of amounts and whether separation of duties is on.
 */
const getConfig = async (site) => ({
  precision: await settingService.getDecimalPrecision(site),
  segregationOfDuties: await common.getSegregationOfDuties(site),
});

module.exports.CHAIN_TYPES = CHAIN_TYPES;
module.exports.getChain = getChain;
module.exports.getConfig = getConfig;
