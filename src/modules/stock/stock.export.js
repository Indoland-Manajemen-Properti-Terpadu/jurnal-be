const moment = require('moment-timezone');
const mongoose = require('mongoose');
const XLSX = require('xlsx');
const queryService = require('./stock.query.service');
const { dayText, formatMoneyColumns, movementsFilterText, cardSheet, cardFileName, sheetName } = require('./stock.sheets');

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
const movementsSheet = (report, filterLine) => {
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
  const title = [['Mutasi Stok - Riwayat mutasi'], [filterLine], []];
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

/** Names of the warehouse, product and category ids of a history filter, for the line under the title. */
const filterNames = async (site, query) => {
  const named = (model, id, fields) =>
    id ? mongoose.model(model).findOne({ _id: id, site }).setOptions({ autopopulate: false }).select(fields).lean() : null;
  const [warehouse, product, category] = await Promise.all([
    named('Warehouse', query.warehouse, 'code name'),
    named('Product', query.product, 'name'),
    named('ProductCategory', query.categoryId, 'name'),
  ]);
  return { warehouse, product, category };
};

/**
 * Excel of the Mutasi Stok page. `scope` = balances (the matrix), movements (the history, every row of the filter) or
 * card (the Kartu Stok of one product, like the screen).
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const buildStockWorkbook = async (site, query = {}) => {
  const wb = XLSX.utils.book_new();
  const stamp = moment.tz('Asia/Jakarta').format('YYYYMMDD');
  if (query.scope === 'card') {
    const card = await queryService.getStockCard(site, query);
    XLSX.utils.book_append_sheet(wb, cardSheet(card), sheetName(`Kartu Stok - ${card.product.name}`));
    return {
      buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }),
      filename: cardFileName(card.product.name, stamp),
    };
  }
  if (query.scope === 'movements') {
    const report = await queryService.getMovements(site, { ...query, page: 1, limit: 100 });
    // the history is paged by 100; the export walks every page of the filter
    const pages = Array.from({ length: Math.max(0, report.totalPages - 1) }, (_, i) => i + 2);
    const more = await Promise.all(pages.map((page) => queryService.getMovements(site, { ...query, page, limit: 100 })));
    report.results = [...report.results, ...more.flatMap((r) => r.results)];
    const filterLine = movementsFilterText(query, await filterNames(site, query));
    XLSX.utils.book_append_sheet(wb, movementsSheet(report, filterLine), 'Riwayat mutasi');
    return { buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), filename: `mutasi-stok-riwayat-${stamp}.xlsx` };
  }
  const report = await queryService.getBalances(site, query);
  XLSX.utils.book_append_sheet(wb, balancesSheet(report), 'Saldo stok');
  return { buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), filename: `mutasi-stok-saldo-${stamp}.xlsx` };
};

module.exports = { buildStockWorkbook };
