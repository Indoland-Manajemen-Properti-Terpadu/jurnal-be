const { QUOTE_STATUS } = require('../../../src/modules/saleQuote/saleQuote.constant');
const { statusFilter } = require('../../../src/modules/saleQuote/saleQuote.logic');

const now = new Date('2026-11-10T00:00:00Z');

describe('statusFilter', () => {
  test('SENT means SENT and still valid', () => {
    expect(statusFilter('SENT', now)).toEqual({ status: QUOTE_STATUS.SENT, validUntil: { $gte: expect.any(Date) } });
  });

  test('EXPIRED means SENT past validity', () => {
    expect(statusFilter('EXPIRED', now)).toEqual({ status: QUOTE_STATUS.SENT, validUntil: { $lt: expect.any(Date) } });
  });

  test('SENT and EXPIRED split at the same Jakarta midnight', () => {
    const sent = statusFilter('SENT', now).validUntil.$gte;
    const expired = statusFilter('EXPIRED', now).validUntil.$lt;
    expect(sent.getTime()).toBe(expired.getTime());
  });

  test('other statuses filter on the stored status only', () => {
    expect(statusFilter('DRAFT', now)).toEqual({ status: QUOTE_STATUS.DRAFT });
    expect(statusFilter('ACCEPTED', now)).toEqual({ status: QUOTE_STATUS.ACCEPTED });
  });
});
