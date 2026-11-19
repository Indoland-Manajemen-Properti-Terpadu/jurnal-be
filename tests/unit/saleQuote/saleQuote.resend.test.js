const { QUOTE_STATUS, QUOTE_ACTION } = require('../../../src/modules/saleQuote/saleQuote.constant');
const { assertTransition } = require('../../../src/modules/saleQuote/saleQuote.logic');

const quote = (status, validUntil = '2026-11-15') => ({ status, validUntil: new Date(validUntil) });
const codeOf = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.code || e.message;
  }
  return null;
};
const now = new Date('2026-11-10T00:00:00Z');
const late = new Date('2026-11-20T00:00:00Z');

describe('resend', () => {
  test('allowed for SENT and ACCEPTED', () => {
    expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.RESEND, now))).toBeNull();
    expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.ACCEPTED), QUOTE_ACTION.RESEND, now))).toBeNull();
  });

  test.each([QUOTE_STATUS.DRAFT, QUOTE_STATUS.REJECTED, QUOTE_STATUS.VOID])('refused for %s', (status) => {
    expect(codeOf(() => assertTransition(quote(status), QUOTE_ACTION.RESEND, now))).toBe('INVALID_STATUS');
  });

  test('refused for an expired SENT quote: the PDF would carry a validity date that has passed', () => {
    expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.RESEND, late))).toBe('EXPIRED');
  });

  test('an ACCEPTED quote past its validity date can still be resent', () => {
    expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.ACCEPTED), QUOTE_ACTION.RESEND, late))).toBeNull();
  });
});
