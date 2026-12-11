const { mergeApprovalGrants } = require('../../../src/modules/approval/approval.grants');

const menu = (menuId) => ({ menuId, name: menuId });
const perm = (menuId, rights = {}) => ({
  menu: menu(menuId),
  create: false,
  read: false,
  update: false,
  delete: false,
  ...rights,
});
const menuOf = new Map(['JP-PURCH', 'JP-PURCH-APR-PO', 'JP-SALES'].map((id) => [id, menu(id)]));
const of = (list, menuId) => list.find((p) => p.menu.menuId === menuId);

describe('mergeApprovalGrants', () => {
  test('adds read and update on a menu the user has no right on', () => {
    const result = mergeApprovalGrants([], [{ menuId: 'JP-PURCH-APR-PO', read: true, update: true }], menuOf);
    expect(of(result, 'JP-PURCH-APR-PO')).toMatchObject({ read: true, update: true, create: false, delete: false });
  });

  test('raises rights on a menu the user already has, and never lowers one', () => {
    const permissions = [perm('JP-PURCH', { read: false, update: true, create: true, delete: true })];
    const result = mergeApprovalGrants(permissions, [{ menuId: 'JP-PURCH', read: true, update: false }], menuOf);
    expect(of(result, 'JP-PURCH')).toMatchObject({ read: true, update: true, create: true, delete: true });
  });

  test('a grant never gives create or delete', () => {
    const result = mergeApprovalGrants(
      [],
      [{ menuId: 'JP-PURCH', read: true, update: true, create: true, delete: true }],
      menuOf
    );
    expect(of(result, 'JP-PURCH')).toMatchObject({ create: false, delete: false });
  });

  test('leaves the other permissions as they are and does not change the input', () => {
    const permissions = [perm('JP-SALES', { read: true })];
    const result = mergeApprovalGrants(permissions, [{ menuId: 'JP-PURCH', read: true }], menuOf);
    expect(of(result, 'JP-SALES')).toMatchObject({ read: true });
    expect(permissions).toHaveLength(1);
    expect(result).toHaveLength(2);
  });

  test('a grant without any right does nothing', () => {
    expect(mergeApprovalGrants([], [{ menuId: 'JP-PURCH', read: false, update: false }], menuOf)).toEqual([]);
  });

  test('a menu that is not in the catalog cannot be granted', () => {
    expect(mergeApprovalGrants([], [{ menuId: 'JP-UNKNOWN', read: true, update: true }], menuOf)).toEqual([]);
  });

  test('several grants for the same menu add up', () => {
    const result = mergeApprovalGrants(
      [],
      [
        { menuId: 'JP-PURCH', read: true, update: false },
        { menuId: 'JP-PURCH', read: false, update: true },
      ],
      menuOf
    );
    expect(of(result, 'JP-PURCH')).toMatchObject({ read: true, update: true });
  });
});
