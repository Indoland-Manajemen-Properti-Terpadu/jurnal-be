const {
  advanceStateOf,
  advanceToRecognize,
  ADVANCE_MODE,
  ADVANCE_STEP,
} = require('../../../src/modules/purchaseOrder/purchaseOrder.advance');
const {
  goodsReceiptBlockReason,
  receiptQuantityError,
} = require('../../../src/modules/purchaseOrder/purchaseOrder.receipt');
const { snapshotOf, expandOrderLine } = require('../../../src/modules/paymentTerm/paymentTerm.schedule');

test('FPB quantity includes received and rejected units against the remaining PO quantity', () => {
  expect(receiptQuantityError(4, 1, 4, 'Toner Printer Laser')).toBe(
    'Jumlah diterima + ditolak melebihi sisa PO/SPK (sisa 4) untuk item Toner Printer Laser'
  );
  expect(receiptQuantityError(3, 1, 4, 'Toner Printer Laser')).toBeNull();
  expect(receiptQuantityError(0.25, 0.75, 1, 'Barang pecahan')).toBeNull();
  expect(receiptQuantityError(0.25, 0.7501, 1, 'Barang pecahan')).toContain('melebihi sisa');
});

const order = {
  _id: 'po1',
  isService: true,
  advanceAmount: 33300000,
  items: [
    { _id: 'dp', quantity: 1, billedQty: 0, schedule: { kind: 'ADVANCE' } },
    { _id: 't1', quantity: 1, billedQty: 0, schedule: { kind: 'TERM' } },
  ],
};
const billed = { ...order, items: [{ ...order.items[0], billedQty: 1 }, order.items[1]] };
const dpBill = (status, remainingAmount) => ({
  _id: 'b1',
  transactionNumber: 'FKT/1',
  status,
  total: 33300000,
  remainingAmount,
  items: [{ purchaseOrder: 'po1', purchaseOrderItem: 'dp', amount: 30000000, discountAmount: 0, taxAmount: 3300000 }],
});
const request = (status, paymentVoucher = null) => ({
  _id: 'pr1',
  transactionNumber: 'PP/1',
  kind: 'SETTLEMENT',
  status,
  amount: 33300000,
  items: [{ bill: 'b1', amount: 33300000 }],
  paymentVoucher,
});

