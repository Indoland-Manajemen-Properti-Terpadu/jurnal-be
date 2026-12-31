const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const reportPool = require('../../workers/report.pool');
const { getReportCompany } = require('../../utils/reportCompany');
const { normalize } = require('../../utils/reportTags');
const { formatDateId } = require('../../utils/formatDateId');
const { sendNotification } = require('../notification/notification.service');
const { reportBounds } = require('./agingReport.calc');
const { getPosition } = require('./agingReport.position');
const { exportView } = require('./agingReport.views');
const { AgingExport } = require('./agingReport.export.model');
const { EXPORT_STATUS, MAX_FILE_BYTES, STALE_MS } = require('./agingReport.export.constant');
const exporter = require('./agingReport.export');

const PAGES = {
  receivable: { name: 'Umur Piutang', path: '/result-reports/business-overview/receivable-aging' },
  payable: { name: 'Umur Hutang', path: '/result-reports/business-overview/payable-aging' },
};
const FORMAT_NAMES = { pdf: 'PDF', xlsx: 'Excel', csv: 'CSV' };

/**
 * Build one export file from the position the page shows. Excel is written in a report worker thread: thousands of
 * styled rows would hold every other request.
 * @param {Object} site site document
 * @param {'receivable'|'payable'} kind
 * @param {'pdf'|'xlsx'|'csv'} format
 * @param {Object} options asOf, tagIds, untagged
 * @returns {Promise<{ body: Buffer|string, fileName: string }>}
 */
const buildFile = async (site, kind, format, options) => {
  const [position, company] = await Promise.all([getPosition(site.id, kind, options), getReportCompany(site)]);
  const report = exportView(position);
  const builders = {
    pdf: () => exporter.toPdf(report, company),
    csv: () => exporter.toCsv(report, company),
    xlsx: async () =>
      Buffer.from(await reportPool.run('agingXlsx', { report, company }, () => exporter.toXlsx(report, company))),
  };
  return { body: await builders[format](), fileName: exporter.fileName(report, format) };
};

const view = (job) => {
  const isStale = job.status === EXPORT_STATUS.PROCESSING && Date.now() - job.createdAt.getTime() > STALE_MS;
  return {
    id: String(job._id),
    format: job.format,
    asOf: job.asOf,
    status: isStale ? EXPORT_STATUS.FAILED : job.status,
    message: isStale ? 'Ekspor terhenti sebelum selesai. Silakan ekspor lagi.' : job.message,
    fileName: job.fileName,
  };
};

const finish = async (job, site) => {
  const page = PAGES[job.kind];
  const file = `${page.name} per ${formatDateId(job.asOf)} (${FORMAT_NAMES[job.format]})`;
  const notify = (title, message, link) =>
    sendNotification({ site: job.site, user: job.user, type: 'REPORT_EXPORT', title, message, link });
  try {
    const { body, fileName } = await buildFile(site, job.kind, job.format, {
      asOf: job.asOf,
      tagIds: job.tagIds.map(String),
      untagged: job.untagged,
    });
    const content = Buffer.from(body);
    if (content.length > MAX_FILE_BYTES)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Berkas terlalu besar. Pilih format Excel atau CSV.');
    await AgingExport.updateOne({ _id: job._id }, { status: EXPORT_STATUS.READY, content, fileName });
    await notify('Ekspor siap diunduh', file, `${page.path}?export=${job._id}`);
  } catch (error) {
    logger.error(`Aging export ${job._id} failed: ${error.message}`);
    const message = error instanceof ApiError ? error.message : 'Berkas gagal dibuat. Silakan coba lagi.';
    await AgingExport.updateOne({ _id: job._id }, { status: EXPORT_STATUS.FAILED, message });
    await notify('Ekspor gagal', `${file}. ${message}`, page.path);
  }
};

// One at a time: several large PDF renders together can exhaust the memory of the server.
let queue = Promise.resolve();
// The exports this process is making. A record that a restart left behind is not here, so it blocks no new export.
const running = new Map();

/**
 * Start an export in the background. Asking again for a file still being made returns that one.
 * @param {Object} site site document
 * @param {string} userId
 * @param {'receivable'|'payable'} kind
 * @param {{ format: string, asOf?: string, tagIds?: string|string[], untagged?: boolean }} options
 * @returns {Promise<Object>} the export and its status
 */
const startExport = async (site, userId, kind, { format, ...options }) => {
  const { ids, untagged } = normalize(options.tagIds, options.untagged);
  const request = {
    site: site.id,
    user: userId,
    kind,
    format,
    asOf: reportBounds(options.asOf).asOf,
    tagIds: ids.sort(),
    untagged,
  };
  const key = JSON.stringify(request);
  if (!running.has(key)) {
    const creating = AgingExport.create(request);
    running.set(key, creating);
    queue = queue
      .then(async () => finish(await creating, site))
      .catch((error) => logger.error(`Aging export was not recorded: ${error.message}`))
      .finally(() => running.delete(key));
  }
  return view(await running.get(key));
};

const findExport = async (siteId, userId, kind, exportId, projection) => {
  const job = await AgingExport.findOne({ _id: exportId, site: siteId, user: userId, kind }, projection);
  if (!job) throw new ApiError(httpStatus.NOT_FOUND, 'Berkas ekspor tidak ditemukan atau sudah kedaluwarsa.');
  return job;
};

/** The status of the user's own export. */
const getExport = async (...args) => view(await findExport(...args));

/** The file of the user's own finished export. */
const getExportFile = async (...args) => {
  const job = await findExport(...args, '+content');
  if (job.status !== EXPORT_STATUS.READY) throw new ApiError(httpStatus.CONFLICT, 'Berkas ekspor belum siap.');
  return { body: job.content, fileName: job.fileName, format: job.format };
};

module.exports = { buildFile, startExport, getExport, getExportFile };
