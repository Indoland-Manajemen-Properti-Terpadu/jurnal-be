/* eslint-disable no-param-reassign */
const moment = require('moment-timezone');
const { calculateExpense, isExpenseAccountSelectable } = require('./purchaseBill.expense');
const { taxTypeForExpense, effectiveTaxRate } = require('../tax/tax.type');
const { roundMoney } = require('../../utils/money');

const keyOf = (value) =>
  String(value ?? '')
    .trim()
    .toLowerCase();
const text = (value) => String(value ?? '').trim();
const idOf = (value) => String(value?._id || value?.id || value || '');
const isLeaf = (account) => !account.isArchived && account.level !== 'header' && !account.subAccount?.length;

/** Stable, unambiguous labels also work for contacts sharing the same display name. */
const referenceChoices = (context) => {
  const counts = new Map();
  context.contacts.forEach((contact) =>
    counts.set(keyOf(contact.displayName), (counts.get(keyOf(contact.displayName)) || 0) + 1)
  );
  return {
    vendor: context.contacts.map((item) => ({
      item,
      label:
        counts.get(keyOf(item.displayName)) > 1
          ? `${item.displayName} · ${item.contactNumber || idOf(item)}`
          : item.displayName,
    })),
    account: context.accounts
      .filter((item) => isLeaf(item) && isExpenseAccountSelectable(item))
      .map((item) => ({ item, label: `${item.accountNumber} · ${item.name}` })),
    source: context.accounts
      .filter((item) => isLeaf(item) && item.isBankAndCash)
      .map((item) => ({ item, label: `${item.accountNumber} · ${item.name}` })),
    tax: context.taxes
      .filter((item) => item.isActive !== false)
      .map((item) => ({
        item,
        label: `${item.name} (${taxTypeForExpense(item) === 'ppn' ? '+' : '−'}${Number(item.rate).toLocaleString('id-ID')}%${
          item.dppNumerator && item.dppDenominator ? ` × DPP ${item.dppNumerator}/${item.dppDenominator}` : ''
        })`,
      })),
    tags: context.tags.map((item) => ({ item, label: item.name })),
  };
};

