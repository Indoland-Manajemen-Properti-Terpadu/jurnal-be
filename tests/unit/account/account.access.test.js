const { canUserAccessAccount } = require('../../../src/modules/account/account.access');

describe('canUserAccessAccount', () => {
  test('an all-user account is open to anyone', () => {
    expect(canUserAccessAccount({ isAllUser: true }, 'u1', [])).toBe(true);
  });

  test('a restricted account is hidden from users and roles that are not listed', () => {
    const account = { isAllUser: false, allowedUsers: ['u2'], allowedRoles: ['r2'] };
    expect(canUserAccessAccount(account, 'u1', ['r1'])).toBe(false);
  });

  test('a listed user or a user with a listed role can see it', () => {
    const account = { isAllUser: false, allowedUsers: ['u2'], allowedRoles: ['r2'] };
    expect(canUserAccessAccount(account, 'u2', [])).toBe(true);
    expect(canUserAccessAccount(account, 'u1', ['r2'])).toBe(true);
  });

  test('populated documents compare by id', () => {
    const account = { isAllUser: false, allowedUsers: [{ _id: 'u2' }], allowedRoles: [] };
    expect(canUserAccessAccount(account, 'u2', [])).toBe(true);
  });
});
