const { NUMBER_TYPE_CATALOG, GROUP_LABEL } = require('../setting/setting.numberTypes');

const SCOPE = [
  { value: 'barang', label: 'Barang (PO)' },
  { value: 'jasa', label: 'Jasa (SPK)' },
  { value: 'both', label: 'Barang & jasa' },
];
const ADVANCE = [
  { value: 'none', label: 'Tidak ada' },
  { value: 'partial', label: 'Sebagian (uang muka %)' },
  { value: 'full', label: 'Penuh (100% di muka)' },
];
const SPLIT = [
  { value: 'none', label: 'Sekali tagih' },
  { value: 'terms', label: 'Termin / milestone' },
  { value: 'periods', label: 'Berulang per periode' },
];
const DUE_FROM = [
  { value: 'receipt', label: 'Tanggal penerimaan (FPB / BAPP)' },
  { value: 'invoice', label: 'Tanggal faktur vendor' },
];
const dueFromLabel = (value) => (value === 'invoice' ? 'faktur' : 'penerimaan');
const periodOptions = [
  { value: 'bulan', label: 'Bulanan' },
  { value: 'triwulan', label: 'Triwulan' },
  { value: 'semester', label: 'Semesteran' },
  { value: 'tahun', label: 'Tahunan' },
];
const DOC_TYPES = Object.entries(GROUP_LABEL).map(([group, label]) => ({
  group: label,
  items: NUMBER_TYPE_CATALOG.filter((entry) => entry.group === group).map((entry) => ({
    value: entry.type,
    label: { invoice: 'Faktur penjualan', transaction: 'Transaksi jurnal' }[entry.type] || entry.label,
  })),
}));
// Preserve the prototype's order: Umum, Penjualan, Pembelian, Stok dan gudang.
DOC_TYPES.sort(
  (a, b) =>
    ['Umum', 'Penjualan', 'Pembelian', 'Stok dan gudang'].indexOf(a.group) -
    ['Umum', 'Penjualan', 'Pembelian', 'Stok dan gudang'].indexOf(b.group)
);
const rupiah = (value) => `Rp ${value.toLocaleString('id-ID')}`;
const CREDIT_METHOD = 'Kredit Pelanggan';
const MAX_FEE = 1000000000;
const sameName = (a, b) => String(a).trim().toLocaleLowerCase('id-ID') === String(b).trim().toLocaleLowerCase('id-ID');

module.exports = {
  DOC_TYPES,
  periodOptions,
  ADVANCE,
  DUE_FROM,
  dueFromLabel,
  SCOPE,
  SPLIT,
  rupiah,
  CREDIT_METHOD,
  MAX_FEE,
  sameName,
};
