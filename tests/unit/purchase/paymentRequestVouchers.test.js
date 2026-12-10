const {
  pendingLines,
  vendorsOf,
  voucherIdsOf,
  withoutVoucher,
  statusFromVouchers,
  vendorTotalsOf,
  sourceStageOfBill,
} = require('../../../src/modules/purchasePayment/paymentRequest.vouchers');

const settlement = (items, extra = {}) => ({ kind: 'SETTLEMENT', vendor: 'A', items, ...extra });
const multi = () =>
  settlement([
    { bill: 'b1', amount: 100, vendor: 'A', voucher: null },
    { bill: 'b2', amount: 50, vendor: 'A', voucher: null },
    { bill: 'b3', amount: 200, vendor: 'B', voucher: null },
  ]);

describe('payment request of several vendors', () => {
  test('the vendors of a request, once each, the main one first', () => {
    expect(vendorsOf(multi())).toEqual(['A', 'B']);
    expect(vendorsOf({ kind: 'DP', vendor: 'A', items: [] })).toEqual(['A']);
  });

  test('every line without a voucher is pending, with its vendor', () => {
    expect(pendingLines(multi()).map((l) => [l.vendor, l.bill, l.amount])).toEqual([
      ['A', 'b1', 100],
      ['A', 'b2', 50],
      ['B', 'b3', 200],
    ]);
  });

  test('a line of an older request without vendor belongs to the request vendor', () => {
    expect(pendingLines(settlement([{ bill: 'b1', amount: 10 }])).map((l) => l.vendor)).toEqual(['A']);
  });

  test('totals per vendor with the voucher that pays them', () => {
    const request = multi();
    expect(vendorTotalsOf(request)).toEqual([
      { vendor: 'A', amount: 150, billCount: 2, voucher: null },
      { vendor: 'B', amount: 200, billCount: 1, voucher: null },
    ]);
    request.items[0].voucher = 'v1';
    request.items[1].voucher = 'v1';
    expect(vendorTotalsOf(request)[0].voucher).toBe('v1');
    expect(vendorTotalsOf(request)[1].voucher).toBeNull();
  });
});

describe('source stage of settlement bills', () => {
  const orders = new Map([
    [
      'po1',
      {
        items: [
          { _id: 'dp', schedule: { kind: 'ADVANCE' } },
          { _id: 'term', schedule: { kind: 'TERM' } },
        ],
      },
    ],
  ]);

  test('identifies a faktur DP from its PO line', () => {
    expect(sourceStageOfBill({ items: [{ purchaseOrder: 'po1', purchaseOrderItem: 'dp' }] }, orders)).toBe('ADVANCE');
  });

  test('keeps a normal termin distinct from a faktur DP', () => {
    expect(sourceStageOfBill({ items: [{ purchaseOrder: 'po1', purchaseOrderItem: 'term' }] }, orders)).toBe('TERM');
  });

  test('does not guess when PO data is missing or stages are mixed', () => {
    expect(sourceStageOfBill({ items: [{ purchaseOrder: 'po1', purchaseOrderItem: 'missing' }] }, orders)).toBeNull();
    expect(
      sourceStageOfBill(
        {
          items: [
            { purchaseOrder: 'po1', purchaseOrderItem: 'dp' },
            { purchaseOrder: 'po1', purchaseOrderItem: 'term' },
          ],
        },
        orders
      )
    ).toBe('MIXED');
  });
});

describe('status from the vouchers', () => {
  test('rejecting one vendor PV frees only its lines for a replacement PV', () => {
    const request = multi();
    request.items = request.items.map((item) => ({ ...item, voucher: item.vendor === 'A' ? 'v1' : 'v2' }));
    request.paymentVouchers = ['v1', 'v2'];
    request.paymentVoucher = 'v1';
    const released = withoutVoucher(request, 'v1');
    expect(released.items.map((item) => item.voucher)).toEqual([null, null, 'v2']);
    expect(released.paymentVouchers).toEqual(['v2']);
    expect(released.paymentVoucher).toBe('v2');
    expect(statusFromVouchers(released, new Map([['v2', 'PAID']]))).toBe('APPROVED');
    expect(request.items[0].voucher).toBe('v1');
  });

  test('approved while a vendor has no voucher yet', () => {
    const request = multi();
    request.items[0].voucher = 'v1';
    request.items[1].voucher = 'v1';
    expect(statusFromVouchers(request, new Map([['v1', 'DRAFT']]))).toBe('APPROVED');
    expect(pendingLines(request).map((l) => l.vendor)).toEqual(['B']);
  });

  test('processed once every vendor has a voucher, paid once all those vouchers are paid', () => {
    const request = multi();
    request.items = request.items.map((item) => ({ ...item, voucher: item.vendor === 'A' ? 'v1' : 'v2' }));
    expect(voucherIdsOf(request)).toEqual(['v1', 'v2']);
    expect(
      statusFromVouchers(
        request,
        new Map([
          ['v1', 'PAID'],
          ['v2', 'DRAFT'],
        ])
      )
    ).toBe('PROCESSED');
    expect(
      statusFromVouchers(
        request,
        new Map([
          ['v1', 'PAID'],
          ['v2', 'PAID'],
        ])
      )
    ).toBe('PAID');
  });

  test('a voided voucher puts its lines back: approved again', () => {
    const request = multi();
    request.items = request.items.map((item) => ({ ...item, voucher: item.vendor === 'A' ? 'v1' : null }));
    expect(statusFromVouchers(request, new Map([['v1', 'PAID']]))).toBe('APPROVED');
  });

  test('a down payment follows its one voucher', () => {
    const dp = { kind: 'DP', vendor: 'A', amount: 500, items: [], paymentVoucher: null };
    expect(statusFromVouchers(dp, new Map())).toBe('APPROVED');
    expect(pendingLines(dp)).toHaveLength(1);
    dp.paymentVoucher = 'v1';
    expect(statusFromVouchers(dp, new Map([['v1', 'DRAFT']]))).toBe('PROCESSED');
    expect(statusFromVouchers(dp, new Map([['v1', 'PAID']]))).toBe('PAID');
  });
});
