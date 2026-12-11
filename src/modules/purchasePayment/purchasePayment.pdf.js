const L = require('../purchase/purchase.pdfLayout');
const { PAYMENT_STATUS } = require('./purchasePayment.constant');

const text = (value) => L.escapeHtml(value == null || value === '' ? '-' : value);

/** Two-page A4 landscape PV: recipient lines, bank out, payment proof and configured approval signatures. */
const buildPaymentVoucherHtml = ({
  payment,
  company = {},
  vendor = {},
  rows = [],
  destinationAccount,
  vendorBankAccounts = [],
  signatures = [],
  journalRef,
  proofFiles = [],
  precision = 2,
}) => {
  const money = L.moneyOf(precision);
  const bank = vendorBankAccounts[0] || {};
  const fee = Number(payment.adminFee || 0);
  const out = Number(payment.totalAmount || 0) + fee;
  const paid = payment.status === PAYMENT_STATUS.PAID;
  return L.page(
    `
    <style>
      .brand-info { max-width: 225mm; }
      .pv-first { min-height: 175mm; break-after: page; }
      .pv-second { min-height: 175mm; display: flex; flex-direction: column; }
      .pv-first table { margin-top: 7mm; }
      .pv-first th:nth-child(2) { width: 27%; }
      .pv-first th:nth-child(3) { width: 20%; }
      .pv-summary { display: grid; grid-template-columns: 1fr 1fr; gap: 9mm; margin-top: 8mm; }
      .pv-total { padding: 6mm; color: white; background: #123c86; border-radius: 3mm; font-size: 16px; font-weight: bold; }
      .pv-total small { display: block; font-size: 10px; font-weight: normal; margin-bottom: 3mm; }
      .pv-total .fee { font-size: 11px; font-weight: normal; margin-top: 3mm; }
      .pv-facts { border: 1px solid #d9e2ec; border-radius: 3mm; padding: 5mm; }
      .pv-pair { display: flex; justify-content: space-between; gap: 5mm; padding-top: 2mm; }
      .pv-signatures { margin-top: auto; }
    </style>
    ${L.watermark(L.inactiveWatermark(payment.status))}
    <section class="pv-first">
      ${L.head({ company, title: 'PAYMENT VOUCHER', number: payment.transactionNumber })}
      ${L.metaBox([
        { label: 'Tanggal voucher', value: L.longDate(payment.transactionDate) },
        {
          label: paid ? 'Tanggal dibayar' : 'Jadwal pembayaran',
          value: L.longDate(paid ? payment.paidAt : payment.paymentSchedule),
        },
        { label: 'Vendor', value: vendor.companyName || vendor.displayName },
        { label: 'Payment Request', value: (payment.paymentRequestNumbers || []).join(', ') },
      ])}
      <table><thead><tr><th class="no">No</th><th>Kontak</th><th>No. rekening tujuan</th>
        <th>Biaya / Keperluan</th><th>Faktur</th><th class="r">Jumlah</th></tr></thead>
        <tbody>${
          rows
            .map(
              (row, index) => `<tr><td class="no">${index + 1}</td>
          <td>${text(vendor.companyName || vendor.displayName)}</td>
          <td>${text(bank.accountNumber)}</td><td>${text(row.description)}</td>
          <td>${text(row.vendorInvoiceNumber)}</td><td class="r">${text(money(row.amount))}</td></tr>`
            )
            .join('') || '<tr><td colspan="6">Belum ada rincian.</td></tr>'
        }</tbody>
      </table>
    </section>
    <section class="pv-second">
      <div class="cap">RINGKASAN PEMBAYARAN DAN TRANSFER</div>
      <div class="pv-summary">
        <div class="pv-total"><small>TOTAL KELUAR REKENING</small>${text(money(out))}
          <div class="fee">${
            fee > 0
              ? `Transfer penerima ${text(money(payment.totalAmount))} + biaya admin bank ${text(money(fee))}`
              : 'Tanpa biaya admin bank'
          }</div>
        </div>
        <div class="pv-facts">
          <div class="cap">INFORMASI TRANSFER</div>
          <div class="pv-pair"><span>Rekening sumber</span><b>${text(
            destinationAccount && `${destinationAccount.accountNumber} · ${destinationAccount.name}`
          )}</b></div>
          <div class="pv-pair"><span>Rekening tujuan</span><b>${text(
            [bank.bankName, bank.accountNumber].filter(Boolean).join(' · ')
          )}</b></div>
          <div class="pv-pair"><span>Referensi</span><b>${text(payment.referenceNumber)}</b></div>
          <div class="pv-pair"><span>Metode</span><b>${text(payment.paymentMethod && payment.paymentMethod.name)}</b></div>
          <div class="pv-pair"><span>Tanggal transfer</span><b>${text(
            payment.paidAt && L.longDate(payment.paidAt)
          )}</b></div>
          <div class="pv-pair"><span>Jurnal bank keluar</span><b>${text(
            journalRef && journalRef.transactionNumber
          )}</b></div>
          <div class="pv-pair"><span>Bukti bayar</span><b>${text(proofFiles.join(', '))}</b></div>
          ${payment.memo ? `<div class="pv-pair"><span>Catatan</span><b>${text(payment.memo)}</b></div>` : ''}
        </div>
      </div>
      <div class="pv-signatures">${L.signatures(signatures)}</div>
    </section>
  `,
    `Payment Voucher ${payment.transactionNumber || ''}`
  );
};

module.exports = { buildPaymentVoucherHtml };
