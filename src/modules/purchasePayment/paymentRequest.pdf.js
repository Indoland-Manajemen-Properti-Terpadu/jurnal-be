const L = require('../purchase/purchase.pdfLayout');
const { PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');
const { toneOf } = require('../purchase/purchase.statusTone');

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
  files = [],
  precision = 2,
}) => {
  const money = L.moneyOf(precision);
  const isAdvance = request.kind === PAYMENT_REQUEST_KIND.DP;
  const banksByVendor = new Map(vendorBankAccounts.map((row) => [String(row.vendor), row]));
  const requestRows = isAdvance
    ? `<tr><td class="no">1</td><td>Uang muka ${L.escapeHtml(
        (purchaseOrderRef && purchaseOrderRef.transactionNumber) || '-'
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
            <td class="r">${L.escapeHtml(money(item.amount))}</td></tr>`;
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
  const bankCard = L.card({
    caption: 'Rekening tujuan',
    title: vendorBankAccounts.length > 1 ? 'Transfer per vendor' : vendorBankAccounts[0]?.vendorName || vendor.displayName,
    rows: bankRows,
  });
  const sourceTitle = isAdvance
    ? `Uang muka · ${purchaseOrderRef && purchaseOrderRef.transactionNumber ? purchaseOrderRef.transactionNumber : '-'}`
    : `${(request.items || []).length} faktur dipilih`;

  return L.page(`
  ${L.head({
    company,
    title: 'PERMINTAAN PEMBAYARAN',
    number: request.transactionNumber,
    status: { label: request.statusLabel || request.status || 'Draf', tone: toneOf(request.status) },
  })}
  ${L.metaBox([
    { label: 'Tanggal pengajuan', value: L.longDate(request.transactionDate) },
    { label: 'Jatuh tempo', value: request.dueDate ? L.longDate(request.dueDate) : '' },
    { label: 'Jadwal pembayaran', value: request.paymentSchedule ? L.longDate(request.paymentSchedule) : '' },
    {
      label: 'Dibayarkan dari',
      value: request.funding?.account ? `${request.funding.account.accountNumber} · ${request.funding.account.name}` : '',
    },
    { label: 'Jenis', value: isAdvance ? 'DP / CBD' : 'Pembayaran faktur' },
    {
      label: 'No. payment voucher',
      value: (request.paymentVoucherRefs || [])
        .map((p) => p.transactionNumber)
        .filter(Boolean)
        .join(', '),
      empty: 'Belum diterbitkan',
    },
  ])}
  ${L.cards(
    L.vendorCard({
      name: vendor.companyName || vendor.displayName,
      pic:
        vendor.fullName &&
        [vendor.fullName.firstName, vendor.fullName.middleName, vendor.fullName.lastName].filter(Boolean).join(' '),
      npwp: vendor.npwp,
      phone: vendor.phones && (vendor.phones.telephone || vendor.phones.mobile),
    }),
    L.card({
      caption: 'Sumber pembayaran',
      title: sourceTitle,
      rows: [
        ['Status', request.statusLabel || request.status],
        ['Memo', request.memo],
        ['Lampiran', files.length ? files.join(', ') : 'Tidak ada'],
      ],
    })
  )}
  ${bankCard}
  <table><thead><tr><th class="no">No</th><th>${
    isAdvance ? 'Keterangan' : 'Faktur yang dibayar'
  }</th><th class="r">Nominal diajukan</th></tr></thead>
    <tbody>${requestRows || '<tr><td colspan="3">Tidak ada rincian.</td></tr>'}</tbody>
    <tfoot><tr><td></td><td>Total pengajuan</td><td class="r">${L.escapeHtml(money(request.amount))}</td></tr></tfoot>
  </table>
  ${L.note(
    isAdvance
      ? 'Pembayaran ini diajukan sebagai uang muka sebelum faktur pelunasan.'
      : 'Pembayaran dilakukan sebesar alokasi masing-masing faktur.'
  )}
  ${L.signatures(
    [
      { caption: 'Diajukan oleh', name: createdBy && createdBy.name, title: createdBy && createdBy.title },
      { caption: 'Disetujui oleh', name: approvedBy && approvedBy.name, title: approvedBy && approvedBy.title },
    ],
    { compact: true }
  )}
  `);
};

module.exports = { buildPaymentRequestHtml };
