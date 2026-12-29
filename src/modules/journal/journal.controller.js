const httpStatus = require('http-status');
const XLSX = require('xlsx');
const { stringify } = require('csv');
const { getReportCompany } = require('../../utils/reportCompany');
const { reportPdfOptions } = require('../../utils/reportPdfLayout');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const journalExport = require('./journal.export');
const detailExport = require('./journal.detailExport');
const generalLedgerService = require('../generalLedger/generalLedger.service');
const settingService = require('../setting/setting.service');
const { formatSheetMoney } = require('../../utils/money');
const ApiError = require('../../utils/ApiError');
const catchAsync = require('../../utils/catchAsync');
const journalTransactionService = require('./journal.service');
const auditLogService = require('./journalAuditLog.service');
const generalExport = require('./journal.generalExport');
const generalJournalService = require('./journal.general.service');
const pick = require('../../utils/pick');
const { ld } = require('../../utils/lodash');
const ApiResponse = require('../../utils/ApiResponse');
const { API_ACTOR } = require('../../constant/actor');

module.exports.createJournalTransaction = catchAsync(async (req, res) => {
  const body = { ...req.body, site: req.site.id, attachments: req.files };
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const data = await journalTransactionService.createJournalTransaction(body, null, performedBy);

  return ApiResponse.success(res, httpStatus.CREATED, 'Journal transaction created successfully', data);
});

module.exports.createExternalJournalTransaction = catchAsync(async (req, res) => {
  if (!req.site || !req.site.id) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Site ID is required (header x-site-id or query siteId)');
  }
  const payload = {
    ...req.body,
    site: req.site.id,
    attachments: req.files || [],
  };
  const pendingChange = await journalTransactionService.createExternalJournalTransaction(payload);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Journal entry request submitted successfully as pending change',
    pendingChange
  );
});

module.exports.voidJournalTransaction = catchAsync(async (req, res) => {
  const { journalId } = pick(req.params, ['journalId']);
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  await journalTransactionService.voidJournalTransaction(journalId, performedBy);
  return ApiResponse.success(res, httpStatus.OK, 'Journal transaction voided and reversed successfully');
});

