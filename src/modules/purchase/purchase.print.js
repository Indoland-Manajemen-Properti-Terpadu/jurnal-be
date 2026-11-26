const httpStatus = require('http-status');
const moment = require('moment-timezone');
const mongoose = require('mongoose');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const ApiError = require('../../utils/ApiError');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { REORDER_INVALID_STATUSES } = require('../purchaseOrder/purchaseOrder.constant');
const { buildPurchaseOrderHtml } = require('../purchaseOrder/purchaseOrder.pdf');
const { buildPurchaseRequestHtml } = require('../purchaseRequest/purchaseRequest.pdf');
const { buildReceiptHtml } = require('../goodsReceipt/goodsReceipt.pdf');
const { buildBillHtml } = require('../purchaseBill/purchaseBill.pdf');
const { PAGE_MARGIN, pageFooter } = require('./purchase.pdfLayout');
const { usersOf, refsOf, pick } = require('./purchase.refs');
const { GoodsReceipt } = require('../goodsReceipt/goodsReceipt.model');
const { receiptStatusFieldsOf } = require('../goodsReceipt/goodsReceipt.status');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const { PAYMENT_REQUEST_STATUS, PAYMENT_REQUEST_STATUS_LABEL } = require('../purchasePayment/paymentRequest.constant');
const { PR_STATUS_LABEL } = require('../purchaseRequest/purchaseRequest.constant');
const { BILL_DISPLAY_STATUS_LABEL } = require('../purchaseBill/purchaseBill.constant');
const { billRemaining, displayStatusOf } = require('../purchaseBill/purchaseBill.calc');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const { formatMoney } = require('../../utils/money');
const settingService = require('../setting/setting.service');
const companyProfileService = require('../companyProfile/companyProfile.service');

