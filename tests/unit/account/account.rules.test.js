const { accountAccessError, accountLifecycleError } = require('../../../src/modules/account/account.rules');
const validation = require('../../../src/modules/account/account.validations');

const account = { name: 'Kas' };
const deletion = (options = {}) => accountLifecycleError(account, { action: 'dihapus', ...options });

test('restricted accounts need at least one user or role', () => {
  expect(accountAccessError({ isAllUser: false })).toMatch(/minimal satu/);
  expect(accountAccessError({ isAllUser: false, allowedRoles: ['r'] })).toBeNull();
  expect(accountAccessError({ isAllUser: false, allowedUsers: ['u'] })).toBeNull();
  expect(accountAccessError({ isAllUser: true })).toBeNull();
});

test('lifecycle rejects children, journals, raw nonzero balances and active references', () => {
  expect(deletion({ hasChildren: true })).toMatch(/sub-akun aktif/);
  expect(deletion({ hasJournal: true })).toMatch(/riwayat jurnal/);
  expect(deletion({ balance: 0.0001 })).toMatch(/saldo/);
  expect(deletion({ references: 'Kontak: "Pelanggan A" (diarsipkan)' })).toMatch(/Pelanggan A.*diarsipkan/);
  expect(accountLifecycleError({ ...account, isLocked: true }, { action: 'diarsipkan' })).toMatch(/ter-lock/);
  expect(deletion()).toBeNull();
});

test('blank names and empty bulk delete are rejected before mongoose', () => {
  const created = validation.createAccount.body.validate({ name: '   ', accountNumber: '1-19000' });
  expect(created.error.message).toMatch(/Nama akun wajib diisi/);
  expect(validation.updateAccount.body.validate({ name: '   ' }).error).toBeDefined();
  expect(validation.deleteAccount.body.validate({ accountIds: [] }).error).toBeDefined();
});