const specs = [
  ['vendor', 'Penerima', 'TAGIHAN', true, 34, 'Pilih kontak pada Referensi Penerima. Ulangi pada setiap rincian.'],
  [
    'invoice',
    'No. Tagihan',
    'TAGIHAN',
    false,
    24,
    'Penerima, nomor, dan tanggal yang sama menjadi satu biaya. Tanpa nomor: setiap baris menjadi biaya sendiri.',
  ],
  ['date', 'Tanggal Tagihan', 'TAGIHAN', true, 24, 'DD/MM/YYYY. Tidak boleh setelah hari ini. Ulangi pada setiap rincian.'],
  [
    'status',
    'Status Pembayaran',
    'TAGIHAN',
    false,
    24,
    'Belum dibayar atau Sudah dibayar. Kosong = Belum dibayar. Cukup di baris pertama.',
  ],
  [
    'due',
    'Jatuh Tempo',
    'TAGIHAN',
    false,
    24,
    'DD/MM/YYYY. Kosong = 14 hari setelah tanggal tagihan. Kosongkan bila sudah dibayar.',
  ],
  ['source', 'Dibayar Dari', 'TAGIHAN', false, 36, 'Rekening kas/bank wajib bila sudah dibayar. Cukup di baris pertama.'],
  [
    'paidDate',
    'Tanggal Dibayar',
    'TAGIHAN',
    false,
    24,
    'DD/MM/YYYY. Wajib bila sudah dibayar; tidak boleh setelah hari ini atau sebelum tagihan.',
  ],
  ['name', 'Nama Biaya', 'RINCIAN BIAYA', true, 28, 'Satu baris untuk satu rincian biaya, maksimal 100 karakter.'],
  ['description', 'Keterangan', 'RINCIAN BIAYA', true, 34, 'Penjelasan singkat, maksimal 500 karakter.'],
  ['account', 'Akun Beban', 'RINCIAN BIAYA', true, 40, 'Pilih akun beban daun kelompok 5/6. Nomor akun saja juga diterima.'],
  [
    'price',
    'Harga pada Tagihan',
    'RINCIAN BIAYA',
    true,
    24,
    'Lebih dari nol. Tanpa Rp, pemisah ribuan, atau rumus. Gunakan titik untuk desimal.',
  ],
  ['tax', 'Pajak', 'RINCIAN BIAYA', false, 28, 'Pajak aktif dari Pengaturan Pajak. Kosong = tanpa pajak.'],
  ['tax2', 'Pajak Kedua', 'RINCIAN BIAYA', false, 28, 'Isi Pajak dahulu. Harus berbeda dengan Pajak pertama.'],
  ['inclusive', 'Harga Termasuk Pajak', 'TAMBAHAN', false, 24, 'Ya/Tidak. Kosong = Tidak. Cukup di baris pertama.'],
  ['taxNo', 'No. Faktur Pajak', 'TAMBAHAN', false, 28, 'Hanya bila ada pajak. Cukup di baris pertama.'],
  ['memo', 'Catatan', 'TAMBAHAN', false, 34, 'Maksimal 2000 karakter. Cukup di baris pertama.'],
  [
    'tags',
    'Tag',
    'TAMBAHAN',
    false,
    24,
    'Tag yang sudah terdaftar, pisahkan dengan koma. Maksimal 20. Cukup di baris pertama.',
  ],
];
const definitionOf = (context = null) => {
  const choices = context && referenceChoices(context);
  const references = {
    vendor: 'Referensi Penerima',
    account: 'Referensi Akun',
    source: 'Referensi Rekening',
    tax: 'Referensi Pajak',
    tax2: 'Referensi Pajak',
  };
  return {
    title: 'BIAYA',
    sheet: 'Template Biaya',
    filename: 'template-impor-biaya.xlsx',
    intro:
      'Isi mulai baris 6. Kolom (*) wajib. Satu baris = satu rincian biaya. Penerima, No. Tagihan, dan Tanggal Tagihan yang sama = satu biaya.',
    result:
      'Semua biaya menjadi Draf. Tidak menambah hutang, jurnal, laporan, atau antrean verifikasi. Buka draf, lampirkan bukti tagihan, lalu ajukan. Semua baris harus valid sebelum disimpan.',
    referenceNote:
      'Pilihan berasal dari site aktif saat diunduh. Tambahkan penerima, akun, pajak atau tag lebih dahulu lalu unduh ulang template.',
    notes: [
      [
        'Tagihan dengan beberapa rincian',
        'Ulangi Penerima, No. Tagihan, dan Tanggal Tagihan. Isian tingkat tagihan cukup di baris pertama.',
        '',
      ],
      ['Bukti tagihan', 'Tidak diimpor dari Excel. Lengkapi & ajukan dari detail Draf.', ''],
    ],
    examples: [
      [
        'PLN | INV-01 | 01/11/2026',
        'Listrik Tower A | 1000000',
        'Pajak PPN 11%, Pajak Kedua PPh 23 2%, Harga Termasuk Pajak Tidak',
      ],
      [
        'PLN | INV-01 | 01/11/2026',
        'Listrik Tower B | 500000',
        'Tanpa pajak; total tagihan 1610000, dibayar ke penerima 1590000',
      ],
    ],
    columns: specs.map(([key, title, group, required, width, rule]) => ({
      key,
      title,
      group,
      required,
      width,
      rule,
      type: key === 'price' ? 'money' : 'text',
      ...(['date', 'due', 'paidDate'].includes(key) ? { hint: 'DD/MM/YYYY' } : {}),
      ...(references[key]
        ? {
            ref: { sheet: references[key], label: title },
            options: choices ? choices[key === 'tax2' ? 'tax' : key].map((choice) => choice.label) : [],
          }
        : {}),
      ...(key === 'status' ? { options: ['Belum dibayar', 'Sudah dibayar'] } : {}),
      ...(key === 'inclusive' ? { options: ['Ya', 'Tidak'] } : {}),
    })),
  };
};

