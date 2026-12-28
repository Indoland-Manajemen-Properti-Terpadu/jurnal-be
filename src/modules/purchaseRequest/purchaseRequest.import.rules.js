const moment = require('moment-timezone');
const XLSX = require('xlsx');
const { DEFINITION } = require('./purchaseRequest.import.columns');

const text = (value) => String(value ?? '').trim();
const keyOf = (value) => text(value).replace(/\s+/g, ' ').toLowerCase();
const idOf = (value) => String(value?._id || value?.id || value || '');

/** Accept unambiguous calendar dates and Excel date cells, without timezone-dependent day shifts. */
const dateOf = (value) => {
  if (typeof value === 'number') {
    const date = XLSX.SSF.parse_date_code(value);
    if (!date || value < 1 || Math.floor(value) === 60) return null;
    return moment.utc([date.y, date.m - 1, date.d]).format('YYYY-MM-DD');
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const date = moment.utc(text(value), ['YYYY-MM-DD', 'DD/MM/YYYY'], true);
  return date.isValid() ? date.format('YYYY-MM-DD') : null;
};

const storedDate = (value) => (value ? moment.tz(value, 'Asia/Jakarta').format('YYYY-MM-DD') : '');

/** Compare business contents, ignoring numbering, status, actor and item order. */
const contentKey = (request) =>
  JSON.stringify([
    keyOf(request.purpose),
    storedDate(request.transactionDate),
    storedDate(request.requiredDate),
    idOf(request.deliveryWarehouseId ?? request.deliveryWarehouse),
    text(request.memo),
    text(request.iom?.number),
    storedDate(request.iom?.date),
    (request.items || [])
      .map((item) =>
        JSON.stringify([
          idOf(item.product),
          item.kind || 'GOODS',
          item.product ? '' : keyOf(item.description),
          keyOf(item.specification),
          Number(item.quantity),
          idOf(item.unit),
        ])
      )
      .sort(),
  ]);

const labelOf = (source, item) => {
  if (source === 'products') return `${item.sku || idOf(item)} · ${item.name}`;
  if (source === 'warehouses') return `${item.code} · ${item.name}`;
  return item.name;
};

/** Resolve labels, stable codes or unique names; ambiguous references must be selected by their full label. */
const resolve = (source, value, context) => {
  const key = keyOf(value);
  const matches = (context[source] || []).filter((item) =>
    [labelOf(source, item), item.name, item.sku, item.code, idOf(item)].filter(Boolean).some((name) => keyOf(name) === key)
  );
  return matches.length === 1 ? matches[0] : null;
};

/** Validate every row, group request headers, and attach all failures to original worksheet row numbers. */
const inspectRows = (rows, context, today = moment.tz('Asia/Jakarta').format('YYYY-MM-DD')) => {
  const groups = new Map();
  const inspected = rows.map((row) => ({ ...row, values: { ...row.values }, errors: [...row.errors] }));
  inspected.forEach((row) => {
    const { values, errors } = row;
    const error = (field, message) => errors.push({ field, message });
    DEFINITION.columns.forEach((column) => {
      if (column.required && !text(values[column.key])) error(column.key, `${column.title} wajib diisi.`);
      if (column.max && text(values[column.key]).length > column.max)
        error(column.key, `${column.title} maksimal ${column.max} karakter.`);
      if (/^=/.test(text(values[column.key]))) error(column.key, 'Gunakan nilai, bukan rumus Excel.');
    });
    const transactionDate = dateOf(values.transactionDate);
    const requiredDate = dateOf(values.requiredDate);
    const iomDate = text(values.iomDate) ? dateOf(values.iomDate) : null;
    if (!transactionDate) error('transactionDate', 'Tanggal Permintaan harus berupa tanggal YYYY-MM-DD atau DD/MM/YYYY.');
    if (!requiredDate) error('requiredDate', 'Dibutuhkan Pada harus berupa tanggal YYYY-MM-DD atau DD/MM/YYYY.');
    if (text(values.iomDate) && !iomDate) error('iomDate', 'Tanggal Memo tidak valid.');
    if (transactionDate && transactionDate > today)
      error('transactionDate', 'Tanggal Permintaan tidak boleh setelah hari ini.');
    if (requiredDate && transactionDate && requiredDate < transactionDate)
      error('requiredDate', 'Dibutuhkan Pada tidak boleh sebelum Tanggal Permintaan.');
    if (iomDate && transactionDate && iomDate > transactionDate)
      error('iomDate', 'Tanggal Memo tidak boleh setelah Tanggal Permintaan.');
    if (transactionDate) values.transactionDate = transactionDate;
    if (requiredDate) values.requiredDate = requiredDate;
    if (iomDate) values.iomDate = iomDate;
    const product = resolve('products', values.product, context);
    if (!product) error('product', 'Barang / Jasa tidak ditemukan atau namanya tidak unik. Pilih dari referensi.');
    const unit = text(values.unit)
      ? resolve('units', values.unit, context)
      : (context.units || []).find((item) => idOf(item) === idOf(product?.buyingInfo?.unit || product?.unit));
    if (text(values.unit) && !unit) error('unit', 'Satuan tidak ditemukan atau namanya tidak unik.');
    const rawQty = values.quantity;
    const parts = text(rawQty).split('.');
    const validNumber =
      typeof rawQty === 'number' ||
      (parts.length <= 2 &&
        parts.every((part) => /^\d+$/.test(part)) &&
        !(parts.length === 2 && parts[0].length <= 3 && parts[1].length === 3));
    const quantity = Number(rawQty);
    if (!validNumber || !Number.isFinite(quantity) || quantity < 1)
      error('quantity', 'Qty minimal 1. Gunakan titik desimal tanpa pemisah ribuan (contoh 1000 atau 1.5).');
    const groupKey = JSON.stringify([keyOf(values.purpose), transactionDate, requiredDate]);
    if (!groups.has(groupKey)) {
      groups.set(groupKey, {
        rows: [],
        header: {},
        payload: { purpose: text(values.purpose), transactionDate, requiredDate, items: [] },
      });
    }
    const group = groups.get(groupKey);
    group.rows.push(row);
    ['deliveryWarehouse', 'memo', 'iomNumber', 'iomDate'].forEach((field) => {
      if (!text(values[field])) return;
      let normalized = text(values[field]);
      if (field === 'deliveryWarehouse') {
        const warehouse = resolve('warehouses', values[field], context);
        if (!warehouse) error(field, 'Lokasi Kirim tidak ditemukan atau tidak aktif.');
        normalized = warehouse ? idOf(warehouse) : normalized;
      }
      if (field === 'iomDate') normalized = iomDate;
      if (group.rows.length > 1 && group.header[field] === undefined) {
        error(field, 'Isi informasi ini di baris pertama permintaan.');
      } else if (group.header[field] !== undefined && group.header[field] !== normalized) {
        error(field, 'Nilainya berbeda dengan baris pertama permintaan.');
      } else group.header[field] = normalized;
    });
    group.payload.items.push({
      product: product ? idOf(product) : null,
      kind: product?.productType === 'service' ? 'SERVICE' : 'GOODS',
      description: product?.name || '',
      specification: text(values.specification),
      quantity,
      unit: unit ? idOf(unit) : null,
    });
  });
  const existing = new Set(
    (context.existing || []).filter((request) => !request.deleted && request.status !== 'CANCELLED').map(contentKey)
  );
  const seen = new Set();
  groups.forEach((group) => {
    const { payload, header } = group;
    const goods = payload.items.some((item) => item.kind === 'GOODS');
    payload.deliveryWarehouseId = goods
      ? header.deliveryWarehouse || idOf((context.warehouses || []).find((item) => item.isDefault)) || null
      : null;
    payload.memo = header.memo || '';
    payload.iom = { number: header.iomNumber || '', date: header.iomDate || null };
    const items = new Map();
    payload.items.forEach((item, index) => {
      const itemKey = JSON.stringify([item.product, keyOf(item.specification)]);
      if (items.has(itemKey)) {
        [items.get(itemKey), index].forEach((i) =>
          group.rows[i].errors.push({ field: 'product', message: 'Barang dengan spesifikasi yang sama ditulis dua kali.' })
        );
      } else items.set(itemKey, index);
    });
    const duplicate = existing.has(contentKey(payload)) || seen.has(contentKey(payload));
    group.rows.forEach((row) => {
      if (goods && !payload.deliveryWarehouseId)
        row.errors.push({ field: 'deliveryWarehouse', message: 'Gudang utama belum tersedia. Pilih Lokasi Kirim.' });
      if (duplicate)
        row.errors.push({ field: 'purpose', message: 'Permintaan dengan isi yang sama sudah ada dan belum dibatalkan.' });
    });
    seen.add(contentKey(payload));
  });
  return { rows: inspected, groups: [...groups.values()].map(({ payload }) => payload) };
};

module.exports = { inspectRows, contentKey, dateOf, labelOf };
