/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const { DEFINITION } = require('./purchaseRequest.import.columns');
const { labelOf } = require('./purchaseRequest.import.rules');

/** Indonesian template with current site references, text-safe inputs and dropdowns for all 5,000 lines. */
const createTemplateWorkbook = (context) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(DEFINITION.sheet, { views: [{ state: 'frozen', ySplit: 5 }] });
  sheet.columns = DEFINITION.columns.map((column) => ({ width: column.width }));
  sheet.mergeCells('A1:K1');
  sheet.getCell('A1').value = 'PROAPPS — IMPOR PERMINTAAN PEMBELIAN';
  sheet.getCell('A1').font = { size: 16, bold: true, color: { argb: 'FF002B7F' } };
  sheet.mergeCells('A2:K2');
  sheet.getCell('A2').value =
    'Satu baris untuk satu barang/jasa. Isi mulai baris 6. Tanda * wajib diisi. Maksimal 5.000 baris.';
  [
    ['A4:E4', 'INFORMASI PERMINTAAN'],
    ['F4:I4', 'BARANG ATAU JASA'],
    ['J4:K4', 'MEMO'],
  ].forEach(([range, title]) => {
    sheet.mergeCells(range);
    sheet.getCell(range.split(':')[0]).value = title;
  });
  [4, 5].forEach((rowNumber) => {
    const row = sheet.getRow(rowNumber);
    row.height = 30;
    DEFINITION.columns.forEach((column, index) => {
      const cell = row.getCell(index + 1);
      if (rowNumber === 5) cell.value = `${column.title}${column.required ? ' *' : ''}`;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002B7F' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });
  });
  sheet.autoFilter = 'A5:K5';
  const guide = workbook.addWorksheet('Petunjuk Pengisian');
  guide.columns = [
    { header: 'Topik', width: 30 },
    { header: 'Aturan Pengisian', width: 110 },
  ];
  [
    [
      'Pengelompokan',
      'Keperluan, Tanggal Permintaan, dan Dibutuhkan Pada yang sama menjadi satu permintaan Draf. Nomor dibuat sistem saat disimpan.',
    ],
    [
      'Tanggal',
      'Gunakan YYYY-MM-DD atau DD/MM/YYYY. Tanggal Permintaan tidak boleh setelah hari ini; Dibutuhkan Pada tidak boleh sebelumnya; Tanggal Memo tidak boleh setelah Tanggal Permintaan.',
    ],
    [
      'Barang / Jasa',
      'Pilih dari referensi terbaru site aktif. Label memakai SKU · nama agar produk bernama sama dapat dibedakan.',
    ],
    ['Qty', 'Minimal 1, tanpa pemisah ribuan. Contoh 1000 atau 1.5. Teks 1.000, 1,000 dan rumus ditolak.'],
    ['Satuan', 'Kosong memakai Satuan Beli, lalu Satuan Dasar barang. Satuan yang diisi harus ada pada referensi.'],
    ['Lokasi Kirim', 'Kosong memakai gudang utama. Permintaan yang hanya berisi jasa tidak memakai gudang.'],
    [
      'Informasi bersama',
      'Isi Lokasi Kirim, Catatan, Nomor Memo, dan Tanggal Memo hanya di baris pertama permintaan. Jika diulang, nilainya harus sama.',
    ],
    [
      'Pemeriksaan',
      'Barang dan spesifikasi yang sama tidak boleh diulang. Isi yang sama dengan permintaan aktif ditolak. Jika satu baris salah, seluruh file tidak disimpan.',
    ],
    [
      'Hasil',
      'Unggah, periksa pratinjau, lalu Simpan. Buka draf dan Ajukan seperti biasa. Harga berasal dari penawaran vendor dan tidak diimpor.',
    ],
    ['CSV', 'CSV UTF-8 dengan pemisah koma atau titik koma diterima. Pakai header yang sama, tanpa baris judul/petunjuk.'],
  ].forEach((values) => {
    const row = guide.addRow(values);
    row.height = 48;
    row.alignment = { wrapText: true, vertical: 'middle' };
  });
  DEFINITION.columns.forEach((column, index) => {
    sheet.getColumn(index + 1).numFmt = '@';
    if (!column.source) return;
    const ref = workbook.addWorksheet(`Referensi ${column.title.replace(' / ', ' ')}`);
    ref.columns = [{ header: column.title, width: 64 }];
    (context[column.source] || []).forEach((item) => ref.addRow([labelOf(column.source, item)]));
    const name = `RequestImportOptions${index + 1}`;
    workbook.definedNames.add(`'${ref.name}'!$A$2:$A$${Math.max(2, ref.rowCount)}`, name);
    const { letter } = sheet.getColumn(index + 1);
    sheet.dataValidations.add(`${letter}6:${letter}5005`, {
      type: 'list',
      allowBlank: !column.required,
      formulae: [name],
      showErrorMessage: true,
      errorTitle: 'Pilihan tidak valid',
      error: 'Pilih dari daftar referensi site aktif.',
      errorStyle: 'stop',
    });
  });
  return workbook;
};

module.exports = { createTemplateWorkbook };
