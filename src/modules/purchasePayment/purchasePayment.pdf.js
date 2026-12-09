const L = require('../purchase/purchase.pdfLayout');
const { PAYMENT_STATUS_LABEL } = require('./purchasePayment.constant');
const { toneOf } = require('../purchase/purchase.statusTone');

/** HTML of a payment voucher, including its source and destination accounts and signer names. */
const buildPaymentVoucherHtml = ({
  payment,
  company = {},
  vendor = {},
  rows = [],
  destinationAccount,
  vendorBankAccounts = [],
  createdBy,
  approvedBy = [],
  paidBy,
  precision = 2,
}) => {
  const money = L.moneyOf(precision);
  const bankText = vendorBankAccounts
    .map((bank) =>
      [bank.bankName, bank.accountNumber, bank.accountHolder && `a.n. ${bank.accountHolder}`].filter(Boolean).join(' · ')
    )
    .filter(Boolean)
    .join('; ');
  const approvers = approvedBy.filter(
    (user, index, list) => user && list.findIndex((candidate) => candidate.id === user.id) === index
  );
  const signatures = [
    { caption: 'Dibuat oleh', name: createdBy && createdBy.name, title: createdBy && createdBy.title },
    ...approvers.map((user) => ({ caption: 'Disetujui oleh', name: user.name, title: user.title })),
    { caption: 'Dibayar oleh', name: paidBy && paidBy.name, title: paidBy && paidBy.title },
  ];
  return L.page(`
  ${L.watermark(L.inactiveWatermark(payment.status))}
  ${L.head({
    company,
    title: 'PAYMENT VOUCHER',
    number: payment.transactionNumber,
    status: { label: PAYMENT_STATUS_LABEL[payment.status] || payment.status, tone: toneOf(payment.status) },
  })}
  ${L.metaBox([
    { label: 'Tanggal voucher', value: L.longDate(payment.transactionDate) },
    { label: 'Jadwal pembayaran', value: payment.paymentSchedule ? L.longDate(payment.paymentSchedule) : '' },
    { label: 'Tanggal bayar', value: payment.paidAt ? L.longDate(payment.paidAt) : '' },
    { label: 'Metode pembayaran', value: payment.paymentMethod && payment.paymentMethod.name },
    { label: 'No. referensi', value: payment.referenceNumber },
  ])}
  ${L.cards(
    L.vendorCard({ name: vendor.companyName || vendor.displayName, npwp: vendor.npwp, bank: bankText }),
    L.card({
      caption: 'Pembayaran',
      title: destinationAccount
        ? `${destinationAccount.accountNumber} · ${destinationAccount.name}`
        : 'Akun sumber belum dicatat',
      rows: [['Memo', payment.memo]],
    })
  )}
  <table><thead><tr><th class="no">No</th><th>Keterangan</th><th>No. faktur vendor</th><th>Jatuh tempo</th><th class="r">Dibayar</th></tr></thead>
    <tbody>${rows
      .map(
        (row, index) => `<tr>
      <td class="no">${index + 1}</td><td>${L.escapeHtml(row.description)}</td><td>${L.escapeHtml(
          row.vendorInvoiceNumber || '-'
        )}</td>
      <td>${L.escapeHtml(row.dueDate ? L.longDate(row.dueDate) : '-')}</td><td class="r">${L.escapeHtml(
          money(row.amount)
        )}</td>
    </tr>`
      )
      .join('')}</tbody>
  </table>
  <div class="bottom"><div>${payment.memo ? L.note(payment.memo) : ''}</div>
    <div>${L.sumRows([
      ['Total dibayar', money(payment.totalAmount)],
      ...(payment.adminFee > 0 ? [['Biaya admin', money(payment.adminFee)]] : []),
      ...(payment.adminFee > 0 ? [['Total keluar rekening', money(payment.totalAmount + payment.adminFee)]] : []),
    ])}</div>
  </div>
  ${L.signatures(signatures, { compact: true })}
  `);
};

module.exports = { buildPaymentVoucherHtml };
