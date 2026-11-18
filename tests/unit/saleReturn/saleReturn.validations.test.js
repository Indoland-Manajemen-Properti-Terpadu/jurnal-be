const validation = require('../../../src/modules/saleReturn/saleReturn.validations');

const id = '507f1f77bcf86cd799439011';
const base = {
  sale: id,
  transactionDate: '2026-11-18',
  reason: 'Salah tagih',
  items: [{ saleItem: id, quantity: 1 }],
};
const check = (schema, body) => schema.body.validate(body);

describe('saleReturn.validations', () => {
  test('accepts a minimal valid body and defaults the settlement to REDUCE_INVOICE', () => {
    const { error, value } = check(validation.createSaleReturn, base);
    expect(error).toBeUndefined();
    expect(value.settlement).toBe('REDUCE_INVOICE');
  });

  test('accepts every reason of the reference app and refuses another', () => {
    ['Salah tagih', 'Jasa tidak jadi dilaksanakan', 'Komplain kualitas', 'Barang dikembalikan', 'Lainnya'].forEach(
      (reason) => {
        expect(check(validation.createSaleReturn, { ...base, reason }).error).toBeUndefined();
      }
    );
    expect(check(validation.createSaleReturn, { ...base, reason: 'Bosan' }).error).toBeDefined();
  });

  test('requires the invoice, the date and at least one line', () => {
    expect(check(validation.createSaleReturn, { ...base, sale: undefined }).error).toBeDefined();
    expect(check(validation.createSaleReturn, { ...base, transactionDate: undefined }).error).toBeDefined();
    expect(check(validation.createSaleReturn, { ...base, items: [] }).error).toBeDefined();
  });

  test('refuses a line with quantity 0 and an unknown settlement', () => {
    expect(check(validation.createSaleReturn, { ...base, items: [{ saleItem: id, quantity: 0 }] }).error).toBeDefined();
    expect(check(validation.createSaleReturn, { ...base, settlement: 'REFUND' }).error).toBeDefined();
  });

  test('accepts CUSTOMER_CREDIT, a memo and a typed number', () => {
    const body = { ...base, settlement: 'CUSTOMER_CREDIT', memo: 'Komplain nomor 12', transactionNumber: 'RTR-1' };
    expect(check(validation.createSaleReturn, body).error).toBeUndefined();
  });

  test('update takes a partial body but not an empty one, and never the invoice', () => {
    expect(check(validation.updateSaleReturn, {}).error).toBeDefined();
    expect(check(validation.updateSaleReturn, { memo: 'x' }).error).toBeUndefined();
    expect(check(validation.updateSaleReturn, { sale: id }).error).toBeDefined();
  });

  test('void needs a reason', () => {
    expect(check(validation.voidSaleReturn, {}).error).toBeDefined();
    expect(check(validation.voidSaleReturn, { reason: 'salah faktur' }).error).toBeUndefined();
  });

  test('the list accepts the four tabs and refuses another', () => {
    ['draft', 'issued', 'completed', 'cancelled'].forEach((tab) => {
      expect(validation.getSaleReturns.query.validate({ tab }).error).toBeUndefined();
    });
    expect(validation.getSaleReturns.query.validate({ tab: 'nope' }).error).toBeDefined();
  });
});
