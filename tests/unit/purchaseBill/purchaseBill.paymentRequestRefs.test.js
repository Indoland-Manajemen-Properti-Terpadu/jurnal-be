const { PAYMENT_REQUEST_STATUS } = require('../../../src/modules/purchasePayment/paymentRequest.constant');
const {
  paymentRequestRefsByBill,
  toPaymentRequestRef,
} = require('../../../src/modules/purchaseBill/purchaseBill.paymentRequestRefs');

describe('bill payment request references', () => {
  test('a rejected request exposes safe rejection details for the expense banner', () => {
    const rejectedAt = new Date('2026-11-04T06:13:00.000Z');
    const ref = toPaymentRequestRef(
      {
        _id: 'request-1',
        transactionNumber: 'PR/2026/11/0023',
        status: PAYMENT_REQUEST_STATUS.REJECTED,
        rejectedAt,
        rejectionReason: 'Tolong perbaiki dokumen',
        rejectedBy: { _id: 'user-1', name: 'Hendra Wijaya', email: 'private@example.com' },
        items: [
          { bill: 'bill-1', amount: 600000 },
          { bill: 'bill-2', amount: 250000 },
        ],
      },
      'bill-1'
    );

    expect(ref).toEqual({
      id: 'request-1',
      transactionNumber: 'PR/2026/11/0023',
      status: PAYMENT_REQUEST_STATUS.REJECTED,
      amount: 600000,
      rejectedAt,
      rejectionReason: 'Tolong perbaiki dokumen',
      rejectedByInfo: { id: 'user-1', name: 'Hendra Wijaya' },
    });
    expect(ref.rejectedByInfo).not.toHaveProperty('email');
  });

  test('non-rejected requests do not return rejection fields', () => {
    const ref = toPaymentRequestRef(
      {
        _id: 'request-2',
        transactionNumber: 'PR/2026/11/0024',
        status: PAYMENT_REQUEST_STATUS.PENDING_APPROVAL,
        items: [{ bill: 'bill-1', amount: 600000 }],
      },
      'bill-1'
    );

    expect(ref).toEqual({
      id: 'request-2',
      transactionNumber: 'PR/2026/11/0024',
      status: PAYMENT_REQUEST_STATUS.PENDING_APPROVAL,
      amount: 600000,
    });
  });

  test('a cancelled request keeps its earlier rejection history', () => {
    const rejectedAt = new Date('2026-12-02T07:00:00.000Z');
    const ref = toPaymentRequestRef(
      {
        _id: 'request-cancelled',
        transactionNumber: 'PR/2026/12/0005',
        status: PAYMENT_REQUEST_STATUS.CANCELLED,
        rejectedAt,
        rejectionReason: 'Dokumen perlu diperbaiki',
        rejectedBy: { _id: 'user-3', name: 'Reviewer', email: 'private@example.com' },
        items: [{ bill: 'bill-1', amount: 2000000 }],
      },
      'bill-1'
    );

    expect(ref).toMatchObject({
      status: PAYMENT_REQUEST_STATUS.CANCELLED,
      rejectedAt,
      rejectionReason: 'Dokumen perlu diperbaiki',
      rejectedByInfo: { id: 'user-3', name: 'Reviewer' },
    });
    expect(ref.rejectedByInfo).not.toHaveProperty('email');
  });

  test('groups multiple payment requests by bill and calculates each allocated amount', () => {
    const bills = [{ _id: 'bill-1' }, { _id: 'bill-2' }, { _id: 'bill-3' }];
    const requests = [
      {
        _id: 'request-1',
        transactionNumber: 'PR/2026/11/0025',
        status: PAYMENT_REQUEST_STATUS.REJECTED,
        rejectedAt: new Date('2026-11-05T02:00:00.000Z'),
        rejectionReason: 'Dokumen belum lengkap',
        rejectedBy: { _id: 'user-2', name: 'Maya Sari' },
        items: [
          { bill: 'bill-1', amount: 400000 },
          { bill: 'bill-2', amount: 150000 },
        ],
      },
      {
        _id: 'request-2',
        transactionNumber: 'PR/2026/11/0026',
        status: PAYMENT_REQUEST_STATUS.PAID,
        items: [{ bill: 'bill-1', amount: 250000 }],
      },
    ];

    const refs = paymentRequestRefsByBill(bills, requests);

    expect(refs.get('bill-1')).toEqual([
      expect.objectContaining({ id: 'request-1', amount: 400000, status: PAYMENT_REQUEST_STATUS.REJECTED }),
      expect.objectContaining({ id: 'request-2', amount: 250000, status: PAYMENT_REQUEST_STATUS.PAID }),
    ]);
    expect(refs.get('bill-1')[0]).toMatchObject({
      rejectionReason: 'Dokumen belum lengkap',
      rejectedByInfo: { id: 'user-2', name: 'Maya Sari' },
    });
    expect(refs.get('bill-2')).toEqual([
      expect.objectContaining({ id: 'request-1', amount: 150000, status: PAYMENT_REQUEST_STATUS.REJECTED }),
    ]);
    expect(refs.get('bill-3')).toEqual([]);
  });
});
