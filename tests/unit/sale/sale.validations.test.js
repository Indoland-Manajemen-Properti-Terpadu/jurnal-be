const validation = require('../../../src/modules/sale/sale.validations');
const validate = require('../../../src/middlewares/validate');

const base = {
  customer: '507f1f77bcf86cd799439011',
  transactionDate: '2026-12-09',
  dueDate: '2026-12-09',
  items: [{ product: '507f1f77bcf86cd799439012', quantity: 1, unitPrice: 1000 }],
};

describe('sale date validation', () => {
  test('accepts an invoice due on or after its date', () => {
    expect(validation.createSale.body.validate(base).error).toBeUndefined();
    expect(validation.createSale.body.validate({ ...base, dueDate: '2026-12-10' }).error).toBeUndefined();
  });

  test('rejects a due date before the invoice date', () => {
    expect(validation.createSale.body.validate({ ...base, dueDate: '2026-09-10' }).error).toBeDefined();
  });

  test.each(['2026-09-10', '2026-12-09', '2026-12-10'])(
    'accepts and preserves due date %s for an authenticated Proapps sync',
    async (dueDate) => {
      const req = {
        user: { isApiToken: true },
        body: { ...base, externalId: '9001', dueDate },
      };
      const next = jest.fn();

      await validate(validation.createSale)(req, {}, next);

      expect(next).toHaveBeenCalledWith();
      expect(req.body.dueDate).toEqual(new Date(dueDate));
      expect(req.body.transactionDate).toEqual(new Date(base.transactionDate));
    }
  );

  test.each([undefined, { id: 'user1' }, { isApiToken: false }])(
    'rejects an earlier due date with an externalId when the user is %p',
    async (user) => {
      const req = { user, body: { ...base, externalId: '9001', dueDate: '2026-09-10' } };
      const next = jest.fn();

      await validate(validation.createSale)(req, {}, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    }
  );

  test.each([undefined, null, '', 'invalid-date'])(
    'rejects missing or invalid due date %p for a Proapps sync',
    async (dueDate) => {
      const req = { user: { isApiToken: true }, body: { ...base, dueDate } };
      const next = jest.fn();

      await validate(validation.createSale)(req, {}, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    }
  );

  test('does not accept an API token flag supplied in the body', async () => {
    const req = { body: { ...base, dueDate: '2026-09-10', isApiToken: true } };
    const next = jest.fn();

    await validate(validation.createSale)(req, {}, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
