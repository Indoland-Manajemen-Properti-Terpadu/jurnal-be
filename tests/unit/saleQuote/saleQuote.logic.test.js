const { QUOTE_STATUS, QUOTE_ACTION } = require('../../../src/modules/saleQuote/saleQuote.constant');
const {
  getDisplayStatus,
  assertTransition,
  tabFilter,
  summarize,
} = require('../../../src/modules/saleQuote/saleQuote.logic');

const quote = (status, validUntil = '2026-11-15') => ({ status, validUntil: new Date(validUntil) });
const codeOf = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.code;
  }
  return null;
};

describe('saleQuote.logic', () => {
  describe('getDisplayStatus', () => {
    test('EXPIRED only after the Jakarta day of validUntil ends', () => {
      const q = quote(QUOTE_STATUS.SENT, '2026-11-15');
      // 23:30 WIB on 15 Nov is still the last valid day
      expect(getDisplayStatus(q, new Date('2026-11-15T16:30:00Z'))).toBe('SENT');
      // 00:00 WIB on 16 Nov
      expect(getDisplayStatus(q, new Date('2026-11-15T17:00:00Z'))).toBe('EXPIRED');
    });

    test('only SENT can expire', () => {
      const now = new Date('2026-12-01T00:00:00Z');
      expect(getDisplayStatus(quote(QUOTE_STATUS.DRAFT), now)).toBe('DRAFT');
      expect(getDisplayStatus(quote(QUOTE_STATUS.ACCEPTED), now)).toBe('ACCEPTED');
    });
  });

  describe('assertTransition', () => {
    const now = new Date('2026-11-10T00:00:00Z');

    test('update and send only from DRAFT', () => {
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.DRAFT), QUOTE_ACTION.UPDATE, now))).toBeNull();
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.DRAFT), QUOTE_ACTION.SEND, now))).toBeNull();
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.UPDATE, now))).toBe('INVALID_STATUS');
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.SEND, now))).toBe('INVALID_STATUS');
    });

    test('accept and reject only from SENT', () => {
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.ACCEPT, now))).toBeNull();
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.REJECT, now))).toBeNull();
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.DRAFT), QUOTE_ACTION.ACCEPT, now))).toBe('INVALID_STATUS');
    });

    test('accept on expired SENT throws code EXPIRED', () => {
      const late = new Date('2026-11-20T00:00:00Z');
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.ACCEPT, late))).toBe('EXPIRED');
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.REJECT, late))).toBe('EXPIRED');
    });

    test('void allowed from DRAFT SENT ACCEPTED but not REJECTED or VOID', () => {
      [QUOTE_STATUS.DRAFT, QUOTE_STATUS.SENT, QUOTE_STATUS.ACCEPTED].forEach((s) => {
        expect(codeOf(() => assertTransition(quote(s), QUOTE_ACTION.VOID, now))).toBeNull();
      });
      [QUOTE_STATUS.REJECTED, QUOTE_STATUS.VOID].forEach((s) => {
        expect(codeOf(() => assertTransition(quote(s), QUOTE_ACTION.VOID, now))).toBe('INVALID_STATUS');
      });
    });

    test('void is allowed on an expired SENT quote', () => {
      const late = new Date('2026-11-20T00:00:00Z');
      expect(codeOf(() => assertTransition(quote(QUOTE_STATUS.SENT), QUOTE_ACTION.VOID, late))).toBeNull();
    });
  });

  describe('tabFilter', () => {
    const now = new Date('2026-11-10T00:00:00Z');

    test('running is DRAFT plus SENT that has not expired', () => {
      const f = tabFilter('running', now);
      expect(f.$or).toEqual(
        expect.arrayContaining([
          { status: QUOTE_STATUS.DRAFT },
          { status: QUOTE_STATUS.SENT, validUntil: { $gte: expect.any(Date) } },
        ])
      );
    });

    test('accepted is only ACCEPTED', () => {
      expect(tabFilter('accepted', now)).toEqual({ status: QUOTE_STATUS.ACCEPTED });
    });

    test('finished includes expired SENT', () => {
      const f = tabFilter('finished', now);
      expect(f.$or).toEqual(
        expect.arrayContaining([
          { status: { $in: [QUOTE_STATUS.REJECTED, QUOTE_STATUS.VOID] } },
          { status: QUOTE_STATUS.SENT, validUntil: { $lt: expect.any(Date) } },
        ])
      );
    });

    test('the SENT cutoff is the start of the current Jakarta day', () => {
      // 17:00Z on 10 Nov is 00:00 WIB on 11 Nov
      const f = tabFilter('running', new Date('2026-11-10T17:00:00Z'));
      const sent = f.$or.find((c) => c.status === QUOTE_STATUS.SENT);
      expect(sent.validUntil.$gte.toISOString()).toBe('2026-11-10T17:00:00.000Z');
    });

    test('unknown tab throws', () => {
      expect(() => tabFilter('nope', now)).toThrow();
    });
  });

  describe('summarize', () => {
    const now = new Date('2026-11-10T00:00:00Z');
    const row = (status, total, validUntil = '2026-11-30') => ({ status, total, validUntil: new Date(validUntil) });

    test('conversion is null with no finished quotes', () => {
      const s = summarize([row(QUOTE_STATUS.SENT, 100), row(QUOTE_STATUS.DRAFT, 50)], now);
      expect(s.conversionRate).toBeNull();
      expect(s.awaiting).toEqual({ amount: 100, count: 1 });
    });

    test('uses the net quote amount after a line tax deduction', () => {
      const s = summarize([{ ...row(QUOTE_STATUS.SENT, 1110), finalAmount: 1085 }], now);
      expect(s.awaiting).toEqual({ amount: 1085, count: 1 });
    });

    test('conversion is 0.5 for 1 accepted and 1 rejected', () => {
      const s = summarize([row(QUOTE_STATUS.ACCEPTED, 300), row(QUOTE_STATUS.REJECTED, 200)], now);
      expect(s.conversionRate).toBe(0.5);
      expect(s.accepted).toEqual({ amount: 300, count: 1 });
    });

    test('expired SENT counts as finished, not awaiting', () => {
      const s = summarize([row(QUOTE_STATUS.SENT, 100, '2026-11-01'), row(QUOTE_STATUS.ACCEPTED, 100)], now);
      expect(s.awaiting).toEqual({ amount: 0, count: 0 });
      expect(s.conversionRate).toBe(0.5);
    });

    test('void and draft quotes never count in conversion', () => {
      const s = summarize([row(QUOTE_STATUS.VOID, 100), row(QUOTE_STATUS.DRAFT, 100)], now);
      expect(s.conversionRate).toBeNull();
    });
  });
});
