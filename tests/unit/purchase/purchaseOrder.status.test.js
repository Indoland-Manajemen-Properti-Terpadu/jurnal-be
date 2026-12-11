const {
  deriveOrderStatus,
  initialOrderStatus,
  spkItemStatusOf,
} = require('../../../src/modules/purchaseOrder/purchaseOrder.status');
const {
  PO_SENDABLE_STATUSES,
  PO_STATUS,
  orderStatusLabelOf,
  SPK_ITEM_STATUS,
} = require('../../../src/modules/purchaseOrder/purchaseOrder.constant');

const { GR_STATUS } = require('../../../src/modules/goodsReceipt/goodsReceipt.constant');

const line = (quantity, receivedQty = 0, billedQty = 0, kind = 'FULL') => ({
  quantity,
  receivedQty,
  billedQty,
  clearedQty: billedQty,
  schedule: { kind },
});

describe('deriveOrderStatus', () => {
  test('keeps closed and void', () => {
    ['CLOSED', 'VOID'].forEach((status) => {
      expect(deriveOrderStatus({ status, items: [line(1, 1, 1)] }, { billsSettled: true })).toBe(status);
    });
  });

  test('follows the receipts of an order with receipts', () => {
    const order = (items) => ({ status: 'WAITING_RECEIPT', withReceipt: true, items });
    expect(deriveOrderStatus(order([line(10), line(5)]))).toBe('WAITING_RECEIPT');
    expect(deriveOrderStatus(order([line(10, 4), line(5)]))).toBe('PARTIAL_RECEIVED');
    expect(deriveOrderStatus(order([line(10, 10), line(5, 5)]))).toBe('RECEIVED');
    expect(deriveOrderStatus(order([line(10, 10, 10), line(5, 5, 5)]))).toBe('RECEIVED');
    expect(deriveOrderStatus(order([line(10, 10, 10), line(5, 5, 5)]), { billsSettled: true })).toBe('COMPLETED');
  });

  test('an order billed directly remains waiting for bill verification while its quantity is reserved by a draft', () => {
    const item = { ...line(3, 0, 3), clearedQty: 1 };
    expect(deriveOrderStatus({ status: PO_STATUS.BILLED, withReceipt: false, items: [item] })).toBe(PO_STATUS.WAITING_BILL);
  });

  test('the down payment line is not received', () => {
    const order = { status: 'WAITING_RECEIPT', withReceipt: true, items: [line(1, 0, 0, 'ADVANCE'), line(1, 1)] };
    expect(deriveOrderStatus(order)).toBe('RECEIVED');
  });

  test('an order without receipts waits for bills, is billed in full, then completed when settled', () => {
    const open = { status: 'WAITING_BILL', withReceipt: false, items: [line(3, 0, 1)] };
    const billed = { status: 'WAITING_BILL', withReceipt: false, items: [line(3, 0, 3)] };
    expect(deriveOrderStatus(open)).toBe('WAITING_BILL');
    expect(deriveOrderStatus(billed)).toBe('BILLED');
    expect(deriveOrderStatus(billed, { billsSettled: true })).toBe('COMPLETED');
  });
});

describe('deriveOrderStatus with a down payment', () => {
  test('waits for the DP while nothing is received or billed', () => {
    const withReceipt = { status: 'WAITING_RECEIPT', withReceipt: true, items: [line(1, 0, 0, 'ADVANCE'), line(5)] };
    expect(deriveOrderStatus(withReceipt, { advancePending: true })).toBe('WAITING_ADVANCE');
    expect(deriveOrderStatus(withReceipt, { advancePending: false })).toBe('WAITING_RECEIPT');
    // the faktur DP itself is billed but the DP is not paid: still waiting
    const dpBilled = { ...withReceipt, items: [line(1, 0, 1, 'ADVANCE'), line(5)] };
    expect(deriveOrderStatus(dpBilled, { advancePending: true })).toBe('WAITING_ADVANCE');
  });

  test('an order without receipts goes to waiting for bills once the DP is paid', () => {
    const order = { status: 'WAITING_ADVANCE', withReceipt: false, items: [line(1)] };
    expect(deriveOrderStatus(order, { advancePending: true })).toBe('WAITING_ADVANCE');
    expect(deriveOrderStatus(order, { advancePending: false })).toBe('WAITING_BILL');
  });

  test('keeps its progress when something was already received', () => {
    const order = { status: 'PARTIAL_RECEIVED', withReceipt: true, items: [line(5, 2)] };
    expect(deriveOrderStatus(order, { advancePending: true })).toBe('PARTIAL_RECEIVED');
  });

  test('a new order starts waiting for the DP, the goods or the bills', () => {
    expect(initialOrderStatus({ withReceipt: true, advanceAmount: 100, items: [line(1)] })).toBe('WAITING_ADVANCE');
    expect(initialOrderStatus({ withReceipt: true, advanceAmount: 0, items: [line(1, 0, 0, 'ADVANCE')] })).toBe(
      'WAITING_ADVANCE'
    );
    expect(initialOrderStatus({ withReceipt: true, items: [line(1)] })).toBe('WAITING_RECEIPT');
    expect(initialOrderStatus({ withReceipt: false, items: [line(1)] })).toBe('WAITING_BILL');
  });
});

