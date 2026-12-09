const { PR_STATUS, PR_STATUS_LABEL } = require('../../../src/modules/purchaseRequest/purchaseRequest.constant');
const {
  PAYMENT_REQUEST_STATUS,
  PAYMENT_REQUEST_STATUS_LABEL,
} = require('../../../src/modules/purchasePayment/paymentRequest.constant');
const {
  GR_STATUS,
  GR_DISPLAY_STATUS,
  GR_STATUS_FILTER_ALIASES,
} = require('../../../src/modules/goodsReceipt/goodsReceipt.constant');
const { receiptStatusFields } = require('../../../src/modules/goodsReceipt/goodsReceipt.status');

describe('Aligned purchase status labels', () => {
  test('FPPBJ labels reflect what is awaited', () => {
    expect(PR_STATUS_LABEL[PR_STATUS.SUBMITTED]).toBe('Menunggu verifikasi');
    expect(PR_STATUS_LABEL[PR_STATUS.VERIFIED]).toBe('Menunggu pengadaan');
  });

  test('Payment Request labels reflect the Finance action sequence', () => {
    expect(PAYMENT_REQUEST_STATUS_LABEL[PAYMENT_REQUEST_STATUS.APPROVED]).toBe('Menunggu PV');
    expect(PAYMENT_REQUEST_STATUS_LABEL[PAYMENT_REQUEST_STATUS.PROCESSED]).toBe('Menunggu pembayaran');
  });

  test.each([
    [GR_DISPLAY_STATUS.UNBILLED, 'Belum difaktur'],
    [GR_DISPLAY_STATUS.BILLED, 'Sudah difaktur'],
    [GR_STATUS.PENDING_APPROVAL, 'Menunggu approval'],
    [GR_STATUS.REJECTED, 'Ditolak'],
    [GR_STATUS.VOID, 'Dibatalkan'],
  ])('returns the label for receipt display status %s', (displayStatus, statusLabel) => {
    expect(receiptStatusFields(displayStatus)).toEqual({ displayStatus, statusLabel, billingSource: null });
  });

  test('a CBD receipt covered by the advance invoice has an explicit label', () => {
    expect(receiptStatusFields(GR_DISPLAY_STATUS.BILLED, true)).toEqual({
      displayStatus: GR_DISPLAY_STATUS.BILLED,
      statusLabel: 'Dicakup faktur uang muka',
      billingSource: 'ADVANCE_BILL',
    });
  });

  test('Goods Receipt filter aliases map Indonesian keys to display statuses', () => {
    expect(GR_STATUS_FILTER_ALIASES).toEqual({
      draf: GR_DISPLAY_STATUS.PENDING_APPROVAL,
      ditolak: GR_DISPLAY_STATUS.REJECTED,
      belum_difaktur: GR_DISPLAY_STATUS.UNBILLED,
      sudah_difaktur: GR_DISPLAY_STATUS.BILLED,
      dibatalkan: GR_DISPLAY_STATUS.VOID,
    });
  });
});
