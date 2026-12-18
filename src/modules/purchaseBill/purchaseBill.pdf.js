/**
 * HTML of the purchase bill (faktur pembelian) PDF, laid out like the prototype's print (pure, no mongoose, unit
 * tested): what the bill is based on, the lines with their source document, the amount in words, the payment
 * requests made for it, and the totals down to what is still owed.
 */
const L = require('../purchase/purchase.pdfLayout');
const { toneOf } = require('../purchase/purchase.statusTone');
const { terbilang } = require('../../utils/terbilang');
const { termDetail, taxLabelOf } = require('../purchaseOrder/purchaseOrder.pdf');
const { taxRowsOf } = require('../purchase/purchase.taxDisplay');

const { escapeHtml, longDate, qty } = L;

/**
 * @param {Object} data
 * @param {Object} data.bill - the bill (plain object): number, dates, source, items, totals, settled amounts
 * @param {{status: string, label: string}} data.display - display status (BELUM / TEMPO / LUNAS ...) and its label
 * @param {Object} [data.company]
 * @param {Object} [data.vendor] - `{ name, pic, email, phone, npwp, bank }`
 * @param {Object<string, string>} [data.docNumbers] - number of the receipts and orders by id
 * @param {string[]} [data.orderNumbers] - the orders the bill is for
 * @param {string[]} [data.receiptNumbers] - the receipts the bill is made from
 * @param {Array<number>} [data.taxRates]
 * @param {string[]} [data.files] - names of the attached files
 * @param {Array<{transactionNumber: string, statusLabel: string, amount: number}>} [data.paymentRequests]
 * @param {{name: string, title?: string}} [data.createdBy]
 * @param {{name: string, title?: string}} [data.verifiedBy]
 * @param {number} data.remaining - what is still owed
 * @param {number} data.precision
 * @returns {string}
 */
