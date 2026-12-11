const httpStatus = require('http-status');
const siteManager = require('../../../src/middlewares/siteManager');
const config = require('../../../src/config/config');
const ApiError = require('../../../src/utils/ApiError');

const run = (user) => {
  const next = jest.fn();
  siteManager({ user }, {}, next);
  return next;
};

describe('siteManager middleware', () => {
  const [allowed] = config.siteManagerEmails;

  test('allows an email on the list', () => {
    const next = run({ email: allowed, role: 'user' });
    expect(next).toHaveBeenCalledWith();
  });

  test('matches the email case-insensitively', () => {
    const next = run({ email: allowed.toUpperCase() });
    expect(next).toHaveBeenCalledWith();
  });

  test('denies other users even when they are superadmin', () => {
    const next = run({ email: 'someone.else@example.com', role: 'superadmin' });
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBeInstanceOf(ApiError);
    expect(next.mock.calls[0][0].statusCode).toBe(httpStatus.FORBIDDEN);
  });

  test('denies the API token principal (no email)', () => {
    const next = run({ isApiToken: true });
    expect(next.mock.calls[0][0].statusCode).toBe(httpStatus.FORBIDDEN);
  });
});
