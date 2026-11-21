const mongoose = require('mongoose');
const httpStatus = require('http-status');
const moment = require('moment-timezone');
const { StockBalance } = require('./stockBalance.model');
const { StockMovement } = require('./stockMovement.model');
const { StockTransfer } = require('./stockTransfer.model');
const { MOVEMENT_LABEL, STOCK_SOURCE } = require('./stock.constant');
const { buildBalanceRows, productsBelowMin, reconcile } = require('./stock.view');
const { buildCard } = require('./stock.card');
const { Product } = require('../product/product.model');
const { Warehouse } = require('../warehouse/warehouse.model');
const { WarehouseMinStock } = require('../warehouse/warehouseMinStock.model');
const { GoodsReceipt } = require('../goodsReceipt/goodsReceipt.model');
const { StockOpname } = require('./stockOpname.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const settingService = require('../setting/setting.service');
const common = require('../purchase/purchase.common');
const { roundMoney } = require('../../utils/money');
const ApiError = require('../../utils/ApiError');

const APP_TIMEZONE = 'Asia/Jakarta';
const oid = (value) => new mongoose.Types.ObjectId(String(value));

/** End of a `YYYY-MM-DD` day in the app's calendar. */
const endOfDay = (date) => moment.tz(date, APP_TIMEZONE).endOf('day').toDate();
const startOfDay = (date) => moment.tz(date, APP_TIMEZONE).startOf('day').toDate();

/**
 * Balances of the site, now (the balance cache) or as of a day (the last movement up to that day of each product
 * in each warehouse, from the ledger).
 * @returns {Promise<Array<{product, warehouse, quantity, value}>>}
 */
const loadBalances = async (site, { asOf, warehouse } = {}) => {
  const filter = { site: oid(site) };
  if (warehouse) filter.warehouse = oid(warehouse);
  if (!asOf) {
    return StockBalance.find(filter).select('product warehouse quantity value').lean();
  }
  const rows = await StockMovement.aggregate([
    { $match: { ...filter, movementDate: { $lte: endOfDay(asOf) } } },
    { $sort: { movementDate: 1, createdAt: 1, _id: 1 } },
    {
      $group: {
        _id: { product: '$product', warehouse: '$warehouse' },
        quantity: { $last: '$runningQty' },
        value: { $last: '$runningValue' },
      },
    },
  ]);
  return rows.map((r) => ({ product: r._id.product, warehouse: r._id.warehouse, quantity: r.quantity, value: r.value }));
};

const productInfo = (product) => ({
  id: String(product._id),
  name: product.name,
  sku: product.sku,
  unit: product.unit ? product.unit.name : null,
});

const loadProducts = async (site, filter) => {
  const docs = await Product.find({ site, deleted: false, ...filter })
    .setOptions({ autopopulate: false })
    .populate({ path: 'unit', select: 'name', options: { autopopulate: false } })
    .select('name sku unit inventoryInfo productCategory')
    .lean();
  return docs;
};

/**
 * Inventory value per inventory account (the account of the product, else the `inventory` mapping), against what the
 * ledger holds on those accounts up to the day.
 */
const getReconciliation = async (site, balances, trackedProducts, asOf, precision) => {
  let fallback = null;
  try {
    fallback = await common.getMappedAccount(site, 'inventory');
  } catch (error) {
    fallback = null;
  }
  const accountOf = new Map(
    trackedProducts.map((p) => [
      String(p._id),
      String((p.inventoryInfo && p.inventoryInfo.inventoryAccount) || fallback || ''),
    ])
  );
  const stockByAccount = new Map();
  balances.forEach((b) => {
    const account = accountOf.get(String(b.product));
    if (account) stockByAccount.set(account, (stockByAccount.get(account) || 0) + b.value);
  });
  // an account that holds stock or is the inventory account of a stocked product
  const accountIds = [...new Set([...accountOf.values()].filter(Boolean))];
  if (accountIds.length === 0) return null;

  const [ledgerRows, accounts] = await Promise.all([
    JournalTransactionDetail.aggregate([
      {
        $match: {
          site: oid(site),
          deleted: false,
          account: { $in: accountIds.map(oid) },
          ...(asOf && { transactionDate: { $lte: endOfDay(asOf) } }),
        },
      },
      {
        $group: {
          _id: '$account',
          debit: { $sum: { $ifNull: ['$debit', 0] } },
          credit: { $sum: { $ifNull: ['$credit', 0] } },
        },
      },
    ]),
    Account.find({ _id: { $in: accountIds }, site })
      .setOptions({ autopopulate: false })
      .select('accountNumber name')
      .lean(),
  ]);
  const ledger = new Map(ledgerRows.map((r) => [String(r._id), r.debit - r.credit]));
  const named = new Map(accounts.map((a) => [String(a._id), a]));
  const result = reconcile(
    accountIds.map((id) => ({
      account: id,
      accountNumber: named.get(id) ? named.get(id).accountNumber : null,
      name: named.get(id) ? named.get(id).name : null,
      stockValue: stockByAccount.get(id) || 0,
      ledgerValue: ledger.get(id) || 0,
    })),
    precision
  );
  return {
    ...result,
    stockValue: roundMoney(result.stockValue, precision),
    ledgerValue: roundMoney(result.ledgerValue, precision),
    accounts: result.accounts.map((a) => ({
      ...a,
      stockValue: roundMoney(a.stockValue, precision),
      ledgerValue: roundMoney(a.ledgerValue, precision),
    })),
  };
};

/**
 * The "Saldo stok" tab: a row per product with its quantity in every warehouse, the average cost over all warehouses
 * and the value, plus the summary cards and whether the total matches the ledger.
 * @param {string} site
 * @param {Object} [query]
 * @param {string} [query.asOf] - `YYYY-MM-DD`, default now
 * @param {string} [query.warehouse] - only this warehouse
 * @param {string} [query.q] - product name or SKU
 */
const getBalances = async (site, { asOf, warehouse, q } = {}) => {
  const [balances, allBalances, precision, warehouses, mins, tracked] = await Promise.all([
    loadBalances(site, { asOf, warehouse }),
    // the reconciliation is over the whole site, whatever warehouse is shown
    warehouse ? loadBalances(site, { asOf }) : null,
    settingService.getDecimalPrecision(site),
    Warehouse.find({ site }).sort({ code: 1 }).select('code name isActive isDefault').lean(),
    WarehouseMinStock.find({ site }).lean(),
    loadProducts(site, { 'inventoryInfo.isTracked': true }),
  ]);
  const siteBalances = allBalances || balances;
  const products = new Map(tracked.map((p) => [String(p._id), productInfo(p)]));
  // a product that is no longer tracked can still hold stock
  const strays = [...new Set(balances.map((b) => String(b.product)))].filter((id) => !products.has(id));
  if (strays.length > 0)
    (await loadProducts(site, { _id: { $in: strays } })).forEach((p) => products.set(String(p._id), productInfo(p)));

  let rows = buildBalanceRows(balances, products);
  if (q) {
    const needle = String(q).toLowerCase();
    rows = rows.filter((r) => `${r.name} ${r.sku || ''}`.toLowerCase().includes(needle));
  }
  const holding = new Set(balances.filter((b) => b.quantity > 0).map((b) => String(b.warehouse)));
  const columns = warehouses
    .filter((w) => w.isActive || holding.has(String(w._id)))
    .map((w) => ({ id: String(w._id), code: w.code, name: w.name, isActive: w.isActive, isDefault: w.isDefault }));

  const below = productsBelowMin(siteBalances, mins);
  const stocked = new Set(siteBalances.filter((b) => b.quantity > 0).map((b) => String(b.product)));
  const totalValue = balances.reduce((sum, b) => sum + b.value, 0);
  const reconciliation = await getReconciliation(site, siteBalances, tracked, asOf, precision);

  return {
    asOf: asOf || moment.tz(APP_TIMEZONE).format('YYYY-MM-DD'),
    precision,
    warehouses: columns,
    rows: rows.map((r) => ({
      ...r,
      avgCost: roundMoney(r.avgCost, precision),
      value: roundMoney(r.value, precision),
    })),
    summary: {
      inventoryValue: roundMoney(totalValue, precision),
      trackedProducts: tracked.length,
      belowMinCount: below.size,
      emptyCount: tracked.filter((p) => !stocked.has(String(p._id))).length,
    },
    reconciliation,
  };
};

/** Document number of the documents that moved stock, by `sourceType`. */
const loadDocumentNumbers = async (site, movements) => {
  const idsOf = (type) => [...new Set(movements.filter((m) => m.sourceType === type).map((m) => String(m.sourceId)))];
  const [receipts, transfers, opnames] = await Promise.all([
    GoodsReceipt.find({ _id: { $in: idsOf(STOCK_SOURCE.RECEIPT) }, site })
      .setOptions({ autopopulate: false })
      .select('transactionNumber')
      .lean(),
    StockTransfer.find({ _id: { $in: idsOf(STOCK_SOURCE.TRANSFER) }, site })
      .select('transactionNumber')
      .lean(),
    StockOpname.find({ _id: { $in: idsOf(STOCK_SOURCE.OPNAME) }, site })
      .select('number')
      .lean(),
  ]);
  const opnameNumbers = opnames.map((o) => ({ _id: o._id, transactionNumber: o.number }));
  return new Map([...receipts, ...transfers, ...opnameNumbers].map((d) => [String(d._id), d.transactionNumber]));
};

const roundBreakdown = (b, precision) => ({
  dpp: roundMoney(b.dpp || 0, precision),
  freight: roundMoney(b.freight || 0, precision),
  vat: roundMoney(b.vat || 0, precision),
});

/**
 * The "Riwayat mutasi" tab, newest first. Quantities in and out are totalled only when one product is chosen:
 * quantities of different products have different units.
 * @param {string} site
 * @param {Object} [query] - startDate, endDate (`YYYY-MM-DD`), product, warehouse, type (a movement type), page, limit
 */
const getMovements = async (site, query = {}) => {
  const filter = { site: oid(site) };
  if (query.product) filter.product = oid(query.product);
  if (query.warehouse) filter.warehouse = oid(query.warehouse);
  if (query.type) filter.type = query.type;
  if (query.startDate || query.endDate) {
    filter.movementDate = {};
    if (query.startDate) filter.movementDate.$gte = startOfDay(query.startDate);
    if (query.endDate) filter.movementDate.$lte = endOfDay(query.endDate);
  }
  const page = query.page || 1;
  const limit = query.limit || 20;

  const [rows, totals, precision] = await Promise.all([
    StockMovement.find(filter)
      .sort({ movementDate: -1, createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    StockMovement.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          inValue: { $sum: { $cond: [{ $gt: ['$quantity', 0] }, '$value', 0] } },
          outValue: { $sum: { $cond: [{ $lt: ['$quantity', 0] }, { $abs: '$value' }, 0] } },
          inQty: { $sum: { $cond: [{ $gt: ['$quantity', 0] }, '$quantity', 0] } },
          outQty: { $sum: { $cond: [{ $lt: ['$quantity', 0] }, { $abs: '$quantity' }, 0] } },
        },
      },
    ]),
    settingService.getDecimalPrecision(site),
  ]);

  const [products, warehouses, numbers] = await Promise.all([
    loadProducts(site, { _id: { $in: [...new Set(rows.map((m) => String(m.product)))] } }),
    Warehouse.find({ site, _id: { $in: [...new Set(rows.map((m) => String(m.warehouse)))] } })
      .select('code name')
      .lean(),
    loadDocumentNumbers(site, rows),
  ]);
  const productOf = new Map(products.map((p) => [String(p._id), productInfo(p)]));
  const warehouseOf = new Map(warehouses.map((w) => [String(w._id), { id: String(w._id), code: w.code, name: w.name }]));

  const total = totals[0] || { count: 0, inValue: 0, outValue: 0, inQty: 0, outQty: 0 };
  return {
    precision,
    page,
    limit,
    totalResults: total.count,
    totalPages: Math.ceil(total.count / limit) || 1,
    results: rows.map((m) => ({
      id: String(m._id),
      date: m.movementDate,
      type: m.type,
      typeLabel: MOVEMENT_LABEL[m.type] || m.type,
      isReversal: !!m.isReversal,
      documentNumber: numbers.get(String(m.sourceId)) || null,
      sourceType: m.sourceType,
      sourceId: String(m.sourceId),
      product: productOf.get(String(m.product)) || { id: String(m.product), name: '-' },
      warehouse: warehouseOf.get(String(m.warehouse)) || { id: String(m.warehouse), name: '-' },
      quantityIn: m.quantity > 0 ? m.quantity : 0,
      quantityOut: m.quantity < 0 ? -m.quantity : 0,
      unitCost: roundMoney(m.unitCost, precision),
      value: roundMoney(Math.abs(m.value), precision),
      journalTransaction: m.journalTransaction ? String(m.journalTransaction) : null,
      // what the cost of an incoming movement is made of (whole quantity), for the tooltip; null before it was recorded
      costBreakdown: m.costBreakdown && m.quantity > 0 ? roundBreakdown(m.costBreakdown, precision) : null,
    })),
    totals: {
      count: total.count,
      inValue: roundMoney(total.inValue, precision),
      outValue: roundMoney(total.outValue, precision),
      ...(query.product && { inQty: total.inQty, outQty: total.outQty }),
    },
  };
};

