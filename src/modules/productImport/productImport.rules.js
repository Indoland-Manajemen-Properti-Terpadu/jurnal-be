/* eslint-disable no-param-reassign */
const { roundMoney } = require('../../utils/money');
const productValidation = require('../product/product.validations');
const categoryValidation = require('../productCategory/productCategory.validations');
const unitValidation = require('../unit/unit.validations');
const warehouseValidation = require('../warehouse/warehouse.validations');
const contactValidation = require('../contact/contact.validations');
const { getIdentityError, getNpwpError, normalizeBankAccounts } = require('../contact/contact.rules');
const { nextCode } = require('../warehouse/warehouse.rules');
const { referenceOptions, columnsOf, REGIONS } = require('./productImport.columns');
const { priceInputError } = require('./productImport.price');
const { parseProductTags, tagKey } = require('../product/product.tags');

const SCHEMAS = {
  PRODUCT: productValidation.createProduct.body,
  PRODUCT_CATEGORY: categoryValidation.createProductCategory.body,
  UNIT: unitValidation.createUnit.body,
  WAREHOUSE: warehouseValidation.createWarehouse.body,
  CONTACT: contactValidation.createContact.body,
};
const cellText = (value) => String(value ?? '').trim();
const keyOf = (value) => cellText(value).toLowerCase();
const contactKey = (name, email) => JSON.stringify([keyOf(name), keyOf(email)]);
const setPath = (target, path, value) => {
  const keys = path.split('.');
  let parent = target;
  keys.slice(0, -1).forEach((key, index) => {
    if (!parent[key]) parent[key] = /^\d+$/.test(keys[index + 1]) ? [] : {};
    parent = parent[key];
  });
  parent[keys[keys.length - 1]] = value;
};

const checkProduct = (payload, raw, fail, hasError) => {
  const sold = payload.sellingInfo.isSold;
  const purchased = payload.buyingInfo.isPurchased;
  const tracked = payload.inventoryInfo.isTracked ?? payload.productType === 'goods';
  payload.inventoryInfo.isTracked = tracked;
  if (!sold && !purchased) fail('isSold', 'Minimal salah satu Dijual atau Dibeli harus Ya.');
  if (payload.productType === 'service' && tracked) fail('isTracked', 'Produk Jasa tidak boleh dilacak stoknya.');
  const requireField = (field, value, condition) => {
    if (!value) fail(field, `Wajib diisi bila ${condition} = Ya.`);
  };
  if (sold) {
    if (raw.salesUnit === undefined) payload.sellingInfo.unit = payload.sellingInfo.unit || payload.unit;
    // A filled price cell already rejected for its format keeps only that message, not "wajib diisi".
    if (!cellText(raw.salesPrice)) requireField('salesPrice', false, 'Dijual');
    else if (!hasError('salesPrice') && !(payload.sellingInfo.unitPrice > 0))
      fail('salesPrice', 'Harga Jual harus lebih dari 0 bila Dijual = Ya.');
    requireField('salesUnit', payload.sellingInfo.unit, 'Dijual');
    requireField('salesAccount', payload.sellingInfo.salesAccount, 'Dijual');
    requireField('accountReceivable', payload.sellingInfo.accountReceivable, 'Dijual');
  }
  if (purchased) {
    if (raw.purchaseUnit === undefined) payload.buyingInfo.unit = payload.buyingInfo.unit || payload.unit;
    payload.buyingInfo.unitPrice = payload.buyingInfo.unitPrice ?? 0;
    requireField('purchaseUnit', payload.buyingInfo.unit, 'Dibeli');
    requireField('purchaseAccount', payload.buyingInfo.purchaseAccount, 'Dibeli');
  }
  [
    [sold, ['salesPrice', 'salesUnit', 'salesTax', 'salesAccount', 'accountReceivable'], 'Dijual'],
    [purchased, ['purchasePrice', 'purchaseUnit', 'purchaseTax', 'purchaseAccount', 'accountPayable'], 'Dibeli'],
    [tracked, ['unit', 'inventoryAccount', 'minStock'], 'Lacak Stok'],
  ].forEach(([enabled, fields, label]) => {
    if (!enabled)
      fields.forEach((field) => {
        const value = cellText(raw[field]);
        if (value && !(['salesPrice', 'purchasePrice', 'minStock'].includes(field) && Number(value) === 0))
          fail(field, `Kosongkan karena ${label} = Tidak.`);
      });
  });
  if (tracked) {
    payload.unit = payload.unit || payload.buyingInfo.unit || payload.sellingInfo.unit;
    requireField('unit', payload.unit, 'Lacak Stok');
    requireField('inventoryAccount', payload.inventoryInfo.inventoryAccount, 'Lacak Stok');
  } else payload.unit = null;
};

