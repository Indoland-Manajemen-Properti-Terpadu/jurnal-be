const { buildPurchaseChainFlow } = require('../../../src/modules/purchaseDashboard/purchaseDashboard.chain');

const doc = (id, extra = {}) => ({ _id: id, transactionNumber: id.toUpperCase(), status: 'PAID', ...extra });
const ref = (row) => ({ id: row._id, transactionNumber: row.transactionNumber, status: row.status });
const input = ({ requests = [], orders = [], receipts = [], bills = [], payRequests = [], vouchers = [] }) => ({
  requests,
  orders,
  receipts,
  bills,
  payRequests,
  vouchers,
  refs: {
    purchaseRequests: requests.map(ref),
    purchaseOrders: orders.map(ref),
    goodsReceipts: receipts.map(ref),
    purchaseBills: bills.map(ref),
    paymentRequests: payRequests.map(ref),
    purchasePayments: vouchers.map(ref),
  },
});

test('faktur DP, settlement request and voucher stay under Uang muka, separate from the receipt bill', () => {
  const order = doc('po', {
    advanceAmount: 20,
    items: [doc('dp-line', { schedule: { kind: 'ADVANCE' } }), doc('goods-line', { schedule: { kind: 'FULL' } })],
  });
  const receipt = doc('fpb', { purchaseOrder: 'po', kind: 'GOODS' });
  const dpBill = doc('faktur-dp', {
    purchaseOrders: ['po'],
    items: [{ purchaseOrder: 'po', purchaseOrderItem: 'dp-line' }],
  });
  const finalBill = doc('faktur-final', {
    purchaseOrders: ['po'],
    goodsReceipts: ['fpb'],
    items: [{ purchaseOrder: 'po', purchaseOrderItem: 'goods-line', goodsReceipt: 'fpb' }],
  });
  const dpRequest = doc('pr-dp', { kind: 'SETTLEMENT', items: [{ bill: 'faktur-dp' }] });
  const finalRequest = doc('pr-final', { kind: 'SETTLEMENT', items: [{ bill: 'faktur-final' }] });
  const dpVoucher = doc('pv-dp', { paymentRequests: ['pr-dp'] });
  const finalVoucher = doc('pv-final', { paymentRequests: ['pr-final'] });
  const flow = buildPurchaseChainFlow(
    input({
      orders: [order],
      receipts: [receipt],
      bills: [dpBill, finalBill],
      payRequests: [dpRequest, finalRequest],
      vouchers: [dpVoucher, finalVoucher],
    })
  );
  expect(flow.map((stage) => stage.type)).toEqual(['order', 'advance', 'receipt', 'completion']);
  expect(flow[1]).toMatchObject({
    label: 'Uang muka',
    purchaseBills: [{ id: 'faktur-dp' }],
    paymentRequests: [{ id: 'pr-dp' }],
    purchasePayments: [{ id: 'pv-dp' }],
  });
  expect(flow[2]).toMatchObject({
    goodsReceipts: [{ id: 'fpb' }],
    purchaseBills: [{ id: 'faktur-final' }],
    paymentRequests: [{ id: 'pr-final' }],
    purchasePayments: [{ id: 'pv-final' }],
  });
});

test('two partial payments of one faktur DP remain together under Uang muka', () => {
  const order = doc('spk', {
    advanceAmount: 3485400,
    items: [doc('advance-line', { schedule: { kind: 'ADVANCE' } }), doc('service-line', { schedule: { kind: 'FULL' } })],
  });
  const bill = doc('faktur-dp', {
    purchaseOrders: ['spk'],
    items: [{ purchaseOrder: 'spk', purchaseOrderItem: 'advance-line' }],
  });
  const requests = [
    doc('pr-1', { kind: 'SETTLEMENT', amount: 348540, items: [{ bill: 'faktur-dp' }] }),
    doc('pr-2', { kind: 'SETTLEMENT', amount: 3136860, items: [{ bill: 'faktur-dp' }] }),
  ];
  const vouchers = [doc('pv-1', { paymentRequests: ['pr-1'] }), doc('pv-2', { paymentRequests: ['pr-2'] })];
  const flow = buildPurchaseChainFlow(input({ orders: [order], bills: [bill], payRequests: requests, vouchers }));
  expect(flow.map((stage) => stage.type)).toEqual(['order', 'advance', 'completion']);
  expect(flow[1].purchaseBills.map((item) => item.id)).toEqual(['faktur-dp']);
  expect(flow[1].paymentRequests.map((item) => item.id)).toEqual(['pr-1', 'pr-2']);
  expect(flow[1].purchasePayments.map((item) => item.id)).toEqual(['pv-1', 'pv-2']);
});

test('legacy DP request and voucher are grouped even without a faktur DP', () => {
  const order = doc('po', { advanceAmount: 20, items: [] });
  const request = doc('pr-dp', { kind: 'DP', purchaseOrder: 'po' });
  const voucher = doc('pv-dp', { paymentRequests: ['pr-dp'] });
  const flow = buildPurchaseChainFlow(input({ orders: [order], payRequests: [request], vouchers: [voucher] }));
  expect(flow[1]).toMatchObject({
    type: 'advance',
    purchaseBills: [],
    paymentRequests: [{ id: 'pr-dp' }],
    purchasePayments: [{ id: 'pv-dp' }],
  });
});

