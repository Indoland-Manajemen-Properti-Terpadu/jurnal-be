const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PAGE_MARGIN, pageFooter } = require('../purchase/purchase.pdfLayout');
const companyProfileService = require('../companyProfile/companyProfile.service');
const { OPNAME_STATUS } = require('./stock.constant');
const { buildOpnameReportHtml } = require('./stockOpname.pdf');
const service = require('./stockOpname.service');

/** A document number usable in a file name (`SO/2026/11/0003` holds slashes). */
const fileSafe = (value) => String(value || '').replace(/[^A-Za-z0-9._-]+/g, '-');

/**
 * PDF of the berita acara of a posted opname. Shows books, differences and values, so the caller must be allowed to see
 * them (the route checks it).
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const printOpnameReport = async (opnameId, site) => {
  const doc = await service.getOpname(opnameId, site);
  if (doc.status !== OPNAME_STATUS.POSTED) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Berita acara hanya tersedia untuk opname yang sudah diposting');
  }
  const [opname, company] = await Promise.all([
    service.describe(site, doc, { canSeeValues: true }),
    companyProfileService.getCompanyForDocuments(site),
  ]);
  const who = (action) => (opname.history.find((h) => h.action === action) || {}).user;
  const html = buildOpnameReportHtml({
    opname,
    company,
    submittedBy: who('Dikirim untuk persetujuan'),
    approvedBy: who('Disetujui dan diposting'),
    precision: opname.precision,
  });
  let buffer;
  try {
    buffer = await htmlToPdf(html, { margin: PAGE_MARGIN, footerTemplate: pageFooter(opname.number) });
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Gagal membuat PDF');
  }
  return { buffer, filename: `berita-acara-${fileSafe(opname.number)}.pdf` };
};

module.exports = { printOpnameReport };
