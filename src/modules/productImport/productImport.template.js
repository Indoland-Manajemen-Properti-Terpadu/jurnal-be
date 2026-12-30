/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const { excelMoneyFormat } = require('../../utils/money');
const { HEADER_ROW, MAX_IMPORT_ROWS, referenceOptions } = require('./productImport.columns');

const styleCell = (cell, header = false, color = 'FFFFFFFF') => {
  cell.font = { name: 'Calibri', size: 10, bold: header, color: { argb: header ? 'FFFFFFFF' : 'FF0F172A' } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
  cell.border = Object.fromEntries(
    ['top', 'bottom', 'left', 'right'].map((side) => [side, { style: 'thin', color: { argb: 'FFE2E8F0' } }])
  );
  cell.alignment = { vertical: 'middle', wrapText: true };
};
const SPECIAL_RULES = {
  sku: 'Opsional, unik pada site dan file tanpa membedakan huruf. Kosong dibuat otomatis.',
  code: 'Opsional, unik, maksimal 20 huruf/angka/tanda hubung. Kosong dibuat otomatis (GDG-###).',
  displayName: 'Wajib. Kombinasi nama tampilan dan email harus unik, tanpa membedakan huruf besar/kecil.',
  email: 'Wajib alamat email yang valid; pisahkan beberapa email dengan koma. Kombinasi nama tampilan dan email harus unik.',
  contactType: 'Wajib. Pilih tipe pada Referensi Tipe. Boleh lebih dari satu, pisahkan dengan koma.',
  tags: 'Opsional. Nama tag dipisah koma, maksimal 40 karakter per tag. Tag yang belum ada di Referensi Tag dibuat otomatis.',
  contactGroups: 'Opsional, maksimal 3 grup yang sudah terdaftar. Pisahkan dengan koma; lihat Referensi Grup.',
  isSold: 'Ya/Tidak, kosong = Tidak. Minimal salah satu Dijual atau Dibeli harus Ya.',
  salesPrice:
    'Wajib lebih dari 0 bila Dijual = Ya. Tanpa pemisah ribuan: tulis 10000, bukan teks 10.000. Pecahan contoh 10000.50; pecahan teks yang ambigu seperti 10.125 ditolak, gunakan sel angka Excel.',
  salesUnit: 'Wajib bila Dijual = Ya. Pilih satuan yang sudah terdaftar.',
  salesAccount: 'Wajib bila Dijual = Ya. Pilih akun penjualan yang dapat diposting.',
  accountReceivable: 'Wajib bila Dijual = Ya. Pilih akun piutang yang dapat diposting.',
  isPurchased: 'Ya/Tidak, kosong = Tidak. Minimal salah satu Dijual atau Dibeli harus Ya.',
  purchasePrice:
    'Angka nol atau positif bila Dibeli = Ya, kosong = 0. Tanpa pemisah ribuan: tulis 10000, bukan teks 10.000. Pecahan contoh 10000.50; pecahan teks yang ambigu seperti 10.125 ditolak, gunakan sel angka Excel.',
  purchaseUnit: 'Wajib bila Dibeli = Ya. Pilih satuan yang sudah terdaftar.',
  purchaseAccount: 'Wajib bila Dibeli = Ya. Pilih akun pembelian yang dapat diposting.',
  isTracked:
    'Ya/Tidak. Kosong = Ya untuk Barang, Tidak untuk Jasa. Jasa tidak boleh dilacak stoknya. Isi stok awal di Persediaan → Mutasi Stok → Tambah mutasi → Stok awal.',
  unit: 'Satuan dasar bila Lacak Stok = Ya. Kosong memakai Satuan Beli, lalu Satuan Jual. Bukan konversi satuan.',
  inventoryAccount: 'Wajib bila Lacak Stok = Ya. Pilih akun persediaan yang dapat diposting.',
  isDefault:
    'Ya/Tidak, kosong = Tidak. Maksimal satu Ya per file; mengganti gudang utama sebelumnya. Gudang pertama otomatis menjadi utama.',
  termDays: 'Opsional. Bilangan bulat 0–365 hari, kosong = 30.',
  bankName: 'Opsional. Satu rekening per baris. Jika diisi, nama bank, nomor rekening, dan atas nama wajib lengkap.',
  identityNumber: 'Opsional. KTP harus tepat 16 digit. Format Teks menjaga angka nol di depan.',
  npwp: 'Opsional. 15 atau 16 digit angka; titik dan tanda hubung diabaikan. Format Teks menjaga angka nol di depan.',
  billingCity: 'Opsional. Harus sesuai provinsi, lihat Referensi Wilayah. Provinsi dapat dikosongkan jika nama kota unik.',
  shippingCity: 'Opsional. Harus sesuai provinsi. Jika seluruh alamat pengiriman kosong, salin alamat penagihan.',
  arAccount: 'Opsional. Akun piutang yang dapat diposting. Kosong mengikuti mapping default pada site.',
  apAccount: 'Opsional. Akun hutang yang dapat diposting. Kosong mengikuti mapping default pada site.',
};
const ruleFor = (column) => {
  if (column.rule) return column.rule;
  let rule = SPECIAL_RULES[column.key];
  if (!rule && column.digits)
    rule = `Opsional. ${
      Number.isFinite(column.digits) ? `Maksimal ${column.digits} digit angka` : 'Hanya digit angka, panjang bebas'
    }. Gunakan format Teks agar nol di depan tetap utuh.`;
  if (!rule && column.type === 'productType') rule = 'Wajib. Pilih Barang atau Jasa.';
  if (!rule && column.type === 'boolean') rule = `Pilih Ya/Tidak, kosong = ${column.defaultValue ? 'Ya' : 'Tidak'}.`;
  if (!rule && column.source)
    rule = `${
      column.required ? 'Wajib' : 'Opsional'
    }. Pilih dari referensi site aktif. Akun memakai nomor · nama; nomor akun saja juga diterima.`;
  if (!rule)
    rule = column.required ? 'Wajib. Nama unik pada site dan file tanpa membedakan huruf besar/kecil.' : 'Opsional.';
  return `${rule}${column.maxLength ? ` Maksimal ${column.maxLength} karakter.` : ''}`;
};

const referenceOptionsSafe = (column, context) => (column.source ? referenceOptions(column, context) : []);

/** Indonesian PRO-186 workbook: grouped form, instructions, examples and separate live reference sheets. */
const createTemplateWorkbook = (definition, context = {}, precision) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(definition.sheet);
  const count = definition.columns.length;
  sheet.columns = definition.columns.map((column) => ({ width: column.width || 28 }));
  sheet.mergeCells(1, 1, 1, count);
  sheet.getCell('A1').value = `PROAPPS — TEMPLATE IMPOR ${definition.title}`;
  sheet.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF002B7F' } };
  sheet.getRow(1).height = 26;
  sheet.mergeCells(2, 1, 2, count);
  sheet.getCell('A2').value =
    definition.intro ||
    'Isi mulai baris 6. Kolom (*) wajib. Satu baris = satu data baru. Lihat Petunjuk Pengisian dan sheet referensi sebelum mengunggah.';
  sheet.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
  sheet.getCell('A2').alignment = { vertical: 'middle', wrapText: true };
  sheet.getRow(2).height = 32;
  const groups = [];
  definition.columns.forEach((column, index) => {
    const last = groups[groups.length - 1];
    if (last?.title === column.group) last.to = index + 1;
    else groups.push({ title: column.group, from: index + 1, to: index + 1 });
  });
  groups.forEach((group, index) => {
    const color = index % 2 ? 'FF0284C7' : 'FF002B7F';
    if (group.from !== group.to) sheet.mergeCells(4, group.from, 4, group.to);
    sheet.getCell(4, group.from).value = `LANGKAH ${index + 1}: ${group.title}`;
    for (let col = group.from; col <= group.to; col += 1) {
      [4, HEADER_ROW].forEach((row) => {
        styleCell(sheet.getCell(row, col), true, color);
        sheet.getCell(row, col).alignment.horizontal = 'center';
      });
    }
  });
  sheet.getRow(4).height = 28;
  sheet.getRow(HEADER_ROW).height = 36;
  const guide = workbook.addWorksheet('Petunjuk Pengisian');
  guide.columns = [{ width: 30 }, { width: 100 }, { width: 48 }];
  guide.mergeCells('A1:C1');
  guide.getCell('A1').value = `PROAPPS — PETUNJUK PENGISIAN ${definition.title}`;
  guide.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF002B7F' } };
  guide.getRow(1).height = 28;
  const instructions = [
    ['Nama Kolom', 'Aturan Pengisian', 'Contoh Isian'],
    ...definition.columns.map((column) => [
      column.guideTitle || column.title,
      ruleFor(column),
      column.example ||
        column.options?.[0] ||
        referenceOptionsSafe(column, context)[0]?.value ||
        (column.type === 'money' ? '1000.25' : '—'),
    ]),
    ...(definition.guideFooter || [
      ...(definition.sheet === 'Template Gudang'
        ? [
            [
              'Stok',
              'Jumlah stok tidak diimpor di sini. Isi stok awal di Persediaan → Mutasi Stok → Tambah mutasi → Stok awal.',
              '—',
            ],
            ['Status', 'Gudang baru langsung berstatus Aktif.', '—'],
          ]
        : []),
      ...(definition.sheet === 'Template Kontak' ? [['Nomor kontak', 'Dibuat otomatis saat disimpan.', '—']] : []),
      ...(definition.notes || []),
      [
        'Cara mengisi',
        definition.howTo ||
          'Isi data baru mulai baris 6. Baris kosong diabaikan. Maksimal 5000 baris. Gunakan nilai, bukan rumus. Salin format baris bila perlu.',
        '',
      ],
      [
        'CSV',
        'CSV UTF-8 diterima dengan header kolom yang sama. Jangan sertakan sheet petunjuk/referensi. Simpan telepon, NPWP, NIK, rekening, dan kode pos sebagai teks agar nol di depan tidak hilang.',
        '',
      ],
      [
        'Hasil impor',
        definition.result ||
          'Periksa pratinjau. Semua baris harus valid sebelum disimpan. Jika ada kesalahan, tidak ada data tersimpan. File yang sudah berhasil tidak boleh diimpor ulang.',
        '',
      ],
      [
        'Referensi',
        definition.referenceNote ||
          'Pilihan diambil dari data terbaru site aktif. Produk: kategori dan satuan harus dibuat lebih dahulu. Kosongkan bagian penjualan/pembelian/persediaan yang tidak diaktifkan. Gambar dan stok awal tidak diimpor di sini.',
        '',
      ],
    ]),
  ];
  instructions.forEach((values, index) => {
    const row = guide.getRow(index + 3);
    row.values = values;
    row.height = index ? 62 : 26;
    row.eachCell((cell) => styleCell(cell, !index, !index ? 'FF002B7F' : ['FFF8FAFC', 'FFFFFFFF'][index % 2]));
  });
  const exampleRow = definition.exampleRow || instructions.length + 6;
  guide.mergeCells(exampleRow, 1, exampleRow, 3);
  guide.getCell(exampleRow, 1).value = 'CONTOH SAJA — ganti sesuai data Anda';
  styleCell(guide.getCell(exampleRow, 1), true, 'FF0284C7');
  (definition.examples || []).forEach((values, index) => {
    const row = guide.getRow(exampleRow + index + 1);
    row.values = values;
    row.height = 48;
    row.eachCell((cell) => styleCell(cell, false, index % 2 ? 'FFF8FAFC' : 'FFFFFFFF'));
  });
  guide.views = [{ state: 'frozen', ySplit: 3 }];
  const references = new Map();
  definition.columns
    .filter((column) => column.ref)
    .forEach((column) => {
      const { ref } = column;
      if (!references.has(ref.sheet)) references.set(ref.sheet, new Map());
      const fields = references.get(ref.sheet);
      if (!fields.has(ref.label)) {
        const options =
          column.referenceOptions ||
          (column.options ? column.options.map((value) => ({ value })) : referenceOptions(column, context));
        fields.set(
          ref.label,
          options.map((option) => option.value)
        );
        (ref.extra || []).forEach((extra) => {
          if (!fields.has(extra.label))
            fields.set(
              extra.label,
              options.map((option) => option[extra.key] || '')
            );
        });
      }
    });
  references.forEach((fields, name) => {
    const refSheet = workbook.addWorksheet(name);
    refSheet.columns = [...fields.keys()].map((header) => ({ header, width: 48 }));
    fields.forEach((values, label) => {
      const col = [...fields.keys()].indexOf(label) + 1;
      values.forEach((value, index) => {
        refSheet.getCell(index + 2, col).value = value;
      });
    });
    refSheet.eachRow((row, index) => {
      row.height = index === 1 ? 30 : 24;
      row.eachCell((cell) => {
        styleCell(cell, index === 1, index === 1 ? 'FF002B7F' : ['FFFFFFFF', 'FFF8FAFC'][index % 2]);
        cell.numFmt = '@';
      });
    });
    refSheet.views = [{ state: 'frozen', ySplit: 1 }];
    refSheet.autoFilter = { from: 'A1', to: { row: 1, column: fields.size } };
  });
  definition.columns.forEach((column, index) => {
    const number = index + 1;
    sheet.getCell(HEADER_ROW, number).value = `${column.title}${column.required ? ' *' : ''}${
      column.hint ? ` (${column.hint})` : ''
    }`;
    for (let row = 6; row < 6 + (definition.prefill?.length ?? 100); row += 1) {
      const cell = sheet.getCell(row, number);
      if (definition.prefill) cell.value = definition.prefill[row - 6][index] ?? null;
      sheet.getRow(row).height = 24;
      styleCell(cell, false, row % 2 ? 'FFF8FAFC' : 'FFFFFFFF');
      cell.numFmt = column.type === 'money' ? excelMoneyFormat(precision) : '@';
    }
    if (!column.multi && (column.options || column.source)) {
      const options = column.options || referenceOptions(column, context).map((option) => option.value);
      let formula;
      if (definition.directReferenceValidations && column.ref)
        formula = `'${column.ref.sheet}'!$A$2:$A$${Math.max(2, options.length + 1)}`;
      else if (definition.inlineOptionValidations && column.options) formula = `"${options.join(',')}"`;
      else {
        const sourceColumn = guide.getColumn(index + 5);
        sourceColumn.hidden = true;
        options.forEach((value, row) => {
          guide.getCell(row + 4, index + 5).value = value;
        });
        const name = `ImportOptions${number}`;
        workbook.definedNames.add(
          `'Petunjuk Pengisian'!$${sourceColumn.letter}$4:$${sourceColumn.letter}$${Math.max(4, options.length + 3)}`,
          name
        );
        formula = name;
      }
      const { letter } = sheet.getColumn(number);
      sheet.dataValidations.add(`${letter}6:${letter}${HEADER_ROW + MAX_IMPORT_ROWS}`, {
        type: 'list',
        allowBlank: !column.required,
        formulae: [formula],
        showErrorMessage: true,
        errorStyle: 'stop',
        errorTitle: 'Pilihan tidak valid',
        error: 'Pilih nilai dari daftar; kosongkan hanya bila opsional.',
      });
    }
  });
  sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW, topLeftCell: 'B6' }];
  sheet.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW, column: count } };
  sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return workbook;
};
module.exports = { createTemplateWorkbook };
