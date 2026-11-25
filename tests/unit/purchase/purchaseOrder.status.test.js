const { deriveOrderStatus } = require('../../../src/modules/purchaseOrder/purchaseOrder.status');

const line = (quantity, receivedQty = 0, billedQty = 0, kind = 'FULL') => ({
  quantity,
  receivedQty,
  billedQty,
  schedule: { kind },
});

describe('deriveOrderStatus', () => {
  test('keeps draft, closed and void', () => {
    ['DRAFT', 'CLOSED', 'VOID'].forEach((status) => {
      expect(deriveOrderStatus({ status, items: [line(1, 1, 1)] }, { billsSettled: true })).toBe(status);
    });
  });

  test('follows the receipts of an order with receipts', () => {
    const order = (items) => ({ status: 'SENT', withReceipt: true, items });
    expect(deriveOrderStatus(order([line(10), line(5)]))).toBe('SENT');
    expect(deriveOrderStatus(order([line(10, 4), line(5)]))).toBe('PARTIAL_RECEIVED');
    expect(deriveOrderStatus(order([line(10, 10), line(5, 5)]))).toBe('RECEIVED');
    expect(deriveOrderStatus(order([line(10, 10, 10), line(5, 5, 5)]))).toBe('RECEIVED');
    expect(deriveOrderStatus(order([line(10, 10, 10), line(5, 5, 5)]), { billsSettled: true })).toBe('COMPLETED');
  });

  test('the down payment line is not received', () => {
    const order = { status: 'SENT', withReceipt: true, items: [line(1, 0, 0, 'ADVANCE'), line(1, 1)] };
    expect(deriveOrderStatus(order)).toBe('RECEIVED');
  });

  test('an order without receipts stays sent until billed and settled', () => {
    const order = { status: 'SENT', withReceipt: false, items: [line(3, 0, 3)] };
    expect(deriveOrderStatus(order)).toBe('SENT');
    expect(deriveOrderStatus(order, { billsSettled: true })).toBe('COMPLETED');
  });
});

describe('deriveOrderStatus with retention', () => {
  const billed = {
    status: 'RECEIVED',
    withReceipt: true,
    items: [{ quantity: 1, receivedQty: 1, billedQty: 1, schedule: { kind: 'TERM' } }],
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
