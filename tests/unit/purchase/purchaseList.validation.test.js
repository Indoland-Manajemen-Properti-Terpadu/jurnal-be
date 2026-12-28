/* eslint-disable global-require */
const validations = [
  require('../../../src/modules/purchaseRequest/purchaseRequest.validations').exportList,
  require('../../../src/modules/purchaseOrder/purchaseOrder.validations').exportList,
  require('../../../src/modules/goodsReceipt/goodsReceipt.validations').exportList,
  require('../../../src/modules/purchaseBill/purchaseBill.validations').exportList,
  require('../../../src/modules/purchasePayment/paymentRequest.validations').exportList,
  require('../../../src/modules/purchaseReturn/purchaseReturn.validations').exportReturnsList,
  require('../../../src/modules/purchaseBill/purchaseBill.validations').exportExpenseList,
  require('../../../src/modules/purchasePayment/purchasePayment.validations').exportList,
];

test.each(validations)('export accepts supported formats and existing list filters', ({ query }) => {
  ['xlsx', 'csv', 'pdf'].forEach((format) => {
    expect(
      query.validate({ format, search: 'DOC-1', page: 3, limit: 10, sortBy: 'transactionDate', sortOrder: 'asc' }).error
    ).toBeUndefined();
  });
  expect(query.validate({}).value.format).toBe('xlsx');
  expect(query.validate({ format: 'html' }).error).toBeDefined();
  expect(query.validate({ all: true }).error).toBeDefined();
  expect(query.validate({ period: 'last_year' }).error).toBeUndefined();
  expect(query.validate({ period: 'invalid' }).error).toBeDefined();
});
