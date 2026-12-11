const httpStatus = require('http-status');
const menuAccess = require('../../../src/middlewares/menuAccess');
const ApiError = require('../../../src/utils/ApiError');

const run = (user, menuId = 'JP-SALES', method = 'read') => {
  const next = jest.fn();
  menuAccess(menuId, method)({ user }, {}, next);
  return next;
};

describe('menuAccess middleware', () => {
  test('calls next exactly once with 403 when permission is missing', () => {
    const next = run({ role: 'user', mergedPermissions: [] });
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBeInstanceOf(ApiError);
    expect(next.mock.calls[0][0].statusCode).toBe(httpStatus.FORBIDDEN);
  });

  test('denies when the method flag is false', () => {
    const next = run({ role: 'user', mergedPermissions: [{ menu: { menuId: 'JP-SALES' }, read: false, create: true }] });
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBeInstanceOf(ApiError);
  });

  test('denies instead of crashing when mergedPermissions is undefined', () => {
    const next = run({ role: 'user' });
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0].statusCode).toBe(httpStatus.FORBIDDEN);
  });

  test('allows when the permission matches', () => {
    const next = run({ role: 'user', mergedPermissions: [{ menu: { menuId: 'JP-SALES' }, read: true }] });
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
  });

  test('allows superadmin and the API principal', () => {
    expect(run({ role: 'superadmin' })).toHaveBeenCalledWith();
    expect(run({ role: 'api', isApiToken: true, mergedPermissions: [] })).toHaveBeenCalledWith();
  });

  test('any() allows when one of the menus matches and denies otherwise', () => {
    const user = { role: 'user', mergedPermissions: [{ menu: { menuId: 'JP-SETT-CT' }, read: true }] };
    const allowed = jest.fn();
    menuAccess.any(['JP-SETT-UM', 'JP-SETT-CT'], 'read')({ user }, {}, allowed);
    expect(allowed).toHaveBeenCalledWith();

    const denied = jest.fn();
    menuAccess.any(['JP-SETT-UM'], 'read')({ user }, {}, denied);
    expect(denied.mock.calls[0][0].statusCode).toBe(httpStatus.FORBIDDEN);
  });

  test('exposes the required menu for the route permission check', () => {
    expect(menuAccess('JP-SALES', 'read').menuAccess).toEqual({ menuIds: ['JP-SALES'], method: 'read' });
  });
});