/** Money formatter of the site's decimal precision (Settings > General). */
const moneyOf = async (site) => {
  const precision = await settingService.getDecimalPrecision(site);
  return (value) => formatMoney(value, precision);
};
const day = (value) => (value ? moment(value).format('DD/MM/YYYY') : '-');
/** A document number usable in a file name (numbers such as `PO/2026/11/0001` hold slashes). */
const fileSafe = (value) => String(value || '').replace(/[^A-Za-z0-9._-]+/g, '-');
const nameOf = (contact) => (contact ? contact.companyName || contact.displayName || '' : '');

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
const renderLayoutPdf = async (html, number) => {
  try {
    return await htmlToPdf(html, { margin: PAGE_MARGIN, footerTemplate: pageFooter(number) });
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

/** Role of the approval of the last level of a document (the procurement), e.g. "Building Manager". */
const lastApproverTitle = (doc) => (lastApproval(doc) || {}).title || '';

/**
 * PDF of a purchase order (PO) or work order (SPK), laid out like the prototype's print.
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const printPurchaseOrder = async (orderId, site) => {
  const po = await PurchaseOrder.findOne({ _id: orderId, site });
  if (!po) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
  if (REORDER_INVALID_STATUSES.includes(po.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'PO/SPK pesan ulang belum berlaku');
  }
  const warehouse = po.warehouse && typeof po.warehouse === 'object' ? po.warehouse : null;
  const [precision, company, request, users] = await Promise.all([
    settingService.getDecimalPrecision(site),
    companyOf(site),
    po.purchaseRequest
      ? mongoose.models.PurchaseRequest.findOne({ _id: po.purchaseRequest, site })
          .setOptions({ autopopulate: false })
          .select('transactionNumber approvals approvalPlan')
          .lean()
      : null,
    usersOf([po.createdBy, warehouse && warehouse.picUserId]),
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
  const html = buildPurchaseOrderHtml({
    order,
    company,
    vendor: vendorBlock(po.vendor),
    shipTo,
    requestNumber: request && request.transactionNumber,
    taxRates: po.items.map((i) => i.tax && i.tax.rate),
    createdBy: pick(users, po.createdBy),
    approverTitle: lastApproverTitle(po.reorder ? po : request),
    precision,
  });
  const buffer = await renderLayoutPdf(html, order.transactionNumber);
  return { buffer, filename: `${po.isService ? 'spk' : 'po'}-${fileSafe(po.transactionNumber)}.pdf` };
};

/**
 * PDF of a purchase request (FPPBJ). A requester without the verify right only prints their own request.
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const printPurchaseRequest = async (requestId, site, actor) => {
  // required here: the request service loads the order service, which loads this module's neighbours
  // eslint-disable-next-line global-require
  const requestService = require('../purchaseRequest/purchaseRequest.service');
  const doc = await requestService.getVisibleRequest(requestId, site, actor);
  const [company, users, orders, warehouses] = await Promise.all([
    companyOf(site),
    usersOf([doc.requester || doc.createdBy, doc.verifiedBy]),
    refsOf('PurchaseOrder', doc.purchaseOrders || [], site),
    refsOf('Warehouse', [doc.deliveryWarehouse], site),
  ]);
  const request = doc.toObject();
  const html = buildPurchaseRequestHtml({
    request,
    statusLabel: PR_STATUS_LABEL[doc.status],
    company,
    requester: pick(users, doc.requester || doc.createdBy),
    verifiedBy: pick(users, doc.verifiedBy),
    departmentName: doc.department && doc.department.name,
    orderNumbers: [...orders.values()].map((o) => o.transactionNumber),
    deliveryWarehouse: pick(warehouses, doc.deliveryWarehouse),
  });
  return {
    buffer: await renderLayoutPdf(html, doc.transactionNumber),
    filename: `fppbj-${fileSafe(doc.transactionNumber)}.pdf`,
  };
};

/**
 * PDF of a goods receipt (FPB) or service acceptance (BAPP).
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const printGoodsReceipt = async (receiptId, site) => {
  const receipt = await GoodsReceipt.findOne({ _id: receiptId, site });
  if (!receipt) throw new ApiError(httpStatus.NOT_FOUND, 'Penerimaan tidak ditemukan');
  const approval = lastApproval(receipt);
  const [precision, company, order, users, status] = await Promise.all([
    settingService.getDecimalPrecision(site),
    companyOf(site),
    PurchaseOrder.findOne({ _id: receipt.purchaseOrder, site })
      .setOptions({ autopopulate: false })
      .select('transactionNumber items._id items.quantity items.unitPrice')
      .lean(),
    usersOf([receipt.createdBy, approval && approval.by]),
    receiptStatusFieldsOf(receipt, site),
  ]);
  const orderLines = Object.fromEntries(
    ((order && order.items) || []).map((i) => [String(i._id), { quantity: i.quantity, unitPrice: i.unitPrice }])
  );
  const approver = approval && pick(users, approval.by);
  const receiptObj = { ...receipt.toObject(), displayStatus: status.displayStatus };
  const html = buildReceiptHtml({
    receipt: receiptObj,
    statusLabel: status.statusLabel,
    company,
    vendor: vendorBlock(receipt.vendor),
    orderNumber: order && order.transactionNumber,
    orderLines,
    createdBy: pick(users, receipt.createdBy),
    approvals: approvalLevels(receipt),
    approvedBy: approver ? { name: approver.name, title: approval.title } : null,
    files: fileNames(receipt.attachments),
    precision,
  });
  return {
    buffer: await renderLayoutPdf(html, receipt.transactionNumber),
    filename: `${receipt.kind === 'SERVICE' ? 'bapp' : 'fpb'}-${fileSafe(receipt.transactionNumber)}.pdf`,
  };
};

/**
 * PDF of a purchase bill (faktur pembelian).
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const printPurchaseBill = async (billId, site) => {
  const bill = await PurchaseBill.findOne({ _id: billId, site });
  if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Faktur tidak ditemukan');
  const receiptIds = [...new Set(bill.items.map((i) => idStr(i.goodsReceipt)).filter(Boolean))];
  const orderIds = [
    ...new Set([...(bill.purchaseOrders || []), ...bill.items.map((i) => i.purchaseOrder)].map(idStr).filter(Boolean)),
  ];
  const [precision, company, receipts, orders, users, requests] = await Promise.all([
    settingService.getDecimalPrecision(site),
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
  const html = buildBillHtml({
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
    remaining: billRemaining(bill),
    precision,
  });
  return {
    buffer: await renderLayoutPdf(html, bill.transactionNumber),
    filename: `faktur-${fileSafe(bill.transactionNumber)}.pdf`,
  };
};

/**
 * PDF of a payment voucher.
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const printPurchasePayment = async (paymentId, site) => {
  const payment = await PurchasePayment.findOne({ _id: paymentId, site });
  if (!payment) throw new ApiError(httpStatus.NOT_FOUND, 'Payment voucher tidak ditemukan');
  const money = await moneyOf(site);
  const bills = await PurchaseBill.find({ _id: { $in: payment.items.filter((i) => i.bill).map((i) => i.bill) }, site });
  const billOf = new Map(bills.map((b) => [String(b._id), b]));
  const orders = await PurchaseOrder.find({
    _id: { $in: payment.items.filter((i) => i.purchaseOrder).map((i) => i.purchaseOrder) },
    site,
  });
  const orderOf = new Map(orders.map((o) => [String(o._id), o]));

  const rows = payment.items.map((item, index) => {
    const bill = item.bill && billOf.get(String(item.bill));
    const order = item.purchaseOrder && orderOf.get(String(item.purchaseOrder));
    return [
      String(index + 1),
      bill ? `Pelunasan ${bill.transactionNumber}` : `Uang muka ${order ? order.transactionNumber : ''}`,
      bill ? bill.vendorInvoiceNumber || '-' : '-',
      bill ? day(bill.dueDate) : '-',
      money(item.amount),
    ];
  });
  const html = renderDocument({
    title: 'Payment Voucher',
    number: payment.transactionNumber,
    party: ['Dibayarkan kepada', nameOf(payment.vendor)],
    meta: [
      ['Tanggal', day(payment.transactionDate)],
      ['Metode pembayaran', (payment.paymentMethod && payment.paymentMethod.name) || '-'],
      ['No. referensi', payment.referenceNumber || '-'],
    ],
    columns: [
      { label: 'No', align: 'center' },
      { label: 'Keterangan' },
      { label: 'No. faktur vendor' },
      { label: 'Jatuh tempo' },
      { label: 'Dibayar', align: 'right' },
    ],
    rows,
    totals: [
      ['Total dibayar', money(payment.totalAmount)],
      ['Biaya admin', money(payment.adminFee)],
    ],
    memo: payment.memo,
  });
  return { buffer: await toPdfBuffer(html), filename: `payment-voucher-${fileSafe(payment.transactionNumber)}.pdf` };
};

module.exports = {
  escapeHtml,
  renderDocument,
  toPdfBuffer,
  printPurchaseOrder,
  printPurchaseRequest,
  printGoodsReceipt,
  printPurchaseBill,
  printPurchasePayment,
};
