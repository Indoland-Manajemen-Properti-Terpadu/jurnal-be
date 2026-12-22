const { roundMoney } = require('../../utils/money');
const { productTypeViolation } = require('../product/product.rules');
const productValidation = require('../product/product.validations');
const categoryValidation = require('../productCategory/productCategory.validations');
const unitValidation = require('../unit/unit.validations');
const { referenceOptions } = require('./productImport.columns');

const SCHEMAS = {
  PRODUCT: productValidation.createProduct.body,
  PRODUCT_CATEGORY: categoryValidation.createProductCategory.body,
  UNIT: unitValidation.createUnit.body,
};
const cellText = (value) => String(value ?? '').trim();
const keyOf = (value) => cellText(value).toLowerCase();
const setPath = (target, path, value) => {
  const keys = path.split('.');
  const last = keys.pop();
  const parent = keys.reduce((obj, key) => {
    // Paths come only from the fixed column definitions.
    // eslint-disable-next-line no-param-reassign
    if (!obj[key]) obj[key] = {};
    return obj[key];
  }, target);
  parent[last] = value;
};

/** Inspect all rows without any database writes. Keep raw prices in payloads and round display values only. */
const inspectRows = (kind, definition, rows, context, precision) => {
  const indexes = new Map();
  definition.columns
    .filter((column) => column.source)
    .forEach((column) => {
      const index = new Map();
      referenceOptions(column, context).forEach((option) => {
        const key = keyOf(option.value);
        index.set(key, [...(index.get(key) || []), option.id]);
      });
      indexes.set(column.key, index);
    });
  const uniqueFields = kind === 'PRODUCT' ? ['name', 'sku'] : ['name'];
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
  return rows.map((row) => {
    const errors = [...row.errors];
    const payload = {};
    const values = {};
    const fail = (field, message) => errors.push({ field, message });
    definition.columns.forEach((column) => {
      const raw = cellText(row.values[column.key]);
      let value = raw || null;
      values[column.key] = raw;
      if (column.type === 'boolean') {
        const lookup = { ya: true, yes: true, true: true, 1: true, tidak: false, no: false, false: false, 0: false };
        value = raw ? lookup[keyOf(raw)] : column.defaultValue;
        if (value === undefined) fail(column.key, 'Pilih Ya atau Tidak.');
        if (typeof value === 'boolean') values[column.key] = value ? 'Ya' : 'Tidak';
      } else if (column.type === 'productType') {
        value = raw ? { barang: 'goods', jasa: 'service', goods: 'goods', service: 'service' }[keyOf(raw)] : 'goods';
        if (!value) fail(column.key, 'Pilih Barang atau Jasa.');
        if (value === 'goods') values[column.key] = 'Barang';
        if (value === 'service') values[column.key] = 'Jasa';
      } else if (['money', 'number'].includes(column.type)) {
        value = raw ? Number(raw) : column.defaultValue ?? null;
        if (raw && (!/^\d+[.]?\d*$/.test(raw) || !Number.isFinite(value) || value < 0))
          fail(column.key, 'Isi angka nol atau positif tanpa pemisah ribuan (contoh 1000.25).');
        if (column.max !== undefined && value > column.max) fail(column.key, 'Harga melebihi batas yang diizinkan.');
        values[column.key] = value ?? '';
        if (value !== null && column.type === 'money') values[column.key] = roundMoney(value, precision);
      } else if (column.source && raw) {
        const matches = indexes.get(column.key).get(keyOf(raw)) || [];
        if (matches.length !== 1)
          fail(
            column.key,
            matches.length
              ? 'Nama referensi tidak unik. Perbaiki data master terlebih dahulu.'
              : 'Pilihan tidak ditemukan atau tidak dapat digunakan pada site ini.'
          );
        value = matches.length === 1 ? matches[0] : null;
      }
      setPath(payload, column.path, value);
      if (uniqueFields.includes(column.key) && raw) {
        if (existing.get(column.key).has(keyOf(raw))) fail(column.key, `${column.title} sudah terdaftar pada site ini.`);
        if (counts.get(column.key).get(keyOf(raw)) > 1) fail(column.key, `${column.title} berulang dalam file.`);
      }
    });
    const validated = SCHEMAS[kind].validate(payload, { abortEarly: false });
    if (validated.error) {
      validated.error.details.forEach((detail) => {
        const column = definition.columns.find((item) => item.path === detail.path.join('.'));
        fail(column?.key || detail.path[0], detail.message);
      });
    }
    if (kind === 'PRODUCT') {
      const violation = productTypeViolation(payload);
      if (violation) fail('isTracked', violation);
    }
    return { rowNumber: row.rowNumber, values, errors, payload: validated.value };
  });
};

module.exports = { inspectRows };
