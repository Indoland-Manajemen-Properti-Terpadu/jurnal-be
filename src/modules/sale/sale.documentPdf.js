const moment = require('moment-timezone');
const { formatMoney } = require('../../utils/money');
const {
  PAGE_MARGIN,
  escapeHtml,
  companyLinesOf,
  head,
  metaBox,
  card,
  page,
  pageFooter,
} = require('../purchase/purchase.pdfLayout');

const { statusLabel, documentItems, documentTotal, invoiceAmounts, settlementLabel } = require('./saleDocument.values');

const APP_TIMEZONE = 'Asia/Jakarta';
const dateLabel = (value) => (value ? moment.tz(value, APP_TIMEZONE).locale('id').format('D MMM YYYY') : '-');
const customerName = (contact) => (contact && (contact.companyName || contact.displayName)) || '-';
const emailOf = (contact) => (contact && contact.emails && contact.emails.find(Boolean)) || '';
const quantity = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 4 });
const moneyOf = (precision) => (value) => {
  const number = Number(value) || 0;
  return `${number < 0 ? '-' : ''}Rp ${formatMoney(Math.abs(number), precision)}`;
};
const taxRows = (doc) =>
  (doc.taxBreakdown || []).map((tax) => [tax.name, tax.effect === 'deduct' ? -tax.amount : tax.amount]);

const totalsOf = (doc) => [
  ['Subtotal', doc.subtotal || 0],
  ...(doc.discountAmount ? [['Diskon', -doc.discountAmount]] : []),
  ...taxRows(doc),
  ...(!(doc.taxBreakdown || []).some((tax) => tax.effect === 'add') && doc.taxAmount ? [['Pajak', doc.taxAmount]] : []),
  ...(!(doc.taxBreakdown || []).some((tax) => tax.effect === 'deduct') && doc.withholdingAmount
    ? [['Potongan (PPh)', -doc.withholdingAmount]]
    : []),
];