describe('down payment of an order', () => {
  test('a new single-bill DP uses the faktur-first state and keeps goods receivable', () => {
    const snapshot = snapshotOf({ advanceType: 'partial', defaultAdvancePercent: 30, hasDueTerm: false }).value;
    const items = expandOrderLine({ description: 'Barang', quantity: 2, unitPrice: 100 }, snapshot);
    expect(advanceStateOf({ _id: 'goods', advanceAmount: 60, termSnapshot: snapshot, items })).toMatchObject({
      mode: ADVANCE_MODE.BILL,
      step: ADVANCE_STEP.CREATE_BILL,
      requestKind: 'SETTLEMENT',
      canCreateBill: true,
    });
    expect(goodsReceiptBlockReason({ isService: false, termSnapshot: snapshot, items })).toBeNull();
  });
  test('a goods order with DP and single-bill retention still allows physical receipt', () => {
    const snapshot = snapshotOf({
      appliesTo: 'both',
      advanceType: 'partial',
      defaultAdvancePercent: 20,
      billingSplit: 'single',
      hasRetention: true,
      defaultRetentionPercent: 5,
      defaultMaintenanceMonths: 0,
      hasDueTerm: false,
    }).value;
    const items = expandOrderLine({ description: 'Barang', quantity: 2, unitPrice: 100 }, snapshot);
    expect(items[1]).toMatchObject({ quantity: 2, schedule: { kind: 'FULL', retentionAmount: 10 } });
    expect(goodsReceiptBlockReason({ isService: false, termSnapshot: snapshot, items })).toBeNull();
  });
  test('an order without DP has no state', () => {
    expect(advanceStateOf({ _id: 'x', advanceAmount: 0, items: [{ _id: 'a', schedule: { kind: 'FULL' } }] })).toBeNull();
  });

  test('a DP line not billed yet blocks receipts and asks for the faktur DP', () => {
    const state = advanceStateOf(order, {}, 0);
    expect(state).toMatchObject({
      mode: ADVANCE_MODE.BILL,
      billed: false,
      paid: false,
      step: ADVANCE_STEP.CREATE_BILL,
      canCreateBill: true,
      receiptAllowed: false,
    });
    expect(state.receiptBlockReason).toContain('faktur DP');
  });

  test('a draft DP request asks for submission, not approval', () => {
    const requestOrder = { _id: 'po1', advanceAmount: 100, items: [{ _id: 'full', schedule: { kind: 'FULL' } }] };
    const draft = { _id: 'pr1', kind: 'DP', purchaseOrder: 'po1', status: 'DRAFT', amount: 100 };
    expect(advanceStateOf(requestOrder, { requests: [draft] })).toMatchObject({
      step: ADVANCE_STEP.SUBMIT_REQUEST,
      stepLabel: 'Lengkapi dan ajukan payment request DP',
    });
  });

  test('walks the faktur DP, payment request and voucher steps', () => {
    expect(advanceStateOf(billed, { bills: [dpBill('DRAFT', 33300000)] }).step).toBe(ADVANCE_STEP.VERIFY_BILL);
    const verified = advanceStateOf(billed, { bills: [dpBill('VERIFIED', 33300000)] });
    expect(verified).toMatchObject({
      step: ADVANCE_STEP.CREATE_REQUEST,
      stepLabel: 'Ajukan payment request pelunasan faktur DP',
      requestKind: 'SETTLEMENT',
    });
    expect(
      advanceStateOf(billed, { bills: [dpBill('VERIFIED', 33300000)], requests: [request('PENDING_APPROVAL')] }).step
    ).toBe(ADVANCE_STEP.APPROVE_REQUEST);
    expect(advanceStateOf(billed, { bills: [dpBill('VERIFIED', 33300000)], requests: [request('DRAFT')] })).toMatchObject({
      step: ADVANCE_STEP.SUBMIT_REQUEST,
      stepLabel: 'Lengkapi dan ajukan payment request pelunasan faktur DP',
    });
    expect(advanceStateOf(billed, { bills: [dpBill('VERIFIED', 33300000)], requests: [request('APPROVED')] }).step).toBe(
      ADVANCE_STEP.CREATE_VOUCHER
    );
    const waiting = advanceStateOf(billed, {
      bills: [dpBill('VERIFIED', 33300000)],
      requests: [request('PROCESSED', 'pv1')],
      vouchers: [{ _id: 'pv1', transactionNumber: 'PV/1', status: 'DRAFT' }],
    });
    expect(waiting.step).toBe(ADVANCE_STEP.PAY_VOUCHER);
    expect(waiting.receiptAllowed).toBe(false);
    expect(waiting.paymentVouchers).toEqual([
      { id: 'pv1', transactionNumber: 'PV/1', status: 'DRAFT', statusLabel: 'Belum dibayar', paidAt: null },
    ]);
  });

  test('a paid faktur DP lets receipts in and shows its documents', () => {
    const state = advanceStateOf(
      billed,
      {
        bills: [dpBill('PAID', 0), { ...dpBill('VOID', 0), _id: 'b0' }],
        requests: [request('PAID', 'pv1'), { ...request('CANCELLED'), _id: 'pr0', items: [{ bill: 'other' }] }],
        vouchers: [{ _id: 'pv1', transactionNumber: 'PV/1', status: 'PAID', paidAt: '2026-11-20' }],
      },
      0
    );
    expect(state).toMatchObject({
      paid: true,
      receiptAllowed: true,
      receiptBlockReason: null,
      step: ADVANCE_STEP.PAID,
      amount: 33300000,
      paidAmount: 33300000,
      canCreateBill: false,
    });
    expect(state.bills.map((b) => b.id)).toEqual(['b1']);
    expect(
      advanceStateOf({ ...billed, advancePostedAmount: 30000000, advanceRecognizedAmount: 7500000 }, {}, 0)
    ).toMatchObject({ postedAmount: 30000000, recognizedAmount: 7500000, heldAmount: 22500000 });
    expect(state.paymentRequests.map((r) => r.id)).toEqual(['pr1']);
  });

  test('a paid DP does not make an old goods PO with split billing lines eligible for FPB', () => {
    const legacyOrder = { ...billed, isService: false, termSnapshot: { billingSplit: 'milestone' } };
    const state = advanceStateOf(legacyOrder, { bills: [dpBill('PAID', 0)] }, 0);
    expect(state.paid).toBe(true);
    expect(state.receiptAllowed).toBe(false);
    expect(state.receiptBlockReason).toBe(goodsReceiptBlockReason(legacyOrder));
    expect(state.receiptBlockReason).toContain('memecah kuantitas barang');
  });

  test('a legacy TERM line also blocks FPB when its term snapshot is missing', () => {
    const legacyOrder = { ...billed, isService: false, termSnapshot: null };
    expect(goodsReceiptBlockReason(legacyOrder)).toContain('memecah kuantitas barang');
    expect(goodsReceiptBlockReason({ ...legacyOrder, isService: true })).toBeNull();
    expect(goodsReceiptBlockReason({ ...legacyOrder, items: [{ schedule: { kind: 'FULL' } }] })).toBeNull();
  });

  test('a partly paid faktur DP still blocks receipts', () => {
    const state = advanceStateOf(billed, { bills: [dpBill('PARTIAL_PAID', 13300000)] }, 0);
    expect(state.receiptAllowed).toBe(false);
    expect(state.paidAmount).toBe(20000000);
  });

  test('a DP paid with a DP payment request (CBD, one bill) lets receipts in once it covers the DP', () => {
    const cbd = { _id: 'po2', advanceAmount: 1000, items: [{ _id: 'a', quantity: 5, schedule: { kind: 'FULL' } }] };
    const dp = (status, amount) => ({ _id: `r${amount}`, kind: 'DP', status, amount, purchaseOrder: 'po2' });
    expect(advanceStateOf(cbd, {}, 0)).toMatchObject({
      mode: ADVANCE_MODE.REQUEST,
      step: ADVANCE_STEP.CREATE_REQUEST,
      stepLabel: 'Ajukan payment request DP',
      requestKind: 'DP',
    });
    expect(advanceStateOf(cbd, { requests: [dp('PAID', 400)] }, 0).receiptAllowed).toBe(false);
    expect(advanceStateOf(cbd, { requests: [dp('PAID', 400), dp('PAID', 600)] }, 0).receiptAllowed).toBe(true);
  });
});

