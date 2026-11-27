const { assertCreateUpload } = require('../../../src/modules/purchasePayment/paymentRequest.create');
const { createPaymentRequest } = require('../../../src/modules/purchasePayment/paymentRequest.validations');

describe('one-request DP creation with proforma', () => {
  test('accepts a multipart DP with its proforma file', () => {
    expect(() => assertCreateUpload(true, 'DP', [{ originalname: 'proforma.pdf' }])).not.toThrow();
  });

  test('rejects multipart DP without a proforma, avoiding an incomplete draft', () => {
    expect(() => assertCreateUpload(true, 'DP', [])).toThrow(/invoice proforma/);
  });

  test('keeps existing JSON creation available and rejects multipart settlement uploads', () => {
    expect(() => assertCreateUpload(false, 'DP', [])).not.toThrow();
    expect(() => assertCreateUpload(true, 'SETTLEMENT', [{ originalname: 'invoice.pdf' }])).toThrow(
      /hanya tersedia untuk DP/
    );
  });

  test('Joi converts multipart text fields to the existing DP payload types', () => {
    const { error, value } = createPaymentRequest.body.validate({
      kind: 'DP',
      transactionDate: '2026-11-27',
      purchaseOrder: '507f1f77bcf86cd799439011',
      amount: '6376950',
    });
    expect(error).toBeUndefined();
    expect(value.amount).toBe(6376950);
    expect(value.transactionDate).toBeInstanceOf(Date);
  });
});
