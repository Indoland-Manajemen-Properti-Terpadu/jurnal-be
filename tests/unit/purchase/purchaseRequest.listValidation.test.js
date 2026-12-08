const { getPurchaseRequests } = require('../../../src/modules/purchaseRequest/purchaseRequest.validations');

describe('purchase request list query', () => {
  test.each([
    ['false', false],
    ['true', true],
  ])('accepts hasPO=%s together with multiple statuses', (hasPO, expected) => {
    const { error, value } = getPurchaseRequests.query.validate({
      hasPO,
      status: ['DRAFT', 'IN_PROCUREMENT'],
    });

    expect(error).toBeUndefined();
    expect(value.hasPO).toBe(expected);
    expect(value.status).toEqual(['DRAFT', 'IN_PROCUREMENT']);
  });

  test('rejects an invalid hasPO value', () => {
    const { error } = getPurchaseRequests.query.validate({ hasPO: 'sometimes' });
    expect(error).toBeDefined();
  });
});
