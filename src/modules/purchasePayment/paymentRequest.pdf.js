const L = require('../purchase/purchase.pdfLayout');
const { PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');
const { terbilang } = require('../../utils/terbilang');

/** HTML of a payment request (DP or settlement) as a document for approval and payment. */
const buildPaymentRequestHtml = ({
  request,
  company = {},
  vendor = {},
  purchaseOrderRef,
  itemRefs = [],
  vendorBankAccounts = [],
  createdBy,
  approvedBy,
  signatures,
  files = [],
  precision = 2,
}) => {
  const money = L.moneyOf(precision);
  const isAdvance = request.kind === PAYMENT_REQUEST_KIND.DP;
  const banksByVendor = new Map(vendorBankAccounts.map((row) => [String(row.vendor), row]));
  const orderNumbers = [
    ...new Set(
      itemRefs.flatMap((ref) => (ref.purchaseOrderRefs || []).map((order) => order.transactionNumber)).filter(Boolean)
    ),
  ];
  let orderLabel = '';
  if (orderNumbers.length === 1) [orderLabel] = orderNumbers;
  if (orderNumbers.length > 1) orderLabel = 'Beberapa pesanan';
  const requestRows = isAdvance
    ? `<tr><td class="no">1</td><td>Uang muka ${L.escapeHtml(
        (purchaseOrderRef && purchaseOrderRef.transactionNumber) || '-'
      )}</td><td>${L.escapeHtml((purchaseOrderRef && purchaseOrderRef.transactionNumber) || '-')}</td><td>${L.escapeHtml(
        L.longDate(request.transactionDate)
      )}</td><td class="r">${L.escapeHtml(money(request.amount))}</td></tr>`
    : (request.items || [])
        .map((item, index) => {
          const ref = itemRefs[index] || {};
          const bill = ref.bill || {};
          const vendorRef = banksByVendor.get(String(ref.vendor || item.vendor || ''));
          const vendorName = vendorRef && vendorRef.vendorName;
          const stage = ref.sourceStage === 'ADVANCE' ? 'Faktur DP' : 'Faktur';
          return `<tr><td class="no">${index + 1}</td><td><div class="name">${L.escapeHtml(
            `${stage} ${bill.transactionNumber || '-'}`
          )}</div>
            <div class="spec">Invoice vendor ${L.escapeHtml(bill.vendorInvoiceNumber || '-')} · ${L.escapeHtml(
            vendorName || vendor.displayName || '-'
          )}</div></td>
            <td>${L.escapeHtml(
              (ref.purchaseOrderRefs || [])
                .map((order) => order.transactionNumber)
                .filter(Boolean)
                .join(', ') || '-'
            )}</td><td>${L.escapeHtml(L.longDate(request.transactionDate))}</td><td class="r">${L.escapeHtml(
            money(item.amount)
          )}</td></tr>`;
        })
        .join('');
  const bankRows = vendorBankAccounts.flatMap((row) => {
    const accounts = row.bankAccounts || [];
    if (!accounts.length) return [[row.vendorName || 'Vendor', 'Rekening belum dicatat']];
    return accounts.map((bank) => [
      row.vendorName || 'Vendor',
      [bank.bankName, bank.accountNumber, bank.accountHolder && `a.n. ${bank.accountHolder}`].filter(Boolean).join(' · '),
    ]);
  });
  const sourceTitle = isAdvance
    ? `Uang muka · ${purchaseOrderRef && purchaseOrderRef.transactionNumber ? purchaseOrderRef.transactionNumber : '-'}`
    : `${(request.items || []).length} faktur dipilih`;

  return L.page(`
  ${L.watermark(L.inactiveWatermark(request.status))}
  ${L.head({
    company,
    companyLines: [company.address, 'Permintaan pembayaran vendor'].filter(Boolean),
    title: 'PAYMENT REQUEST',
    number: request.transactionNumber,
  })}
  ${L.metaBox([
    { label: 'Jenis pembayaran', value: isAdvance ? 'Uang muka' : 'Pelunasan faktur' },
    { label: 'Tanggal pengajuan', value: L.longDate(request.transactionDate) },
    {
      label: 'Jadwal bayar',
      value: request.paymentSchedule ? L.longDate(request.paymentSchedule) : '',
      empty: 'Belum dicatat',
    },
    {
      label: 'Pesanan',
      value: (purchaseOrderRef && purchaseOrderRef.transactionNumber) || orderLabel,
      empty: 'Tanpa pesanan',
    },
  ])}
  ${L.cards(
    L.card({
      caption: 'Dibayarkan kepada',
      title: vendor.companyName || vendor.displayName,
      rows: [...bankRows, ['NPWP', vendor.npwp]],
    }),
    L.card({
      caption: 'Dasar pembayaran',
      title: sourceTitle,
      rows: [
        ['Catatan', request.memo],
        ['Berkas', files.length ? files.join(', ') : 'Tidak ada'],
      ],
    })
  )}
  <table><thead><tr><th class="no">No</th><th>Uraian</th><th>Pesanan</th><th>Tanggal</th><th class="r">Jumlah dibayar</th></tr></thead>
    <tbody>${requestRows || '<tr><td colspan="5">Tidak ada rincian.</td></tr>'}</tbody>
  </table>
  <div class="bottom"><div><div class="cap">Terbilang</div><div class="words">${L.escapeHtml(
    terbilang(Math.round(request.amount || 0))
  )}</div></div><div>${L.grand('Total dibayar', money(request.amount))}</div></div>
  ${L.signatures(
    signatures || [
      { caption: 'Diajukan oleh', name: createdBy && createdBy.name, title: createdBy && createdBy.title },
      { caption: 'Disetujui oleh', name: approvedBy && approvedBy.name, title: approvedBy && approvedBy.title },
    ],
    { compact: true }
  )}
  `);
};

module.exports = { buildPaymentRequestHtml };
