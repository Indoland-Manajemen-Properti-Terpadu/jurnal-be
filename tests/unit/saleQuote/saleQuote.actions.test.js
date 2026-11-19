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

describe('revise and delete', () => {
  test('revise only from SENT, also when expired', () => {
    expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.REVISE, now))).toBeNull();
    expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.REVISE, late))).toBeNull();
  });

  test.each([QUOTE_STATUS.DRAFT, QUOTE_STATUS.ACCEPTED, QUOTE_STATUS.REJECTED, QUOTE_STATUS.VOID])(
    'revise from %s throws INVALID_STATUS',
    (status) => {
      expect(codeOf(() => assertTransition(quote(status), QUOTE_ACTION.REVISE, now))).toBe('INVALID_STATUS');
    }
  );

  test('delete only from DRAFT', () => {
    expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.DRAFT), QUOTE_ACTION.DELETE, now))).toBeNull();
    [QUOTE_STATUS.SENT, QUOTE_STATUS.ACCEPTED, QUOTE_STATUS.REJECTED, QUOTE_STATUS.VOID].forEach((status) => {
      expect(codeOf(() => assertTransition(quote(status), QUOTE_ACTION.DELETE, now))).toBe('INVALID_STATUS');
    });
  });
});
