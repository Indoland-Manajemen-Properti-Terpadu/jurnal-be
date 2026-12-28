// Template layout from ProgrammerMuda/Web-Jurnal-Proapps src/lib/importSheet.js.
/* eslint-disable no-param-reassign, no-nested-ternary */
const MAX_ROWS = 5000;
const HEAD_ROW = 5;
const LAST_ROW = HEAD_ROW + MAX_ROWS;
const BLANK_ROWS = 100;

const NAVY = '002B7F';
const BLUE = '0284C7';
const TITLE = '1E3A8A';
const line = { border: { left: 'thin', right: 'thin', top: 'thin', bottom: 'thin' }, borderColor: 'E2E8F0' };
const head = (fill, size = 10, align = 'center') => ({
  bold: true,
  size,
  color: 'FFFFFF',
  fill,
  align,
  wrap: true,
  ...line,
});
const body = (i, numFmt) => ({
  size: 10,
  color: '0F172A',
  fill: i % 2 ? 'F8FAFC' : 'FFFFFF',
  wrap: true,
  ...(numFmt && { numFmt }),
  ...line,
});
const row = (values, s, height) => ({ height, cells: values.map((v) => ({ v, s })) });
const blank = { cells: [] };
const GUIDE = 'Petunjuk Pengisian';

const col = (i) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));

/**
 * Spesifikasi untuk downloadXlsx(). `noun` huruf kapital untuk judul, mis. 'PRODUK & JASA'.
 * `prefill`: baris yang sudah terisi (urut kolom) sebagai pengganti baris kosong; sertakan `howTo` dan
 * `result` bila petunjuk cara mengisi dan hasil impornya berbeda dari impor biasa.
 */
