const { roundMoney } = require('../../utils/money');
const { getDisplayStatus, getSaleFlags } = require('./sale.status');

const STATUS = {
  DRAFT: 'Draf',
  SENT: 'Menunggu Jawaban',
  ACCEPTED: 'Diterima',
  REJECTED: 'Ditolak',
  EXPIRED: 'Kedaluwarsa',
  VOID: 'Dibatalkan',
  WAITING_CONFIRMATION: 'Menunggu Konfirmasi',
  PENDING_CONFIRMATION: 'Menunggu Konfirmasi',
  CONFIRMED: 'Dikonfirmasi',
  PARTIALLY_INVOICED: 'Sebagian difakturkan',
  CANCELLED: 'Dibatalkan',
  COMPLETED: 'Selesai',
  PENDING_APPROVAL: 'Menunggu Persetujuan',
  ISSUED: 'Terbit',
  POSTED: 'Terbit',
  UNPAID: 'Belum Lunas',
  PARTIAL_PAID: 'Dibayar Sebagian',
  PAID: 'Lunas',
  OVERDUE: 'Jatuh Tempo',
};

const statusLabel = (kind, doc, override) => {
  if (kind === 'payment') return 'Diterima';
  if (doc.status === 'VOID' || doc.status === 'CANCELLED') return STATUS.VOID;
  if (kind === 'invoice' && getSaleFlags(doc).isPartiallyPaid) return STATUS.PARTIAL_PAID;
  const status = override || doc.displayStatus || (kind === 'invoice' ? getDisplayStatus(doc) : doc.status);
  return STATUS[status?.code || status] || status?.label || '-';
};

const taxName = (name, percent) => {
  if (!percent || name?.includes('%')) return name;
  const rate = Number(percent).toLocaleString('id-ID', { maximumFractionDigits: 6 });
  return `${name || 'PPN'} ${rate}%`;
};

const taxLabel = (item) => {
  const names = (item.taxBreakdown || []).map((row) =>
    taxName(row.name || (row.effect === 'deduct' ? 'PPh' : 'PPN'), row.rate * 100)
  );
  if (names.length) return names.join(', ');
  const { name, rate } = item.tax || {};
  if (name || rate) return taxName(name, rate);
  return [item.taxAmount && 'PPN', item.withholdingAmount && 'PPh'].filter(Boolean).join(', ') || 'Tanpa pajak';
};

// The stored amount is the line's share of the subtotal, already excluding included VAT.
const documentItems = (kind, doc, precision) =>
  (doc.items || []).map((item) => {
    const quantity = Number(item.quantity) || 0;
    const amount = Number(item.amount ?? quantity * item.unitPrice) || 0;
    const discount = Number(item.discountAmount) || 0;
    const taxAmount = Number(item.taxAmount) || 0;
    const withholding = Number(item.withholdingAmount) || 0;
    const name = item.product?.name || item.description || '-';
    return {
      name,
      description: item.description && item.description !== name ? item.description : '',
      quantity,
      unitPrice: kind === 'return' && quantity ? amount / quantity : Number(item.unitPrice) || 0,
      tax: taxLabel(item),
      total: amount,
      discount,
      taxAmount,
      withholding,
      net: roundMoney(amount - discount + taxAmount - withholding, precision),
    };
  });

const documentTotal = (doc) => Number(doc.finalAmount ?? doc.total) || 0;

// Returns reduce finalAmount on posting. Show the original bill before listing deductions.
const invoiceAmounts = (doc, precision) => {
  const returned = Number(doc.returnedAmount) || 0;
  const paid = Number(doc.paidAmount) || 0;
  const voided = doc.status === 'VOID';
  const amount = documentTotal(doc);
  return {
    billed: roundMoney(amount + returned, precision),
    deductions: [
      ...(returned ? [['Potongan retur', -returned]] : []),
      ...(paid ? [['Sudah dibayar', -paid]] : []),
      ...(voided ? [['Pembatalan', -roundMoney(Math.max(0, amount - paid), precision)]] : []),
    ],
    remaining: voided ? 0 : Number(doc.remainingAmount) || 0,
  };
};

const settlementLabel = (doc) => (doc.settlement === 'CUSTOMER_CREDIT' ? 'Kredit pelanggan' : 'Potong tagihan faktur');

module.exports = { statusLabel, documentItems, documentTotal, invoiceAmounts, settlementLabel };
