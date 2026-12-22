const { roundMoney } = require('../../utils/money');

const ON_PAYMENT = 'ON_PAYMENT';

const newLateFee = (sale, paid, precision = 2) =>
  sale.lateFeeRecognitionMode === ON_PAYMENT
    ? roundMoney(Math.max(0, paid - Math.max(0, (sale.lateFeeAmount || 0) - (sale.lateFeePaidAmount || 0))), precision)
    : 0;

const bookedFineReduction = (sale, amount, type) =>
  type === 'DECREASE' ? Math.min(amount, Math.max(0, (sale.lateFeeAmount || 0) - (sale.lateFeePaidAmount || 0))) : 0;

const fingerprint = (data) => {
  const line = (item) => ({
    saleItem: item.saleItem ? String(item.saleItem) : null,
    productExternalCode: item.productExternalCode || null,
    amount: Number(item.amount),
  });
  const allocation = (entry) => ({
    sale: String(entry.sale),
    previousPaymentKey: entry.previousPaymentKey || null,
    amount: Number(entry.amount),
    lateFeeAmount: Number(entry.lateFeeAmount || 0),
    items: (entry.items || []).map(line),
  });

  return JSON.stringify({
    sale: data.sale ? String(data.sale) : null,
    previousPaymentKey: data.previousPaymentKey || null,
    sales: data.sales || null,
    allocations: data.allocations ? data.allocations.map(allocation) : null,
    amount: Number(data.amount),
    lateFeeAmount: Number(data.lateFeeAmount || 0),
    items: (data.items || []).map(line),
    paymentDate: new Date(data.paymentDate).toISOString(),
    paymentMethod: data.paymentMethod ? String(data.paymentMethod) : null,
    depositAccount: data.depositAccount ? String(data.depositAccount) : null,
    transactionNumber: data.transactionNumber || null,
    dueDate: data.dueDate ? new Date(data.dueDate).toISOString() : null,
    tags: (data.tags || []).map(String),
    memo: data.memo || null,
    autoAllocate: Boolean(data.autoAllocate),
  });
};

module.exports = { ON_PAYMENT, newLateFee, bookedFineReduction, fingerprint };
