const { createTemplateWorkbook } = require('../productImport/productImport.template');
const { ASSET_IMPORT, MAX_IMPORT_ROWS, HEADER_ROW } = require('./asset.import.columns');
const { accountLabel } = require('./asset.import.rules');
const { ASSET_CATEGORIES, accumulatedAccountNumber } = require('./asset.import.categories');
const { DEFAULT_CLEARING_ACCOUNT_NUMBERS } = require('../account/account.simple');

const uniqueOptions = (values) =>
  [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
const labelAccount = (account) => accountLabel(account).replace(' - ', ' · ');

const GUIDE = {
  name: [
    'Wajib. Satu baris = satu aset. Aset yang dijual atau dibuang satu per satu sebaiknya ditulis terpisah.',
    'Genset Cummins 40 kVA',
  ],
  recordType: [
    'Wajib. Saldo awal: aset lama yang sudah dipakai sebelum memakai aplikasi, lawannya Ekuitas Saldo Awal. Perolehan baru: aset yang baru dibeli, lawannya kas, bank, atau hutang. Aset dari faktur pembelian masuk otomatis, tidak perlu diimpor.',
    'Saldo awal',
  ],
  categoryName: ['Wajib. Menentukan akun aset, akun akumulasi penyusutan, dan kode aset.', 'Mesin & genset'],
  acquisitionDate: ['Wajib. DD/MM/YYYY. Tidak boleh lewat dari hari ini.', '12/09/2021'],
  acquisitionCost: [
    'Wajib. Harga beli ditambah ongkos kirim dan pasang. Rupiah bulat, tanpa Rp dan pemisah ribuan.',
    '540000000',
  ],
  condition: ['Opsional. Kondisi saat diperoleh. Kosong berarti Baru.', 'Baru'],
  brand: ['Opsional. Merek aset.', 'Cummins'],
  modelType: ['Opsional. Tipe atau model.', 'C40D5'],
  serialNumber: ['Opsional. Harus unik di aplikasi dan di file.', 'SN1816267'],
  warrantyUntil: ['Opsional. DD/MM/YYYY.', '12/09/2027'],
  location: ['Wajib. Tempat aset berada.', 'Tower C · Basement · Ruang Genset'],
  personInCharge: ['Opsional. Nama PIC.', 'Rudi Hermawan'],
  vendor: ['Opsional. Pilih dari daftar. Tambahkan vendor baru lebih dulu di menu Kontak.', 'Firman GM'],
  tags: [
    'Opsional. Beberapa tag dipisah koma. Tag harus sudah terdaftar di Pengaturan > Tag Transaksi; tag yang belum terdaftar ditolak.',
    'Kritikal, Listrik',
  ],
  notes: ['Opsional. Keterangan tambahan.', 'Kapasitas 40 kVA'],
  activate: [
    'Opsional. Kosong berarti Ya: jurnal perolehan dan penyusutannya langsung dibuat. Bila Tidak, aset menunggu diaktifkan Accounting dan kolom di kanannya dikosongkan.',
    'Ya',
  ],
  creditAccount: [
    'Opsional. Wajib untuk Perolehan baru yang diaktifkan. Kosongkan untuk Saldo awal. Boleh diisi kodenya saja.',
    '1-10001 · Kas Kecil Badan Pengelola',
  ],
  deprExpenseAccount: [
    'Opsional. Kosong berarti mengikuti kategori. Wajib untuk Kendaraan dan Media promosi, karena belum punya akun beban bawaan.',
    '6-50000 · Biaya Peny. Building Improvement',
  ],
  depreciationMethod: [
    'Opsional. Kosong berarti Garis lurus. Pilih Tidak disusutkan untuk tanah atau aset dalam pembangunan.',
    'Garis lurus',
  ],
  usefulLifeYears: [
    'Opsional. Bilangan bulat 1 sampai 40. Kosong berarti mengikuti kategori. Kelompok 1: 4 tahun · Kelompok 2: 8 tahun · Bangunan non-permanen: 10 tahun.',
    '8',
  ],
  residualValue: ['Opsional. Harus lebih kecil dari Nilai Perolehan. Kosong berarti 0.', '0'],
  depreciationStart: [
    'Opsional. Kosong berarti otomatis: dibeli sampai tanggal 15 mulai bulan itu, setelahnya mulai bulan berikutnya. Bila diisi, paling cepat 1 bulan sebelum dan paling lambat 2 bulan setelah bulan perolehan.',
    '09/2021',
  ],
  accumulatedDepreciation: [
    'Opsional. Jumlah yang sudah disusutkan sampai akhir bulan sebelum Tanggal Dicatat, dari daftar aset atau laporan keuangan lama. Wajib untuk Saldo awal yang sudah mulai disusutkan. Isi 0 bila memang belum pernah: penyusutan yang tertinggal dibukukan sekaligus sebagai beban.',
    '340000000',
  ],
  recordedDate: [
    'Opsional. DD/MM/YYYY; tidak boleh sebelum perolehan atau lewat hari ini. Kosong berarti hari ini.',
    '29/12/2026',
  ],
};

const GUIDE_FOOTER = [
  [
    'Menu Saldo Awal',
    'Nilai aset dan akumulasi yang diimpor di sini langsung masuk pembukuan. Jangan isi lagi akun Aktiva Tetap dan Akumulasi Penyusutan yang sama di menu Saldo Awal.',
    '—',
  ],
  ['Kode aset', 'Dibuat otomatis menurut kategori, misalnya AST/MSN/0002.', '—'],
  ['Foto dan dokumen', 'Ditambahkan setelah impor dari halaman detail aset.', '—'],
  [
    'CSV',
    'CSV UTF-8 juga diterima, dengan pemisah koma atau titik koma. Gunakan judul kolom yang sama pada baris pertama.',
    'Nama Aset,Jenis Pencatatan,Kategori',
  ],
  [
    'Cara mengisi',
    'Lembar Template Aset sengaja kosong. Isi mulai baris 6. Salin format baris jika memerlukan lebih dari 100 baris. Gunakan nilai, bukan rumus Excel. Contoh di bawah tidak ikut diimpor.',
    '—',
  ],
  [
    'Hasil impor',
    'Maksimal 5000 baris data. Periksa pratinjau sebelum menyimpan. Semua baris disimpan sekaligus; jika satu baris gagal, tidak ada yang tersimpan. Jangan unggah ulang file yang sudah berhasil.',
    '—',
  ],
];

const GUIDE_TITLES = {
  condition: 'Kondisi',
  activate: 'Aktifkan',
  usefulLifeYears: 'Masa Manfaat',
  depreciationStart: 'Mulai Disusutkan',
};

const definitionFor = (context) => {
  const accountByNumber = new Map(context.accounts.map((account) => [String(account.accountNumber), account]));
  const availableCategories = ASSET_CATEGORIES.filter((category) => {
    const assetAccount = accountByNumber.get(category.assetAccount);
    const accumAccount = accountByNumber.get(accumulatedAccountNumber(category));
    return (
      String(assetAccount?.category?.categoryID || '') === 'AT' && String(accumAccount?.category?.categoryID || '') === 'DA'
    );
  });
  const categoryReferences = availableCategories.map((category) => ({
    value: category.name,
    assetAccount: labelAccount(accountByNumber.get(category.assetAccount)),
    usefulLife: category.usefulLifeYears,
  }));
  const vendorReferences = uniqueOptions(context.vendors.map((contact) => contact.displayName)).map((value) => ({ value }));
  const creditReferences = context.accounts
    .filter(
      (account) =>
        ['KB', 'AP'].includes(String(account.category?.categoryID || '')) &&
        !DEFAULT_CLEARING_ACCOUNT_NUMBERS.includes(String(account.accountNumber))
    )
    .map((account) => ({
      value: labelAccount(account),
      group: String(account.category?.categoryID) === 'KB' ? 'Kas & Bank' : 'Hutang',
    }))
    .sort((a, b) => a.value.localeCompare(b.value, 'id'));
  const expenseReferences = context.accounts
    .filter(
      (account) => String(account.category?.categoryID || '') === 'BOP' && String(account.accountNumber).startsWith('6-500')
    )
    .map((account) => ({ value: labelAccount(account) }))
    .sort((a, b) => a.value.localeCompare(b.value, 'id'));
  const references = {
    categoryName: {
      options: categoryReferences,
      ref: {
        sheet: 'Referensi Kategori',
        label: 'Kategori',
        extra: [
          { label: 'Akun aset', key: 'assetAccount' },
          { label: 'Masa manfaat bawaan (tahun)', key: 'usefulLife' },
        ],
      },
    },
    vendor: { options: vendorReferences, ref: { sheet: 'Referensi Vendor', label: 'Vendor' } },
    creditAccount: {
      options: creditReferences,
      ref: { sheet: 'Referensi Akun Bayar', label: 'Akun', extra: [{ label: 'Kelompok', key: 'group' }] },
    },
    deprExpenseAccount: { options: expenseReferences, ref: { sheet: 'Referensi Akun Beban', label: 'Akun' } },
  };
  return {
    ...ASSET_IMPORT,
    intro:
      'Isi mulai baris 6. Kolom (*) wajib. Satu baris = satu aset. Aset lama memakai Jenis Pencatatan Saldo awal dan kolom KHUSUS SALDO AWAL. Lihat lembar petunjuk dan referensi.',
    guideFooter: GUIDE_FOOTER,
    exampleRow: 36,
    examples: [
      [
        'Genset (aset lama)',
        'Saldo awal | Mesin & genset | 12/09/2021 | 540000000 | Akumulasi Penyusutan 340000000',
        'Penyusutan dilanjutkan dari nilai bukunya',
      ],
      [
        'Laptop (baru dibeli)',
        'Perolehan baru | Peralatan kantor & IT | 05/10/2026 | 15000000 | Dibayar Dari 1-10003',
        'Jurnal perolehan mengurangi bank',
      ],
      ['Tanah', 'Metode Penyusutan Tidak disusutkan, kolom Masa Manfaat dan Nilai Sisa dikosongkan', 'Tidak ada penyusutan'],
    ],
    columns: ASSET_IMPORT.columns.map((column) => {
      const reference = references[column.key];
      return {
        ...column,
        ...(column.key === 'recordType' ? { options: ['Perolehan baru', 'Saldo awal'] } : {}),
        ...(reference
          ? {
              options: reference.options.map((option) => option.value),
              referenceOptions: reference.options,
              ref: reference.ref,
            }
          : {}),
        rule: GUIDE[column.key][0],
        example: GUIDE[column.key][1],
        guideTitle: GUIDE_TITLES[column.key],
      };
    }),
    directReferenceValidations: true,
    inlineOptionValidations: true,
    maxRows: MAX_IMPORT_ROWS,
    headerRow: HEADER_ROW,
  };
};

const createAssetTemplate = (context, precision) => {
  const workbook = createTemplateWorkbook(definitionFor(context), {}, precision);
  const sheet = workbook.getWorksheet(ASSET_IMPORT.sheet);
  [34, 20, 26, 20, 20, 20, 18, 20, 22, 18, 34, 24, 30, 24, 34, 18, 38, 38, 26, 18, 18, 24, 24, 20].forEach(
    (width, index) => {
      sheet.getColumn(index + 1).width = width;
    }
  );
  sheet.getRow(2).height = 30;
  sheet.getRow(4).height = 24;
  sheet.getRow(5).height = 32;
  sheet.getCell('A1').font = { ...sheet.getCell('A1').font, color: { argb: 'FF1E3A8A' } };
  [1, 6, 11, 16, 23].forEach((column) => {
    const cell = sheet.getCell(4, column);
    cell.font = { ...cell.font, size: 11 };
  });
  const guide = workbook.getWorksheet('Petunjuk Pengisian');
  [27, 96, 35].forEach((width, index) => {
    guide.getColumn(index + 1).width = width;
  });
  guide.getRow(1).height = 26;
  guide.getCell('A1').font = { ...guide.getCell('A1').font, size: 13, color: { argb: 'FF1E3A8A' } };
  guide.getRow(3).eachCell((cell) => {
    const header = cell;
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });
  for (let row = 4; row <= 33; row += 1) guide.getRow(row).height = 56;
  guide.getRow(36).height = 26;
  [37, 38, 39].forEach((row) => {
    guide.getRow(row).height = 30;
  });
  workbook.worksheets.slice(2).forEach((reference) => {
    const refSheet = reference;
    for (let column = 1; column <= refSheet.columnCount; column += 1) refSheet.getColumn(column).width = 48;
    refSheet.getRow(1).height = 26;
    refSheet.getRow(1).eachCell((cell) => {
      const header = cell;
      header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    });
  });
  return workbook;
};

module.exports = { createAssetTemplate, definitionFor };
