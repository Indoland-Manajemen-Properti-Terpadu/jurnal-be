const validation = require('../../../src/modules/saleQuote/saleQuote.validations');

const check = (schema, body) => schema.body.validate(body);

describe('send and resend body', () => {
  test.each(['sendSaleQuote', 'resendSaleQuote'])('%s accepts an empty body', (name) => {
    expect(check(validation[name], {}).error).toBeUndefined();
  });

  test.each(['sendSaleQuote', 'resendSaleQuote'])('%s accepts emails and a message', (name) => {
    const body = { emails: ['budi@perusahaan.co.id'], message: 'Terima kasih atas minatnya' };
    expect(check(validation[name], body).error).toBeUndefined();
  });

  test.each(['sendSaleQuote', 'resendSaleQuote'])('%s rejects an invalid email', (name) => {
    expect(check(validation[name], { emails: ['bukan-email'] }).error).toBeDefined();
  });

  test.each(['sendSaleQuote', 'resendSaleQuote'])('%s rejects more than 10 emails', (name) => {
    const emails = Array.from({ length: 11 }, (_, i) => `a${i}@x.id`);
    expect(check(validation[name], { emails }).error).toBeDefined();
  });

  test('send rejects an unknown field', () => {
    expect(check(validation.sendSaleQuote, { status: 'ACCEPTED' }).error).toBeDefined();
  });

  test('the message may be empty but not very long', () => {
    expect(check(validation.sendSaleQuote, { message: '' }).error).toBeUndefined();
    expect(check(validation.sendSaleQuote, { message: 'x'.repeat(2001) }).error).toBeDefined();
  });
});
