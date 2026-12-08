const { BILL_KIND } = require('../purchaseBill/purchaseBill.constant');
const { PAYMENT_REQUEST_KIND } = require('../purchasePayment/paymentRequest.constant');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { PO_STATUS, orderStatusLabelOf } = require('../purchaseOrder/purchaseOrder.constant');

const key = (value) => String((value && value._id) || value || '');
const has = (values, value) => (values || []).some((item) => key(item) === key(value));
const uniqueRefs = (docs, refs) => {
  const ids = new Set((docs || []).map((doc) => key(doc)));
  return refs.filter((ref) => ids.has(ref.id));
};

/** Group a bill with the requests and vouchers that pay it, including shared settlement requests. */
const paymentDocsOf = (selectedBills, order, payRequests, vouchers, refs, advance = false) => {
  const billIds = new Set(selectedBills.map((bill) => key(bill)));
  const requests = payRequests.filter((request) =>
    advance && request.kind === PAYMENT_REQUEST_KIND.DP
      ? key(request.purchaseOrder) === key(order)
      : (request.items || []).some((item) => billIds.has(key(item.bill)))
  );
  const requestIds = new Set(requests.map((request) => key(request)));
  const payments = vouchers.filter((voucher) =>
    (voucher.paymentRequests || []).some((requestId) => requestIds.has(key(requestId)))
  );
  return {
    purchaseBills: uniqueRefs(selectedBills, refs.purchaseBills),
    paymentRequests: uniqueRefs(requests, refs.paymentRequests),
    purchasePayments: uniqueRefs(payments, refs.purchasePayments),
  };
};

/** Timeline sections for the purchase chain, with each invoice and its payment documents in the same section. */
const buildPurchaseChainFlow = ({ requests, orders, receipts, bills, payRequests, vouchers, refs }) => {
  const flow = [];
  [...requests]
    .sort((a, b) => a.transactionNumber.localeCompare(b.transactionNumber))
    .forEach((request) => {
      const purchaseRequest = refs.purchaseRequests.find((ref) => ref.id === key(request));
      flow.push({ type: 'request', label: 'Permintaan Pembelian', purchaseRequests: [purchaseRequest] });
      if (purchaseRequest.procurement) {
        flow.push({
          type: 'procurement',
          label: 'Pengadaan',
          purchaseRequestId: purchaseRequest.id,
          procurement: purchaseRequest.procurement,
        });
      }
    });

  [...orders]
    .sort((a, b) => a.transactionNumber.localeCompare(b.transactionNumber))
    .forEach((order) => {
      const orderId = key(order);
      const purchaseOrder = refs.purchaseOrders.find((ref) => ref.id === orderId);
      flow.push({ type: 'order', label: 'Pesanan (PO / SPK)', purchaseOrders: [purchaseOrder] });
      const orderBills = bills.filter(
        (bill) =>
          has(bill.purchaseOrders, orderId) ||
          key(bill.retentionRelease && bill.retentionRelease.purchaseOrder) === orderId ||
          (bill.items || []).some((item) => key(item.purchaseOrder) === orderId)
      );
      const advanceLineIds = new Set(
        (order.items || [])
          .filter((item) => item.schedule && item.schedule.kind === SCHEDULE_KIND.ADVANCE)
          .map((item) => key(item))
      );
      const advanceBills = orderBills.filter((bill) =>
        (bill.items || []).some(
          (item) => key(item.purchaseOrder) === orderId && advanceLineIds.has(key(item.purchaseOrderItem))
        )
      );
      const advanceRequests = payRequests.filter(
        (request) => request.kind === PAYMENT_REQUEST_KIND.DP && key(request.purchaseOrder) === orderId
      );
      if (order.advanceAmount > 0 || advanceLineIds.size || advanceBills.length || advanceRequests.length) {
        flow.push({
          type: 'advance',
          label: 'Uang muka',
          purchaseOrderId: orderId,
          ...paymentDocsOf(advanceBills, order, payRequests, vouchers, refs, true),
        });
      }

      const orderReceipts = receipts.filter((receipt) => key(receipt.purchaseOrder) === orderId);
      const events = [];
      orderReceipts
        .sort((a, b) => a.transactionNumber.localeCompare(b.transactionNumber))
        .forEach((receipt) => {
          const receiptBills = orderBills.filter(
            (bill) =>
              has(bill.goodsReceipts, receipt) || (bill.items || []).some((item) => key(item.goodsReceipt) === key(receipt))
          );
          events.push({
            date: receipt.transactionDate,
            stage: {
              type: 'receipt',
              label: receipt.kind === 'SERVICE' ? 'Penerimaan jasa (BAPP)' : 'Penerimaan barang (FPB)',
              purchaseOrderId: orderId,
              goodsReceipts: uniqueRefs([receipt], refs.goodsReceipts),
              ...paymentDocsOf(receiptBills, order, payRequests, vouchers, refs),
            },
          });
        });

      const receiptBillIds = new Set(
        orderReceipts.flatMap((receipt) =>
          orderBills
            .filter(
              (bill) =>
                has(bill.goodsReceipts, receipt) ||
                (bill.items || []).some((item) => key(item.goodsReceipt) === key(receipt))
            )
            .map((bill) => key(bill))
        )
      );
      const directBills = orderBills.filter(
        (bill) => bill.kind !== BILL_KIND.RETENTION_RELEASE && !advanceBills.includes(bill) && !receiptBillIds.has(key(bill))
      );
      directBills.forEach((bill) => {
        events.push({
          date: bill.transactionDate,
          stage: {
            type: 'bill',
            label: 'Faktur pembelian',
            purchaseOrderId: orderId,
            ...paymentDocsOf([bill], order, payRequests, vouchers, refs),
          },
        });
      });
      events
        .sort((a, b) => {
          if (!a.date || !b.date) return 0;
          return new Date(a.date) - new Date(b.date);
        })
        .forEach(({ stage }) => flow.push(stage));
      const retentionBills = orderBills.filter((bill) => bill.kind === BILL_KIND.RETENTION_RELEASE);
      if (order.retention && (order.retention.heldAmount > 0 || retentionBills.length)) {
        flow.push({
          type: 'retention',
          label: 'Pelepasan retensi',
          purchaseOrderId: orderId,
          ...paymentDocsOf(retentionBills, order, payRequests, vouchers, refs),
        });
      }
      if (![PO_STATUS.CLOSED, PO_STATUS.VOID, PO_STATUS.REJECTED].includes(order.status)) {
        const completed = order.status === PO_STATUS.COMPLETED;
        flow.push({
          type: 'completion',
          label: 'Pembelian selesai',
          purchaseOrderId: orderId,
          completed,
          status: order.status,
          statusLabel: completed ? 'Lunas' : orderStatusLabelOf(order.status, order.isService),
        });
      }
    });

  if (!orders.length && bills.length) {
    flow.push({ type: 'bill', label: 'Faktur pembelian', ...paymentDocsOf(bills, null, payRequests, vouchers, refs) });
  }
  return flow;
};

module.exports = { buildPurchaseChainFlow };
