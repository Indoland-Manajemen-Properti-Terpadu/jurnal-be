const { getDisplayStatus } = require('./sale.status');
const { PDF_COLOR } = require('../../constant/pdf');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const escapeHtml = (value) =>
  String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatNumber = (value) => Number(value || 0).toLocaleString('id-ID');
const formatRupiah = (value) => `Rp ${formatNumber(value)}`;

const formatDate = (value) => {
  if (!value) return '-';
  const d = new Date(value);
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

const STATUS_STYLE = {
  DRAFT: { bg: '#eef0f3', fg: '#475467' },
  UNPAID: { bg: '#fff4e0', fg: '#b54708' },
  PAID: { bg: '#e3f6ec', fg: '#067647' },
  OVERDUE: { bg: '#fde8e8', fg: '#b42318' },
  VOID: { bg: '#eef0f3', fg: '#667085' },
};

const CSS = `
  * { box-sizing: border-box; }
  html, body { background: #fff; }
  body { margin: 0; font-family: "Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif; font-size: 11.5px; line-height: 1.5; color: #1d2939; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 18px; border-bottom: 3px solid ${PDF_COLOR}; }
  .issuer { font-size: 18px; font-weight: 700; color: #101828; }
  .title { text-align: right; }
  .title h1 { margin: 0; font-size: 30px; letter-spacing: 3px; color: ${PDF_COLOR}; line-height: 1; }
  .title .no { margin-top: 6px; font-size: 13px; font-weight: 700; }
  .badge { display: inline-block; margin-top: 8px; padding: 3px 12px; border-radius: 999px; font-size: 10.5px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; }
  .meta { display: flex; gap: 14px; margin-top: 22px; }
  .card { flex: 1; padding: 12px 14px; border: 1px solid #e4e7ec; border-radius: 8px; background: #f9fafb; }
  .card .label, .label { font-size: 9.5px; font-weight: 700; letter-spacing: .8px; text-transform: uppercase; color: #667085; }
  .card .value { margin-top: 3px; font-size: 12.5px; font-weight: 600; }
  .bill { margin-top: 22px; display: flex; gap: 14px; }
  .bill .card { background: #fff; max-width: 60%; }
  .bill .name { margin-top: 4px; font-size: 14px; font-weight: 700; color: #101828; }
  .bill .muted { color: #475467; }
  table.items { width: 100%; margin-top: 22px; border-collapse: collapse; }
  table.items thead { display: table-header-group; }
  table.items th { padding: 9px 10px; background: ${PDF_COLOR}; color: #fff; font-size: 10px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; text-align: left; }
  table.items th:first-child { border-radius: 6px 0 0 0; }
  table.items th:last-child { border-radius: 0 6px 0 0; }
  table.items td { padding: 10px; vertical-align: top; border-bottom: 1px solid #e4e7ec; }
  table.items tr { page-break-inside: avoid; }
  table.items tbody tr:nth-child(even) td { background: #f9fafb; }
  table.items .r { text-align: right; }
  table.items .c { text-align: center; }
  .prod { font-weight: 600; color: #101828; }
  .desc { margin-top: 1px; font-size: 10.5px; color: #667085; }
  .bottom { display: flex; justify-content: space-between; gap: 24px; margin-top: 18px; page-break-inside: avoid; }
  .notes { flex: 1; }
  .notes .box { margin-top: 5px; padding: 10px 12px; border-left: 3px solid ${PDF_COLOR}; background: #f9fafb; color: #344054; white-space: pre-wrap; }
  .totals { width: 285px; }
  .totals .row { display: flex; justify-content: space-between; padding: 5px 0; color: #475467; }
  .totals .row b { color: #101828; font-weight: 600; }
  .totals .grand { margin-top: 6px; padding: 10px 12px; border-radius: 8px; background: ${PDF_COLOR}; color: #fff; display: flex; justify-content: space-between; align-items: center; font-weight: 700; }
  .totals .grand .amt { font-size: 15px; }
  .totals .due { margin-top: 8px; padding: 8px 12px; border-radius: 8px; display: flex; justify-content: space-between; font-weight: 700; }
  .footer { margin-top: 36px; padding-top: 10px; border-top: 1px solid #e4e7ec; text-align: center; font-size: 9.5px; color: #98a2b3; }
`;

/**
 * Build the HTML of an invoice PDF.
 * @param {Object} sale - sale document (items.product, tax and paymentTerm populated)
 * @param {{siteName?: string, customer?: Object}} [extra] - issuer name and the full customer contact
 * @returns {string}
 */
const generateInvoiceHtml = (sale, { siteName, customer } = {}) => {
  const display = getDisplayStatus(sale);
  const style = STATUS_STYLE[display.code] || STATUS_STYLE.DRAFT;

  const customerName = (sale.customer && sale.customer.displayName) || (customer && customer.displayName) || '-';
  const billingAddress =
    sale.billingAddress ||
    (customer && customer.addresses && customer.addresses.billing && customer.addresses.billing.general) ||
    '';
  const phone = customer && customer.phones && (customer.phones.mobile || customer.phones.telephone);
  const email = (sale.emails && sale.emails[0]) || (customer && customer.emails && customer.emails[0]) || '';
  const paymentTermName = sale.paymentTerm && sale.paymentTerm.name;

  const itemRows = sale.items
    .map(
      (item, idx) => `
      <tr>
        <td class="c">${idx + 1}</td>
        <td>
          <div class="prod">${escapeHtml(item.product ? item.product.name : '-')}</div>
          ${item.description ? `<div class="desc">${escapeHtml(item.description)}</div>` : ''}
          ${
            (item.taxBreakdown || []).length
              ? `<div class="desc">${item.taxBreakdown.map((detail) => escapeHtml(detail.name)).join(' · ')}</div>`
              : ''
          }
        </td>
        <td class="r">${formatNumber(item.quantity)}</td>
        <td class="r">${formatNumber(item.unitPrice)}</td>
        <td class="r">${
          (item.taxBreakdown || []).length
            ? item.taxBreakdown
                .map((detail) => `${detail.effect === 'deduct' ? '−' : '+'}${formatNumber(detail.amount)}`)
                .join('<br>')
            : formatNumber(item.taxAmount)
        }</td>
        <td class="r"><b>${formatNumber(item.amount)}</b></td>
      </tr>`
    )
    .join('');

  const showPayment = display.code !== 'DRAFT' && display.code !== 'VOID';
  const paid = sale.paidAmount || 0;
  const remaining = Math.max(sale.remainingAmount || 0, 0);
  const dueColors = remaining > 0 ? { bg: '#fff4e0', fg: '#b54708' } : { bg: '#e3f6ec', fg: '#067647' };

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <title>Invoice ${escapeHtml(sale.transactionNumber)}</title>
  <style>${CSS}</style>
</head>
<body>
  <div class="top">
    <div class="issuer">${escapeHtml(siteName || '')}</div>
    <div class="title">
      <h1>INVOICE</h1>
      <div class="no">${escapeHtml(sale.transactionNumber)}</div>
      <span class="badge" style="background:${style.bg};color:${style.fg}">${escapeHtml(display.label)}</span>
    </div>
  </div>

  <div class="meta">
    <div class="card"><div class="label">Tanggal Invoice</div><div class="value">${formatDate(
      sale.transactionDate
    )}</div></div>
    <div class="card"><div class="label">Jatuh Tempo</div><div class="value">${formatDate(sale.dueDate)}</div></div>
    ${
      paymentTermName
        ? `<div class="card"><div class="label">Syarat Pembayaran</div><div class="value">${escapeHtml(
            paymentTermName
          )}</div></div>`
        : ''
    }
    ${
      sale.customerRefNumber
        ? `<div class="card"><div class="label">No. Referensi</div><div class="value">${escapeHtml(
            sale.customerRefNumber
          )}</div></div>`
        : ''
    }
  </div>

  <div class="bill">
    <div class="card">
      <div class="label">Ditagihkan Kepada</div>
      <div class="name">${escapeHtml(customerName)}</div>
      ${customer && customer.companyName ? `<div class="muted">${escapeHtml(customer.companyName)}</div>` : ''}
      ${billingAddress ? `<div class="muted">${escapeHtml(billingAddress)}</div>` : ''}
      ${phone ? `<div class="muted">${escapeHtml(phone)}</div>` : ''}
      ${email ? `<div class="muted">${escapeHtml(email)}</div>` : ''}
    </div>
  </div>

  <table class="items">
    <thead>
      <tr>
        <th class="c" style="width:32px">#</th>
        <th>Produk</th>
        <th class="r" style="width:50px">Qty</th>
        <th class="r" style="width:110px">Harga Satuan</th>
        <th class="r" style="width:80px">Pajak</th>
        <th class="r" style="width:100px">Jumlah</th>
      </tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>

  <div class="bottom">
    <div class="notes">
      ${sale.message ? `<div class="label">Pesan</div><div class="box">${escapeHtml(sale.message)}</div>` : ''}
      ${
        sale.memo
          ? `<div class="label" style="margin-top:12px">Memo</div><div class="box">${escapeHtml(sale.memo)}</div>`
          : ''
      }
    </div>
    <div class="totals">
      <div class="row"><span>Subtotal</span><b>${formatRupiah(sale.subtotal)}</b></div>
      ${sale.discountAmount ? `<div class="row"><span>Diskon</span><b>- ${formatRupiah(sale.discountAmount)}</b></div>` : ''}
      ${
        (sale.taxBreakdown || []).length
          ? sale.taxBreakdown
              .map(
                (detail) =>
                  `<div class="row"><span>${escapeHtml(detail.name)}</span><b>${
                    detail.effect === 'deduct' ? '−' : '+'
                  } ${formatRupiah(detail.amount)}</b></div>`
              )
              .join('')
          : `<div class="row"><span>PPN</span><b>${formatRupiah(sale.taxAmount)}</b></div>${
              sale.withholdingAmount
                ? `<div class="row"><span>Pemotongan</span><b>− ${formatRupiah(sale.withholdingAmount)}</b></div>`
                : ''
            }`
      }
      <div class="grand"><span>Total Akhir</span><span class="amt">${formatRupiah(sale.finalAmount)}</span></div>
      ${
        showPayment
          ? `<div class="row" style="margin-top:6px"><span>Sudah dibayar</span><b>${formatRupiah(paid)}</b></div>
      <div class="due" style="background:${dueColors.bg};color:${
              dueColors.fg
            }"><span>Sisa Tagihan</span><span>${formatRupiah(remaining)}</span></div>`
          : ''
      }
    </div>
  </div>

  <div class="footer">Dokumen ini dibuat otomatis oleh sistem dan sah tanpa tanda tangan.</div>
</body>
</html>`;
};

module.exports = { generateInvoiceHtml, escapeHtml };