describe('sending to the vendor', () => {
  test('is not possible once received in full or billed in full', () => {
    [PO_STATUS.RECEIVED, PO_STATUS.BILLED, PO_STATUS.COMPLETED, PO_STATUS.CLOSED, PO_STATUS.VOID].forEach((s) => {
      expect(PO_SENDABLE_STATUSES).not.toContain(s);
    });
    expect(PO_SENDABLE_STATUSES).toEqual(
      expect.arrayContaining(['WAITING_ADVANCE', 'WAITING_RECEIPT', 'WAITING_BILL', 'PARTIAL_RECEIVED'])
    );
  });
});

describe('deriveOrderStatus with retention', () => {
  const billed = {
    status: 'RECEIVED',
    withReceipt: true,
    items: [line(1, 1, 1, 'TERM')],
  };

  test('fully billed and settled, retention still held: masa pemeliharaan', () => {
    expect(deriveOrderStatus(billed, { billsSettled: true, retentionOpen: true })).toBe('MAINTENANCE');
  });

  test('retention released and paid: completed', () => {
    expect(deriveOrderStatus({ ...billed, status: 'MAINTENANCE' }, { billsSettled: true, retentionOpen: false })).toBe(
      'COMPLETED'
    );
  });

  test('retention held but a termin is still unpaid: not in maintenance yet', () => {
    expect(deriveOrderStatus(billed, { billsSettled: false, retentionOpen: true })).toBe('RECEIVED');
  });
});

describe('orderStatusLabelOf (PO vs SPK)', () => {
  test('uses goods wording for PO and service wording for SPK', () => {
    expect(orderStatusLabelOf(PO_STATUS.PARTIAL_RECEIVED, false)).toBe('Diterima sebagian');
    expect(orderStatusLabelOf(PO_STATUS.RECEIVED, false)).toBe('Diterima penuh');
    expect(orderStatusLabelOf(PO_STATUS.PARTIAL_RECEIVED, true)).toBe('Dikerjakan sebagian');
    expect(orderStatusLabelOf(PO_STATUS.RECEIVED, true)).toBe('Selesai dikerjakan');
    expect(orderStatusLabelOf(PO_STATUS.WAITING_ADVANCE, true)).toBe('Menunggu uang muka');
  });
});

describe('spkItemStatusOf', () => {
  const spk = { withReceipt: true };

  test('returns Sudah difaktur when the verified quantity reaches the ordered quantity', () => {
    expect(spkItemStatusOf(line(2, 2, 2), spk)).toEqual({
      status: SPK_ITEM_STATUS.BILLED,
      statusLabel: 'Sudah difaktur',
    });
  });

  test('a draft reservation does not make an item billed', () => {
    const item = { ...line(2, 2, 2), clearedQty: 0 };
    expect(spkItemStatusOf(item, spk).status).toBe(SPK_ITEM_STATUS.UNBILLED);
    expect(spkItemStatusOf(item, { withReceipt: false }).status).toBe(SPK_ITEM_STATUS.WAITING_BILL);
  });

  test('a replacement BAPP clears the previous rejection once its partial quantity is billed', () => {
    const item = line(2, 1, 1);
    expect(spkItemStatusOf(item, spk, GR_STATUS.REJECTED).status).toBe(SPK_ITEM_STATUS.BAPP_REJECTED);
    expect(spkItemStatusOf(item, spk, GR_STATUS.PENDING_APPROVAL).status).toBe(SPK_ITEM_STATUS.PENDING_APPROVAL);
    expect(spkItemStatusOf(item, spk, GR_STATUS.POSTED).status).toBe(SPK_ITEM_STATUS.WAITING_BAPP);
  });

  test('returns Belum difaktur when BAPP is posted and not billed yet', () => {
    expect(spkItemStatusOf(line(2, 2, 0), spk)).toEqual({
      status: SPK_ITEM_STATUS.UNBILLED,
      statusLabel: 'Belum difaktur',
    });
  });

  test('returns Menunggu tagihan when order is without BAPP or item is billOnly', () => {
    expect(spkItemStatusOf(line(1, 0, 0), { withReceipt: false })).toEqual({
      status: SPK_ITEM_STATUS.WAITING_BILL,
      statusLabel: 'Menunggu tagihan',
    });
    expect(spkItemStatusOf({ ...line(1, 0, 0), billOnly: true }, spk)).toEqual({
      status: SPK_ITEM_STATUS.WAITING_BILL,
      statusLabel: 'Menunggu tagihan',
    });
  });

  test('returns Menunggu approval when pendingQty > 0 or BAPP is PENDING_APPROVAL', () => {
    expect(spkItemStatusOf({ ...line(1, 0, 0), pendingQty: 1 }, spk)).toEqual({
      status: SPK_ITEM_STATUS.PENDING_APPROVAL,
      statusLabel: 'Menunggu approval',
    });
    expect(spkItemStatusOf(line(1, 0, 0), spk, GR_STATUS.PENDING_APPROVAL)).toEqual({
      status: SPK_ITEM_STATUS.PENDING_APPROVAL,
      statusLabel: 'Menunggu approval',
    });
  });

  test('returns BAPP ditolak when BAPP was rejected', () => {
    expect(spkItemStatusOf(line(1, 0, 0), spk, GR_STATUS.REJECTED)).toEqual({
      status: SPK_ITEM_STATUS.BAPP_REJECTED,
      statusLabel: 'BAPP ditolak',
    });
  });

  test('returns Menunggu BAPP when no BAPP exists yet', () => {
    expect(spkItemStatusOf(line(1, 0, 0), spk)).toEqual({
      status: SPK_ITEM_STATUS.WAITING_BAPP,
      statusLabel: 'Menunggu BAPP',
    });
  });
});