/**
 * Kartu stok: the movements of one product with the running balance, the opening balance of the period and the totals.
 * @param {Object} query - product (required), warehouse, startDate, endDate (`YYYY-MM-DD`)
 */
const getStockCard = async (site, query) => {
  const [product] = await loadProducts(site, { _id: query.product });
  if (!product) throw new ApiError(httpStatus.NOT_FOUND, 'Produk tidak ditemukan');
  const filter = { site: oid(site), product: oid(query.product) };
  if (query.warehouse) filter.warehouse = oid(query.warehouse);
  const from = query.startDate ? startOfDay(query.startDate) : null;
  const to = query.endDate ? endOfDay(query.endDate) : null;
  if (to) filter.movementDate = { $lte: to };
  const [movements, precision, category] = await Promise.all([
    StockMovement.find(filter).sort({ movementDate: 1, createdAt: 1, _id: 1 }).lean(),
    settingService.getDecimalPrecision(site),
    product.productCategory
      ? mongoose.model('ProductCategory').findById(product.productCategory).select('name').lean()
      : null,
  ]);
  const card = buildCard(movements, { from, to, warehouse: query.warehouse || null });
  const [warehouses, numbers] = await Promise.all([
    Warehouse.find({ site }).select('code name').lean(),
    loadDocumentNumbers(site, movements),
  ]);
  const warehouseOf = new Map(warehouses.map((w) => [String(w._id), { id: String(w._id), code: w.code, name: w.name }]));
  const avg = (b) => (b.quantity > 0 ? roundMoney(b.value / b.quantity, precision) : 0);
  return {
    precision,
    product: { ...productInfo(product), category: category ? category.name : null },
    warehouse: query.warehouse ? warehouseOf.get(String(query.warehouse)) || null : null,
    from: query.startDate || null,
    to: query.endDate || null,
    // transfers between warehouses are not counted when the card covers all warehouses
    transfersExcluded: !query.warehouse,
    opening: { quantity: card.opening.quantity, value: roundMoney(card.opening.value, precision) },
    totalIn: card.totalIn,
    totalOut: card.totalOut,
    closing: { quantity: card.closing.quantity, value: roundMoney(card.closing.value, precision) },
    rows: card.rows.map(({ movement: m, balanceQty, balanceValue }) => ({
      id: String(m._id),
      date: m.movementDate,
      type: m.type,
      typeLabel: MOVEMENT_LABEL[m.type] || m.type,
      isReversal: !!m.isReversal,
      documentNumber: numbers.get(String(m.sourceId)) || null,
      sourceType: m.sourceType,
      sourceId: String(m.sourceId),
      warehouse: warehouseOf.get(String(m.warehouse)) || { id: String(m.warehouse), name: '-' },
      quantityIn: m.quantity > 0 ? m.quantity : 0,
      quantityOut: m.quantity < 0 ? -m.quantity : 0,
      balanceQty,
      unitCost: roundMoney(m.unitCost, precision),
      value: roundMoney(Math.abs(m.value), precision),
      balanceValue: roundMoney(balanceValue, precision),
      avgCost: avg({ quantity: balanceQty, value: balanceValue }),
      journalTransaction: m.journalTransaction ? String(m.journalTransaction) : null,
    })),
  };
};

/** Products that have stock in a warehouse on a day: what a transfer from there can pick. */
const getAvailableStock = async (site, warehouse, date) => {
  const balances = (await loadBalances(site, { asOf: date, warehouse })).filter((b) => b.quantity > 0);
  const products = await loadProducts(site, { _id: { $in: balances.map((b) => b.product) } });
  const productOf = new Map(products.map((p) => [String(p._id), productInfo(p)]));
  return balances
    .map((b) => ({
      productId: String(b.product),
      name: (productOf.get(String(b.product)) || {}).name,
      sku: (productOf.get(String(b.product)) || {}).sku,
      unit: (productOf.get(String(b.product)) || {}).unit,
      quantity: b.quantity,
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
};

module.exports = { loadBalances, getBalances, getMovements, getStockCard, getAvailableStock };
