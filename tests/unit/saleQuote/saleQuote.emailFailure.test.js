const {
  emailFailureStatus,
  resendWaitSeconds,
  RESEND_MIN_SECONDS,
} = require('../../../src/modules/saleQuote/saleQuote.email');

describe('emailFailureStatus', () => {
  test('a rejected recipient is the caller to fix: 400', () => {
    expect(emailFailureStatus({ code: 'EENVELOPE' })).toBe(400);
    expect(emailFailureStatus({ rejected: ['x@y.id'] })).toBe(400);
  });

  test('the mail server being unreachable or refusing is a bad gateway: 502', () => {
    expect(emailFailureStatus({ code: 'ECONNECTION' })).toBe(502);
    expect(emailFailureStatus({ code: 'EAUTH' })).toBe(502);
    expect(emailFailureStatus(new Error('boom'))).toBe(502);
  });
});

describe('resendWaitSeconds', () => {
  const now = new Date('2026-11-19T10:00:00Z');

  test('no wait when nothing was sent yet or the pause has passed', () => {
    expect(resendWaitSeconds(undefined, now)).toBe(0);
    expect(resendWaitSeconds(new Date(now.getTime() - RESEND_MIN_SECONDS * 1000), now)).toBe(0);
  });

  test('the seconds left of the pause after the last email', () => {
    expect(resendWaitSeconds(new Date(now.getTime() - 10 * 1000), now)).toBe(RESEND_MIN_SECONDS - 10);
  });
});
