const L = require('../purchase/purchase.pdfLayout');
const { PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');

const text = (value) => L.escapeHtml(value == null || value === '' ? '-' : value);

/** Two-page A4 landscape payment request, matching the Finance prototype. */
const buildPaymentRequestHtml = ({
  request,
  company = {},
  vendor = {},
  purchaseOrderRef,
  itemRefs = [],
  vendorBankAccounts = [],
  signatures = [],
  precision = 2,
}) => {
  const money = L.moneyOf(precision);
  const advance = request.kind === PAYMENT_REQUEST_KIND.DP;
  const refund = request.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND;
  const transfers = request.fundingTransferRefs || [];
  const transferAmount = transfers.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const account = request.funding && request.funding.account;
  const snapshot = request.fundingBalanceAtSubmit;
  const hasSnapshot = snapshot != null;
  const balance = hasSnapshot ? snapshot : request.funding && request.funding.balance;
  const vendorRow = (id) => vendorBankAccounts.find((row) => String(row.vendor) === String(id)) || {};
  let rows;
  if (refund) {
    rows = [
      {
        name: vendor.companyName || vendor.displayName,
        bank: request.recipientBank,
        expense: 'Refund kredit pelanggan',
        bill: request.saleReturnRef && request.saleReturnRef.transactionNumber,
        amount: request.amount,
      },
    ];
  } else if (advance) {
    rows = [
      {
        name: vendor.companyName || vendor.displayName,
        bank: (vendorRow(request.vendor).bankAccounts ||
          (vendorBankAccounts[0] && vendorBankAccounts[0].bankAccounts) ||
          [])[0],
        expense: 'Uang muka',
        bill: purchaseOrderRef && purchaseOrderRef.transactionNumber,
        amount: request.amount,
      },
    ];
  } else {
    rows = (request.items || []).map((item, index) => {
      const ref = itemRefs[index] || {};
      const row = vendorRow(ref.vendor || item.vendor);
      const bill = ref.bill || {};
      return {
        name: row.vendorName || vendor.companyName || vendor.displayName,
        bank: (row.bankAccounts || [])[0],
        expense: ref.sourceStage === 'ADVANCE' ? 'Faktur uang muka' : 'Pelunasan faktur',
        bill: [
          bill.transactionNumber || bill.vendorInvoiceNumber,
          (ref.purchaseOrderRefs || [])
            .map((order) => order.transactionNumber)
            .filter(Boolean)
            .join(', '),
        ]
          .filter(Boolean)
          .join(' · '),
        amount: item.amount,
      };
    });
  }
  let kindLabel = 'Pelunasan faktur';
  if (advance) kindLabel = 'Uang muka';
  if (refund) kindLabel = 'Refund kredit pelanggan';
  const tableRows = rows
    .map(
      (row, index) => `<tr><td class="no">${index + 1}</td>
    <td>${text(row.name)}</td><td>${text(row.bank && row.bank.accountNumber)}</td>
    <td>${text(row.expense)}</td><td>${text(row.bill)}</td><td class="r">${text(money(row.amount))}</td></tr>`
    )
    .join('');
  const transferInfo = transfers.length
    ? `<div class="funding-block">
    <div class="cap">ACCOUNT IN · PEMINDAHBUKUAN</div>
    <div class="funding-pair"><span>Total dana masuk</span><b>${text(money(transferAmount))}</b></div>
    ${transfers
      .map(
        (row) => `<div class="funding-pair"><span>${text(
          row.sourceAccountNumber
            ? `${row.sourceAccountNumber} · ${row.sourceAccountName || ''}`
            : row.sourceAccount || 'Transfer'
        )} · Jurnal ${text(row.transactionNumber || row.journal)}</span>
      <b>${text(money(row.amount))}</b></div>${
          row.sourceBalanceAtSubmit == null
            ? ''
            : `<div class="funding-pair"><span>Saldo rekening asal saat pengajuan</span><b>${text(
                money(row.sourceBalanceAtSubmit)
              )}</b></div>`
        }`
      )
      .join('')}
    ${
      hasSnapshot
        ? `<div class="funding-pair"><span>Estimasi saldo sebelum transfer terkait</span><b>${text(
            money(balance - transferAmount)
          )}</b></div>`
        : ''
    }
  </div>`
    : '';
  return L.page(
    `
    <style>
      .brand-info { max-width: 225mm; }
      .pr-first { min-height: 175mm; break-after: page; }
      .pr-second { min-height: 175mm; display: flex; flex-direction: column; }
      .pr-first table { margin-top: 7mm; }
      .pr-first th:nth-child(2) { width: 25%; }
      .pr-first th:nth-child(4) { width: 19%; }
      .pr-summary { display: grid; grid-template-columns: 1fr 1fr; gap: 9mm; margin-top: 8mm; }
      .pr-total { padding: 6mm; color: white; background: #123c86; border-radius: 3mm; font-size: 16px; font-weight: bold; }
      .pr-total small { display: block; font-size: 10px; font-weight: normal; margin-bottom: 3mm; }
      .funding-block { border: 1px solid #d9e2ec; border-radius: 3mm; padding: 5mm; margin-bottom: 5mm; }
      .funding-pair { display: flex; justify-content: space-between; gap: 5mm; padding-top: 2mm; }
      .pr-signatures { margin-top: auto; }
    </style>
    ${L.watermark(L.inactiveWatermark(request.status))}
    <section class="pr-first">
      ${L.head({ company, title: 'PAYMENT REQUEST', number: request.transactionNumber })}
      ${L.metaBox([
        { label: 'Jenis', value: kindLabel },
        { label: 'Tanggal pengajuan', value: L.longDate(request.transactionDate) },
        { label: 'Jadwal pembayaran', value: request.paymentSchedule && L.longDate(request.paymentSchedule) },
        { label: 'Sumber pembayaran', value: account && `${account.accountNumber} · ${account.name}` },
      ])}
      <table><thead><tr><th class="no">No</th><th>Kontak</th><th>No. Rekening</th>
        <th>Biaya / Keperluan</th><th>Faktur / Pesanan</th><th class="r">Jumlah</th></tr></thead>
        <tbody>${tableRows || '<tr><td colspan="6">Belum ada rincian.</td></tr>'}</tbody>
      </table>
      ${request.memo ? L.note(request.memo) : ''}
    </section>
    <section class="pr-second">
      <div class="cap">RINGKASAN DANA DAN TRANSFER</div>
      <div class="pr-summary">
        <div class="pr-total"><small>TOTAL PEMBAYARAN</small>${text(money(request.amount))}</div>
        <div>${transferInfo}<div class="funding-block">
          <div class="cap">ACCOUNT OUT · ${text(account && `${account.accountNumber} ${account.name}`)}</div>
          <div class="funding-pair"><span>${hasSnapshot ? 'Saldo saat pengajuan' : 'Saldo saat dicetak'}</span>
            <b>${balance == null ? '-' : text(money(balance))}</b></div>
          <div class="funding-pair"><span>Proyeksi saldo setelah pembayaran</span>
            <b>${balance == null ? '-' : text(money(balance - request.amount))}</b></div>
        </div></div>
      </div>
      <div class="pr-signatures">${L.signatures(signatures)}</div>
    </section>
  `,
    `Payment Request ${request.transactionNumber || ''}`
  );
};

module.exports = { buildPaymentRequestHtml };