const checkContact = (payload, raw, context, fail) => {
  if (raw.importError) fail('importError', String(raw.importError));
  const identityError = getIdentityError(payload.identity);
  if (identityError) fail('identityNumber', identityError);
  const npwpError = getNpwpError(payload.npwp);
  if (npwpError) fail('npwp', npwpError);
  try {
    normalizeBankAccounts(payload.bankAccounts);
  } catch (error) {
    // One bank account per row: point at the missing column, without the "Rekening 1:" list prefix of the form.
    const field = { 'Bank Name': 'bankName', 'Bank Account Number': 'bankNumber', 'Bank Account Holder': 'bankHolder' };
    fail(field[error.field] || 'bankName', `${error.message.replace(/^Rekening \d+: /, '')}.`);
    payload.bankAccounts = [];
  }
  ['billing', 'shipping'].forEach((prefix) => {
    const { detail } = payload.addresses[prefix];
    if (detail.city) {
      const provinces = Object.entries(REGIONS)
        .filter(([, names]) => names.some((name) => keyOf(name) === keyOf(detail.city)))
        .map(([name]) => name);
      if (detail.province && !provinces.includes(detail.province))
        fail(`${prefix}City`, 'Kota / Kabupaten tidak sesuai dengan provinsi.');
      if (!detail.province && provinces.length === 1) [detail.province] = provinces;
      if (!detail.province && provinces.length > 1)
        fail(`${prefix}Province`, 'Isi provinsi untuk membedakan kota yang bernama sama.');
    }
  });
  const same =
    raw.shippingSameAsBilling === undefined
      ? ['shippingAddress', 'shippingProvince', 'shippingCity', 'shippingZip'].every((key) => !cellText(raw[key]))
      : payload.addresses.shipping.isSameAsBilling;
  payload.addresses.shipping.isSameAsBilling = same;
  if (same)
    payload.addresses.shipping = {
      ...payload.addresses.billing,
      detail: { ...payload.addresses.billing.detail },
      isSameAsBilling: true,
    };
  ['arAccount', 'apAccount'].forEach((key) => {
    if (!payload.mappingAccount[key] && context.defaults?.[key]) {
      const column = { source: key === 'arAccount' ? 'receivable' : 'payable' };
      const id = String(context.defaults[key]);
      if (!referenceOptions(column, context).some((option) => option.id === id))
        fail(key, 'Mapping akun default tidak dapat dipakai. Perbaiki pengaturan mapping akun.');
      else payload.mappingAccount[key] = id;
    }
  });
};

