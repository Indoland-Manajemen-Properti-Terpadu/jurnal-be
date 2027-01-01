const httpStatus = require('http-status');

const load = ({ env = 'test', ips = [], token = 'secret-token' } = {}) => {
  let mod;
  jest.isolateModules(() => {
    jest.doMock('../../../src/config/config', () => ({ env, apiToken: token, apiTokenAllowedIps: ips }));
    jest.doMock('../../../src/config/logger', () => ({ warn: jest.fn(), info: jest.fn(), error: jest.fn() }));
    // eslint-disable-next-line global-require
    mod = require('../../../src/utils/apiToken');
  });
  return mod;
};

const req = (ip, token = 'secret-token') => ({ ip, headers: { 'x-api-token': token }, query: {} });

describe('apiToken util', () => {
  test('accepts a valid token from an allowed IP and CIDR', () => {
    const { verifyApiTokenRequest } = load({ ips: ['203.0.113.10', '10.1.0.0/16'] });
    expect(verifyApiTokenRequest(req('203.0.113.10'))).toBeNull();
    expect(verifyApiTokenRequest(req('10.1.200.3'))).toBeNull();
    expect(verifyApiTokenRequest(req('::ffff:203.0.113.10'))).toBeNull();
  });

  test('rejects IPs outside the allowlist with 403 even if the token is valid', () => {
    const { verifyApiTokenRequest } = load({ ips: ['203.0.113.10'] });
    expect(verifyApiTokenRequest(req('198.51.100.7')).statusCode).toBe(httpStatus.FORBIDDEN);
    expect(verifyApiTokenRequest(req(undefined)).statusCode).toBe(httpStatus.FORBIDDEN);
  });

  test('rejects wrong or missing tokens with 401', () => {
    const { verifyApiTokenRequest } = load({ ips: ['203.0.113.10'] });
    expect(verifyApiTokenRequest(req('203.0.113.10', 'nope')).statusCode).toBe(httpStatus.UNAUTHORIZED);
    expect(verifyApiTokenRequest(req('203.0.113.10', null)).statusCode).toBe(httpStatus.UNAUTHORIZED);
  });

  test('rejects when no API_TOKEN is configured', () => {
    const { verifyApiTokenRequest } = load({ ips: ['203.0.113.10'], token: undefined });
    expect(verifyApiTokenRequest(req('203.0.113.10', 'anything')).statusCode).toBe(httpStatus.UNAUTHORIZED);
  });

  test('fails closed in production with an empty allowlist, open in non-production', () => {
    expect(load({ env: 'production' }).verifyApiTokenRequest(req('203.0.113.10')).statusCode).toBe(httpStatus.FORBIDDEN);
    expect(load({ env: 'development' }).verifyApiTokenRequest(req('203.0.113.10'))).toBeNull();
  });

  test('only exposes the routes used by the external app', () => {
    const { isApiTokenRoute } = load();
    [
      '/v1/sales',
      '/v1/sales/external/1/items?x=1',
      '/v1/sale-payments/external',
      '/v1/journal/external',
      '/v2/accounts/simple',
    ].forEach((originalUrl) => expect(isApiTokenRoute({ originalUrl })).toBe(true));
    ['/v1/backups', '/v1/pending-changes', '/v1/dev/reset-data', '/v1/salesx'].forEach((originalUrl) =>
      expect(isApiTokenRoute({ originalUrl })).toBe(false)
    );
  });

  test('builds a non-superadmin principal named after the proapps actor', () => {
    const { buildApiPrincipal } = load();
    const principal = buildApiPrincipal({ headers: { 'x-site-id': 'abc' }, query: {} });
    expect(principal).toMatchObject({ isApiToken: true, role: 'api', siteId: 'abc', name: 'ProApps' });
    const named = buildApiPrincipal({ headers: { 'x-actor-name': ' Aldi\n\u0007 ' }, query: {} });
    expect(named.name).toBe('ProApps: Aldi');
    const long = buildApiPrincipal({ headers: { 'x-actor-name': 'a'.repeat(300) }, query: {} });
    expect(long.name).toHaveLength('ProApps: '.length + 100);
  });

  test('exposes only site user management to the token, never profile, lookups or role editing', () => {
    const { isApiTokenRoute } = load();
    const allowed = [
      ['GET', '/v1/users?page=2'],
      ['POST', '/v1/users'],
      ['PATCH', '/v1/users/65f000000000000000000010'],
      ['GET', '/v1/users/proapps?search=a'],
      ['GET', '/v1/users/proapps-access?external_user_id=42'],
      ['GET', '/v1/access-role'],
    ];
    allowed.forEach(([method, originalUrl]) => expect(isApiTokenRoute({ method, originalUrl })).toBe(true));
    const denied = [
      ['DELETE', '/v1/users/65f000000000000000000010'],
      ['GET', '/v1/users/65f000000000000000000010'],
      ['PATCH', '/v1/users/me'],
      ['GET', '/v1/users/me'],
      ['GET', '/v1/users/me/permissions'],
      ['POST', '/v1/users/me/password'],
      ['GET', '/v1/users/get-id'],
      ['POST', '/v1/users/proapps-access'],
      ['GET', '/v1/users/proapps-access/more'],
      ['POST', '/v1/access-role'],
      ['GET', '/v1/access-role/65f000000000000000000010'],
      ['PATCH', '/v1/access-role/65f000000000000000000010'],
      ['DELETE', '/v1/access-role/65f000000000000000000010'],
      ['GET', '/v1/rbac-audit-logs'],
    ];
    denied.forEach(([method, originalUrl]) => expect(isApiTokenRoute({ method, originalUrl })).toBe(false));
  });
});
