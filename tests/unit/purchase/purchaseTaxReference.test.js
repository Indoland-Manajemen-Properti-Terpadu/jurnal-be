const { uniqueIds, applyTaxRates } = require('../../../src/modules/purchase/purchase.references');
const { calculatePurchaseTotals } = require('../../../src/modules/purchase/purchase.calc');

describe('purchase tax reference during repricing', () => {
  test('uses the id of a populated Tax document and keeps the correct VAT amount', () => {
    const taxId = '507f1f77bcf86cd799439011';
    const items = [{ quantity: 1, unitPrice: 60000, tax: { _id: taxId, rate: 11 } }];
    expect(uniqueIds(items.map((item) => item.tax))).toEqual([taxId]);

    const withRates = applyTaxRates(items, [{ _id: taxId, rate: 11 }]);
    expect(withRates[0]).toMatchObject({ tax: taxId, taxRate: 11 });

    const priced = calculatePurchaseTotals({ items: withRates }, 2);
    expect(priced.items[0]).toMatchObject({ amount: 60000, taxAmount: 6600 });
    expect(priced.total).toBe(66600);
  });

  test('keeps raw ObjectId-like references instead of reading their internal id buffer', () => {
    const value = '507f1f77bcf86cd799439011';
    const rawId = { id: Buffer.from(value, 'hex'), toHexString: () => value, toString: () => value };
    expect(uniqueIds([rawId])).toEqual([value]);
  });
});
