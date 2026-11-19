/** Pure check of the accounts an invoice line needs to post its journal (no mongoose). */

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Lines that would make a journal but lack the receivable or revenue account: the line's own account, else the
 * default mapping. A line worth nothing makes no journal.
 * @param {Array<{amount?: number, taxAmount?: number, accountReceivable?, salesAccount?}>} items
 * @param {{receivable?, revenue?}} defaults - accounts of the `accounts_receivable` and `sales_revenue` mappings
 * @returns {Array<{index: number, receivable: boolean, revenue: boolean}>} `receivable`/`revenue` are true when missing
 */
const itemsMissingAccounts = (items, defaults) =>
  items
    .map((item, index) => ({
      index,
      worth: (item.amount || 0) + (item.taxAmount || 0) > 0,
      receivable: !(idOf(item.accountReceivable) || idOf(defaults.receivable)),
      revenue: !(idOf(item.salesAccount) || idOf(defaults.revenue)),
    }))
    .filter((row) => row.worth && (row.receivable || row.revenue))
    .map(({ index, receivable, revenue }) => ({ index, receivable, revenue }));

/** Message (Indonesian) that names the mappings to set and the lines concerned. */
const missingAccountsMessage = (missing) => {
  const names = [];
  if (missing.some((m) => m.receivable)) names.push('"Piutang Usaha" (accounts_receivable)');
  if (missing.some((m) => m.revenue)) names.push('"Pendapatan Penjualan" (sales_revenue)');
  const lines = missing.map((m) => `baris ${m.index + 1}`).join(', ');
  return `Akun pemetaan ${names.join(
    ' dan '
  )} belum diatur dan produk pada ${lines} tidak punya akun sendiri, sehingga jurnal faktur tidak bisa dibuat`;
};

module.exports = { itemsMissingAccounts, missingAccountsMessage };
