const MAX_IMPORT_ROWS = 5000;
const HEADER_ROW = 5;

const ASSET_IMPORT = {
  title: 'ASET TETAP',
  sheet: 'Template Aset',
  legacySheets: ['Template Aset Tetap'],
  filename: 'template-impor-aset-tetap.xlsx',
  columns: [
    { key: 'name', title: 'Nama Aset', group: 'IDENTITAS ASET', required: true, maxLength: 255 },
    {
      key: 'recordType',
      title: 'Jenis Pencatatan',
      group: 'IDENTITAS ASET',
      required: true,
      options: ['Saldo awal', 'Perolehan baru'],
    },
    { key: 'categoryName', title: 'Kategori', group: 'IDENTITAS ASET', required: true, maxLength: 255 },
    { key: 'acquisitionDate', title: 'Tanggal Perolehan', group: 'IDENTITAS ASET', type: 'date', required: true },
    { key: 'acquisitionCost', title: 'Nilai Perolehan', group: 'IDENTITAS ASET', type: 'money', required: true },
    {
      key: 'condition',
      title: 'Kondisi (Baru/Bekas)',
      group: 'SPESIFIKASI',
      options: ['Baru', 'Bekas'],
    },
    { key: 'brand', title: 'Merek', group: 'SPESIFIKASI', maxLength: 255 },
    { key: 'modelType', title: 'Tipe / Model', group: 'SPESIFIKASI', aliases: ['Tipe/Model'], maxLength: 255 },
    { key: 'serialNumber', title: 'Nomor Seri', group: 'SPESIFIKASI', maxLength: 255 },
    { key: 'warrantyUntil', title: 'Garansi Sampai', group: 'SPESIFIKASI', type: 'date' },
    { key: 'location', title: 'Lokasi', group: 'LOKASI & VENDOR', required: true, maxLength: 500 },
    { key: 'personInCharge', title: 'Penanggung Jawab', group: 'LOKASI & VENDOR', maxLength: 255 },
    { key: 'vendor', title: 'Vendor', group: 'LOKASI & VENDOR', maxLength: 255 },
    { key: 'tags', title: 'Tag', group: 'LOKASI & VENDOR', multi: true },
    { key: 'notes', title: 'Catatan', group: 'LOKASI & VENDOR', maxLength: 1000 },
    {
      key: 'activate',
      title: 'Aktifkan (Ya/Tidak)',
      group: 'AKUN & PENYUSUTAN',
      options: ['Ya', 'Tidak'],
      defaultValue: 'Ya',
    },
    { key: 'creditAccount', title: 'Dibayar Dari / Terhutang Ke', group: 'AKUN & PENYUSUTAN', type: 'account' },
    { key: 'deprExpenseAccount', title: 'Beban Penyusutan', group: 'AKUN & PENYUSUTAN', type: 'account' },
    {
      key: 'depreciationMethod',
      title: 'Metode Penyusutan',
      group: 'AKUN & PENYUSUTAN',
      options: ['Garis lurus', 'Saldo menurun ganda', 'Tidak disusutkan'],
      defaultValue: 'Garis lurus',
    },
    { key: 'usefulLifeYears', title: 'Masa Manfaat (tahun)', group: 'AKUN & PENYUSUTAN', type: 'number' },
    { key: 'residualValue', title: 'Nilai Sisa', group: 'AKUN & PENYUSUTAN', type: 'money', defaultValue: 0 },
    { key: 'depreciationStart', title: 'Mulai Disusutkan (MM/YYYY)', group: 'AKUN & PENYUSUTAN' },
    { key: 'accumulatedDepreciation', title: 'Akumulasi Penyusutan', group: 'KHUSUS SALDO AWAL', type: 'money' },
    { key: 'recordedDate', title: 'Tanggal Dicatat', group: 'KHUSUS SALDO AWAL', type: 'date' },
  ],
};

module.exports = { ASSET_IMPORT, MAX_IMPORT_ROWS, HEADER_ROW };
