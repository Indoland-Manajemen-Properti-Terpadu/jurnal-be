const { QUOTE_STATUS } = require('../../../src/modules/saleQuote/saleQuote.constant');
const { summarize } = require('../../../src/modules/saleQuote/saleQuote.logic');

const now = new Date('2026-11-10T00:00:00Z');
const row = (status, validUntil = '2026-11-30') => ({ status, total: 1, validUntil: new Date(validUntil) });

describe('summarize tab counts', () => {
  test('counts each quote in exactly the tab tabFilter puts it in', () => {
    const { counts } = summarize(
      [
        row(QUOTE_STATUS.DRAFT),
        row(QUOTE_STATUS.SENT),
        row(QUOTE_STATUS.SENT, '2026-11-01'),
        row(QUOTE_STATUS.ACCEPTED),
        row(QUOTE_STATUS.REJECTED),
        row(QUOTE_STATUS.VOID),
      ],
      now
    );
    expect(counts).toEqual({ running: 2, accepted: 1, finished: 3 });
  });

  test('is all zero for no quotes', () => {
    expect(summarize([], now).counts).toEqual({ running: 0, accepted: 0, finished: 0 });
  });
});