const buildBillHtml = ({
  bill,
  display,
  company = {},
  vendor = {},
  docNumbers = {},
  orderNumbers = [],
  receiptNumbers = [],
  taxRates = [],
  files = [],
  paymentRequests = [],
  createdBy,
  verifiedBy,
  remaining,
  precision,
}) => {
  const money = L.moneyOf(precision);
  const minus = (value) => `-${money(value)}`;
  const items = bill.items || [];
  const isExpense = bill.type === 'biaya';
  const dpp = (bill.subtotal || 0) - (bill.discountAmount || 0);
  const hasCustomDpp = (bill.items || []).some((item) =>
    (item.taxDetails || []).some((detail) => Number(detail.dppNumerator || 1) !== Number(detail.dppDenominator || 1))
  );
  // what the vendor is owed after returns and the advance or credit applied to it
  const billed = (bill.finalAmount || 0) - (bill.returnedAmount || 0) - (bill.creditAppliedAmount || 0);

  const basisRows = {
    RECEIPT: ['Dari penerimaan', receiptNumbers.join(', ')],
    ORDER: ['Dari pesanan', orderNumbers.join(', ')],
    MANUAL: ['Dasar', 'Tanpa PO (tagihan langsung)'],
  };
  const term = bill.termSnapshot;
  const termValue = term && term.name ? [term.name, termDetail(term)].filter(Boolean).join(' - ') : '';

  const lines = items
    .map((item, index) => {
      const source = docNumbers[String(item.goodsReceipt || item.purchaseOrder || '')];
      const taxLabels = isExpense
        ? [
            ...(item.taxAmount > 0 ? [`${(item.tax && item.tax.name) || 'PPN'} +${money(item.taxAmount)}`] : []),
            ...(item.expenseWithholdingAmount > 0
              ? [
                  `${(item.expenseWithholdingTax && item.expenseWithholdingTax.name) || 'Pajak tambahan'} -${money(
                    item.expenseWithholdingAmount
                  )}`,
                ]
              : []),
          ]
        : [];
      return `<tr>
        <td class="no">${index + 1}</td>
        <td><div class="name">${escapeHtml(item.description || (item.product && item.product.name) || '-')}</div>${
        source ? `<div class="spec">${escapeHtml(source)}</div>` : ''
      }${taxLabels.length ? `<div class="spec">${taxLabels.map(escapeHtml).join(' · ')}</div>` : ''}</td>
        <td class="r">${escapeHtml(qty(item.quantity))}</td>
        <td class="nowrap">${escapeHtml((item.unit && item.unit.name) || '-')}</td>
        <td class="r">${escapeHtml(money(item.unitPrice))}</td>
        <td class="r strong">${escapeHtml(money(item.quantity * item.unitPrice))}</td>
      </tr>`;
    })
    .join('');

  const expenseTaxTotals = isExpense
    ? items.reduce((rows, item) => {
        const add = (name, effect, amount) => {
          if (!(amount > 0)) return;
          const current = rows.find((row) => row.name === name && row.effect === effect);
          if (current) current.amount += amount;
          else rows.push({ name, effect, amount });
        };
        add((item.tax && item.tax.name) || 'PPN', 'add', item.taxAmount || 0);
        add(
          (item.expenseWithholdingTax && item.expenseWithholdingTax.name) || 'Pajak tambahan',
          'deduct',
          item.expenseWithholdingAmount || 0
        );
        return rows;
      }, [])
    : [];
  let taxTotalRows = [];
  if (expenseTaxTotals.length) {
    taxTotalRows = expenseTaxTotals.map((tax) => [
      tax.name,
      tax.effect === 'deduct' ? minus(tax.amount) : money(tax.amount),
    ]);
  } else {
    taxTotalRows = taxRowsOf(items, money);
    if (!taxTotalRows.length && bill.taxAmount) taxTotalRows = [[taxLabelOf(taxRates), money(bill.taxAmount)]];
  }
  const totals = [
    ...(bill.discountAmount > 0
      ? [
          ['Subtotal', money(bill.subtotal)],
          ['Diskon', minus(bill.discountAmount)],
        ]
      : []),
    [hasCustomDpp ? 'Nilai setelah diskon' : 'DPP', money(dpp)],
    ...taxTotalRows,
    ...(bill.freightAmount > 0 ? [['Ongkos kirim', money(bill.freightAmount)]] : []),
    ...(bill.withholdingAmount > 0 && !expenseTaxTotals.some((tax) => tax.effect === 'deduct')
      ? [['PPh dipotong', minus(bill.withholdingAmount)]]
      : []),
    ...(bill.returnedAmount > 0 ? [['Potongan retur', minus(bill.returnedAmount)]] : []),
    ...(bill.creditAppliedAmount > 0 ? [['Potongan uang muka / kredit', minus(bill.creditAppliedAmount)]] : []),
    ['Nilai tagihan', money(billed)],
    ...(bill.paidAmount > 0 ? [['Sudah dibayar', minus(bill.paidAmount)]] : []),
  ];

  const payments = paymentRequests.length
    ? `<ol>${paymentRequests
        .map(
          (p) =>
            `<li>${escapeHtml(p.transactionNumber)} · ${escapeHtml(p.statusLabel || '')} · ${escapeHtml(
              money(p.amount)
            )}</li>`
        )
        .join('')}</ol>`
    : '<div class="spec">Belum ada Payment Request atas faktur ini.</div>';

  return L.page(`
  ${L.watermark(L.inactiveWatermark(bill.status))}
  ${L.head({
    company,
    title: isExpense ? 'BIAYA' : 'FAKTUR PEMBELIAN',
    number: bill.transactionNumber,
    status: display && { label: display.label, tone: toneOf(display.status) },
  })}
  ${L.metaBox([
    { label: 'Tanggal faktur', value: longDate(bill.transactionDate) },
    { label: 'Jatuh tempo', value: bill.dueDate ? longDate(bill.dueDate) : '' },
    { label: 'No. invoice vendor', value: bill.vendorInvoiceNumber },
    { label: 'No. PO', value: orderNumbers.join(', '), empty: bill.source === 'MANUAL' ? 'Tanpa PO' : '-' },
  ])}
  ${L.cards(
    L.vendorCard(vendor),
    L.card({
      caption: 'Dasar tagihan',
      title: `${items.length} baris difaktur`,
      rows: [
        basisRows[bill.source] || basisRows.MANUAL,
        ['Termin bayar', termValue],
        ['No. faktur pajak', bill.taxInvoiceNumber],
        ['Berkas', files.length ? files.join(', ') : 'Tidak ada'],
      ],
    })
  )}
  <table>
    <thead><tr><th class="no">No</th><th>Barang atau jasa</th><th class="r">Qty</th><th>Satuan</th><th class="r">Harga satuan</th><th class="r">Jumlah</th></tr></thead>
    <tbody>${lines}</tbody>
  </table>
  <div class="bottom">
    <div>
      <div class="cap">Terbilang nilai tagihan</div>
      <div class="words">${escapeHtml(terbilang(Math.round(billed)))}</div>
      <div class="cap">Pembayaran</div>
      ${payments}
      ${bill.memo ? `<div class="spec"><b>Catatan:</b> ${escapeHtml(bill.memo)}</div>` : ''}
    </div>
    <div>
      ${L.sumRows(totals)}
      ${L.grand('Sisa hutang', money(remaining))}
    </div>
  </div>
  ${L.signatures([
    { caption: 'Dicatat oleh', name: createdBy && createdBy.name, title: createdBy && createdBy.title },
    { caption: 'Diperiksa oleh', name: verifiedBy && verifiedBy.name, title: verifiedBy && verifiedBy.title },
  ])}`);
};

module.exports = { buildBillHtml };
