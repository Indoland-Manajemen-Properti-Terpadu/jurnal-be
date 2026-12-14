const validation = require('../../../src/modules/tax/tax.validations');

describe('tax validation types', () => {
  it('requires explicit PPN or Other for new tax settings', () => {
    const base = { name: 'Pajak jasa', rate: 2 };
    expect(validation.createTax.body.validate(base).error).toBeDefined();
    expect(validation.createTax.body.validate({ ...base, taxType: 'pph' }).error).toBeDefined();
    expect(validation.createTax.body.validate({ ...base, taxType: 'ppn' }).error).toBeUndefined();
    expect(validation.createTax.body.validate({ ...base, taxType: 'other' }).error).toBeUndefined();
  });

  it('does not accept PPh as a new type in tax updates', () => {
    const input = { taxId: '507f1f77bcf86cd799439011' };
    expect(validation.updateTax.body.validate({ taxType: 'pph' }).error).toBeDefined();
    expect(validation.updateTax.body.validate({ taxType: 'other' }).error).toBeUndefined();
    expect(validation.updateTax.params.validate(input).error).toBeUndefined();
  });
});
