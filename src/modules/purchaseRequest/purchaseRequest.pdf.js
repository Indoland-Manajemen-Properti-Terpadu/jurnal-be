/**
 * HTML of the purchase request (FPPBJ) PDF, laid out like the prototype's print (pure, no mongoose, unit tested).
 * A request has no prices: the value comes from the vendor quotations during procurement.
 */
const L = require('../purchase/purchase.pdfLayout');
const { toneOf } = require('../purchase/purchase.statusTone');

const { escapeHtml, longDate, qty } = L;

const KIND_LABEL = { GOODS: 'Barang', SERVICE: 'Jasa' };
const ROUTE_LABEL = { BIDDING: 'Bidding', SINGLE: 'Vendor tunggal' };

/**
 * @param {Object} data
 * @param {Object} data.request - the request (plain object): number, dates, status, purpose, iom, items, procurement
 * @param {string} data.statusLabel
 * @param {Object} [data.company] - `{ name, address }`
 * @param {{name: string, title?: string}} [data.requester]
 * @param {{name: string, title?: string}} [data.verifiedBy]
 * @param {string} [data.departmentName]
 * @param {string[]} [data.orderNumbers] - orders made from it
 * @param {{code?: string, name: string}} [data.deliveryWarehouse] - where the goods go (none for services only)
 * @returns {string}
 */
const buildPurchaseRequestHtml = ({
  request,
  statusLabel,
  company = {},
  requester,
  verifiedBy,
  departmentName,
  orderNumbers = [],
  deliveryWarehouse,
}) => {
  const proc = request.procurement || {};
  const items = request.items || [];
  const routeReason = proc.route === 'SINGLE' ? proc.singleReason : proc.reason;
  const lines = items
    .map(
      (item, index) => `<tr>
        <td class="no">${index + 1}</td>
        <td><div class="name">${escapeHtml(item.description || (item.product && item.product.name) || '-')}</div>${
        item.specification ? `<div class="spec">${escapeHtml(item.specification)}</div>` : ''
      }</td>
        <td class="nowrap">${escapeHtml(KIND_LABEL[item.kind] || '-')}</td>
        <td class="r">${escapeHtml(qty(item.quantity))}</td>
        <td class="nowrap">${escapeHtml((item.unit && item.unit.name) || '-')}</td>
      </tr>`
    )
    .join('');

  return L.page(`
  ${L.head({
    company,
    companyLines: [company.address, 'Dokumen internal'].filter(Boolean),
    title: ['FORMULIR PERMINTAAN', 'PEMBELIAN BARANG / JASA'],
    number: request.transactionNumber,
    status: { label: statusLabel, tone: toneOf(request.status) },
  })}
  ${L.metaBox([
    { label: 'Tanggal permintaan', value: longDate(request.transactionDate) },
    { label: 'Dibutuhkan pada', value: request.requiredDate ? longDate(request.requiredDate) : '' },
    { label: 'Jalur pengadaan', value: ROUTE_LABEL[proc.route], empty: 'Belum dipilih' },
    { label: 'Referensi IOM', value: request.iom && request.iom.number, empty: 'Tidak ada' },
  ])}
  ${L.cards(
    L.card({
      caption: 'Peminta',
      title: requester && requester.name,
      rows: [
        ['Jabatan', requester && requester.title],
        ['Departemen', departmentName],
        ['Gudang tujuan', deliveryWarehouse && [deliveryWarehouse.code, deliveryWarehouse.name].filter(Boolean).join(' · ')],
      ],
    }),
    L.card({
      caption: 'Keperluan',
      title: request.purpose,
      rows: [
        ['Alasan jalur', routeReason],
        ['PO terkait', orderNumbers.join(', ')],
        ['Catatan', request.memo],
      ],
    })
  )}
  <table>
    <thead><tr><th class="no">No</th><th>Barang atau jasa</th><th>Jenis</th><th class="r">Qty</th><th>Satuan</th></tr></thead>
    <tbody>${lines}</tbody>
    <tfoot><tr><td></td><td colspan="4">${items.length} item diminta</td></tr></tfoot>
  </table>
  ${L.note('Harga belum ditentukan pada tahap permintaan. Nilainya mengikuti penawaran vendor saat pengadaan.')}
  ${L.signatures([
    { caption: 'Diajukan oleh', name: requester && requester.name, title: requester && requester.title },
    { caption: 'Disetujui oleh', title: departmentName ? `Kepala Departemen ${departmentName}` : 'Kepala Departemen' },
    { caption: 'Diverifikasi oleh', name: verifiedBy && verifiedBy.name, title: verifiedBy && verifiedBy.title },
  ])}`);
};

module.exports = { buildPurchaseRequestHtml };
