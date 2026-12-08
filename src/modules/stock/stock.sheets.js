const moment = require('moment-timezone');
const XLSX = require('xlsx');
const { excelMoneyFormat } = require('../../utils/money');
const { MOVEMENT_LABEL } = require('./stock.constant');

const dayText = (date) => moment.tz(date, 'Asia/Jakarta').format('DD/MM/YYYY');

/** Put the money format on the cells of the given columns (quantities keep the general format). */
const formatMoneyColumns = (ws, columns, firstRow, precision) => {
  const format = excelMoneyFormat(precision);
  Object.keys(ws)
    .filter((ref) => ref[0] !== '!')
    .forEach((ref) => {
      const cell = XLSX.utils.decode_cell(ref);
      if (cell.r >= firstRow && columns.includes(cell.c) && ws[ref].t === 'n') Object.assign(ws[ref], { z: format });
    });
  return ws;
};

/** "01/11/2026 - 25/11/2026", "s.d. 25/11/2026", "Sejak 01/11/2026" or "Semua tanggal". */
const periodText = (startDate, endDate) => {
  if (startDate && endDate) return `${dayText(startDate)} - ${dayText(endDate)}`;
  if (endDate) return `s.d. ${dayText(endDate)}`;
  if (startDate) return `Sejak ${dayText(startDate)}`;
  return 'Semua tanggal';
};

/**
 * The line under the title of the history export: the filter the rows were taken with, e.g.
 * "Periode 01/11/2026 - 25/11/2026 · Gudang GDG-004 · Jenis Pembatalan, Penyesuaian opname (kurang)".
 * @param {Object} query - startDate, endDate, type, types (array)
 * @param {Object} [names] - warehouse ({code, name}), product ({name}), category ({name}) of the ids in the query
 */
const movementsFilterText = (query = {}, names = {}) => {
  const types = [...new Set([...(query.types || []), ...(query.type ? [query.type] : [])])];
  const parts = [`Periode ${periodText(query.startDate, query.endDate)}`];
  parts.push(`Gudang ${names.warehouse ? names.warehouse.code || names.warehouse.name : 'Semua'}`);
  parts.push(`Jenis ${types.length > 0 ? types.map((t) => MOVEMENT_LABEL[t] || t).join(', ') : 'Semua'}`);
  if (names.product) parts.push(`Produk ${names.product.name}`);
  if (names.category) parts.push(`Kategori ${names.category.name}`);
  if (query.search) parts.push(`Cari "${query.search}"`);
  return parts.join(' · ');
};

// Excel refuses these characters in a sheet name and cuts it at 31
const sheetName = (text) =>
  text
    .replace(/[[\]:*?/\\]/g, ' ')
    .slice(0, 31)
    .trim();

/** kartu-stok-{produk}-{YYYYMMDD}.xlsx, the product name made safe for a file name. */
const cardFileName = (productName, stamp) => {
  const slug =
    String(productName || 'produk')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'produk';
  return `kartu-stok-${slug}-${stamp}.xlsx`;
};

/**
 * The Kartu Stok screen as a sheet: opening balance, a row per movement with the running quantity, value and average
 * cost, then the closing balance.
 * @param {Object} card - the answer of `getStockCard`
 */
const cardSheet = (card) => {
  const header = [
    'Tanggal',
    'No. dokumen',
    'Jenis',
    'Gudang',
    'Masuk',
    'Keluar',
    'Saldo qty',
    'Harga satuan',
    'Nilai mutasi',
    'Saldo nilai',
    'Harga rata-rata',
  ];
  const avg = (b) => (b.quantity > 0 ? b.value / b.quantity : 0);
  const title = [
    [`Kartu Stok - ${card.product.name}`],
    [
      [
        card.product.sku ? `SKU ${card.product.sku}` : null,
        card.product.unit ? `Satuan ${card.product.unit}` : null,
        `Periode ${periodText(card.from, card.to)}`,
        `Gudang ${card.warehouse ? card.warehouse.code || card.warehouse.name : 'Semua'}`,
      ]
        .filter(Boolean)
        .join(' · '),
    ],
    [],
  ];
  const opening = ['', '', 'Saldo awal', '', '', '', card.opening.quantity, '', '', card.opening.value, avg(card.opening)];
  const body = card.rows.map((r) => [
    dayText(r.date),
    r.documentNumber || '',
    r.typeLabel,
    r.warehouse ? r.warehouse.code || r.warehouse.name : '',
    r.quantityIn,
    r.quantityOut,
    r.balanceQty,
    r.unitCost,
    r.value,
    r.balanceValue,
    r.avgCost,
  ]);
  const closing = [
    '',
    '',
    'Saldo akhir',
    '',
    card.totalIn,
    card.totalOut,
    card.closing.quantity,
    '',
    '',
    card.closing.value,
    avg(card.closing),
  ];
  const rows = [...title, header, opening, ...body, closing];
  if (card.transfersExcluded) rows.push([], ['Pindah barang antar gudang tidak dihitung di Masuk/Keluar (semua gudang).']);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [12, 22, 26, 12, 10, 10, 12, 18, 18, 18, 18].map((wch) => ({ wch }));
  return formatMoneyColumns(ws, [7, 8, 9, 10], title.length + 1, card.precision);
};

module.exports = { dayText, formatMoneyColumns, movementsFilterText, cardSheet, cardFileName, sheetName };
