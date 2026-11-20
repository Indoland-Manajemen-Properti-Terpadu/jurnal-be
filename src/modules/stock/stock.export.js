const moment = require('moment-timezone');
const XLSX = require('xlsx');
const { excelMoneyFormat } = require('../../utils/money');
const queryService = require('./stock.query.service');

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

/** The "Saldo stok" tab as a sheet: a column per warehouse, then total quantity, average cost and value. */
const balancesSheet = (report) => {
  const header = [
    'Produk',
    'SKU',
    'Satuan',
    ...report.warehouses.map((w) => w.code),
    'Total qty',
    'Harga rata-rata',
    'Nilai',
  ];
  const body = report.rows.map((row) => [
    row.name,
    row.sku || '',
    row.unit || '',
    ...report.warehouses.map((w) => row.quantities[w.id] || 0),
    row.totalQty,
    row.avgCost,
    row.value,
  ]);
  const total = ['TOTAL NILAI PERSEDIAAN', ...new Array(header.length - 2).fill(''), report.summary.inventoryValue];
  const title = [['Mutasi Stok - Saldo stok'], [`Per ${dayText(report.asOf)}`], []];
  const ws = XLSX.utils.aoa_to_sheet([...title, header, ...body, total]);
  const money = [header.length - 2, header.length - 1];
  ws['!cols'] = [
    { wch: 32 },
    { wch: 28 },
    { wch: 10 },
    ...report.warehouses.map(() => ({ wch: 12 })),
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
  ];
  return formatMoneyColumns(ws, money, title.length + 1, report.precision);
};

/** The "Riwayat mutasi" tab as a sheet. */
const movementsSheet = (report) => {
  const header = ['Tanggal', 'No. dokumen', 'Jenis', 'Produk', 'Gudang', 'Masuk', 'Keluar', 'Harga satuan', 'Nilai'];
  const body = report.results.map((m) => [
    dayText(m.date),
    m.documentNumber || '',
    m.typeLabel,
    m.product.name,
    m.warehouse.name,
    m.quantityIn,
    m.quantityOut,
    m.unitCost,
    m.value,
  ]);
  const title = [['Mutasi Stok - Riwayat mutasi'], [], []];
  const ws = XLSX.utils.aoa_to_sheet([
    ...title,
    header,
    ...body,
    [],
    ['Nilai masuk', report.totals.inValue],
    ['Nilai keluar', report.totals.outValue],
  ]);
  ws['!cols'] = [
    { wch: 12 },
    { wch: 22 },
    { wch: 20 },
    { wch: 32 },
    { wch: 20 },
    { wch: 10 },
    { wch: 10 },
    { wch: 18 },
    { wch: 18 },
  ];
  return formatMoneyColumns(ws, [7, 8, 1], title.length + 1, report.precision);
};

/**
 * Excel of the Mutasi Stok page. `scope` = balances (the matrix) or movements (the history, every row of the filter).
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const buildStockWorkbook = async (site, query = {}) => {
  const wb = XLSX.utils.book_new();
  const stamp = moment.tz('Asia/Jakarta').format('YYYYMMDD');
  if (query.scope === 'movements') {
    const report = await queryService.getMovements(site, { ...query, page: 1, limit: 100 });
    // the history is paged by 100; the export walks every page of the filter
    const pages = Array.from({ length: Math.max(0, report.totalPages - 1) }, (_, i) => i + 2);
    const more = await Promise.all(pages.map((page) => queryService.getMovements(site, { ...query, page, limit: 100 })));
    report.results = [...report.results, ...more.flatMap((r) => r.results)];
    XLSX.utils.book_append_sheet(wb, movementsSheet(report), 'Riwayat mutasi');
    return { buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), filename: `mutasi-stok-riwayat-${stamp}.xlsx` };
  }
  const report = await queryService.getBalances(site, query);
  XLSX.utils.book_append_sheet(wb, balancesSheet(report), 'Saldo stok');
  return { buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), filename: `mutasi-stok-saldo-${stamp}.xlsx` };
};

module.exports = { buildStockWorkbook };