module.exports.downloadImportTemplate = catchAsync(async (req, res) => {
  const precision = await settingService.getDecimalPrecision(req.site.id);
  const buffer = await journalTransactionService.getImportTemplateBuffer(req.site.id, precision);
  res.setHeader('Content-Disposition', 'attachment; filename="journals-template.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});

module.exports.previewJournalImport = catchAsync(async (req, res) => {
  const precision = await settingService.getDecimalPrecision(req.site.id);
  const data = await journalTransactionService.previewJournalImport(req.file, req.site.id, req.user.id, precision);
  return ApiResponse.success(res, httpStatus.OK, 'Pratinjau import jurnal', data);
});

module.exports.importJournalTransaction = catchAsync(async (req, res) => {
  const data = await journalTransactionService.importJournalTransaction(req.file, req.site.id, req.user.id, {
    previewToken: req.body.previewToken,
    performedByName: req.user.name,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Jurnal berhasil diimport', data);
});

module.exports.getJournalTransactions = catchAsync(async (req, res) => {
  const asArray = (value) => (value === undefined ? undefined : [].concat(value));
  const { account, tags, status, module: moduleKey, ...query } = req.query;
  const filters = {
    ...pick(query, ['startDate', 'endDate', 'transactionType', 'source', 'search']),
    status: asArray(status),
    modules: asArray(moduleKey),
    tags: asArray(tags),
    accounts: asArray(account),
  };
  const options = pick(query, ['sortBy', 'limit', 'page']);
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const data = await journalTransactionService.getJournalTransactions({ site: req.site.id, filters, options }, performedBy);

  return ApiResponse.success(res, httpStatus.OK, 'Get journal transactions success', data);
});

// Written as an escape: a literal BOM character is flagged as irregular whitespace
const UTF8_BOM = String.fromCharCode(0xfeff);

// Same filters as getJournalTransactions, so an export always matches what the list shows
const loadJournalsForExport = async (req, limits = {}) => {
  const asArray = (value) => (value === undefined ? undefined : [].concat(value));
  const { account, tags, status, sortBy, module: moduleKey, ...query } = req.query;
  const filters = {
    ...pick(query, ['startDate', 'endDate', 'transactionType', 'source', 'search']),
    status: asArray(status),
    modules: asArray(moduleKey),
    tags: asArray(tags),
    accounts: asArray(account),
  };
  const { startDate, endDate } = req.query;
  const [journals, precision] = await Promise.all([
    journalTransactionService.getAllJournalTransactions({
      site: req.site.id,
      filters,
      sortBy: sortBy || 'transactionDate:asc',
      ...limits,
    }),
    settingService.getDecimalPrecision(req.site.id),
  ]);
  return { journals, startDate, endDate, precision };
};

module.exports.exportJournalsXlsx = catchAsync(async (req, res) => {
  const { journals, startDate, endDate, precision } = await loadJournalsForExport(req);
  const ws = formatSheetMoney(
    XLSX.utils.aoa_to_sheet(journalExport.buildXlsxRows(journals, startDate, endDate, precision)),
    precision
  );
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Jurnal');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${journalExport.exportFilename(startDate, endDate, 'xlsx')}"`);
  res.send(buffer);
});

module.exports.exportJournalsCsv = catchAsync(async (req, res) => {
  const { journals, startDate, endDate, precision } = await loadJournalsForExport(req);
  const output = await new Promise((resolve, reject) => {
    stringify(journalExport.buildCsvRows(journals, precision), { delimiter: ',' }, (err, out) =>
      err ? reject(err) : resolve(out)
    );
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${journalExport.exportFilename(startDate, endDate, 'csv')}"`);
  // BOM so Excel reads UTF-8 (Indonesian account names) correctly
  res.send(UTF8_BOM + output);
});

module.exports.exportJournalsPdf = catchAsync(async (req, res) => {
  const { journals, startDate, endDate, precision } = await loadJournalsForExport(req, {
    maxJournals: journalTransactionService.EXPORT_MAX_JOURNALS_PDF,
    format: 'PDF',
  });
  const company = await getReportCompany(req.site);
  let buffer;
  try {
    buffer = await htmlToPdf(journalExport.buildPdfHtml(journals, startDate, endDate, precision, company), {
      ...reportPdfOptions(company, 'Daftar Jurnal', `${startDate} – ${endDate}`),
      continuationHeader: null,
      landscape: true,
    });
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Gagal generate PDF');
  }

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${journalExport.exportFilename(startDate, endDate, 'pdf')}"`);
  res.send(buffer);
});

module.exports.getJournalTransactionByAccount = catchAsync(async (req, res) => {
  const ldQuery = ld.chain(req.params).pick(['account']);
  const filter = {
    site: req.site.id,
  };
  const options = pick(req.query, ['sortBy', 'limit', 'page', 'transactionDate']);
  options.autopopulate = false;

  if (!ldQuery.isEmpty().value()) {
    filter.transactionDetail = ldQuery.value();
  }
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const data = await journalTransactionService.getJournalTransactionByAccount(filter, options, performedBy);

  return ApiResponse.success(res, httpStatus.OK, 'Get journal transaction by account success', data);
});

module.exports.getJournalTransactionDetail = catchAsync(async (req, res) => {
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const data = await journalTransactionService.getJournalTransactionDetail(req.params.id, req.site.id, performedBy);

  return ApiResponse.success(res, httpStatus.OK, 'Get journal transaction detail success', data);
});

const sendDetailXlsx = (res, rows, precision, filename) => {
  const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), precision);
  Object.keys(ws).forEach((address) => {
    if (ws[address] && ws[address].t === 'd') ws[address].z = 'dd/mm/yyyy';
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Jurnal Transaksi');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.send(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
};

const sendDetailPdf = async (res, html, company, title, filename) => {
  const { footerTemplate } = reportPdfOptions(company, title, '');
  const buffer = await htmlToPdf(html, {
    format: 'A4',
    margin: { top: '12mm', right: '14mm', bottom: '16mm', left: '14mm' },
    footerTemplate,
    landscape: true,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.send(buffer);
};

const filenamePart = (value) => String(value || 'tanpa-nomor').replace(/[^a-zA-Z0-9._-]+/g, '-');

const loadJournalDetailReport = async (req) => {
  const [journal, precision] = await Promise.all([
    journalTransactionService.getJournalTransactionDetail(req.params.id, req.site.id, req.user?.id),
    settingService.getDecimalPrecision(req.site.id),
  ]);
  if (!journal.transactionDetail?.length)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Jurnal tidak memiliki baris untuk diekspor');
  return detailExport.journalReport(journal, precision);
};

module.exports.exportJournalDetailPdf = catchAsync(async (req, res) => {
  const report = await loadJournalDetailReport(req);
  const company = await getReportCompany(req.site);
  return sendDetailPdf(
    res,
    detailExport.journalPdf(report, company),
    company,
    'Detail Jurnal',
    `jurnal-${filenamePart(report.number)}.pdf`
  );
});

module.exports.exportJournalDetailXlsx = catchAsync(async (req, res) => {
  const report = await loadJournalDetailReport(req);
  return sendDetailXlsx(
    res,
    detailExport.journalSheetRows(report),
    report.precision,
    `jurnal-${filenamePart(report.number)}.xlsx`
  );
});

const loadAccountReport = async (req, maxRows) => {
  const { account } = req.params;
  const { startDate, endDate } = req.query;
  const search = req.query.search || req.query.query || '';
  const ledger = await generalLedgerService.getGeneralLedger({
    site: req.site.id,
    startDate,
    endDate,
    accountIds: [account],
    rawAmounts: true,
    maxRows,
  });
  const entry = ledger.accounts[0];
  if (!entry) throw new ApiError(httpStatus.BAD_REQUEST, 'Akun tidak memiliki transaksi untuk diekspor');
  const report = detailExport.accountReport(entry, { startDate, endDate, search, precision: ledger.precision });
  if (!report.rows.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada baris sesuai filter untuk diekspor');
  if (report.rows.length > maxRows) throw new ApiError(httpStatus.BAD_REQUEST, `Maksimal ${maxRows} baris untuk ekspor ini`);
  return report;
};

module.exports.exportAccountTransactionsPdf = catchAsync(async (req, res) => {
  const report = await loadAccountReport(req, 2000);
  const company = await getReportCompany(req.site);
  return sendDetailPdf(
    res,
    detailExport.accountPdf(report, company),
    company,
    'Jurnal Transaksi',
    `jurnal-akun-${filenamePart(report.account.accountNumber)}.pdf`
  );
});

module.exports.exportAccountTransactionsXlsx = catchAsync(async (req, res) => {
  const report = await loadAccountReport(req, 10000);
  return sendDetailXlsx(
    res,
    detailExport.accountSheetRows(report),
    report.precision,
    `jurnal-akun-${filenamePart(report.account.accountNumber)}.xlsx`
  );
});

module.exports.getJournalTransactionByAccountReconcile = catchAsync(async (req, res) => {
  const ldQuery = ld.chain(req.params).pick(['account']);
  const filter = {
    site: req.site.id,
    ...pick(req.query, ['startDate', 'endDate', 'expenditure', 'query']),
  };
  const options = pick(req.query, ['sortBy', 'limit', 'page', 'query']);
  options.autopopulate = false;

  if (!ldQuery.isEmpty().value()) {
    filter.transactionDetail = ldQuery.value();
  }
  const data = await journalTransactionService.getJournalTransactionByAccountReconcile(filter, options);
  res.status(httpStatus.OK).send({ data });
});

module.exports.getJournalAuditLogs = catchAsync(async (req, res) => {
  const filter = { site: req.site.id };
  const { action, journal, startDate, endDate } = req.query;
  if (action) filter.action = action;
  if (journal) filter.journal = journal;
  if (startDate || endDate) {
    filter.createdAt = {};
    if (startDate) filter.createdAt.$gte = new Date(startDate);
    if (endDate) filter.createdAt.$lte = new Date(`${endDate}T23:59:59.999Z`);
  }
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  if (!options.sortBy) options.sortBy = 'createdAt:desc';

  const data = await auditLogService.getAuditLogs(filter, options);
  return ApiResponse.success(res, httpStatus.OK, 'Get journal audit logs success', data);
});

module.exports.getJournalAuditLogDetail = catchAsync(async (req, res) => {
  const data = await auditLogService.getAuditLogDetail(req.params.id, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get journal audit log detail success', data);
});

// General journal report (Laporan > Jurnal Umum)
const generalJournalFilters = (query) => {
  const asArray = (value) => (value === undefined ? undefined : [].concat(value));
  const { account, status, module: moduleKey, ...rest } = query;
  return {
    ...pick(rest, ['period', 'startDate', 'endDate', 'search', 'tagIds', 'untagged']),
    status: asArray(status),
    modules: asArray(moduleKey),
    accounts: asArray(account),
  };
};

module.exports.getGeneralJournal = catchAsync(async (req, res) => {
  const { order, page, limit } = req.query;
  const data = await generalJournalService.getGeneralJournal({
    site: req.site.id,
    filters: generalJournalFilters(req.query),
    order,
    page,
    limit,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get general journal success', data);
});

const sendFile = (res, contentType, disposition, body) => {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', disposition);
  return res.send(body);
};

const loadGeneralJournalExport = (req, limits = {}) =>
  generalJournalService.getGeneralJournalForExport({
    site: req.site.id,
    filters: generalJournalFilters(req.query),
    order: req.query.order,
    ...limits,
  });

const generalJournalPdf = async (req, res, disposition) => {
  const report = await loadGeneralJournalExport(req, {
    maxJournals: journalTransactionService.EXPORT_MAX_JOURNALS_PDF,
    format: 'PDF',
  });
  const buffer = await generalExport.toPdf(report, await getReportCompany(req.site));
  return sendFile(res, 'application/pdf', `${disposition}; filename="${generalExport.fileName(report, 'pdf')}"`, buffer);
};

module.exports.exportGeneralJournalPdf = catchAsync((req, res) => generalJournalPdf(req, res, 'attachment'));

// same PDF, opened inline so the browser can print it
module.exports.printGeneralJournal = catchAsync((req, res) => generalJournalPdf(req, res, 'inline'));

module.exports.exportGeneralJournalXlsx = catchAsync(async (req, res) => {
  const report = await loadGeneralJournalExport(req);
  const buffer = await generalExport.toXlsx(report, req.site.name);
  return sendFile(
    res,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    `attachment; filename="${generalExport.fileName(report, 'xlsx')}"`,
    buffer
  );
});

module.exports.exportGeneralJournalCsv = catchAsync(async (req, res) => {
  const report = await loadGeneralJournalExport(req);
  const output = await new Promise((resolve, reject) => {
    stringify(generalExport.buildCsvRows(report, req.site.name), { delimiter: ',' }, (err, out) =>
      err ? reject(err) : resolve(out)
    );
  });
  return sendFile(
    res,
    'text/csv; charset=utf-8',
    `attachment; filename="${generalExport.fileName(report, 'csv')}"`,
    UTF8_BOM + output
  );
});
