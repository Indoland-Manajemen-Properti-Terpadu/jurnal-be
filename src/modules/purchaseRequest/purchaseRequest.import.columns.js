const column = (key, title, group, options = {}) => ({ key, title, group, width: 24, ...options });

const DEFINITION = {
  rejectAllFormulas: true,
  sheet: 'Template Permintaan',
  filename: 'template-impor-permintaan-pembelian.xlsx',
  columns: [
    column('purpose', 'Keperluan', 'INFORMASI PERMINTAAN', { required: true, max: 1000 }),
    column('transactionDate', 'Tanggal Permintaan', 'INFORMASI PERMINTAAN', { required: true }),
    column('requiredDate', 'Dibutuhkan Pada', 'INFORMASI PERMINTAAN', { required: true }),
    column('deliveryWarehouse', 'Lokasi Kirim', 'INFORMASI PERMINTAAN', { source: 'warehouses' }),
    column('memo', 'Catatan', 'INFORMASI PERMINTAAN', { max: 2000 }),
    column('product', 'Barang / Jasa', 'BARANG ATAU JASA', { required: true, source: 'products' }),
    column('specification', 'Spesifikasi', 'BARANG ATAU JASA', { max: 1000 }),
    column('quantity', 'Qty', 'BARANG ATAU JASA', { required: true }),
    column('unit', 'Satuan', 'BARANG ATAU JASA', { source: 'units' }),
    column('iomNumber', 'Nomor Memo', 'MEMO', { max: 100 }),
    column('iomDate', 'Tanggal Memo', 'MEMO'),
  ],
};

module.exports = { DEFINITION };
