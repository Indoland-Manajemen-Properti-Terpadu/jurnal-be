const mockSite = { findById: jest.fn() };
jest.mock('../../../src/models', () => ({ Site: mockSite }));
jest.mock('../../../src/config/config', () => ({
  proapps: { apiUrl: 'https://proapps.example.test/api/v1', apiToken: 'test-token' },
}));
const service = require('../../../src/services/proappsUser.service');

const originalFetch = global.fetch;
const originalAbortSignal = global.AbortSignal;
const site = '65f000000000000000000001';
const user = { id: 42, id_site: '657126', name: 'Aldi', email: 'aldi@example.test' };
const result = (rows) => ({ data: { data: rows, current_page: 1, per_page: 20, last_page: 1, total: rows.length } });

beforeEach(() => {
  global.AbortSignal = { timeout: jest.fn(() => undefined) };
  mockSite.findById.mockResolvedValue({ external_site_id: '657126' });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => result([user]) });
});
afterEach(() => {
  global.fetch = originalFetch;
  global.AbortSignal = originalAbortSignal;
});

test('forwards the authenticated site and search without sending the user token', async () => {
  await expect(service.listUsers(site, { search: 'Aldi & finance', page: 1 })).resolves.toMatchObject({
    results: [{ id: '42', name: 'Aldi', email: 'aldi@example.test' }],
  });
  const [url, options] = global.fetch.mock.calls[0];
  expect(url.searchParams.get('search')).toBe('Aldi & finance');
  expect(url.pathname).toBe('/api/v1/accounting/users');
  expect(options.headers).toMatchObject({ 'x-site-id': site, 'x-api-token': 'test-token' });
});

test('refuses company mismatches even if a remote server returns the wrong user', async () => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => result([{ ...user, id_site: 'another-site' }]) });
  await expect(service.listUsers(site)).rejects.toMatchObject({ statusCode: 403 });
});

test('a missing site mapping does not issue a remote request', async () => {
  mockSite.findById.mockResolvedValue({});
  await expect(service.listUsers(site)).rejects.toMatchObject({ statusCode: 400 });
  expect(global.fetch).not.toHaveBeenCalled();
});

test('an unavailable or malformed remote response reports a useful retryable error', async () => {
  global.fetch.mockRejectedValue(new Error('unavailable'));
  await expect(service.listUsers(site)).rejects.toMatchObject({ statusCode: 502 });
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({}) });
  await expect(service.listUsers(site)).rejects.toMatchObject({ statusCode: 502 });
});

test('looks up a selected id in the same company and rejects missing selections', async () => {
  await expect(service.getIdentity(site, '42')).resolves.toMatchObject({
    name: user.name,
    email: user.email,
    id: '42',
    externalSiteId: '657126',
  });
  expect(global.fetch.mock.calls[0][0].searchParams.get('user_id')).toBe('42');
  await expect(service.getIdentity(site, '999')).rejects.toMatchObject({ statusCode: 422 });
});
