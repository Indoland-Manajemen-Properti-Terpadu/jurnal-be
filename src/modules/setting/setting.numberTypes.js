/**
 * The document types that have a number format (Settings > Number format), for the form that lists them: what each is
 * called, the default number a site gets without a format of its own, and the format the site has set (pure, unit tested).
 */
const {
  PURCHASE_NUMBER_TYPES,
  SALE_NUMBER_TYPES,
  STOCK_NUMBER_TYPES,
  DEFAULT_NUMBER_PREFIX,
} = require('../purchase/purchase.constant');
const { formatDefaultNumber, MONTHLY_NUMBER_TYPES } = require('../purchase/purchaseNumber.format');

const GROUP_LABEL = { sale: 'Penjualan', purchase: 'Pembelian', stock: 'Stok dan gudang', general: 'Umum' };

const LABEL = {
  invoice: 'Faktur dan pembayaran penjualan',
  transaction: 'Transaksi umum',
  saleQuote: 'Penawaran penjualan',
  saleOrder: 'Pesanan penjualan',
  saleReturn: 'Retur penjualan',
  purchaseRequest: 'Permintaan pembelian (FPPBJ)',
  purchaseOrder: 'Purchase order (PO)',
  workOrder: 'Surat perintah kerja (SPK)',
  goodsReceipt: 'Penerimaan barang (FPB)',
  serviceAcceptance: 'Berita acara penerimaan jasa (BAPP)',
  bill: 'Faktur vendor',
  paymentRequest: 'Payment request',
  paymentVoucher: 'Payment voucher (PV)',
  purchaseReturn: 'Retur pembelian',
  stockTransfer: 'Perpindahan stok',
  stockOpname: 'Stok opname',
  stockOpening: 'Stok awal',
};

/** Every type a number format can be made for, in the order the form lists them. */
const NUMBER_TYPE_CATALOG = [
  ...['invoice', 'transaction'].map((type) => ({ type, group: 'general' })),
  ...SALE_NUMBER_TYPES.map((type) => ({ type, group: 'sale' })),
  ...PURCHASE_NUMBER_TYPES.map((type) => ({ type, group: 'purchase' })),
  ...STOCK_NUMBER_TYPES.map((type) => ({ type, group: 'stock' })),
].map((entry) => ({ ...entry, label: LABEL[entry.type] || entry.type }));

/** The type names, for the validation of the number format routes. */
const NUMBER_TYPES = NUMBER_TYPE_CATALOG.map((entry) => entry.type);

/** What a format gives for its current number: prefix, 5 digits, suffix. */
const formatNumber = (format) =>
  `${format.prefix || ''}${String(format.currentNumber || 1).padStart(5, '0')}${format.suffix || ''}`;

/**
 * @param {Array<Object>} formats - the number formats of the site (`type`, `prefix`, `suffix`, `status`, `startNumber`,
 *   `currentNumber`, `id` or `_id`)
 * @param {Date} [now]
 * @returns {Array<Object>} one entry per type: `type`, `label`, `group`, `groupLabel`, `defaultPrefix`, `defaultExample`,
 *   `restartsEvery` (`MONTH`, `YEAR` or null), `hasDefault`, `format` (the active one of the site, or null), `formatCount`
 */
const numberTypesOf = (formats, now = new Date()) => {
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return NUMBER_TYPE_CATALOG.map(({ type, label, group }) => {
    const own = (formats || []).filter((f) => f.type === type);
    const active = own.find((f) => f.status === 'active') || null;
    const hasDefault = !!DEFAULT_NUMBER_PREFIX[type];
    let restartsEvery = null;
    if (hasDefault) restartsEvery = MONTHLY_NUMBER_TYPES.includes(type) ? 'MONTH' : 'YEAR';
    return {
      type,
      label,
      group,
      groupLabel: GROUP_LABEL[group],
      // `invoice` and `transaction` have no default: a site without a format cannot create them
      hasDefault,
      defaultPrefix: hasDefault ? DEFAULT_NUMBER_PREFIX[type] : null,
      defaultExample: hasDefault ? formatDefaultNumber(type, year, month, 1) : null,
      restartsEvery,
      formatCount: own.length,
      format: active
        ? {
            id: String(active.id || active._id),
            prefix: active.prefix || '',
            suffix: active.suffix || '',
            status: active.status,
            startNumber: active.startNumber,
            currentNumber: active.currentNumber,
            nextNumber: formatNumber(active),
          }
        : null,
    };
  });
};

module.exports = { NUMBER_TYPE_CATALOG, NUMBER_TYPES, GROUP_LABEL, numberTypesOf, formatNumber };
