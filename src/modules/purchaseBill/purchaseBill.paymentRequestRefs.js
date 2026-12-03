const { PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/** Build the payment-request reference shown on a bill or expense. */
const toPaymentRequestRef = (request, billId) => {
  const billKey = String(billId);
  const requestId = idOf(request);
  const amount = (request.items || []).reduce(
    (sum, item) => (String(idOf(item.bill)) === billKey ? sum + Number(item.amount || 0) : sum),
    0
  );
  const base = {
    id: String(requestId),
    transactionNumber: request.transactionNumber,
    status: request.status,
    amount,
  };
  if (request.status !== PAYMENT_REQUEST_STATUS.REJECTED && !request.rejectedAt) return base;

  const { rejectedBy } = request;
  const rejectedById = idOf(rejectedBy);
  return {
    ...base,
    rejectedAt: request.rejectedAt || null,
    rejectionReason: request.rejectionReason || '',
    rejectedByInfo:
      rejectedById && rejectedBy && typeof rejectedBy === 'object'
        ? { id: String(rejectedById), name: String(rejectedBy.name || '') }
        : null,
  };
};

/** Group payment request references by each bill they include. */
const paymentRequestRefsByBill = (bills, requests) =>
  new Map(
    bills.map((bill) => {
      const billKey = String(bill._id);
      const refs = requests
        .filter((request) => (request.items || []).some((item) => String(idOf(item.bill)) === billKey))
        .map((request) => toPaymentRequestRef(request, billKey));
      return [billKey, refs];
    })
  );

module.exports = { paymentRequestRefsByBill, toPaymentRequestRef };
