const validation = require('../../../src/modules/purchaseBill/purchaseBill.validations');

const purchaseOrder = '6b06b0b918a3aab710b2514a';

describe('retention release request validation', () => {
  test('preview accepts an order id and rejects a malformed id', () => {
    expect(validation.previewRetentionRelease.body.validate({ purchaseOrder }).error).toBeUndefined();
    expect(validation.previewRetentionRelease.body.validate({ purchaseOrder: 'SPK/2026/11/0007' }).error).toBeDefined();
  });

  test('creation requires a final handover number and accepts optional dates', () => {
    const body = {
      purchaseOrder,
      bastNumber: 'BAST-AKHIR-001',
      bastDate: '2026-11-25',
      releaseDate: '2026-11-30',
    };
    expect(validation.createRetentionRelease.body.validate(body).error).toBeUndefined();
    expect(validation.createRetentionRelease.body.validate({ purchaseOrder }).error).toBeDefined();
    expect(validation.createRetentionRelease.body.validate({ ...body, bastNumber: ' ' }).error).toBeDefined();
  });
});
