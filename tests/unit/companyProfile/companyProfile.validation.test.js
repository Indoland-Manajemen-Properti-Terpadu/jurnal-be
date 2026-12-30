const validate = require('../../../src/middlewares/validate');
const { updateCompanyProfile } = require('../../../src/modules/companyProfile/companyProfile.validations');

const { body } = updateCompanyProfile;

describe('Company profile identity validation (PRO-117)', () => {
  test.each(['001234567801200', '0001234567801200', '00.123.456.7-801.200'])(
    'accepts NPWP %s without changing its digits or formatting',
    (npwp) => {
      expect(body.validate({ npwp })).toEqual({ value: { npwp } });
    }
  );

  test.each([
    '12ab3',
    '12345678901234',
    '12345678901234567',
    '00123456780120a',
    '00.123.456.7-801.20',
    '00.123.456.7/801.200',
    '00..123.456.7-801.200',
    '00123 4567801200',
    '１２３４５６７８９０１２３４５６',
    1234567890123456,
    null,
  ])('rejects malformed NPWP %p', (npwp) => {
    expect(body.validate({ npwp }).error).toBeDefined();
  });

  test.each(['00123', '12345'])('accepts the five-digit postal code %s as text', (postalCode) => {
    expect(body.validate({ postalCode })).toEqual({ value: { postalCode } });
  });

  test.each(['abc', '1234', '123456', '12a45', '12 45', '12.45', '-1234', '１２３４５', 12345, null])(
    'rejects malformed postal code %p',
    (postalCode) => {
      expect(body.validate({ postalCode }).error).toBeDefined();
    }
  );

  test.each(['', '   '])('allows clearing both optional fields with %p', (value) => {
    expect(body.validate({ npwp: value, postalCode: value })).toEqual({ value: { npwp: '', postalCode: '' } });
  });

  test('trims surrounding whitespace while retaining leading zeros and legacy punctuation', () => {
    expect(body.validate({ npwp: ' 00.123.456.7-801.200 ', postalCode: ' 00123 ' })).toEqual({
      value: { npwp: '00.123.456.7-801.200', postalCode: '00123' },
    });
  });

  test('leaves omitted identity fields out of partial profile updates', () => {
    expect(body.validate({ phone: '' })).toEqual({ value: { phone: '' } });
  });

  test('returns localized HTTP 400 field errors for the values reported by Raga', async () => {
    const next = jest.fn();
    await validate(updateCompanyProfile)({ body: { npwp: '12ab3', postalCode: 'abc' } }, {}, next);

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        data: expect.arrayContaining([
          { field: 'npwp', message: 'NPWP harus berisi 15 atau 16 digit angka, atau memakai format 00.000.000.0-000.000.' },
          { field: 'postalCode', message: 'Kode pos harus berisi tepat 5 digit angka.' },
        ]),
      })
    );
  });
});
