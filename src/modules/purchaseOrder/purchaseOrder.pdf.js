/**
 * HTML of the purchase order (PO) or work order (SPK) PDF, laid out like the prototype's print (pure, no mongoose,
 * unit tested). The shared parts (head, boxes, cards, signatures, footer) are in `purchase.pdfLayout.js`.
 *
 * Layout: company head with the title and number; dates, payment term and request; the vendor card and the
 * "Kirim ke" card (warehouse) or "Pekerjaan" card (SPK); the lines; the amount in words and the terms of the order
 * beside the totals; three signatures.
 */
const L = require('../purchase/purchase.pdfLayout');
const { terbilang } = require('../../utils/terbilang');
const { commercialItemsOf } = require('./purchaseOrder.cbdPresentation');

const { escapeHtml, longDate, qty, initialsOf } = L;

/**
 * What the payment term means, under its name: "bayar setelah diterima - jatuh tempo saat penerimaan",
 * "3 termin - tempo 30 hari sejak penerimaan", "DP 30% - tempo 14 hari sejak faktur", "dibayar di muka".
 * @param {Object} snapshot - `termSnapshot` of the order
 * @returns {string}
 */
const termDetail = (snapshot) => {
  if (!snapshot) return '';
  if (snapshot.advanceType === 'full') return 'dibayar di muka';
  const basis = snapshot.dueBasis === 'receipt_date' ? 'penerimaan' : 'faktur';
  const parts = [];
  if (snapshot.advanceType === 'partial' && snapshot.advancePercent > 0) parts.push(`DP ${snapshot.advancePercent}%`);
  if (snapshot.billingSplit === 'milestone' && snapshot.installments) parts.push(`${snapshot.installments} termin`);
  if (snapshot.billingSplit === 'recurring' && snapshot.periods) parts.push(`${snapshot.periods} periode`);
  if (snapshot.hasRetention && snapshot.retentionPercent > 0) parts.push(`retensi ${snapshot.retentionPercent}%`);
  if (!parts.length && snapshot.dueBasis === 'receipt_date') parts.push('bayar setelah diterima');
  parts.push(
    snapshot.hasDueTerm !== false && snapshot.dueDays > 0
      ? `tempo ${snapshot.dueDays} hari sejak ${basis}`
      : `jatuh tempo saat ${basis}`
  );
  return parts.join(' - ');
};

/** "CAD · bayar setelah diterima - jatuh tempo saat penerimaan". */
const termText = (snapshot) => {
  if (!snapshot || !snapshot.name) return '-';
  return `${snapshot.name} · ${termDetail(snapshot)}`;
};

/** Unit of a line: its unit, else what an expanded payment term line is counted in. */
const SCHEDULE_UNIT = { TERM: 'termin', PERIOD: 'periode', RETENTION: 'retensi', ADVANCE: 'DP' };
const unitOf = (item) => (item.unit && item.unit.name) || (item.schedule && SCHEDULE_UNIT[item.schedule.kind]) || '-';

const TERMS = {
  goods: [
    'Cantumkan nomor PO pada surat jalan dan faktur.',
    'Barang dikirim ke gudang tujuan di atas, paling lambat tanggal perkiraan tiba.',
    'Barang yang tidak sesuai spesifikasi akan dikembalikan.',
  ],
  service: [
    'Cantumkan nomor SPK pada surat jalan dan faktur.',
    'Pekerjaan diselesaikan paling lambat pada tanggal target selesai di atas.',
    'Pekerjaan yang tidak sesuai lingkup akan diperbaiki tanpa biaya tambahan.',
  ],
};

/** PPN label from the rates of the lines: "PPN 11%" when they share one rate. */
const taxLabelOf = (taxRates = []) => {
  const rates = [...new Set(taxRates.filter((r) => r > 0))];
  return rates.length === 1 ? `PPN ${rates[0]}%` : 'PPN';
};
const { taxRowsOf } = require('../purchase/purchase.taxDisplay');

