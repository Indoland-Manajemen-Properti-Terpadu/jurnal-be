const Joi = require('joi');
const { createSalePayment, deleteSalePayment } = require('../../../src/modules/salePayment/salePayment.validations');

describe('createSalePayment items', () => {
  const base = { sale: 's1', paymentDate: '2026-11-10', amount: 100 };
  const validate = (items) => Joi.compile(createSalePayment.body).validate({ ...base, items });
  const id = '64b7f8f8f8f8f8f8f8f8f8f8';

  test('a line may be identified by the sale item id alone', () => {
    expect(validate([{ saleItem: id, amount: 100 }]).error).toBeUndefined();
  });

  test('a line may be identified by the product external code alone (proapps)', () => {
    expect(validate([{ productExternalCode: 'ipl_sc', amount: 100 }]).error).toBeUndefined();
  });

  test('a line without any identifier is rejected', () => {
    expect(validate([{ amount: 100 }]).error).toBeDefined();
  });

  test('a malformed sale item id is rejected', () => {
    expect(validate([{ saleItem: 'abc', amount: 100 }]).error).toBeDefined();
  });

  test('autoAllocate is accepted and defaults to false', () => {
    const { value, error } = Joi.compile(createSalePayment.body).validate({ ...base, autoAllocate: true });
    expect(error).toBeUndefined();
    expect(value.autoAllocate).toBe(true);
    expect(Joi.compile(createSalePayment.body).validate(base).value.autoAllocate).toBe(false);
  });
});

describe('deleteSalePayment', () => {
  const params = { paymentId: '507f1f77bcf86cd799439011' };

  test('requires a meaningful reason for removing a payment', () => {
    expect(deleteSalePayment.body.validate({}).error).toBeDefined();
    expect(deleteSalePayment.body.validate({ reason: 'no' }).error).toBeDefined();
    expect(deleteSalePayment.body.validate({ reason: 'Pembayaran keliru' }).error).toBeUndefined();
    expect(deleteSalePayment.params.validate(params).error).toBeUndefined();
  });
});
