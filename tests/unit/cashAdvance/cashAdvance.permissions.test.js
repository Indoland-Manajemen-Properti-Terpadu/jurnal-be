const { MENU } = require('../../../src/constant/roles');
const { verificationPermissions } = require('../../../src/modules/cashAdvance/cashAdvance.permissions');

const permission = (menuId, update) => ({
  menu: { menuId },
  create: false,
  read: true,
  update,
  delete: false,
});

const actor = (id, permissions = []) => ({
  _id: id,
  role: 'user',
  accessRole: [],
  mergedPermissions: permissions,
});

describe('Cash Advance verification permissions', () => {
  test('a requester with Cash Advance update access can verify only their own document', () => {
    const requester = actor('user-1', [permission(MENU.CASH_ADVANCE, true)]);

    expect(verificationPermissions({ requester: 'user-1' }, requester)).toEqual({
      canVerify: true,
      canReturn: false,
    });
    expect(verificationPermissions({ requester: 'user-2' }, requester)).toEqual({
      canVerify: false,
      canReturn: false,
    });
  });

  test('a requester without Cash Advance update access cannot self-verify', () => {
    const requester = actor('user-1', [permission(MENU.CASH_ADVANCE, false)]);

    expect(verificationPermissions({ requester: 'user-1' }, requester)).toEqual({
      canVerify: false,
      canReturn: false,
    });
  });

  test('matches the requester and actor by MongoDB id value rather than object identity', () => {
    const objectId = (value) => ({ toString: () => value });
    const requester = actor(objectId('user-1'), [permission(MENU.CASH_ADVANCE, true)]);

    expect(verificationPermissions({ requester: objectId('user-1') }, requester)).toEqual({
      canVerify: true,
      canReturn: false,
    });
  });

  test('an approval verifier may verify and return other requesters documents', () => {
    const verifier = actor('user-2', [permission(MENU.CASH_ADVANCE_APPROVAL, true)]);

    expect(verificationPermissions({ requester: 'user-1' }, verifier)).toEqual({
      canVerify: true,
      canReturn: true,
    });
  });

  test('a requester with approval permission may verify but still cannot return their own document', () => {
    const requester = actor('user-1', [permission(MENU.CASH_ADVANCE_APPROVAL, true)]);

    expect(verificationPermissions({ requester: 'user-1' }, requester)).toEqual({
      canVerify: true,
      canReturn: false,
    });
  });

  test('an unrestricted actor may verify documents outside the requesters scope', () => {
    const admin = { _id: 'admin', role: 'superadmin', accessRole: [], mergedPermissions: [] };

    expect(verificationPermissions({ requester: 'user-1' }, admin)).toEqual({
      canVerify: true,
      canReturn: true,
    });
  });
});