/** One customer-facing model for each PDF, built only from the selected document. */
const salesPdfModel = (kind, doc, precision, { customer, status } = {}) => {
  const money = moneyOf(precision);
  const party = customer || doc.customer || (doc.sale && doc.sale.customer);
  const partyPanel = { caption: 'Pelanggan', title: customerName(party), rows: [['Email', emailOf(party)]] };
  const number = doc.transactionNumber;
  const shownStatus = statusLabel(kind, doc, status);
  const common = { number, customer: partyPanel, status: shownStatus, money, items: documentItems(kind, doc, precision) };

  if (kind === 'quote') {
    return {
      ...common,
      title: 'PENAWARAN HARGA',
      subtitle: 'Penawaran kepada pelanggan',
      meta: [
        ['Tanggal penawaran', dateLabel(doc.transactionDate)],
        ['Berlaku sampai', dateLabel(doc.validUntil)],
        ['Termin pembayaran', (doc.paymentTerm && doc.paymentTerm.name) || '-'],
        ['Status', shownStatus],
      ],
      partyRows: [['Unit / Tower', doc.unitTower]],
      notes: [
        ['Referensi pelanggan', doc.customerRefNumber],
        ['Syarat & Ketentuan', doc.terms],
        ['Pesan', doc.message],
      ],
      totals: totalsOf(doc),
      final: ['Total penawaran', documentTotal(doc)],
    };
  }
  if (kind === 'order') {
    return {
      ...common,
      title: 'PESANAN PENJUALAN',
      subtitle: 'Pesanan pelanggan',
      meta: [
        ['Tanggal pesanan', dateLabel(doc.transactionDate)],
        ['Target selesai', dateLabel(doc.targetDate)],
        ['Termin pembayaran', (doc.paymentTerm && doc.paymentTerm.name) || '-'],
        ['Status', shownStatus],
      ],
      partyRows: [['Unit / Tower', doc.unitTower]],
      notes: [
        ['Referensi pelanggan', doc.customerRefNumber],
        ['Alamat / Catatan Pengiriman', doc.deliveryAddress],
        ['Syarat & Ketentuan', doc.terms],
        ['Pesan', doc.message],
      ],
      totals: totalsOf(doc),
      final: ['Total pesanan', documentTotal(doc)],
    };
  }
  if (kind === 'invoice') {
    const { billed, deductions, remaining } = invoiceAmounts(doc, precision);
    return {
      ...common,
      title: 'FAKTUR PENJUALAN',
      subtitle: 'Tagihan pelanggan',
      meta: [
        ['Tanggal faktur', dateLabel(doc.transactionDate)],
        ['Jatuh tempo', dateLabel(doc.dueDate)],
        ['Termin pembayaran', (doc.paymentTerm && doc.paymentTerm.name) || '-'],
        ['Status', shownStatus],
      ],
      customer: { ...partyPanel, rows: [['Email', (doc.emails || []).find(Boolean) || emailOf(party)]] },
      notes: [
        ['Referensi pelanggan', doc.customerRefNumber],
        ['Alamat Penagihan (Billing)', doc.billingAddress],
        ['Pesan', doc.message],
      ],
      totals: [...totalsOf(doc), ['Total tagihan', billed], ...deductions],
      final: ['Sisa tagihan', remaining],
    };
  }
  if (kind === 'return') {
    return {
      ...common,
      title: 'RETUR PENJUALAN',
      subtitle: 'Retur pelanggan',
      meta: [
        ['Tanggal', dateLabel(doc.transactionDate)],
        ['Status', shownStatus],
        ['Faktur sumber', doc.saleNumber || '-'],
      ],
      secondary: {
        caption: 'Penyelesaian',
        title: settlementLabel(doc),
      },
      notes: [['Alasan retur', doc.reason]],
      totals: [
        ['Subtotal retur', doc.amount || 0],
        ...(doc.discountAmount ? [['Diskon', -doc.discountAmount]] : []),
        ...taxRows(doc),
        ...(!(doc.taxBreakdown || []).some((tax) => tax.effect === 'add') && doc.taxAmount
          ? [['Koreksi pajak', doc.taxAmount]]
          : []),
        ...(!(doc.taxBreakdown || []).some((tax) => tax.effect === 'deduct') && doc.withholdingAmount
          ? [['Potongan (PPh)', -doc.withholdingAmount]]
          : []),
      ],
      final: ['Total retur', doc.finalAmount || 0],
      settlement: [
        ['Potongan tagihan', doc.appliedToInvoice || 0],
        ['Kredit pelanggan', (doc.finalAmount || 0) - (doc.appliedToInvoice || 0)],
      ],
    };
  }
  if (kind === 'payment') {
    return {
      ...common,
      title: 'PEMBAYARAN MASUK',
      subtitle: 'Pembayaran pelanggan',
      meta: [
        ['Tanggal pembayaran', dateLabel(doc.paymentDate)],
        ['Faktur', (doc.sale && doc.sale.transactionNumber) || '-'],
        ['Status', shownStatus],
      ],
      secondary: {
        caption: 'Cara pembayaran',
        title: (doc.paymentMethod && doc.paymentMethod.name) || '-',
        rows: [['Setor ke akun', doc.depositAccount && doc.depositAccount.name]],
      },
      totals: [['Jumlah pembayaran', doc.amount || 0]],
      final: ['Kas masuk', doc.amount || 0],
      items: [],
      notes: [],
    };
  }
  throw new Error(`Jenis PDF penjualan tidak dikenal: ${kind}`);
};

const noteBlock = ([label, value]) =>
  value ? `<div class="sales-note"><div class="cap">${escapeHtml(label)}</div><p>${escapeHtml(value)}</p></div>` : '';

