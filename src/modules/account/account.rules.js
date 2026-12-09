const { isHeadAccount } = require('./account.hierarchy');

/** Validate the effective access configuration, including stored values on partial updates. */
const accountAccessError = (account) => {
  if (account.isAllUser === false && !(account.allowedUsers || []).length && !(account.allowedRoles || []).length) {
    return 'Pilih minimal satu pengguna atau role untuk akun dengan akses terbatas';
  }
  return null;
};

/** Pure lifecycle rules; child existence is checked from both sides of the stored hierarchy by the caller. */
const accountLifecycleError = (
  account,
  { action, hasChildren = false, hasJournal = false, references = '', balance = 0 }
) => {
  const label = `Akun "${account.name}"`;
  if (account.isLocked) return `${label} ter-lock dan tidak dapat ${action}`;
  if (hasChildren || isHeadAccount(account)) return `${label} masih memiliki sub-akun aktif dan tidak dapat ${action}`;
  if (hasJournal) return `${label} memiliki riwayat jurnal transaksi dan tidak dapat ${action}`;
  if (balance !== 0) return `${label} masih memiliki saldo dan tidak dapat ${action}`;
  if (references)
    return `${label} sedang dipakai (${references}) dan tidak dapat ${action}. Ganti akun pada entitas tersebut terlebih dahulu`;
  return null;
};

module.exports = { accountAccessError, accountLifecycleError };