test('retention release stays after receipt stages with its own bill, request and voucher', () => {
  const order = doc('po', { retention: { heldAmount: 5 } });
  const receipt = doc('bapp', { purchaseOrder: 'po', kind: 'SERVICE' });
  const bill = doc('retention-bill', { kind: 'RETENTION_RELEASE', retentionRelease: { purchaseOrder: 'po' } });
  const request = doc('pr-retention', { kind: 'SETTLEMENT', items: [{ bill: 'retention-bill' }] });
  const voucher = doc('pv-retention', { paymentRequests: ['pr-retention'] });
  const flow = buildPurchaseChainFlow(
    input({ orders: [order], receipts: [receipt], bills: [bill], payRequests: [request], vouchers: [voucher] })
  );
  expect(flow.map((stage) => stage.type)).toEqual(['order', 'receipt', 'retention', 'completion']);
  expect(flow[2]).toMatchObject({
    purchaseBills: [{ id: 'retention-bill' }],
    paymentRequests: [{ id: 'pr-retention' }],
    purchasePayments: [{ id: 'pv-retention' }],
  });
});

test('a bill without an order still has its own payment stage', () => {
  const bill = doc('manual-bill');
  const request = doc('pr', { kind: 'SETTLEMENT', items: [{ bill: 'manual-bill' }] });
  const flow = buildPurchaseChainFlow(input({ bills: [bill], payRequests: [request] }));
  expect(flow).toMatchObject([{ type: 'bill', purchaseBills: [{ id: 'manual-bill' }], paymentRequests: [{ id: 'pr' }] }]);
});

test('progress receipts keep their own invoices while a shared request appears with both', () => {
  const order = doc('po');
  const first = doc('fpb-1', { purchaseOrder: 'po', kind: 'GOODS' });
  const second = doc('fpb-2', { purchaseOrder: 'po', kind: 'GOODS' });
  const firstBill = doc('bill-1', { purchaseOrders: ['po'], goodsReceipts: ['fpb-1'] });
  const secondBill = doc('bill-2', { purchaseOrders: ['po'], goodsReceipts: ['fpb-2'] });
  const request = doc('pr', { kind: 'SETTLEMENT', items: [{ bill: 'bill-1' }, { bill: 'bill-2' }] });
  const voucher = doc('pv', { paymentRequests: ['pr'] });
  const flow = buildPurchaseChainFlow(
    input({
      orders: [order],
      receipts: [second, first],
      bills: [firstBill, secondBill],
      payRequests: [request],
      vouchers: [voucher],
    })
  );
  expect(flow.map((stage) => stage.type)).toEqual(['order', 'receipt', 'receipt', 'completion']);
  expect(flow[1].purchaseBills.map((bill) => bill.id)).toEqual(['bill-1']);
  expect(flow[2].purchaseBills.map((bill) => bill.id)).toEqual(['bill-2']);
  expect(flow[1].paymentRequests.map((item) => item.id)).toEqual(['pr']);
  expect(flow[2].purchasePayments.map((item) => item.id)).toEqual(['pv']);
});

test('CBD invoice from the order appears before its later receipt', () => {
  const order = doc('po');
  const receipt = doc('fpb', { purchaseOrder: 'po', kind: 'GOODS', transactionDate: '2026-12-03' });
  const bill = doc('bill', {
    purchaseOrders: ['po'],
    items: [{ purchaseOrder: 'po' }],
    transactionDate: '2026-12-01',
  });
  const flow = buildPurchaseChainFlow(input({ orders: [order], receipts: [receipt], bills: [bill] }));
  expect(flow.map((stage) => stage.type)).toEqual(['order', 'bill', 'receipt', 'completion']);
  expect(flow[1].purchaseBills.map((item) => item.id)).toEqual(['bill']);
});

test('Pembelian selesai is the final stage and only marks a completed PO as Lunas', () => {
  const completed = buildPurchaseChainFlow(input({ orders: [doc('po', { status: 'COMPLETED' })] }));
  expect(completed[completed.length - 1]).toEqual({
    type: 'completion',
    label: 'Pembelian selesai',
    purchaseOrderId: 'po',
    completed: true,
    status: 'COMPLETED',
    statusLabel: 'Lunas',
  });

  const maintenance = buildPurchaseChainFlow(input({ orders: [doc('po', { status: 'MAINTENANCE' })] }));
  expect(maintenance[maintenance.length - 1]).toMatchObject({
    type: 'completion',
    completed: false,
    status: 'MAINTENANCE',
    statusLabel: 'Masa pemeliharaan',
  });
  expect(buildPurchaseChainFlow(input({ orders: [doc('po', { status: 'CLOSED' })] })).map((stage) => stage.type)).toEqual([
    'order',
  ]);
});