describe('moving the faktur DP from Uang Muka Pembelian to the cost', () => {
  test('each receipt moves its share of the DP, the last one the rest', () => {
    const totals = { posted: 30000000, receivableValue: 70000000 };
    const first = advanceToRecognize({ ...totals, recognized: 0, accruedValue: 17500000, complete: false }, 0);
    expect(first).toBe(7500000);
    const second = advanceToRecognize({ ...totals, recognized: first, accruedValue: 52500000, complete: false }, 0);
    expect(second).toBe(15000000);
    const last = advanceToRecognize({ ...totals, recognized: first + second, accruedValue: 70000000, complete: true }, 0);
    expect(first + second + last).toBe(30000000);
  });

  test('rounding never leaves DP behind on the last receipt', () => {
    const totals = { posted: 1000, receivableValue: 3 };
    const a = advanceToRecognize({ ...totals, recognized: 0, accruedValue: 1, complete: false }, 2);
    const b = advanceToRecognize({ ...totals, recognized: a, accruedValue: 2, complete: false }, 2);
    const c = advanceToRecognize({ ...totals, recognized: a + b, accruedValue: 3, complete: true }, 2);
    expect(a).toBe(333.33);
    expect(Math.round((a + b + c) * 100)).toBe(100000);
  });

  test('nothing to move without a paid faktur DP', () => {
    expect(advanceToRecognize({ posted: 0, receivableValue: 10, accruedValue: 10, complete: true })).toBe(0);
  });
});