function importTemplate({ noun, title, sheet, intro, fields, notes, examples, prefill, howTo, result }) {
  const last = col(fields.length - 1);

  // Pita LANGKAH: kolom bersebelahan dengan `group` sama digabung; warnanya berselang-seling.
  const bands = [];
  fields.forEach((f, i) => {
    if (bands.at(-1)?.group === f.group) bands.at(-1).to = i;
    else bands.push({ group: f.group, from: i, to: i, fill: bands.length % 2 ? BLUE : NAVY });
  });
  const bandOf = (i) => bands.find((b) => i >= b.from && i <= b.to);

  // Lembar referensi. Kolom dengan daftar yang sama (mis. satuan jual dan beli) menunjuk satu tempat.
  const refs = [];
  const place = ({ ref, options }) => {
    let target = refs.find((r) => r.sheet === ref.sheet);
    if (!target) refs.push((target = { sheet: ref.sheet, cols: [] }));
    let at = target.cols.findIndex((c) => c.label === ref.label);
    if (at < 0) {
      at = target.cols.push({ label: ref.label, values: options }) - 1;
      target.cols.push(...[ref.extra ?? []].flat());
    }
    return `'${ref.sheet}'!$${col(at)}$2:$${col(at)}$${options.length + 1}`;
  };
  const validations = fields.flatMap((f, i) =>
    f.multi
      ? (f.options.length && place(f), [])
      : f.options?.length
      ? [
          {
            range: `${col(i)}${HEAD_ROW + 1}:${col(i)}${LAST_ROW}`,
            source: f.ref ? place(f) : `"${f.options.join(',')}"`,
            required: f.required,
            error: f.ref ? `Pilih ${f.label} dari lembar ${f.ref.sheet}.` : `Pilih ${f.options.join(' atau ')}.`,
          },
        ]
      : f.locked
      ? // Menunjuk sel kosong di lembar petunjuk dan wajib cocok, jadi isian apa pun ditolak.
        [
          {
            range: `${col(i)}${HEAD_ROW + 1}:${col(i)}${LAST_ROW}`,
            source: `'${GUIDE}'!$A$2:$A$2`,
            required: true,
            error: f.locked,
          },
        ]
      : []
  );

  const guide = [
    ...fields.map((f) => [f.label, `${f.required ? 'Wajib' : 'Opsional'}. ${f.rule}`, f.example ?? '—']),
    ...notes.map(([a, b]) => [a, b, '—']),
    [
      'CSV',
      'CSV UTF-8 juga diterima, dengan pemisah koma atau titik koma. Gunakan judul kolom yang sama pada baris pertama.',
      fields
        .slice(0, 3)
        .map((f) => f.label)
        .join(','),
    ],
    [
      'Cara mengisi',
      howTo ??
        `Lembar ${sheet} sengaja kosong. Isi mulai baris 6. Salin format baris jika memerlukan lebih dari ${BLANK_ROWS} baris. Gunakan nilai, bukan rumus Excel. Contoh di bawah tidak ikut diimpor.`,
      '—',
    ],
    [
      'Hasil impor',
      result ??
        `Maksimal ${MAX_ROWS} baris data. Periksa pratinjau sebelum menyimpan. Semua baris disimpan sekaligus; jika satu baris gagal, tidak ada yang tersimpan. Jangan unggah ulang file yang sudah berhasil.`,
      '—',
    ],
  ];

  return {
    sheet,
    title,
    gridLines: true,
    freezeRows: HEAD_ROW,
    freezeCols: 1,
    autoFilter: `A${HEAD_ROW}:${last}${HEAD_ROW}`,
    landscape: true,
    fit: true,
    columns: fields.map((f) => ({ width: f.width ?? 24 })),
    merges: [
      `A1:${last}1`,
      `A2:${last}2`,
      ...bands.filter((b) => b.to > b.from).map((b) => `${col(b.from)}4:${col(b.to)}4`),
    ],
    rows: [
      row([`PROAPPS — TEMPLATE IMPOR ${noun}`], { bold: true, size: 14, color: TITLE }, 26),
      row([intro], { italic: true, size: 10, color: '64748B', wrap: true }, 30),
      blank,
      {
        height: 24,
        cells: fields.map((_, i) => {
          const b = bandOf(i);
          return { v: b.from === i ? `LANGKAH ${bands.indexOf(b) + 1}: ${b.group}` : '', s: head(b.fill, 11) };
        }),
      },
      {
        height: 32,
        cells: fields.map((f, i) => ({
          v: f.label + (f.required ? ' *' : '') + (f.hint ? ` (${f.hint})` : ''),
          s: head(bandOf(i).fill),
        })),
      },
      ...Array.from({ length: prefill?.length ?? BLANK_ROWS }, (_, i) => ({
        height: 24,
        cells: fields.map((f, c) => ({ v: prefill?.[i][c] ?? '', s: body(i, f.numFmt ?? (f.money ? '#,##0.00' : '@')) })),
      })),
    ],
    validations,
    extraSheets: [
      {
        sheet: GUIDE,
        tabColor: BLUE,
        gridLines: true,
        freezeRows: 3,
        fit: true,
        columns: [{ width: 27 }, { width: 96 }, { width: 35 }],
        merges: ['A1:C1', `A${guide.length + 6}:C${guide.length + 6}`],
        rows: [
          row([`PROAPPS — PETUNJUK PENGISIAN ${noun}`], { bold: true, size: 13, color: TITLE }, 26),
          blank,
          row(['Nama Kolom', 'Aturan Pengisian', 'Contoh Isian'], head(TITLE, 10, 'left'), 26),
          ...guide.map((values, i) => row(values, body(i), 56)),
          blank,
          blank,
          row(['CONTOH SAJA — ganti sesuai data Anda'], { bold: true, size: 10, color: TITLE }, 26),
          ...examples.map((values, i) => row(values, body(i), 30)),
        ],
      },
      ...refs.map(({ sheet: name, cols }) => ({
        sheet: name,
        gridLines: true,
        freezeRows: 1,
        autoFilter: `A1:${col(cols.length - 1)}1`,
        columns: cols.map(() => ({ width: 48 })),
        rows: [
          row(
            cols.map((c) => c.label),
            head(TITLE, 10, 'left'),
            26
          ),
          ...Array.from({ length: Math.max(...cols.map((c) => c.values.length)) }, (_, i) =>
            row(
              cols.map((c) => c.values[i] ?? ''),
              body(i, '@'),
              24
            )
          ),
        ],
      })),
    ],
  };
}

module.exports = { importTemplate };
