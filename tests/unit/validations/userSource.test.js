jest.mock('../../../src/models', () => ({ AccessRole: {} }));
const validation = require('../../../src/validations/user.validation');

test('manual users require a valid name, email and password', async () => {
  await expect(validation.createUserSite.body.validateAsync({})).rejects.toThrow();
  await expect(
    validation.createUserSite.body.validateAsync({ name: 'Aldi', email: 'invalid', password: 'Password1' })
  ).rejects.toThrow();
  await expect(
    validation.createUserSite.body.validateAsync({ name: 'Aldi', email: 'aldi@example.com', password: 'Password1' })
  ).resolves.toMatchObject({ source: 'manual' });
});

test('ProApps selection requires an id and strips stale manual name and email', async () => {
  await expect(validation.createUserSite.body.validateAsync({ source: 'proapps' })).rejects.toThrow();
  const body = await validation.createUserSite.body.validateAsync({
    source: 'proapps',
    proapps_user_id: '42',
    name: 'Stale name',
    email: 'stale@example.test',
    accessRole: [],
  });
  expect(body).toEqual({ source: 'proapps', proapps_user_id: '42', accessRole: [] });
});

test('manual selection strips stale selected ids and cannot inject internal link or role fields', async () => {
  const manual = { source: 'manual', name: 'Manual', email: 'manual@example.com', password: 'Password1' };
  await expect(validation.createUserSite.body.validateAsync({ ...manual, proapps_user_id: '42' })).resolves.toEqual(manual);
  await expect(validation.createUserSite.body.validateAsync({ ...manual, proapps_linked: true })).rejects.toThrow();
  await expect(validation.createUserSite.body.validateAsync({ ...manual, role: 'superadmin' })).rejects.toThrow();
});

test('updates accept explicit linking and unlinking but never raw external identity fields', async () => {
  await expect(
    validation.updateUserSite.body.validateAsync({ source: 'proapps', proapps_user_id: '42' })
  ).resolves.toBeDefined();
  await expect(
    validation.updateUserSite.body.validateAsync({ source: 'manual', name: 'Manual', email: 'manual@example.com' })
  ).resolves.toBeDefined();
  await expect(validation.updateUserSite.body.validateAsync({ external_user_id: '42' })).rejects.toThrow();
});