/** Pure, site-scoped batch validation. Prices stay raw in payloads; only preview values are rounded. */
const inspectRows = (kind, definition, rows, context, precision) => {
  const columns = columnsOf(definition);
  const indexes = new Map();
  columns
    .filter((column) => column.source)
    .forEach((column) => {
      const index = new Map();
      referenceOptions(column, context).forEach((option) => {
        [option.value, ...(option.aliases || [])].forEach((alias) => {
          const key = keyOf(alias);
          index.set(key, [...new Set([...(index.get(key) || []), option.id])]);
        });
      });
      indexes.set(column.key, index);
    });
  const uniqueFields = { CONTACT: [], PRODUCT: ['name', 'sku'], WAREHOUSE: ['name', 'code'] }[kind] || ['name'];
  const existing = new Map(
    uniqueFields.map((field) => [field, new Set((context.existing || []).map((item) => keyOf(item[field])).filter(Boolean))])
  );
  const counts = new Map(
    uniqueFields.map((field) => [
      field,
      rows.reduce((map, row) => {
        const key = keyOf(row.values[field]);
        if (key) map.set(key, (map.get(key) || 0) + 1);
        return map;
      }, new Map()),
    ])
  );
  const contactCounts = new Map();
  const existingContacts = new Set(
    (context.existing || []).flatMap((item) => (item.emails || []).map((email) => contactKey(item.displayName, email)))
  );
  rows.forEach((row) => {
    cellText(row.values.email)
      .split(',')
      .map(cellText)
      .filter(Boolean)
      .forEach((email) => {
        const key = contactKey(row.values.displayName, email);
        contactCounts.set(key, (contactCounts.get(key) || 0) + 1);
      });
  });
  const codes = [...(context.codes || []), ...rows.map((row) => cellText(row.values.code).toUpperCase()).filter(Boolean)];
  const defaultCount = rows.filter((row) => ['ya', 'yes', 'true', '1'].includes(keyOf(row.values.isDefault))).length;
  return rows.map((row) => {
    const errors = [...(row.errors || [])];
    const payload = {};
    const values = {};
    const fail = (field, message) => {
      if (!errors.some((error) => error.field === field && error.message === message)) errors.push({ field, message });
    };
    columns.forEach((column) => {
      if (definition.legacyColumns?.includes(column) && row.values[column.key] === undefined) return;
      const raw = cellText(row.values[column.key]);
      let value = raw || null;
      values[column.key] = raw;
      if (column.required && !raw) fail(column.key, `${column.title} wajib diisi.`);
      if (column.maxLength && raw.length > column.maxLength) fail(column.key, `Maksimal ${column.maxLength} karakter.`);
      if (column.type === 'boolean') {
        const lookup = { ya: true, yes: true, true: true, 1: true, tidak: false, no: false, false: false, 0: false };
        value = raw ? lookup[keyOf(raw)] : column.defaultValue;
        if (raw && value === undefined) fail(column.key, 'Pilih Ya atau Tidak.');
        if (typeof value === 'boolean') values[column.key] = value ? 'Ya' : 'Tidak';
      } else if (column.type === 'productType') {
        value = { barang: 'goods', jasa: 'service', goods: 'goods', service: 'service' }[keyOf(raw)];
        if (raw && !value) fail(column.key, 'Pilih Barang atau Jasa.');
        values[column.key] = { goods: 'Barang', service: 'Jasa' }[value] || raw;
      } else if (['money', 'number'].includes(column.type)) {
        const error = column.type === 'money' ? priceInputError(row.values[column.key]) : null;
        value = error ? null : raw && Number(raw);
        if (!raw) value = column.defaultValue ?? null;
        if (error) fail(column.key, error);
        else if (column.type === 'number' && raw && (!/^\d+[.]?\d*$/.test(raw) || !Number.isFinite(value) || value < 0))
          fail(column.key, 'Isi angka nol atau positif tanpa pemisah ribuan (contoh 1000.25).');
        if (column.max !== undefined && value > column.max) fail(column.key, `Maksimal ${column.max}.`);
        if (column.integer && !Number.isInteger(value)) fail(column.key, 'Isi bilangan bulat.');
        values[column.key] = error ? raw : value ?? '';
        if (!error && column.type === 'money' && Number.isFinite(value)) values[column.key] = roundMoney(value, precision);
      } else if (column.type === 'tagNames') {
        // Same names as the product form: duplicates are dropped, an existing tag keeps its own spelling.
        const existingTags = new Map(
          referenceOptions(column, context).map((option) => [tagKey(option.value), option.value])
        );
        const names = [
          ...new Map(
            raw
              .split(',')
              .map(cellText)
              .filter(Boolean)
              .map((name) => [tagKey(name), name])
          ).values(),
        ];
        try {
          value = parseProductTags(names.map((name) => existingTags.get(tagKey(name)) || name));
        } catch (error) {
          fail(column.key, error.message);
          value = [];
        }
        values[column.key] = value.join(', ');
      } else if (column.source) {
        const parts = column.multi ? raw.split(',').map(cellText).filter(Boolean) : [raw].filter(Boolean);
        const ids = parts
          .map((part) => {
            const matches = indexes.get(column.key).get(keyOf(part)) || [];
            if (matches.length !== 1)
              fail(
                column.key,
                matches.length
                  ? `Referensi "${part}" tidak unik. Gunakan label lengkap atau perbaiki data master.`
                  : `Pilihan "${part}" tidak ditemukan atau tidak dapat dipakai pada site ini.`
              );
            return matches.length === 1 ? matches[0] : null;
          })
          .filter(Boolean);
        value = column.multi ? [...new Set(ids)] : ids[0] || null;
        // Cities may occur in several provinces; resolve against the separately supplied province.
        if (column.source === 'cities' && raw) {
          const city = referenceOptions(column, context).find((option) => keyOf(option.value) === keyOf(raw));
          if (city) value = city.id;
        }
      } else if (column.type === 'email') {
        value = raw ? raw.split(',').map(cellText).filter(Boolean) : [];
      } else if (column.options) {
        value = raw ? column.options.find((option) => keyOf(option) === keyOf(raw)) : column.defaultValue || null;
        if (raw && !value) fail(column.key, `Pilih ${column.options.join(', ')}.`);
      }
      if (column.digits && raw) {
        value = raw.replace(/[\s.()+-]/g, '');
        if (!/^\d+$/.test(value) || value.length > column.digits)
          fail(
            column.key,
            column.digitsMessage ||
              `Isi digit angka${Number.isFinite(column.digits) ? ` maksimal ${column.digits} digit` : ''}.`
          );
        values[column.key] = value;
      }
      if (kind === 'WAREHOUSE' && column.key === 'code') {
        value = raw.toUpperCase();
        if (raw && !/^[A-Z0-9-]+$/.test(value)) fail('code', 'Kode hanya boleh berisi huruf, angka, dan tanda hubung.');
        if (!raw) {
          value = nextCode(codes);
          codes.push(value);
        }
        values.code = value;
      }
      if (value !== undefined && !column.ignorePayload) setPath(payload, column.path, value);
      if (uniqueFields.includes(column.key) && raw) {
        if (existing.get(column.key).has(keyOf(raw))) fail(column.key, `${column.title} sudah terdaftar pada site ini.`);
        if (counts.get(column.key).get(keyOf(raw)) > 1) fail(column.key, `${column.title} berulang dalam file.`);
      }
    });
    if (kind === 'PRODUCT') {
      checkProduct(payload, row.values, fail, (field) => errors.some((error) => error.field === field));
      values.isTracked = payload.inventoryInfo.isTracked ? 'Ya' : 'Tidak';
    }
    if (kind === 'WAREHOUSE') {
      if (defaultCount > 1 && payload.isDefault) fail('isDefault', 'Maksimal satu gudang utama per file.');
      if (payload.phone && !/^[\d\s+-]+$/.test(payload.phone))
        fail('phone', 'Telepon hanya boleh berisi angka, spasi, +, dan -.');
    }
    if (kind === 'CONTACT') {
      const keys = payload.emails.map((email) => contactKey(payload.displayName, email));
      if (keys.some((key) => existingContacts.has(key))) fail('email', 'Kombinasi nama tampilan dan email sudah terdaftar.');
      if (keys.some((key) => contactCounts.get(key) > 1))
        fail('email', 'Kombinasi nama tampilan dan email berulang dalam file.');
      checkContact(payload, row.values, context, fail);
    }
    const validated = SCHEMAS[kind].validate(payload, { abortEarly: false });
    if (validated.error) {
      // A column already explained by the checks above keeps that message instead of a second, generic schema one.
      const reported = new Set(errors.map((error) => error.field));
      validated.error.details.forEach((detail) => {
        const path = detail.path.join('.');
        const column =
          columns.find((item) => item.path === path || (kind === 'CONTACT' && path.startsWith(`${item.path}.`))) ||
          columns.find((item) => item.path?.startsWith(`${path}.`));
        const field = column?.key || detail.path[0];
        if (reported.has(field)) return;
        // Schema labels are API keys; show the template column title instead.
        const label = detail.context?.label;
        const message =
          column && label && label === path ? detail.message.replace(/^"?[\w.[\]]+"?/, column.title) : detail.message;
        fail(field, message);
      });
    }
    return { rowNumber: row.rowNumber, values, errors, payload: validated.value };
  });
};
module.exports = { inspectRows };