/**
 * @param {Object} data
 * @param {Object} data.order - the order (plain object): number, dates, items, totals, termSnapshot, isService, memo
 * @param {{name: string, address?: string, npwp?: string, phone?: string}} [data.company] - the site
 * @param {{name?: string, pic?: string, email?: string, phone?: string, npwp?: string, bank?: string}} [data.vendor]
 * @param {{name: string, code?: string, address?: string, city?: string, pic?: string, phone?: string}} [data.shipTo]
 *   the warehouse the goods go to (PO)
 * @param {string} [data.requestNumber] - the purchase request (FPPBJ) it came from
 * @param {Array<number>} [data.taxRates] - rate of the taxes of the lines, for the tax label
 * @param {{name: string, title?: string}} [data.createdBy]
 * @param {{name?: string, title?: string}} [data.approvedBy] - last approver of the procurement
 * @param {string} [data.approverTitle] - legacy title of the last approver
 * @param {number} data.precision
 * @returns {string}
 */
const buildPurchaseOrderHtml = ({
  order,
  company = {},
  vendor = {},
  shipTo,
  requestNumber,
  taxRates = [],
  createdBy,
  approvedBy,
  approverTitle,
  signatures,
  precision,
}) => {
  const money = L.moneyOf(precision);
  const isService = !!order.isService;
  const docLabel = isService ? 'SPK' : 'PO';
  const items = commercialItemsOf(order, precision);
  const dpp = (order.subtotal || 0) - (order.discountAmount || 0);
  const savedTaxRows = taxRowsOf(order.items, money);
  const hasCustomDpp = (order.items || []).some((item) =>
    (item.taxDetails || []).some((detail) => Number(detail.dppNumerator || 1) !== Number(detail.dppDenominator || 1))
  );
  const taxTotalRows = savedTaxRows.length ? savedTaxRows : [];
  if (!taxTotalRows.length && order.taxAmount) taxTotalRows.push([taxLabelOf(taxRates), money(order.taxAmount)]);
  const companyName = company.name || 'Perusahaan';
  const snapshot = order.termSnapshot;
  const retentionAmount =
    Number(order.retention && order.retention.totalAmount) ||
    items.reduce((sum, item) => sum + Number((item.schedule && item.schedule.retentionAmount) || 0), 0);
  let retentionDuration = order.retention && order.retention.maintenanceDuration;
  if (retentionDuration == null) retentionDuration = order.retention && order.retention.maintenanceMonths;
  if (retentionDuration == null) retentionDuration = snapshot && snapshot.maintenanceDuration;
  if (retentionDuration == null) retentionDuration = snapshot && snapshot.maintenanceMonths;
  const retentionUnit =
    (order.retention && order.retention.maintenanceUnit) || (snapshot && snapshot.maintenanceUnit) || 'month';
  const retentionUnitLabel = { day: 'hari', month: 'bulan', year: 'tahun' }[retentionUnit] || 'bulan';

  const otherCard = isService
    ? L.card({
        caption: 'Pekerjaan',
        title: `${items.length} lingkup pekerjaan`,
        rows: [
          ['Target selesai', longDate(order.expectedDate)],
          ['Termin', snapshot && snapshot.name],
        ],
      })
    : L.card({
        caption: 'Kirim ke',
        title: (shipTo && shipTo.name) || order.deliveryAddress,
        rows: [
          ['Kode gudang', shipTo && shipTo.code],
          ['Alamat', shipTo ? shipTo.address : order.deliveryAddress],
          ['Kota', shipTo && shipTo.city],
          ['PIC gudang', shipTo && shipTo.pic],
          ['Telepon', shipTo && shipTo.phone],
          ['Tanggal', longDate(order.expectedDate)],
        ],
      });

  const lines = items
    .map(
      (item, index) => `<tr>
        <td class="no">${index + 1}</td>
        <td><div class="name">${escapeHtml(item.description || (item.product && item.product.name) || '-')}</div>${
        item.specification ? `<div class="spec">${escapeHtml(item.specification)}</div>` : ''
      }</td>
        <td class="r">${escapeHtml(qty(item.quantity))}</td>
        <td class="nowrap">${escapeHtml(unitOf(item))}</td>
        <td class="r">${escapeHtml(money(item.unitPrice))}</td>
        <td class="r strong">${escapeHtml(money(item.amount == null ? item.quantity * item.unitPrice : item.amount))}</td>
      </tr>`
    )
    .join('');

  const totals = [
    ...(order.discountAmount > 0
      ? [
          ['Subtotal', money(order.subtotal)],
          ['Diskon', `- ${money(order.discountAmount)}`],
        ]
      : []),
    [hasCustomDpp ? 'Nilai setelah diskon' : 'DPP', money(dpp)],
    ...taxTotalRows,
    ...(order.freightAmount > 0 ? [['Ongkos kirim', money(order.freightAmount)]] : []),
  ];
  const terms = [...TERMS[isService ? 'service' : 'goods'], `Faktur pajak atas nama dan NPWP ${companyName}.`];

  return L.page(`
  ${L.watermark(L.inactiveWatermark(order.status))}
  ${L.head({ company, title: isService ? 'SURAT PERINTAH KERJA' : 'PURCHASE ORDER', number: order.transactionNumber })}
  ${L.metaBox([
    { label: `Tanggal ${docLabel}`, value: longDate(order.transactionDate) },
    { label: isService ? 'Target selesai' : 'Perkiraan tiba', value: longDate(order.expectedDate) },
    { label: 'Termin bayar', value: snapshot && snapshot.name, sub: termDetail(snapshot) },
    { label: 'No. permintaan', value: requestNumber },
  ])}
  ${L.cards(L.vendorCard(vendor), otherCard)}
  <table>
    <thead><tr><th class="no">No</th><th>Barang atau jasa</th><th class="r">Qty</th><th>Satuan</th><th class="r">Harga satuan</th><th class="r">Jumlah</th></tr></thead>
    <tbody>${lines}</tbody>
  </table>
  <div class="bottom">
    <div>
      <div class="cap">Terbilang</div>
      <div class="words">${escapeHtml(terbilang(Math.round(order.total || 0)))}</div>
      <div class="cap">Ketentuan</div>
      <ol>${terms.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ol>
      ${order.memo ? `<div class="spec"><b>Catatan:</b> ${escapeHtml(order.memo)}</div>` : ''}
    </div>
    <div>
      ${L.sumRows(totals)}
      ${L.grand(`Total ${docLabel}`, money(order.total))}
      ${order.advanceAmount > 0 ? L.sumRows([['Uang muka (DP)', money(order.advanceAmount)]]) : ''}
      ${snapshot && snapshot.hasRetention ? L.sumRows([['Total retensi', money(retentionAmount)]]) : ''}
      ${
        snapshot && snapshot.hasRetention && retentionDuration != null
          ? L.sumRows([['Masa pemeliharaan', `${retentionDuration} ${retentionUnitLabel}`]])
          : ''
      }
    </div>
  </div>
  ${L.signatures(
    signatures || [
      { caption: 'Dibuat oleh', name: createdBy && createdBy.name, title: createdBy && createdBy.title },
      {
        caption: 'Disetujui oleh',
        name: approvedBy && approvedBy.name,
        title: (approvedBy && approvedBy.title) || approverTitle,
      },
    ],
    { compact: true }
  )}`);
};

/** Footer of every page of the order. */
const buildPurchaseOrderFooter = (order, printedAt) => L.pageFooter(order.transactionNumber, printedAt);

module.exports = { buildPurchaseOrderHtml, buildPurchaseOrderFooter, termText, termDetail, taxLabelOf, initialsOf };
