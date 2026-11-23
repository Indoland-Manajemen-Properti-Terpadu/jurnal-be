const httpStatus = require('http-status');
const moment = require('moment-timezone');
const mongoose = require('mongoose');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const ApiError = require('../../utils/ApiError');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { buildPurchaseOrderHtml, buildPurchaseOrderFooter } = require('../purchaseOrder/purchaseOrder.pdf');
const { usersOf, pick } = require('./purchase.refs');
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
const lastApproverTitle = (doc) => {
  const approvals = (doc && doc.approvals) || [];
  if (!approvals.length) return '';
  const last = approvals.reduce((a, b) => (b.level > a.level ? b : a));
  const level = (doc.approvalPlan || [])[last.level];
  const role = level && (level.roles || []).find((r) => String(r.role) === String(last.role));
  return (role && role.name) || (level && level.name) || '';
};

/**
 * PDF of a purchase order (PO) or work order (SPK), laid out like the prototype's print.
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const printPurchaseOrder = async (orderId, site) => {
  const po = await PurchaseOrder.findOne({ _id: orderId, site });
  if (!po) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
  const warehouse = po.warehouse && typeof po.warehouse === 'object' ? po.warehouse : null;
  const [precision, setting, request, users, siteDoc] = await Promise.all([
    settingService.getDecimalPrecision(site),
    settingService.getGeneralSetting(site),
    po.purchaseRequest
      ? mongoose.models.PurchaseRequest.findOne({ _id: po.purchaseRequest, site })
          .setOptions({ autopopulate: false })
          .select('transactionNumber approvals approvalPlan')
          .lean()
      : null,
    usersOf([po.createdBy, warehouse && warehouse.picUserId]),
    mongoose.models.Site ? mongoose.models.Site.findById(site).select('name').lean() : null,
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
    company: {
      name: siteDoc && siteDoc.name,
      address: setting && setting.companyAddress,
      npwp: setting && setting.companyNpwp,
      phone: setting && setting.companyPhone,
    },
    vendor: vendorBlock(po.vendor),
    shipTo,
    requestNumber: request && request.transactionNumber,
    taxRates: po.items.map((i) => i.tax && i.tax.rate),
    createdBy: pick(users, po.createdBy),
    approverTitle: lastApproverTitle(request),
    precision,
  });
  let buffer;
  try {
    buffer = await htmlToPdf(html, {
      margin: { top: '12mm', right: '16mm', bottom: '18mm', left: '16mm' },
      footerTemplate: buildPurchaseOrderFooter(order),
    });
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Gagal membuat PDF');
  }
  return { buffer, filename: `${po.isService ? 'spk' : 'po'}-${fileSafe(po.transactionNumber)}.pdf` };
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

module.exports = { escapeHtml, renderDocument, toPdfBuffer, printPurchaseOrder, printPurchasePayment };
