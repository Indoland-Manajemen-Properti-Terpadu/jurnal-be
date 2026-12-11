const validation = require('../../../src/modules/stock/stock.validations');

const check = (query) => validation.getMovements.query.validate(query);

describe('movement history filters', () => {
  test('types accepts a comma list and a repeated parameter', () => {
    expect(check({ types: 'RECEIPT,TRANSFER_IN' }).value.types).toEqual(['RECEIPT', 'TRANSFER_IN']);
    expect(check({ types: ['RECEIPT', 'SALE'] }).value.types).toEqual(['RECEIPT', 'SALE']);
    expect(check({ types: 'RECEIPT' }).value.types).toEqual(['RECEIPT']);
  });

  test('types refuses an unknown movement type', () => {
    const { error } = check({ types: 'RECEIPT,NGAWUR' });
    expect(error).toBeTruthy();
    expect(error.message).toMatch(/NGAWUR/);
  });

  test('accepts a document number search and a product category', () => {
    expect(check({ search: 'PDH/2026', categoryId: '6aeedbe7d1d37937a6202bc9' }).error).toBeUndefined();
    expect(check({ categoryId: 'bukan-id' }).error).toBeTruthy();
  });

  test('balances accept a product category', () => {
    expect(validation.getBalances.query.validate({ categoryId: '6aeedbe7d1d37937a6202bc9' }).error).toBeUndefined();
  });

  test('export: scope=card needs a product, the other scopes do not', () => {
    const exp = (query) => validation.exportMovements.query.validate(query);
    expect(exp({ scope: 'card' }).error.message).toMatch(/product/);
    expect(exp({ scope: 'card', product: '6aeedbe7d1d37937a6202bc9', startDate: '2026-11-01' }).error).toBeUndefined();
    expect(exp({ scope: 'movements' }).error).toBeUndefined();
    expect(exp({ scope: 'kartu' }).error).toBeTruthy();
  });
});
