const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const ApiError = require('../../utils/ApiError');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { REORDER_INVALID_STATUSES } = require('../purchaseOrder/purchaseOrder.constant');
const { buildPurchaseOrderHtml } = require('../purchaseOrder/purchaseOrder.pdf');
const { buildPurchaseRequestHtml } = require('../purchaseRequest/purchaseRequest.pdf');
const { buildProcurementHtml } = require('../purchaseRequest/purchaseRequest.procurement.pdf');
const { buildReceiptHtml } = require('../goodsReceipt/goodsReceipt.pdf');
const { buildBillHtml } = require('../purchaseBill/purchaseBill.pdf');
const { buildPaymentRequestHtml } = require('../purchasePayment/paymentRequest.pdf');
const { buildPaymentVoucherHtml } = require('../purchasePayment/purchasePayment.pdf');
const { PAGE_MARGIN, pageFooter } = require('./purchase.pdfLayout');
const { approvalSlots, withSignatureQrs } = require('./purchase.signatures');
const approvalService = require('../approval/approval.service');
const { ApprovalRule } = require('../approval/approval.model');
const { buildPlan } = require('../approval/approval.engine');
const { usersOf, refsOf, pick } = require('./purchase.refs');
const { GoodsReceipt } = require('../goodsReceipt/goodsReceipt.model');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const { PAYMENT_REQUEST_STATUS, PAYMENT_REQUEST_STATUS_LABEL } = require('../purchasePayment/paymentRequest.constant');
const { BILL_DISPLAY_STATUS_LABEL } = require('../purchaseBill/purchaseBill.constant');
const { displayStatusOf } = require('../purchaseBill/purchaseBill.calc');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { JournalTransaction } = require('../journal/journal.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const { sourceStageOfBill } = require('../purchasePayment/paymentRequest.vouchers');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const settingService = require('../setting/setting.service');
const companyProfileService = require('../companyProfile/companyProfile.service');

/** A document number usable in a file name (numbers such as `PO/2026/11/0001` hold slashes). */
const fileSafe = (value) => String(value || '').replace(/[^A-Za-z0-9._-]+/g, '-');

/**
 * HTML of a purchase document. Everything that comes from data is escaped.
 * @param {Object} doc - `{ title, number, meta: [[label, value]], party: [label, name], columns: [{label, align}],
 *   rows: Array<Array<string>>, totals: [[label, value]], memo }`
 */
const renderDocument = ({ title, number, meta, party, columns, rows, totals, memo }) => `<!doctype html>
<html><head><meta charset="utf-8"><style>
  body { font-family: Arial, sans-serif; font-size: 11px; color: #222; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { border: 1px solid #bbb; padding: 5px 6px; }
  th { background: ${PDF_COLOR}; color: #fff; }
  .right { text-align: right; } .center { text-align: center; }
  .meta td { border: none; padding: 2px 6px 2px 0; }
  .totals { width: 45%; margin-left: 55%; }
</style></head><body>
  <h1>${escapeHtml(title)}</h1>
  <div>${escapeHtml(number)}</div>
  <table class="meta"><tbody>
    <tr><td><b>${escapeHtml(party[0])}</b></td><td>${escapeHtml(party[1])}</td></tr>
    ${meta.map(([label, value]) => `<tr><td><b>${escapeHtml(label)}</b></td><td>${escapeHtml(value)}</td></tr>`).join('')}
  </tbody></table>
  <table><thead><tr>${columns
    .map((c) => `<th class="${c.align || ''}">${escapeHtml(c.label)}</th>`)
    .join('')}</tr></thead><tbody>
    ${rows
      .map(
        (row) =>
          `<tr>${row.map((cell, i) => `<td class="${columns[i].align || ''}">${escapeHtml(cell)}</td>`).join('')}</tr>`
      )
      .join('')}
  </tbody></table>
  <table class="totals"><tbody>
    ${totals
      .map(([label, value]) => `<tr><td>${escapeHtml(label)}</td><td class="right">${escapeHtml(value)}</td></tr>`)
      .join('')}
  </tbody></table>
  ${memo ? `<p><b>Catatan:</b> ${escapeHtml(memo)}</p>` : ''}
</body></html>`;

const toPdfBuffer = async (html) => {
  try {
    return await htmlToPdf(html);
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Gagal membuat PDF');
  }
};

const idStr = (value) => String((value && value._id) || value || '');

/** The company as the head of a document prints it (Settings > Profil Perusahaan), with its logo. */
const companyOf = (site) => companyProfileService.getCompanyForDocuments(site);

/** Names of the attached files (populated medias). */
const fileNames = (attachments) =>
  (attachments || []).map((a) => (a && typeof a === 'object' ? a.fileName : '')).filter(Boolean);

/** Render a document built with `purchase.pdfLayout`: A4, its margins, and the page footer. */
const renderLayoutPdf = async (html, number, options = {}) => {
  try {
    return await htmlToPdf(html, { margin: PAGE_MARGIN, footerTemplate: pageFooter(number), ...options });
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Gagal membuat PDF');
  }
};

/** Levels of an approval plan with whether each is given, e.g. "Chief Finance (sudah)". */
const approvalLevels = (doc) =>
  (doc.approvalPlan || []).map((level, index) => ({
    name: level.name || (level.roles || []).map((r) => r.name).join(' / '),
    approved: (doc.approvals || []).some((a) => a.level === index),
  }));

const approvalActorIds = (doc) => ((doc && doc.approvals) || []).map((row) => row.by);

const plannedProcurementApprovals = async (site) => {
  const rule = await ApprovalRule.findOne({ site, key: 'PURCHASE_PROCUREMENT' }).lean();
  if (!rule) return [];
  const named = await approvalService.withRoleNamesOf(rule);
  return buildPlan(named.levels, Number.POSITIVE_INFINITY);
};

/** The approval of the last level of a document (`{ by, role name }`), or null. */
const lastApproval = (doc) => {
  const approvals = (doc && doc.approvals) || [];
  if (!approvals.length) return null;
  const last = approvals.reduce((a, b) => (b.level > a.level ? b : a));
  const level = (doc.approvalPlan || [])[last.level];
  const role = level && (level.roles || []).find((r) => String(r.role) === String(last.role));
  return { by: last.by, title: (role && role.name) || (level && level.name) || '' };
};

/** The vendor block of an order PDF: name, contact person, email, phone, NPWP and first bank account. */
const vendorBlock = (contact) => {
  if (!contact) return {};
  const person = contact.fullName
    ? [contact.fullName.firstName, contact.fullName.middleName, contact.fullName.lastName].filter(Boolean).join(' ')
    : '';
  const bank = (contact.bankAccounts || [])[0];
  return {
    name: contact.companyName || contact.displayName,
    npwp: contact.npwp,
    // the contact person when the vendor is a company
    pic: contact.companyName && person && person !== contact.companyName ? person : '',
    email: (contact.emails || []).find(Boolean) || '',
    phone: contact.phones && (contact.phones.telephone || contact.phones.mobile),
    bank: bank
      ? [bank.bankName, bank.accountNumber, bank.accountHolder && `a.n. ${bank.accountHolder}`].filter(Boolean).join(' ')
      : '',
  };
};

/**
 * PDF of a purchase order (PO) or work order (SPK), laid out like the prototype's print.
 * @returns {Promise<{data: Object, number: string, filename: string, render: Function, pdfOptions: Object}>}
 */
const preparePurchaseOrder = async (orderId, site, options = {}) => {
  const po = await PurchaseOrder.findOne({ _id: orderId, site });
  if (!po) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
  if (REORDER_INVALID_STATUSES.includes(po.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'PO/SPK pesan ulang belum berlaku');
  }
  const warehouse = po.warehouse && typeof po.warehouse === 'object' ? po.warehouse : null;
  const [precision, company, request] = await Promise.all([
    options.precision ?? settingService.getDecimalPrecision(site),
    companyOf(site),
    po.purchaseRequest
      ? mongoose.models.PurchaseRequest.findOne({ _id: po.purchaseRequest, site })
          .setOptions({ autopopulate: false })
          .select('transactionNumber approvals approvalPlan')
          .lean()
      : null,
  ]);
  const approval = lastApproval(po.reorder ? po : request);
  const users = await usersOf([
    po.createdBy,
    warehouse && warehouse.picUserId,
    approval && approval.by,
    ...approvalActorIds(po),
  ]);
  const shipTo = warehouse
    ? {
        name: warehouse.name,
        code: warehouse.code,
        address: warehouse.address,
        city: [warehouse.city, warehouse.postalCode].filter(Boolean).join(' '),
        pic: (pick(users, warehouse.picUserId) || {}).name,
        phone: warehouse.phone,
      }
    : null;
  const order = po.toObject();
  const maker = pick(users, po.createdBy);
  const signatures = await withSignatureQrs(
    order.transactionNumber,
    [
      { caption: 'Dibuat oleh', action: 'Dibuat', name: maker && maker.name, title: maker && maker.title, at: po.createdAt },
      ...(po.approvalPlan && po.approvalPlan.length
        ? approvalSlots(po, users)
        : [{ caption: 'Disetujui oleh', title: approval && approval.title }]),
    ],
    { logo: company.logo, document: { model: 'PurchaseOrder', id: String(po._id) } }
  );
  const data = {
    order,
    company,
    vendor: vendorBlock(po.vendor),
    shipTo,
    requestNumber: request && request.transactionNumber,
    taxRates: po.items.map((i) => i.tax && i.tax.rate),
    createdBy: pick(users, po.createdBy),
    approvedBy: approval && pick(users, approval.by) ? { ...pick(users, approval.by), title: approval.title } : null,
    signatures,
    precision,
    prices: options.prices !== false,
  };
  return {
    data,
    number: order.transactionNumber,
    filename: `${po.isService ? 'spk' : 'po'}-${fileSafe(po.transactionNumber)}.pdf`,
    render: buildPurchaseOrderHtml,
    pdfOptions: {},
  };
};

/**
 * PDF of the vendor quotations and comparison in a procurement (BID) attached to an FPPBJ.
 * @returns {Promise<{data: Object, number: string, filename: string, render: Function, pdfOptions: Object}>}
 */
const preparePurchaseProcurement = async (requestId, site, actor, options = {}) => {
  const precision = options.precision ?? (await settingService.getDecimalPrecision(site));
  // required here: the request service calls the order service, which imports this module's neighbours
  // eslint-disable-next-line global-require
  const requestService = require('../purchaseRequest/purchaseRequest.service');
  const doc = await requestService.getVisibleRequest(requestId, site, actor);
  const [view, company] = await Promise.all([requestService.toView(doc, actor, site, { precision }), companyOf(site)]);
  const biddingNumber = view.procurementView.biddingNumber || doc.transactionNumber.replace(/^[^/-]+/, 'BID');
  const users = await usersOf(approvalActorIds(doc));
  const data = {
    request: doc.toObject(),
    procurementView: view.procurementView,
    company,
    departmentName: doc.department && doc.department.name,
    signatures: approvalSlots(doc, users),
    precision,
  };
  return {
    data,
    number: biddingNumber,
    filename: `pengadaan-${fileSafe(biddingNumber)}.pdf`,
    render: buildProcurementHtml,
    pdfOptions: {},
  };
};

/**
 * PDF of a purchase request (FPPBJ). A requester without the verify right only prints their own request.
 * @returns {Promise<{data: Object, number: string, filename: string, render: Function, pdfOptions: Object}>}
 */
const preparePurchaseRequest = async (requestId, site, actor, options = {}) => {
  const precision = options.precision ?? (await settingService.getDecimalPrecision(site));
  // required here: the request service loads the order service, which loads this module's neighbours
  // eslint-disable-next-line global-require
  const requestService = require('../purchaseRequest/purchaseRequest.service');
  const doc = await requestService.getVisibleRequest(requestId, site, actor);
  const [company, users, warehouses, procurementPlan] = await Promise.all([
    companyOf(site),
    usersOf([
      doc.requester || doc.createdBy,
      doc.verifiedBy,
      ...approvalActorIds(doc.requestApproval),
      ...approvalActorIds(doc),
    ]),
    refsOf('Warehouse', [doc.deliveryWarehouse], site),
    // Show configured approval slots even before the procurement is submitted.
    doc.approvalPlan && doc.approvalPlan.length ? [] : plannedProcurementApprovals(site),
  ]);
  const request = doc.toObject();
  const requester = pick(users, doc.requester || doc.createdBy);
  const verifier = pick(users, doc.verifiedBy);
  const verificationSignatures = approvalSlots(doc.requestApproval || {}, users, 'Diverifikasi oleh', 'Diverifikasi');
  const signatures = await withSignatureQrs(
    doc.transactionNumber,
    [
      {
        caption: 'Diajukan oleh',
        action: 'Diajukan',
        name: requester && requester.name,
        title: requester && requester.title,
        at: doc.submittedOn,
      },
      ...(verificationSignatures.length
        ? verificationSignatures
        : [
            {
              caption: 'Diverifikasi oleh',
              action: 'Diverifikasi',
              name: verifier && verifier.name,
              title: verifier && verifier.title,
              at: doc.verifiedAt,
            },
          ]),
      ...approvalSlots(
        doc.approvalPlan && doc.approvalPlan.length ? doc : { approvalPlan: procurementPlan, approvals: [] },
        users
      ),
    ],
    { logo: company.logo, document: { model: 'PurchaseRequest', id: String(doc._id) } }
  );
  const data = {
    request,
    company,
    requester,
    verifiedBy: verifier,
    signatures,
    deliveryWarehouse: pick(warehouses, doc.deliveryWarehouse),
    precision,
  };
  return {
    data,
    number: doc.transactionNumber,
    filename: `fppbj-${fileSafe(doc.transactionNumber)}.pdf`,
    render: buildPurchaseRequestHtml,
    pdfOptions: {},
  };
};

/**
 * PDF of a payment request (DP or settlement).
 * @returns {Promise<{data: Object, number: string, filename: string, render: Function, pdfOptions: Object}>}
 */
const preparePaymentRequest = async (requestId, site, actor, options = {}) => {
  const precision = options.precision ?? (await settingService.getDecimalPrecision(site));
  // required here: the payment request service imports this module's neighbours
  // eslint-disable-next-line global-require
  const paymentRequestService = require('../purchasePayment/paymentRequest.service');
  const doc = await paymentRequestService.getPaymentRequestById(requestId, site);
  const [view, company] = await Promise.all([
    paymentRequestService.toView(doc, actor, site, { precision }),
    companyOf(site),
  ]);
  const transferIds = (view.fundingTransferRefs || []).map((row) => row.journal);
  if (transferIds.length) {
    const transfers = await JournalTransaction.find({ _id: { $in: transferIds }, site })
      .setOptions({ autopopulate: false })
      .select('_id transactionDetail')
      .lean();
    const journalOf = new Map(transfers.map((row) => [String(row._id), row]));
    const details = await JournalTransactionDetail.find({
      _id: { $in: transfers.flatMap((row) => row.transactionDetail || []) },
      site,
      credit: { $gt: 0 },
    })
      .setOptions({ autopopulate: false })
      .select('_id account')
      .lean();
    const detailOf = new Map(details.map((row) => [String(row._id), row]));
    const sourceIds = details.map((row) => row.account).filter(Boolean);
    const accounts = await Account.find({ _id: { $in: sourceIds }, site })
      .setOptions({ autopopulate: false })
      .select('_id accountNumber name')
      .lean();
    const accountOf = new Map(accounts.map((row) => [String(row._id), row]));
    view.fundingTransferRefs = view.fundingTransferRefs.map((row) => {
      const journal = journalOf.get(String(row.journal));
      const sourceLine = ((journal && journal.transactionDetail) || [])
        .map((id) => detailOf.get(String(id)))
        .find((line) => line && String(line.account) !== String(doc.depositAccount));
      const source = sourceLine && accountOf.get(String(sourceLine.account));
      return { ...row, sourceAccount: source ? `${source.accountNumber} · ${source.name}` : null };
    });
  }
  const approval = lastApproval(doc);
  const users = await usersOf([doc.createdBy, approval && approval.by, ...approvalActorIds(doc)]);
  const vendor = doc.vendor && typeof doc.vendor === 'object' ? doc.vendor : {};
  const maker = pick(users, doc.createdBy);
  const signatures = await withSignatureQrs(
    doc.transactionNumber,
    [
      {
        caption: 'Diajukan oleh',
        action: 'Diajukan',
        name: maker && maker.name,
        title: maker && maker.title,
        at: doc.submittedAt,
      },
      ...approvalSlots(doc, users),
    ],
    { logo: company.logo, document: { model: 'PurchasePaymentRequest', id: String(doc._id) } }
  );
  const data = {
    request: { ...doc.toObject(), ...view },
    company,
    vendor,
    purchaseOrderRef: view.purchaseOrderRef,
    itemRefs: view.itemRefs,
    vendorBankAccounts: view.vendorBankAccounts,
    createdBy: pick(users, doc.createdBy),
    approvedBy: approval && pick(users, approval.by) ? { ...pick(users, approval.by), title: approval.title } : null,
    signatures,
    files: fileNames(doc.attachments),
    precision,
  };
  return {
    data,
    number: doc.transactionNumber,
    filename: `payment-request-${fileSafe(doc.transactionNumber)}.pdf`,
    render: buildPaymentRequestHtml,
    pdfOptions: { landscape: true },
  };
};

/**
 * PDF of a goods receipt (FPB) or service acceptance (BAPP).
 * @returns {Promise<{data: Object, number: string, filename: string, render: Function, pdfOptions: Object}>}
 */
const prepareGoodsReceipt = async (receiptId, site, options = {}) => {
  const receipt = await GoodsReceipt.findOne({ _id: receiptId, site });
  if (!receipt) throw new ApiError(httpStatus.NOT_FOUND, 'Penerimaan tidak ditemukan');
  const approval = lastApproval(receipt);
  const [precision, company, order, users] = await Promise.all([
    options.precision ?? settingService.getDecimalPrecision(site),
    companyOf(site),
    PurchaseOrder.findOne({ _id: receipt.purchaseOrder, site })
      .setOptions({ autopopulate: false })
      .select('transactionNumber items._id items.quantity items.unitPrice')
      .lean(),
    usersOf([receipt.createdBy, approval && approval.by, ...approvalActorIds(receipt)]),
  ]);
  const orderLines = Object.fromEntries(
    ((order && order.items) || []).map((i) => [String(i._id), { quantity: i.quantity, unitPrice: i.unitPrice }])
  );
  const approver = approval && pick(users, approval.by);
  const receiptObj = receipt.toObject();
  const recorder = pick(users, receipt.createdBy);
  const signatures = await withSignatureQrs(
    receipt.transactionNumber,
    [
      {
        caption: receipt.kind === 'SERVICE' ? 'Diperiksa oleh' : 'Diterima oleh',
        action: receipt.kind === 'SERVICE' ? 'Diperiksa' : 'Diterima',
        name: recorder && recorder.name,
        title: recorder && recorder.title,
        at: receipt.postedAt || receipt.createdAt,
      },
      ...approvalSlots(receipt, users),
    ],
    { logo: company.logo, document: { model: 'GoodsReceipt', id: String(receipt._id) } }
  );
  const data = {
    receipt: receiptObj,
    company,
    vendor: vendorBlock(receipt.vendor),
    orderNumber: order && order.transactionNumber,
    orderLines,
    createdBy: pick(users, receipt.createdBy),
    approvals: approvalLevels(receipt),
    approvedBy: approver ? { name: approver.name, title: approval.title } : null,
    signatures,
    files: fileNames(receipt.attachments),
    precision,
  };
  return {
    data,
    number: receipt.transactionNumber,
    filename: `${receipt.kind === 'SERVICE' ? 'bapp' : 'fpb'}-${fileSafe(receipt.transactionNumber)}.pdf`,
    render: buildReceiptHtml,
    pdfOptions: {},
  };
};

/**
 * PDF of a purchase bill (faktur pembelian).
 * @returns {Promise<{data: Object, number: string, filename: string, render: Function, pdfOptions: Object}>}
 */
const preparePurchaseBill = async (billId, site, options = {}) => {
  const bill = await PurchaseBill.findOne({ _id: billId, site });
  if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Faktur tidak ditemukan');
  const receiptIds = [...new Set(bill.items.map((i) => idStr(i.goodsReceipt)).filter(Boolean))];
  const orderIds = [
    ...new Set([...(bill.purchaseOrders || []), ...bill.items.map((i) => i.purchaseOrder)].map(idStr).filter(Boolean)),
  ];
  const [precision, company, receipts, orders, users, requests] = await Promise.all([
    options.precision ?? settingService.getDecimalPrecision(site),
    companyOf(site),
    refsOf('GoodsReceipt', receiptIds, site),
    refsOf('PurchaseOrder', orderIds, site),
    usersOf([bill.createdBy, bill.verifiedBy]),
    PurchasePaymentRequest.find({ site, 'items.bill': bill._id, status: { $ne: PAYMENT_REQUEST_STATUS.CANCELLED } })
      .setOptions({ autopopulate: false })
      .select('transactionNumber status items')
      .sort({ transactionDate: 1 })
      .lean(),
  ]);
  const docNumbers = Object.fromEntries([...receipts.values(), ...orders.values()].map((d) => [d.id, d.transactionNumber]));
  const display = displayStatusOf(bill);
  const data = {
    bill: bill.toObject(),
    display: { status: display, label: BILL_DISPLAY_STATUS_LABEL[display] },
    company,
    vendor: vendorBlock(bill.vendor),
    docNumbers,
    orderNumbers: [...orders.values()].map((o) => o.transactionNumber),
    receiptNumbers: [...receipts.values()].map((r) => r.transactionNumber),
    taxRates: bill.items.map((i) => i.tax && i.tax.rate),
    files: fileNames(bill.attachments),
    paymentRequests: requests.map((r) => ({
      transactionNumber: r.transactionNumber,
      statusLabel: PAYMENT_REQUEST_STATUS_LABEL[r.status],
      amount: (r.items || []).filter((i) => idStr(i.bill) === idStr(bill._id)).reduce((sum, i) => sum + (i.amount || 0), 0),
    })),
    createdBy: pick(users, bill.createdBy),
    verifiedBy: pick(users, bill.verifiedBy),
    remaining: Math.max(
      0,
      Number(bill.finalAmount || 0) -
        Number(bill.paidAmount || 0) -
        Number(bill.returnedAmount || 0) -
        Number(bill.creditAppliedAmount || 0)
    ),
    precision,
  };
  return {
    data,
    number: bill.transactionNumber,
    filename: `faktur-${fileSafe(bill.transactionNumber)}.pdf`,
    render: buildBillHtml,
    pdfOptions: {},
  };
};

/**
 * PDF of a payment voucher.
 * @returns {Promise<{data: Object, number: string, filename: string, render: Function, pdfOptions: Object}>}
 */
const preparePurchasePayment = async (paymentId, site, options = {}) => {
  const payment = await PurchasePayment.findOne({ _id: paymentId, site });
  if (!payment) throw new ApiError(httpStatus.NOT_FOUND, 'Payment voucher tidak ditemukan');
  const saleReturns = await refsOf(
    'SaleReturn',
    payment.items.map((item) => item.saleReturn),
    site
  );
  const billIds = payment.items.filter((i) => i.bill).map((i) => i.bill);
  const bills = await PurchaseBill.find({ _id: { $in: billIds }, site })
    .setOptions({ autopopulate: false })
    .select('transactionNumber vendorInvoiceNumber dueDate items.purchaseOrder items.purchaseOrderItem')
    .lean();
  const billOf = new Map(bills.map((b) => [String(b._id), b]));
  const orderIds = [
    ...new Set(
      [
        ...payment.items.filter((i) => i.purchaseOrder).map((i) => i.purchaseOrder),
        ...bills.flatMap((bill) => (bill.items || []).map((item) => item.purchaseOrder)),
      ]
        .filter(Boolean)
        .map(String)
    ),
  ];
  const orders = await PurchaseOrder.find({ _id: { $in: orderIds }, site })
    .setOptions({ autopopulate: false })
    .select('transactionNumber items._id items.schedule')
    .lean();
  const orderOf = new Map(orders.map((o) => [String(o._id), o]));

  const rows = payment.items.map((item) => {
    const bill = item.bill && billOf.get(String(item.bill));
    const order = item.purchaseOrder && orderOf.get(String(item.purchaseOrder));
    const stage = bill ? sourceStageOfBill(bill, orderOf) : null;
    const ret = item.saleReturn && pick(saleReturns, item.saleReturn);
    const billDescription = bill
      ? `${stage === 'ADVANCE' ? 'Pembayaran faktur DP' : 'Pembayaran faktur'} ${bill.transactionNumber}`
      : `Uang muka ${order ? order.transactionNumber : ''}`;
    const invoiceNumber = bill ? bill.vendorInvoiceNumber || '-' : '-';
    return {
      description: ret ? 'Refund kredit pelanggan' : billDescription,
      vendorInvoiceNumber: ret ? ret.transactionNumber : invoiceNumber,
      dueDate: bill && bill.dueDate,
      amount: item.amount,
    };
  });
  const [company, destinationAccount, approvalRequests, journalRef] = await Promise.all([
    companyOf(site),
    payment.depositAccount
      ? Account.findOne({ _id: payment.depositAccount, site })
          .setOptions({ autopopulate: false })
          .select('accountNumber name')
          .lean()
      : null,
    PurchasePaymentRequest.find({ _id: { $in: payment.paymentRequests }, site })
      .setOptions({ autopopulate: false })
      .select('transactionNumber approvals approvalPlan')
      .lean(),
    payment.journalTransaction
      ? JournalTransaction.findOne({ _id: payment.journalTransaction, site })
          .setOptions({ autopopulate: false })
          .select('transactionNumber')
          .lean()
      : null,
  ]);
  const users = await usersOf([payment.createdBy, payment.issuedBy, ...approvalActorIds(payment)]);
  const issuer = pick(users, payment.issuedBy || payment.createdBy);
  const signatures = await withSignatureQrs(
    payment.transactionNumber,
    [
      {
        caption: 'Diterbitkan oleh',
        action: 'Diterbitkan',
        name: issuer && issuer.name,
        title: issuer && issuer.title,
        at: payment.issuedAt || (!payment.approvalRequired && payment.createdAt),
      },
      ...approvalSlots(payment, users),
    ],
    { logo: company.logo, document: { model: 'PurchasePayment', id: String(payment._id) } }
  );
  const vendor = payment.vendor && typeof payment.vendor === 'object' ? payment.vendor : {};
  const data = {
    payment: { ...payment.toObject(), paymentRequestNumbers: approvalRequests.map((request) => request.transactionNumber) },
    company,
    vendor,
    rows,
    destinationAccount,
    vendorBankAccounts:
      payment.recipientBank && payment.recipientBank.accountNumber ? [payment.recipientBank] : vendor.bankAccounts || [],
    signatures,
    journalRef,
    proofFiles: fileNames(payment.attachments),
    precision: await (options.precision ?? settingService.getDecimalPrecision(site)),
  };
  return {
    data,
    number: payment.transactionNumber,
    filename: `payment-voucher-${fileSafe(payment.transactionNumber)}.pdf`,
    render: buildPaymentVoucherHtml,
    pdfOptions: { landscape: true },
  };
};

/** Render the shared prepared data through the established print layout. */
const renderPrepared = async (prepared) => ({
  buffer: await renderLayoutPdf(prepared.render(prepared.data), prepared.number, prepared.pdfOptions),
  filename: prepared.filename,
});

const printPurchaseOrder = async (...args) => renderPrepared(await preparePurchaseOrder(...args));
const printPurchaseProcurement = async (...args) => renderPrepared(await preparePurchaseProcurement(...args));
const printPurchaseRequest = async (...args) => renderPrepared(await preparePurchaseRequest(...args));
const printPaymentRequest = async (...args) => renderPrepared(await preparePaymentRequest(...args));
const printGoodsReceipt = async (...args) => renderPrepared(await prepareGoodsReceipt(...args));
const printPurchaseBill = async (...args) => renderPrepared(await preparePurchaseBill(...args));
const printPurchasePayment = async (...args) => renderPrepared(await preparePurchasePayment(...args));

module.exports = {
  preparePurchaseOrder,
  preparePurchaseProcurement,
  preparePurchaseRequest,
  preparePaymentRequest,
  prepareGoodsReceipt,
  preparePurchaseBill,
  preparePurchasePayment,
  escapeHtml,
  renderDocument,
  toPdfBuffer,
  printPurchaseOrder,
  printPurchaseProcurement,
  printPurchaseRequest,
  printPaymentRequest,
  printGoodsReceipt,
  printPurchaseBill,
  printPurchasePayment,
};