const parseDate = (value) => {
  let date;
  if (typeof value === 'number') date = moment.utc('1899-12-30').add(value, 'days');
  else date = moment.utc(text(value), ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
  return date.isValid() ? date.format('YYYY-MM-DD') : '';
};
const lineKey = (line) =>
  JSON.stringify([
    keyOf(line.category || line.expenseCategory),
    keyOf(line.description),
    Number(line.gross ?? line.expenseGross),
  ]);
const invoiceKey = (vendor, date, invoice, lines) =>
  JSON.stringify([idOf(vendor), date, keyOf(invoice) || lines.map(lineKey).sort()]);

/** Resolve and validate a complete file without any database writes. */
const inspectRows = (sourceRows, context, precision, today = moment.tz('Asia/Jakarta').format('YYYY-MM-DD')) => {
  const choices = referenceChoices(context);
  const rows = sourceRows.map((row) => ({ ...row, values: { ...row.values }, errors: [...row.errors] }));
  const groups = new Map();
  const error = (row, field, message) => row.errors.push({ field, message });
  const resolve = (row, field, source = field) => {
    const value = keyOf(row.values[field]);
    const matches = choices[source].filter(
      ({ label, item }) =>
        keyOf(label) === value ||
        (source === 'tax' && keyOf(item.name) === value) ||
        (['account', 'source'].includes(source) && keyOf(item.accountNumber) === value) ||
        (source === 'vendor' && keyOf(item.displayName) === value)
    );
    if (matches.length !== 1) {
      error(
        row,
        field,
        `${specs.find(([key]) => key === field)?.[1] || field} tidak ditemukan atau ambigu; pilih dari referensi.`
      );
      return null;
    }
    return matches[0].item;
  };
  rows.forEach((row) => {
    const v = row.values;
    specs
      .filter(([, , , required]) => required)
      .forEach(([field, label]) => {
        if (!text(v[field])) error(row, field, `${label} wajib diisi.`);
      });
    [
      ['name', 100],
      ['description', 500],
      ['invoice', 100],
      ['taxNo', 100],
      ['memo', 2000],
    ].forEach(([field, max]) => {
      if (text(v[field]).length > max) error(row, field, `Maksimal ${max} karakter.`);
    });
    const vendor = text(v.vendor) ? resolve(row, 'vendor') : null;
    const date = parseDate(v.date);
    if (!date || date > today) error(row, 'date', 'Tanggal Tagihan tidak valid atau setelah hari ini.');
    const account = text(v.account) ? resolve(row, 'account') : null;
    const priceParts = text(v.price).split('.');
    if (
      priceParts.length > 2 ||
      !priceParts.every((part) => /^\d+$/.test(part)) ||
      !Number.isFinite(Number(v.price)) ||
      Number(v.price) <= 0 ||
      Number(v.price) > 1e15
    )
      error(row, 'price', 'Harga harus positif, tanpa Rp atau pemisah ribuan.');
    const taxes = [text(v.tax) && resolve(row, 'tax'), text(v.tax2) && resolve(row, 'tax2', 'tax')].filter(Boolean);
    if (text(v.tax2) && !text(v.tax)) error(row, 'tax2', 'Isi Pajak sebelum Pajak Kedua.');
    if (taxes.length === 2 && idOf(taxes[0]) === idOf(taxes[1]))
      error(row, 'tax2', 'Pajak Kedua harus berbeda dengan Pajak pertama.');
    row.resolved = { vendor, date, account, taxes };
    const groupKey = JSON.stringify([idOf(vendor) || keyOf(v.vendor), date, keyOf(v.invoice) || `row:${row.rowNumber}`]);
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(row);
  });
  const recorded = new Map(
    (context.existing || []).map((bill) => [
      invoiceKey(
        bill.vendor,
        moment.tz(bill.transactionDate, 'Asia/Jakarta').format('YYYY-MM-DD'),
        bill.vendorInvoiceNumber,
        bill.items
      ),
      bill.transactionNumber,
    ])
  );
  const documents = [];
  groups.forEach((group) => {
    const first = group[0];
    const shared = {};
    ['status', 'due', 'source', 'paidDate', 'inclusive', 'taxNo', 'memo', 'tags'].forEach((field) => {
      const written = group.filter((row) => text(row.values[field]));
      shared[field] = written[0]?.values[field] ?? '';
      written.slice(1).forEach((row) => {
        if (keyOf(row.values[field]) !== keyOf(shared[field]))
          error(row, field, `Isian tingkat tagihan berbeda dengan baris ${written[0].rowNumber}.`);
      });
    });
    const paid = keyOf(shared.status) === 'sudah dibayar';
    if (shared.status && !['sudah dibayar', 'belum dibayar'].includes(keyOf(shared.status)))
      error(first, 'status', 'Pilih Belum dibayar atau Sudah dibayar.');
    if (shared.inclusive && !['ya', 'tidak'].includes(keyOf(shared.inclusive)))
      error(first, 'inclusive', 'Pilih Ya atau Tidak.');
    const { date } = first.resolved;
    const due = shared.due ? parseDate(shared.due) : moment.utc(date).add(14, 'days').format('YYYY-MM-DD');
    const paidDate = parseDate(shared.paidDate);
    let source = null;
    if (paid) {
      if (!shared.source) error(first, 'source', 'Dibayar Dari wajib bila sudah dibayar.');
      else source = resolve({ ...first, values: { ...first.values, source: shared.source } }, 'source');
      if (!paidDate || paidDate > today || paidDate < date)
        error(first, 'paidDate', 'Tanggal Dibayar wajib, tidak boleh sebelum tagihan atau setelah hari ini.');
      if (shared.due) error(first, 'due', 'Kosongkan Jatuh Tempo bila sudah dibayar.');
    } else {
      if (!due || due < date) error(first, 'due', 'Jatuh Tempo tidak valid atau sebelum Tanggal Tagihan.');
      if (shared.source || shared.paidDate)
        error(first, 'status', 'Pilih Sudah dibayar bila sumber/tanggal pembayaran diisi.');
    }
    if (shared.taxNo && group.every((row) => !text(row.values.tax) && !text(row.values.tax2)))
      error(first, 'taxNo', 'No. Faktur Pajak hanya diisi bila ada pajak.');
    const tags = text(shared.tags)
      .split(',')
      .map(text)
      .filter(Boolean)
      .map((value) => {
        const match = choices.tags.filter(({ label }) => keyOf(label) === keyOf(value));
        if (match.length !== 1) error(first, 'tags', `Tag ${value} tidak ditemukan atau ambigu.`);
        return match[0] && idOf(match[0].item);
      })
      .filter(Boolean);
    if (tags.length > 20) error(first, 'tags', 'Maksimal 20 tag.');
    const seenLines = new Map();
    const lines = group.map((row) => {
      const { taxes, account } = row.resolved;
      const ppn = taxes.find((tax) => taxTypeForExpense(tax) === 'ppn');
      const pph = taxes.find((tax) => taxTypeForExpense(tax) === 'other');
      const additiveRate = taxes
        .filter((tax) => taxTypeForExpense(tax) === 'ppn')
        .reduce((sum, tax) => sum + effectiveTaxRate(tax), 0);
      const gross =
        keyOf(shared.inclusive) === 'ya'
          ? Number(row.values.price)
          : roundMoney(Number(row.values.price) * (1 + additiveRate / 100), precision);
      const line = {
        category: text(row.values.name),
        description: text(row.values.description),
        gross,
        account: idOf(account),
        ppnTax: ppn ? idOf(ppn) : null,
        pphTax: pph ? idOf(pph) : null,
        ppnRate: effectiveTaxRate(ppn),
        pphRate: effectiveTaxRate(pph),
        taxes: taxes.map(idOf),
        taxRules: taxes.map((tax) => ({
          tax: idOf(tax),
          name: tax.name,
          rate: tax.rate,
          dppNumerator: tax.dppNumerator,
          dppDenominator: tax.dppDenominator,
          impact: taxTypeForExpense(tax) === 'ppn' ? 'add' : 'deduct',
        })),
      };
      const twin = lineKey(line);
      if (seenLines.has(twin)) error(row, 'description', `Rincian sama persis dengan baris ${seenLines.get(twin)}.`);
      else seenLines.set(twin, row.rowNumber);
      return line;
    });
    if (group.some((row) => row.errors.length)) return;
    const totals = calculateExpense({ lines }, precision);
    if (totals.finalAmount < 0) error(first, 'tax', 'Potongan pajak melebihi tagihan.');
    const print = invoiceKey(first.resolved.vendor, date, first.values.invoice, lines);
    if (recorded.has(print)) error(first, 'invoice', `Tagihan sudah dicatat: ${recorded.get(print)}.`);
    else recorded.set(print, `baris ${first.rowNumber}`);
    if (!group.some((row) => row.errors.length)) {
      const payload = {
        vendor: idOf(first.resolved.vendor),
        transactionDate: `${date}T00:00:00+07:00`,
        vendorInvoiceNumber: text(first.values.invoice),
        payLater: !paid,
        dueDate: paid ? null : `${due}T00:00:00+07:00`,
        paidDirect: paid ? { date: `${paidDate}T00:00:00+07:00`, account: idOf(source), source: text(shared.source) } : null,
        pphType: 'none',
        taxInvoiceNumber: text(shared.taxNo),
        memo: text(shared.memo),
        tags: [...new Set(tags)],
        lines: lines.map(({ ppnRate, pphRate, taxRules, ...line }) => line),
      };
      documents.push({ payload, rowNumbers: group.map((row) => row.rowNumber), totals });
      Object.assign(first.values, { total: totals.total, net: totals.finalAmount });
    }
  });
  return { rows: rows.map(({ resolved, ...row }) => row), documents };
};

module.exports = { definitionOf, referenceChoices, inspectRows, invoiceKey, parseDate };
