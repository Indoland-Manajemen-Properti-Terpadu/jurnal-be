const { Product } = require('../product/product.model');
const { Tax } = require('../tax/tax.model');
const common = require('./purchase.common');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Accounts of the lines of a receipt or a bill. For each item:
 *   - a line with its own `account` (shipping, or a bill line typed without a product) goes to that account;
 *   - a stocked product (`inventoryInfo.isTracked`) goes to its inventory account, else `inventory`;
 *   - any other item goes to the purchase account of its product, else `purchase_cogs`;
 *   - the tax goes to the purchase account of its tax, else `purchase_tax` (only when the item has tax).
 * The same rule serves the receipt (accrual) and the bill, so the bill clears what the receipt accrued on the
 * same account.
 * @param {Array<{product, account, tax, taxAmount: number}>} items
 * @param {string} site
 * @param {ClientSession} [session]
 * @returns {Promise<Array<{expenseAccount, taxAccount, isInventory: boolean}>>} in the order of `items`
 * @throws {ApiError} 400 when an account mapping has no account yet
 */
const resolveItemAccounts = async (items, site, session) => {
  const productIds = items.map((i) => idOf(i.product)).filter(Boolean);
  const taxIds = items.map((i) => idOf(i.tax)).filter(Boolean);
  const [products, taxes] = await Promise.all([
    Product.find({ _id: { $in: productIds }, site })
      .setOptions({ autopopulate: false })
      .session(session || null),
    Tax.find({ _id: { $in: taxIds }, site })
      .setOptions({ autopopulate: false })
      .session(session || null),
  ]);
  const productOf = new Map(products.map((p) => [String(p._id), p]));
  const taxOf = new Map(taxes.map((t) => [String(t._id), t]));

  const cache = new Map();
  const mapped = async (key) => {
    if (!cache.has(key)) cache.set(key, await common.getMappedAccount(site, key));
    return cache.get(key);
  };

  const result = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const item of items) {
    const product = productOf.get(String(idOf(item.product)));
    const tax = taxOf.get(String(idOf(item.tax)));
    const isInventory = !!(product && product.inventoryInfo && product.inventoryInfo.isTracked);

    let expenseAccount;
    if (idOf(item.account)) {
      expenseAccount = idOf(item.account);
    } else if (isInventory) {
      // eslint-disable-next-line no-await-in-loop
      expenseAccount = idOf(product.inventoryInfo.inventoryAccount) || (await mapped('inventory'));
    } else {
      const purchaseAccount = idOf(product && product.buyingInfo && product.buyingInfo.purchaseAccount);
      // eslint-disable-next-line no-await-in-loop
      expenseAccount = purchaseAccount || (await mapped('purchase_cogs'));
    }
    const needsTaxAccount = item.taxAmount > 0;
    // eslint-disable-next-line no-await-in-loop
    const taxAccount = needsTaxAccount ? idOf(tax && tax.purchaseAccount) || (await mapped('purchase_tax')) : null;
    result.push({ expenseAccount, taxAccount, isInventory: isInventory && !idOf(item.account) });
  }
  return result;
};

module.exports = { resolveItemAccounts };
