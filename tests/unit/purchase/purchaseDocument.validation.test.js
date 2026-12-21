const Joi = require('joi');

const validations = [
  ['purchaseRequest/purchaseRequest', 'requestId'],
  ['purchaseOrder/purchaseOrder', 'orderId'],
  ['goodsReceipt/goodsReceipt', 'receiptId'],
  ['purchaseBill/purchaseBill', 'billId'],
  ['purchasePayment/paymentRequest', 'requestId'],
  ['purchasePayment/purchasePayment', 'paymentId'],
];
test.each(validations)('%s detail export validates the document ID and download format', (modulePath, idParam) => {
  // eslint-disable-next-line global-require, import/no-dynamic-require, security/detect-non-literal-require
  const { exportDocument } = require(`../../../src/modules/${modulePath}.validations`);
  const schema = Joi.object(exportDocument);
  const params = { [idParam]: '507f1f77bcf86cd799439011' };
  expect(schema.validate({ params, query: {} }).value.query.format).toBe('xlsx');
  ['xlsx', 'csv', 'pdf'].forEach((format) => expect(schema.validate({ params, query: { format } }).error).toBeUndefined());
  expect(schema.validate({ params, query: { format: 'html' } }).error).toBeDefined();
  expect(schema.validate({ params: { [idParam]: '../../other-site' }, query: { format: 'pdf' } }).error).toBeDefined();
  expect(schema.validate({ params, query: { format: 'pdf', site: 'other-site' } }).error).toBeDefined();
});
