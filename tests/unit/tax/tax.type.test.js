const { taxTypeForExpense, effectiveTaxRate } = require('../../../src/modules/tax/tax.type');

describe('taxTypeForExpense', () => {
  it.each([
    [{ taxType: 'ppn', name: 'PPN 11%' }, 'ppn'],
    [{ taxType: 'other', name: 'Pajak jasa' }, 'other'],
    [{ taxType: 'pph', name: 'PPh 23' }, 'other'],
    [{ name: 'PPh Final' }, 'other'],
    [{ name: 'Pajak layanan' }, 'ppn'],
    [null, 'ppn'],
  ])('classifies %j as %s', (tax, expected) => {
    expect(taxTypeForExpense(tax)).toBe(expected);
  });
});

describe('effectiveTaxRate', () => {
  it('uses the full price for existing tax settings', () => {
    expect(effectiveTaxRate({ rate: 11 })).toBe(11);
  });

  it('uses the configured DPP fraction', () => {
    expect(effectiveTaxRate({ rate: 12, dppNumerator: 11, dppDenominator: 12 })).toBe(11);
  });
});
