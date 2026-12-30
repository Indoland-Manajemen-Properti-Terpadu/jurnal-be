const { createTemplateWorkbook } = require('../productImport/productImport.template');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');

const { readRows } = require('../productImport/productImport.file');

const columns = ['Tanggal', 'Gudang', 'Produk', 'Jumlah', 'Harga per Satuan'].map((title, i) => ({
  title,
  key: ['date', 'warehouse', 'product', 'quantity', 'unitCost'][i],
  required: true,
}));
const sheet = 'Template Stok Awal';
const day = (v) => moment.tz(v, 'Asia/Jakarta').format('YYYY-MM-DD');
function dateOf(raw) {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw < 2958466)
    return moment.utc('1899-12-30').add(raw, 'days').format('YYYY-MM-DD');
  const d = moment.utc(String(raw).trim(), ['YYYY-MM-DD', 'DD/MM/YYYY', 'DD-MM-YYYY'], true);
  return d.isValid() ? d.format('YYYY-MM-DD') : '';
}
async function template({ warehouses, products, precision }) {
  const rules = [
    'Tanggal DD/MM/YYYY atau YYYY-MM-DD sebelum transaksi pertama, dalam periode terbuka dan tidak melewati hari ini.',
    'Pilih nama gudang aktif atau isi kode gudang.',
    'Pilih nama unik barang yang dilacak atau isi SKU. Satu kali per gudang.',
    'Jumlah positif tanpa pemisah ribuan atau rumus. Gunakan titik untuk desimal.',
    'Harga positif tanpa pemisah ribuan atau rumus. Gunakan titik untuk desimal.',
  ];
  const book = createTemplateWorkbook(
    {
      sheet,
      title: 'STOK AWAL',
      intro:
        'Isi mulai baris 6. Kolom (*) wajib. Satu baris = satu produk di satu gudang. Lihat lembar petunjuk, referensi gudang, dan referensi produk.',
      columns: columns.map((c, i) => ({
        ...c,
        group: i < 2 ? 'GUDANG' : 'BARANG',
        width: [18, 30, 40, 16, 22][i],
        rule: rules[i],
        type: i === 4 ? 'money' : 'text',
        ...[
          {},
          {
            source: 'openingWarehouses',
            ref: { sheet: 'Referensi Gudang', label: 'Gudang', extra: [{ label: 'Kode', key: 'code' }] },
          },
          {
            source: 'openingProducts',
            ref: {
              sheet: 'Referensi Produk',
              label: 'Produk',
              extra: [
                { label: 'SKU', key: 'sku' },
                { label: 'Satuan', key: 'unitName' },
              ],
            },
          },
        ][i],
      })),
      notes: [
        ['Dokumen', 'Baris dengan gudang dan tanggal yang sama menjadi satu dokumen.'],
        ['Persetujuan', 'Stok baru bertambah setelah disetujui.'],
        ['Saldo Awal', 'Periksa saldo akun persediaan agar nilai tidak tercatat dua kali.'],
      ],
      referenceNote: 'Unduh ulang setelah mengubah gudang atau produk.',
      examples: warehouses
        .slice(0, 2)
        .map((w) => [moment.tz('Asia/Jakarta').format('DD/MM/YYYY') + ' | ' + w.name, products[0]?.name, '2 × 22500']),
    },
    { openingWarehouses: warehouses, openingProducts: products.map((p) => ({ ...p, unitName: p.unit?.name })) },
    precision
  );
  const ws = book.getWorksheet(sheet);
  [26, 30, 12, 24, 32].forEach((height, i) => {
    ws.getRow(i + 1).height = height;
  });
  const guide = book.getWorksheet('Petunjuk Pengisian');
  guide.getCell('B13').value = 'Gunakan CSV UTF-8 dengan lima nama kolom yang sama pada baris pertama.';
  guide.getCell('C4').value = moment.tz('Asia/Jakarta').format('DD/MM/YYYY');
  guide.getCell('C7').value = '2';
  return book.xlsx.writeBuffer();
}
function lookup(items, key) {
  const map = new Map();
  items.forEach((item) =>
    [item.name, item[key], item._id].filter(Boolean).forEach((v) => {
      const k = String(v).trim().toLowerCase();
      map.set(k, map.has(k) && map.get(k) !== item ? null : item);
    })
  );
  return (v) => map.get(String(v).trim().toLowerCase());
}
function parse(bytes, name, options) {
  if (!/\.(xlsx|csv)$/i.test(name)) throw new ApiError(400, 'Gunakan berkas .xlsx atau .csv.');
  const rows = readRows(bytes, name, { columns, sheet, rejectAllFormulas: true, strictWidth: true });
  const warehouse = lookup(options.warehouses, 'code');
  const product = lookup(options.products, 'sku');
  const groups = new Map();
  const seen = new Set();
  rows.forEach((row) => {
    const v = row.values;
    const fail = (field, message) => row.errors.push({ field, message });
    const w = warehouse(v.warehouse);
    const p = product(v.product);
    const date = dateOf(v.date);
    if (!date) fail('date', 'Tanggal tidak valid.');
    if (!w) fail('warehouse', 'Gunakan kode gudang aktif.');
    if (!p) fail('product', 'Gunakan SKU produk barang yang dilacak.');
    ['unitCost', 'quantity'].forEach((k) => {
      const raw = String(v[k]).trim();
      if (
        !/^\d+$|^\d+\.\d{1,4}$/.test(raw) ||
        !(Number(raw) > 0) ||
        (typeof v[k] === 'string' && /^[1-9]\d{0,2}\.\d{3}$/.test(raw))
      )
        fail(k, 'Gunakan angka positif tanpa pemisah ribuan atau rumus.');
    });
    if (!w || !p || !date) return;
    const key = `${w._id}-${p._id}`;
    if (seen.has(key)) fail('product', 'Produk ganda untuk gudang yang sama.');
    seen.add(key);
    const groupKey = `${w._id}-${date}`;
    if (!groups.has(groupKey)) groups.set(groupKey, { warehouse: String(w._id), date, lines: [], rows: [] });
    const group = groups.get(groupKey);
    group.lines.push({ product: String(p._id), quantity: Number(v.quantity), unitCost: Number(v.unitCost) });
    group.rows.push(row);
    v.date = date;
  });
  return { rows, groups: [...groups.values()] };
}
module.exports = { template, parse, columns, day, dateOf };
