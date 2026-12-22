const { MAX_UNIT_PRICE } = require('../product/product.rules');
const { PRODUCT_ACCOUNT_RULES } = require('../product/product.accounts');
const { isHeadAccount } = require('../account/account.hierarchy');

const MAX_IMPORT_ROWS = 5000;
const HEADER_ROW = 5;
const text = (key, title, options = {}) => ({ key, path: key, title, ...options });
const flag = (key, title, path, defaultValue = false) =>
  text(key, title, { path, type: 'boolean', defaultValue, options: ['Ya', 'Tidak'] });
const reference = (key, title, path, source) => text(key, title, { path, source });
const price = (key, title, path) => text(key, title, { path, type: 'money', max: MAX_UNIT_PRICE });

const DEFINITIONS = {
  PRODUCT: {
    title: 'PRODUCT',
    label: 'Produk',
    sheet: 'Product Template',
    filename: 'product-import-template.xlsx',
    columns: [
      text('name', 'Product Name', { required: true, aliases: ['Nama Produk'] }),
      text('sku', 'SKU', { maxLength: 100 }),
      text('productType', 'Product Type', { type: 'productType', options: ['Barang', 'Jasa'], defaultValue: 'goods' }),
      reference('productCategory', 'Product Category', 'productCategory', 'categories'),
      reference('unit', 'Unit', 'unit', 'units'),
      text('external_code', 'External Code'),
      flag('isPurchased', 'Is Purchased', 'buyingInfo.isPurchased'),
      price('purchasePrice', 'Purchase Price', 'buyingInfo.unitPrice'),
      reference('purchaseAccount', 'Purchase Account', 'buyingInfo.purchaseAccount', 'purchase'),
      reference('purchaseTax', 'Purchase Tax', 'buyingInfo.purchaseTax', 'taxes'),
      reference('accountPayable', 'Account Payable', 'buyingInfo.accountPayable', 'payable'),
      flag('isSold', 'Is Sold', 'sellingInfo.isSold'),
      price('salesPrice', 'Sales Price', 'sellingInfo.unitPrice'),
      reference('salesAccount', 'Sales Account', 'sellingInfo.salesAccount', 'sales'),
      reference('salesTax', 'Sales Tax', 'sellingInfo.salesTax', 'taxes'),
      reference('accountReceivable', 'Account Receivable', 'sellingInfo.accountReceivable', 'receivable'),
      flag('isTracked', 'Track Inventory', 'inventoryInfo.isTracked'),
      reference('inventoryAccount', 'Inventory Account', 'inventoryInfo.inventoryAccount', 'inventory'),
      text('minStock', 'Minimum Stock', { path: 'inventoryInfo.minStock', type: 'number', defaultValue: 0 }),
    ],
    groups: [
      { from: 1, to: 6, title: 'STEP 1: PRODUCT' },
      { from: 7, to: 11, title: 'STEP 2: PURCHASE' },
      { from: 12, to: 16, title: 'STEP 3: SALES' },
      { from: 17, to: 19, title: 'STEP 4: INVENTORY' },
    ],
  },
  PRODUCT_CATEGORY: {
    title: 'PRODUCT CATEGORY',
    label: 'Kategori produk',
    sheet: 'Product Category Template',
    filename: 'product-category-import-template.xlsx',
    columns: [
      text('name', 'Category Name', { required: true, aliases: ['Nama Kategori'] }),
      text('description', 'Description', { aliases: ['Keterangan', 'Deskripsi'] }),
      flag('isActive', 'Is Active', 'isActive', true),
    ],
  },
  UNIT: {
    title: 'PRODUCT UNIT',
    label: 'Satuan produk',
    sheet: 'Unit Template',
    filename: 'unit-import-template.xlsx',
    columns: [
      text('name', 'Unit Name', { required: true, aliases: ['Nama Satuan'] }),
      text('description', 'Description', { aliases: ['Keterangan', 'Deskripsi'] }),
    ],
  },
};

/** Values shown in a dropdown and accepted by import, scoped by the caller to the current site. */
const referenceOptions = (column, context) => {
  if (['categories', 'units', 'taxes'].includes(column.source)) {
    return (context[column.source] || [])
      .filter((item) => !item.deleted && item.isActive !== false)
      .map((item) => ({ value: item.name, id: String(item._id) }));
  }
  const categories = column.source === 'payable' ? ['AP'] : PRODUCT_ACCOUNT_RULES[column.source]?.categories;
  return (context.accounts || [])
    .filter(
      (account) =>
        !account.deleted &&
        !account.isArchived &&
        !isHeadAccount(account) &&
        categories?.includes(account.category?.categoryID)
    )
    .map((account) => ({ value: account.accountNumber, id: String(account._id) }));
};

module.exports = { DEFINITIONS, MAX_IMPORT_ROWS, HEADER_ROW, referenceOptions };