/** HTML follows the sales prototype: letterhead, fact strip, customer panels, table and totals. */
const renderSalesPdf = (model, company) => {
  const { money } = model;
  const customer = card({
    ...model.customer,
    rows: [...(model.customer.rows || []), ...(model.partyRows || [])],
  });
  const table = model.items.length
    ? `<table class="sales-items"><thead><tr><th class="no">No</th><th>Barang atau jasa</th><th class="r">Jumlah</th><th class="r">Harga satuan</th><th class="r">Jumlah harga</th></tr></thead><tbody>${model.items
        .map(
          (item, index) =>
            `<tr><td class="no">${index + 1}</td><td><div class="name">${escapeHtml(item.name)}</div>${
              item.description ? `<div class="spec">${escapeHtml(item.description)}</div>` : ''
            }</td><td class="r">${escapeHtml(quantity(item.quantity))}</td><td class="r">${escapeHtml(
              money(item.unitPrice)
            )}<div class="spec">${escapeHtml(item.tax)}</div></td><td class="r strong">${escapeHtml(
              money(item.total)
            )}</td></tr>`
        )
        .join('')}</tbody></table>`
    : '';
  const rows = (model.totals || [])
    .map(
      ([label, amount]) =>
        `<div class="sales-total"><span>${escapeHtml(label)}</span><span>${escapeHtml(money(amount))}</span></div>`
    )
    .join('');
  const settlement = model.settlement
    ? `<div class="sales-settlement"><div class="cap">Rincian penyelesaian</div>${model.settlement
        .map(
          ([label, amount]) =>
            `<div class="sales-total"><span>${escapeHtml(label)}</span><span>${escapeHtml(money(amount))}</span></div>`
        )
        .join('')}</div>`
    : '';
  const content = `${head({
    company,
    companyLines: [...companyLinesOf(company), model.subtitle],
    title: model.title,
    number: model.number,
  })}
    <div class="sales-meta cols-${model.meta.length}">${metaBox(
    model.meta.map(([label, value]) => ({ label, value }))
  )}</div>
    <div class="sales-panels${model.secondary ? '' : ' single'}">${customer}${
    model.secondary ? card(model.secondary) : ''
  }</div>
    ${(model.notes || [])
      .slice(0, model.items.length ? 2 : 0)
      .map(noteBlock)
      .join('')}
    ${table}
    <div class="sales-summary"><div class="sales-totals">${rows}<div class="sales-grand"><span>${escapeHtml(
    model.final[0]
  )}</span><span>${escapeHtml(money(model.final[1]))}</span></div></div></div>
    ${settlement}
    ${(model.notes || [])
      .slice(model.items.length ? 2 : 0)
      .map(noteBlock)
      .join('')}`;
  const extraCss = `<style>
    body { font-family: Arial, sans-serif; color: #0f172a; }
    .doc h1 { font-size: 21px; }
    .sales-meta.cols-3 .meta { grid-template-columns: repeat(3, 1fr); }
    .sales-panels { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5mm; margin-top: 6mm; }
    .sales-panels.single { grid-template-columns: 1fr; }
    .sales-panels .card { min-height: 28mm; }
    .sales-items { table-layout: fixed; }
    .sales-items thead { display: table-header-group; }
    .sales-items th:nth-child(1) { width: 7%; }
    .sales-items th:nth-child(2) { width: 40%; }
    .sales-items th:nth-child(3) { width: 10%; }
    .sales-items th:nth-child(4) { width: 22%; }
    .sales-items th:nth-child(5) { width: 21%; }
    .sales-items td { overflow-wrap: anywhere; }
    .sales-note { margin-top: 5mm; break-inside: avoid; }
    .sales-note p { margin: 2mm 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .sales-summary { display: flex; justify-content: flex-end; margin-top: 5mm; }
    .sales-totals { width: 53%; break-inside: avoid; }
    .sales-total { display: flex; justify-content: space-between; gap: 4mm; margin: 0 0 2mm; color: #52606d; }
    .sales-total span:last-child { color: #1f2933; white-space: nowrap; }
    .sales-grand { display: flex; justify-content: space-between; gap: 4mm; padding: 4mm 5mm; margin-top: 3mm; border-radius: 2.5mm; background: #053079; color: #fff; font-size: 14px; font-weight: 700; }
    .sales-grand span:last-child { white-space: nowrap; }
    .sales-settlement { margin-top: 5mm; padding: 5mm; border-radius: 3mm; background: #f1f5f9; break-inside: avoid; }
    .sales-settlement .cap { margin-bottom: 4mm; }
  </style>`;
  return page(`${extraCss}${content}`, `${model.title} ${model.number}`);
};

const salesPdfOptions = (number) => ({ margin: PAGE_MARGIN, footerTemplate: pageFooter(number) });

module.exports = { salesPdfModel, renderSalesPdf, salesPdfOptions, moneyOf, dateLabel };
