/**
 * HTML of the goods receipt (FPB) and service acceptance (BAPP) PDF, laid out like the prototype's print (pure, no
 * mongoose, unit tested). An FPB lists what was ordered, received and rejected per line; a BAPP lists the scope of
 * work with its value and the approvals.
 */
const L = require('../purchase/purchase.pdfLayout');
const { toneOf } = require('../purchase/purchase.statusTone');

const { escapeHtml, longDate, qty } = L;

const unitName = (item) => (item.unit && item.unit.name) || '';
const withUnit = (value, unit) => `${qty(value)}${unit ? ` ${unit}` : ''}`;

/**
 * @param {Object} data
 * @param {Object} data.receipt - the receipt (plain object): number, date, kind, status, deliveryNote, items, amount
 * @param {string} data.statusLabel
 * @param {Object} [data.company]
 * @param {Object} [data.vendor] - `{ name, pic, email, phone }`
 * @param {string} [data.orderNumber]
 * @param {Object<string, {quantity: number, unitPrice: number}>} [data.orderLines] - the order lines by id (what was
 *   ordered and its price)
 * @param {{name: string, title?: string}} [data.createdBy]
 * @param {Array<{name: string, approved: boolean}>} [data.approvals] - levels of the BAPP approval
 * @param {{name: string, title?: string}} [data.approvedBy] - the last approver of a BAPP
 * @param {string[]} [data.files] - names of the attached files
 * @param {number} data.precision
 * @returns {string}
 */
const buildReceiptHtml = ({
  receipt,
  statusLabel,
  company = {},
  vendor = {},
  orderNumber,
  orderLines = {},
  createdBy,
  approvals = [],
  approvedBy,
  files = [],
  precision,
}) => {
  const isService = receipt.kind === 'SERVICE';
  const items = receipt.items || [];
  const money = L.moneyOf(precision);
  const recorder = createdBy ? [createdBy.name, createdBy.title].filter(Boolean).join(' - ') : '';
  const noFile = isService ? 'Belum dilampirkan' : 'Tidak ada';
  const fileText = files.length ? files.join(', ') : noFile;
  // value of a line: the quantity accepted at the order price (the accrual is only made once a BAPP is approved)
  const valueOf = (item) =>
    item.accrualAmount || (item.receivedQty || 0) * ((orderLines[String(item.purchaseOrderItem)] || {}).unitPrice || 0);
  const nameOf = (item) => item.description || (item.product && item.product.name) || '-';

  const goodsTable = () => {
    const received = items.reduce((sum, i) => sum + (i.receivedQty || 0), 0);
    const rejected = items.reduce((sum, i) => sum + (i.rejectedQty || 0), 0);
    return `<table>
    <thead><tr><th class="no">No</th><th>Barang</th><th class="r">Dipesan</th><th class="r">Diterima</th><th class="r">Ditolak</th></tr></thead>
    <tbody>${items
      .map((item, index) => {
        const ordered = (orderLines[String(item.purchaseOrderItem)] || {}).quantity;
        return `<tr>
        <td class="no">${index + 1}</td>
        <td><div class="name">${escapeHtml(nameOf(item))}</div></td>
        <td class="r muted">${ordered === undefined ? '-' : escapeHtml(withUnit(ordered, unitName(item)))}</td>
        <td class="r strong">${escapeHtml(withUnit(item.receivedQty, unitName(item)))}</td>
        <td class="r${item.rejectedQty > 0 ? ' bad' : ''}">${escapeHtml(qty(item.rejectedQty))}</td>
      </tr>`;
      })
      .join('')}</tbody>
    <tfoot><tr><td></td><td></td><td class="r muted">Total diterima</td><td class="r">${escapeHtml(
      qty(received)
    )}</td><td class="r">${escapeHtml(qty(rejected))}</td></tr></tfoot>
  </table>`;
  };

  const serviceTable = () => `<table>
    <thead><tr><th class="no">No</th><th>Lingkup pekerjaan</th><th class="r">Nilai</th><th class="c">Status</th></tr></thead>
    <tbody>${items
      .map((item, index) => {
        const accepted = (item.receivedQty || 0) > 0;
        return `<tr>
        <td class="no">${index + 1}</td>
        <td><div class="name">${escapeHtml(nameOf(item))}</div></td>
        <td class="r">${escapeHtml(money(valueOf(item)))}</td>
        <td class="c ${accepted ? 'ok' : 'bad'}">${accepted ? 'Diterima' : 'Ditolak'}</td>
      </tr>`;
      })
      .join('')}</tbody>
  </table>
  <div class="grand-wrap">${L.grand('Nilai pekerjaan diterima', money(receipt.amount))}</div>`;

  const approvalText = approvals.map((a) => `${a.name} (${a.approved ? 'sudah' : 'menunggu'})`).join(', ');

  return L.page(`
  ${L.head({
    company,
    title: isService ? ['BERITA ACARA', 'PEMERIKSAAN PEKERJAAN'] : 'FORMULIR PENERIMAAN BARANG',
    number: receipt.transactionNumber,
    status: { label: statusLabel, tone: toneOf(receipt.displayStatus || receipt.status) },
  })}
  ${L.metaBox([
    { label: isService ? 'Tanggal BAPP' : 'Tanggal terima', value: longDate(receipt.transactionDate) },
    { label: isService ? 'No. BAPP vendor' : 'No. surat jalan', value: receipt.deliveryNote },
    { label: 'Dari pesanan', value: orderNumber },
    { label: 'Dicatat oleh', value: createdBy && createdBy.name },
  ])}
  ${L.cards(
    L.vendorCard(vendor, { full: false }),
    L.card({
      caption: isService ? 'Pemeriksaan' : 'Penerimaan',
      title: isService ? `${items.length} lingkup pekerjaan` : `${items.length} baris barang`,
      rows: [
        ['Dicatat oleh', recorder],
        ...(isService ? [['Persetujuan', approvalText]] : [['Gudang', receipt.warehouse && receipt.warehouse.name]]),
        ['Berkas', fileText],
      ],
    })
  )}
  ${isService ? serviceTable() : goodsTable()}
  ${L.note(receipt.memo)}
  ${L.signatures(
    isService
      ? [
          { caption: 'Diperiksa oleh', name: createdBy && createdBy.name, title: createdBy && createdBy.title },
          { caption: 'Disetujui oleh', name: approvedBy && approvedBy.name, title: approvedBy && approvedBy.title },
          { caption: 'Diserahkan vendor', name: vendor.pic, title: vendor.name },
        ]
      : [
          { caption: 'Diterima oleh', name: createdBy && createdBy.name, title: createdBy && createdBy.title },
          { caption: 'Diserahkan vendor', name: vendor.pic, title: vendor.name },
        ]
  )}`);
};

module.exports = { buildReceiptHtml };
