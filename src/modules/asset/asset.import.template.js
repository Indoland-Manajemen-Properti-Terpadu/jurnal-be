const { createTemplateWorkbook } = require('../productImport/productImport.template');
const { ASSET_IMPORT, MAX_IMPORT_ROWS, HEADER_ROW } = require('./asset.import.columns');
const { accountLabel } = require('./asset.import.rules');
const { ASSET_CATEGORIES, accumulatedAccountNumber } = require('./asset.import.categories');
const { DEFAULT_PETTY_CASH_ACCOUNT_NUMBERS, DEFAULT_CLEARING_ACCOUNT_NUMBERS } = require('../account/account.simple');

const uniqueOptions = (values) =>
  [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));

const definitionFor = (context) => {
  const accountOptions = (predicate) => uniqueOptions(context.accounts.filter(predicate).map(accountLabel));
  const accountByNumber = new Map(context.accounts.map((account) => [String(account.accountNumber), account]));
  const availableCategories = ASSET_CATEGORIES.filter((category) => {
    const assetAccount = accountByNumber.get(category.assetAccount);
    const accumAccount = accountByNumber.get(accumulatedAccountNumber(category));
    return (
      String(assetAccount?.category?.categoryID || '') === 'AT' && String(accumAccount?.category?.categoryID || '') === 'DA'
    );
  });
  const categoryOptions = availableCategories.map((category) => category.name);
  const vendorOptions = uniqueOptions(context.vendors.map((contact) => contact.displayName));
  const tagOptions = uniqueOptions(context.tags.map((tag) => tag.name));
  const options = {
    recordType: ['Saldo awal', 'Perolehan baru'],
    categoryName: categoryOptions,
    condition: ['Baru', 'Bekas', 'Diperbarui'],
    vendor: vendorOptions,
    tags: tagOptions,
    activate: ['Ya', 'Tidak'],
    creditAccount: accountOptions(
      (account) =>
        ['KB', 'AP'].includes(String(account.category?.categoryID || '')) &&
        !DEFAULT_PETTY_CASH_ACCOUNT_NUMBERS.includes(String(account.accountNumber)) &&
        !DEFAULT_CLEARING_ACCOUNT_NUMBERS.includes(String(account.accountNumber))
    ),
    deprExpenseAccount: accountOptions(
      (account) => String(account.category?.categoryID || '') === 'BOP' && String(account.accountNumber).startsWith('6-500')
    ),
    depreciationMethod: ['Garis lurus', 'Saldo menurun ganda', 'Tidak disusutkan'],
  };
  return {
    ...ASSET_IMPORT,
    intro: 'Impor aset lama dan aset perolehan baru dalam satu file. Isi data mulai baris 6; jangan ubah judul kolom.',
    howTo:
      'Satu baris untuk satu aset. Tanggal gunakan DD/MM/YYYY, nilai IDR bilangan bulat tanpa Rp atau pemisah ribuan, dan mulai disusutkan gunakan MM/YYYY. Sel kosong memakai nilai bawaan yang dijelaskan pada Petunjuk.',
    result:
      'Preview menghitung nilai perolehan, akumulasi, nilai buku, dan penyusutan catch-up. Semua baris harus valid sebelum aset disimpan. File yang sama hanya dapat diimpor satu kali.',
    referenceNote:
      'Daftar kategori, pemasok, tag, dan akun di template diambil dari data site aktif saat template dibuat. Akun aset dan pasangan akumulasi serta masa manfaat mengikuti kategori. Untuk Kendaraan dan Media promosi, pilih Beban Penyusutan karena belum ada akun bawaan.',
    notes: [
      [
        'Saldo awal',
        'Isi Akumulasi Penyusutan (boleh 0) dan Tanggal Dicatat. Lawan jurnal memakai Ekuitas Saldo Awal.',
        'Aset lama',
      ],
      [
        'Perolehan baru',
        'Pilih akun pada Dibayar Dari / Terhutang Ke. Jangan masukkan aset yang sudah terbentuk otomatis dari faktur pembelian.',
        'Aset baru',
      ],
      ['Aktifkan', 'Ya membuat jurnal dan memulai penyusutan; Tidak membuat aset pending tanpa jurnal.', 'Ya / Tidak'],
      [
        'Nilai',
        'Gunakan bilangan bulat IDR. Rumus Excel, nilai mata uang berformat teks, atau pemisah ribuan ditolak.',
        'Contoh: 12500000',
      ],
      [
        'Penyusutan',
        'Masa manfaat kosong mengikuti kategori; masa manfaat 1–40 tahun. Nilai sisa kosong menjadi 0 dan harus lebih kecil dari nilai perolehan. Mulai penyusutan kosong mengikuti batas tanggal 15.',
        'MM/YYYY',
      ],
      [
        'Akun',
        'Akun aset dan pasangan akun akumulasi mengikuti kategori. Beban penyusutan mengikuti kategori bila tersedia; wajib dipilih untuk Kendaraan dan Media promosi. Akun lawan perolehan wajib diisi.',
        'Akun aktif',
      ],
    ],
    examples: [
      ['Mesin produksi', 'Saldo awal', 'Mesin & genset'],
      ['Kendaraan operasional', 'Perolehan baru', 'Kendaraan'],
    ],
    columns: ASSET_IMPORT.columns.map((column) => {
      const dynamicOptions = options[column.key];
      let columnOptions = dynamicOptions;
      if (!columnOptions?.length) columnOptions = column.options;
      return {
        ...column,
        options: columnOptions?.length ? columnOptions : undefined,
      };
    }),
    maxRows: MAX_IMPORT_ROWS,
    headerRow: HEADER_ROW,
  };
};

const createAssetTemplate = (context, precision) => createTemplateWorkbook(definitionFor(context), {}, precision);

module.exports = { createAssetTemplate, definitionFor };
