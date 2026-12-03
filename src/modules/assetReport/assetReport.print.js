const fs = require('fs');
const path = require('path');
const httpStatus = require('http-status');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatMoney } = require('../../utils/money');
const { Site } = require('../../models');
const settingService = require('../setting/setting.service');
const { REPORT_TYPE_LABEL, REPORT_DOC_TITLE, REPORT_OCCURRENCE, REPORT_DOCUMENT_SOURCE } = require('./assetReport.constant');
const { buildSignatures } = require('./assetReport.signatures');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const TZ = 'Asia/Jakarta';
const day = (value) => (value ? moment(value).tz(TZ).format('DD/MM/YYYY') : '-');
const dayTime = (value) => (value ? `${moment(value).tz(TZ).format('DD/MM/YYYY HH:mm')} WIB` : '');
const accountName = (account) => (account ? `${account.accountNumber || ''} ${account.name || ''}`.trim() : '');

// signature blocks per row: all of them up to three, then rows of two (four) or three, so the table is always full
const signaturesPerRow = (count) => {
  if (count <= 3) return count;
  return count === 4 ? 2 : 3;
};

// Same look as the other reports (profit and loss, journals): Arial, a centered heading, tables with a header band
// in the brand color, light row lines and pale blue highlights.
const CSS = `
  @page { size: A4; }
  body { font-family: Arial, sans-serif; font-size: 11px; color: #222; margin: 20px; }
  .head { text-align: center; line-height: 1.5; margin-bottom: 14px; }
  .head b { font-size: 16px; text-transform: uppercase; }
  .head .no { color: #555; }
  p { margin: 0 0 8px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th { background: ${PDF_COLOR}; color: #fff; padding: 6px 8px; text-align: left; font-size: 11px; }
  td { padding: 4px 8px; border-bottom: 1px solid #eee; vertical-align: top; }
  td.label { width: 38%; background: #f0f4fc; color: #333; }
  td.right, th.right { text-align: right; }
  tr.total td { font-weight: bold; background: #e3eaf8; }
  tr.avoid { page-break-inside: avoid; }
  .text { white-space: pre-line; }
  ul { margin: 0; padding-left: 16px; }
  .photos { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .photos figure { margin: 0; width: 31.5%; page-break-inside: avoid; }
  .photos img { width: 100%; max-height: 180px; object-fit: contain; border: 1px solid #ddd; }
  .photos figcaption { font-size: 9px; color: #777; word-break: break-all; }
  table.sign { table-layout: fixed; page-break-inside: avoid; }
  table.sign td { border: 1px solid #ddd; text-align: center; padding: 6px 8px; }
  table.sign td.empty { border: none; }
  .sign .title { background: #f0f4fc; margin: -6px -8px 6px; padding: 5px 8px; font-size: 10px; color: #333; }
  .sign .space { height: 58px; display: flex; align-items: center; justify-content: center; }
  .sign .space img { max-width: 100%; max-height: 54px; object-fit: contain; }
  .sign .when { font-size: 8.5px; color: #777; }
  .stamp { font-size: 9px; color: ${PDF_COLOR}; border: 1px solid ${PDF_COLOR}; border-radius: 3px; padding: 3px 6px; line-height: 1.35; }
  .stamp.rejected { color: #a11; border-color: #a11; }
  .waiting { font-size: 9px; color: #999; }
  .sign .name { border-top: 1px solid #333; padding-top: 3px; font-weight: bold; min-height: 14px; }
  .sign .role { font-size: 10px; color: #555; }
  .sign .note { margin-top: 3px; font-size: 9px; color: #555; text-align: left; }
  .foot { margin-top: 14px; padding-top: 6px; border-top: 1px solid #eee; font-size: 9px; color: #777; }
`;

const rowsHtml = (rows) =>
  rows
    .map(
      ([label, value]) => `<tr><td class="label">${escapeHtml(label)}</td><td class="right">${escapeHtml(value)}</td></tr>`
    )
    .join('');

// what stands in the signature space: the signature the person uploaded (the time goes under the name), else a stamp
const signatureSpace = (sig, images) => {
  if (sig.state === 'waiting') return '<span class="waiting">menunggu tanda tangan</span>';
  if (sig.image && images[sig.image.id]) {
    return `<img src="${images[sig.image.id]}" alt="Tanda tangan ${escapeHtml(sig.name || '')}">`;
  }
  const rejected = sig.state === 'rejected';
  return `<span class="stamp ${rejected ? 'rejected' : ''}">${
    rejected ? 'Ditolak' : 'Ditandatangani elektronik'
  }<br>${escapeHtml(dayTime(sig.signedAt))}</span>`;
};

const signatureCell = (sig, images) => `<td>
      <div class="title">${escapeHtml(sig.title)}</div>
      <div class="space">${signatureSpace(sig, images)}</div>
      <div class="name">${escapeHtml(sig.name || '')}</div>
      <div class="role">${escapeHtml(sig.role)}</div>
      ${
        sig.state === 'signed' && sig.image && images[sig.image.id]
          ? `<div class="when">Ditandatangani elektronik ${escapeHtml(dayTime(sig.signedAt))}</div>`
          : ''
      }
      ${sig.note ? `<div class="note">Catatan: ${escapeHtml(sig.note)}</div>` : ''}
    </td>`;

/** The signature blocks as table rows of `signaturesPerRow` cells; the last row is padded so the cells keep their width. */
const signatureRows = (signatures, images) => {
  const perRow = signaturesPerRow(signatures.length);
  const rows = [];
  for (let i = 0; i < signatures.length; i += perRow) rows.push(signatures.slice(i, i + perRow));
  return rows
    .map((row) => {
      const cells = row.map((sig) => signatureCell(sig, images));
      while (cells.length < perRow) cells.push('<td class="empty"></td>');
      return `<tr class="avoid">${cells.join('')}</tr>`;
    })
    .join('');
};

/**
 * HTML of a berita acara for the PDF. Everything that comes from data is escaped.
 * @param {Object} report - the JSON of the report
 * @param {{siteName?: string, precision?: number, images?: Object<string, string>}} [options] - `images`: data URI by attachment id
 * @returns {string}
 */
const buildReportHtml = (report, { siteName = '', precision = 2, images = {} } = {}) => {
  const money = (value) => `Rp ${formatMoney(value, precision)}`;
  const s = report.snapshot;
  const booked = report.result || null;
  const gainLoss = report.result ? report.result.gainLoss : s.estimatedGainLoss;
  const side = gainLoss < 0 ? 'rugi' : 'laba';
  const gainLossLabel = report.result ? `${side === 'rugi' ? 'Rugi' : 'Laba'} yang dibukukan` : `Perkiraan ${side}`;
  const assetRows = [
    ['Kode aset', s.code],
    ['Nama aset', s.name],
    s.categoryName && ['Kategori', s.categoryName],
    s.location && ['Lokasi', s.location],
    (s.brand || s.modelType) && ['Merek / model', [s.brand, s.modelType].filter(Boolean).join(' / ')],
    s.serialNumber && ['Nomor seri', s.serialNumber],
    ['Tanggal perolehan', day(s.acquisitionDate)],
    ['Nilai perolehan', money(s.acquisitionCost)],
    [
      booked ? 'Akumulasi penyusutan saat pelepasan' : 'Akumulasi penyusutan s/d tanggal kejadian',
      money(booked ? booked.accumulatedDepreciation : s.accumulatedDepreciation),
    ],
    ['Nilai buku', money(booked ? booked.bookValue : s.bookValue)],
  ].filter(Boolean);
  const received =
    report.proceedsAmount > 0
      ? `${money(report.proceedsAmount)}${report.proceedsAccount ? ` (${accountName(report.proceedsAccount)})` : ''}`
      : 'Tidak ada';
  const attachments = report.attachments || [];
  const photos = attachments.filter((file) => images[file.id]);
  const signatures = buildSignatures(report);

  return `<!doctype html>
<html><head><meta charset="utf-8"><style>${CSS}</style></head><body>
  <div class="head">
    <b>${escapeHtml(REPORT_DOC_TITLE[report.type])}</b><br>
    ${siteName ? `${escapeHtml(siteName)}<br>` : ''}
    <span class="no">Nomor: ${escapeHtml(report.number)} &middot; ${escapeHtml(REPORT_TYPE_LABEL[report.type])}</span>
  </div>

  <p>Pada tanggal ${escapeHtml(day(report.incidentDate))} ${escapeHtml(
    REPORT_OCCURRENCE[report.type]
  )} aset perusahaan dengan data berikut:</p>

  <table>
    <thead><tr><th colspan="2">Data Aset</th></tr></thead>
    <tbody>${rowsHtml(assetRows)}</tbody>
  </table>

  <table>
    <thead><tr><th>${report.type === 'sold' ? 'Alasan dan Keterangan Penjualan' : 'Kronologi dan Penyebab'}</th></tr></thead>
    <tbody><tr><td class="text">${escapeHtml(report.description)}</td></tr></tbody>
  </table>

  <table>
    <thead><tr><th>Bukti Pendukung</th></tr></thead>
    <tbody><tr><td>${
      attachments.length > 0
        ? `<ul>${attachments.map((file) => `<li>${escapeHtml(file.fileName)}</li>`).join('')}</ul>${
            photos.length > 0
              ? `<div class="photos">${photos
                  .map(
                    (file) =>
                      `<figure><img src="${images[file.id]}" alt="${escapeHtml(file.fileName)}"><figcaption>${escapeHtml(
                        file.fileName
                      )}</figcaption></figure>`
                  )
                  .join('')}</div>`
              : ''
          }`
        : 'Tidak ada bukti yang dilampirkan.'
    }</td></tr></tbody>
  </table>

  <table>
    <thead><tr><th colspan="2">Dampak Pembukuan</th></tr></thead>
    <tbody>
      ${
        booked && booked.journalDate
          ? `<tr><td class="label">Tanggal jurnal</td><td class="right">${escapeHtml(day(booked.journalDate))}</td></tr>`
          : ''
      }
      <tr><td class="label">${
        report.type === 'sold' ? 'Harga jual' : 'Klaim, ganti rugi, atau hasil barang bekas'
      }</td><td class="right">${escapeHtml(received)}</td></tr>
      <tr class="total"><td>${escapeHtml(gainLossLabel)}</td><td class="right">${escapeHtml(
    money(Math.abs(gainLoss))
  )}</td></tr>
    </tbody>
  </table>

  <table class="sign">
    <thead><tr><th colspan="${signaturesPerRow(signatures.length)}">Tanda Tangan</th></tr></thead>
    <tbody>${signatureRows(signatures, images)}</tbody>
  </table>

  <p class="foot">Dokumen ini ditandatangani secara elektronik melalui sistem akuntansi pada waktu yang tercantum. Kolom tanda tangan yang masih kosong dapat dibubuhi tanda tangan basah setelah dicetak.</p>
</body></html>`;
};

const IMAGE_TYPES = ['image/jpeg', 'image/png'];

/** The evidence photos as data URIs, so the PDF carries them. A file that cannot be read is left out. */
const embeddedImages = (report) =>
  Object.fromEntries(
    [report.makerSignature, ...(report.approvalSignatures || []).map((s) => s.media), ...(report.attachments || [])]
      .filter((file) => file && file.filePath && IMAGE_TYPES.includes(file.mimeType))
      .map((file) => {
        try {
          // the path was made by the upload (`uploads/<random name>`), never typed by a user
          const data = fs.readFileSync(path.resolve(file.filePath)); // eslint-disable-line security/detect-non-literal-fs-filename
          return [file.id || String(file._id), `data:${file.mimeType};base64,${data.toString('base64')}`];
        } catch (error) {
          return [file.id || String(file._id), null];
        }
      })
      .filter(([, uri]) => uri)
  );

/**
 * The BA document: generated PDF or the original file supplied by the user.
 * @param {Object} report - the JSON of the report
 * @param {string} site
 * @returns {Promise<{buffer: Buffer, filename: string, contentType: string}>}
 */
const printAssetReport = async (report, site) => {
  if (report.documentSource === REPORT_DOCUMENT_SOURCE.UPLOADED) {
    const source = report.sourceDocument;
    if (!source || !source.filePath) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Dokumen berita acara tidak ditemukan');
    }
    try {
      const uploadRoot = path.resolve('./uploads');
      const sourcePath = path.resolve(source.filePath);
      const relativePath = path.relative(uploadRoot, sourcePath);
      if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
        throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Dokumen berita acara tidak dapat dibaca');
      }
      const buffer = fs.readFileSync(sourcePath); // eslint-disable-line security/detect-non-literal-fs-filename
      const documentTypes = {
        'application/pdf': { extension: 'pdf', valid: () => buffer.subarray(0, 5).toString('ascii') === '%PDF-' },
        'image/jpeg': { extension: 'jpg', valid: () => buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
        'image/png': {
          extension: 'png',
          valid: () => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
        },
      };
      const type = documentTypes[source.mimeType];
      if (!type || !type.valid()) {
        throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Dokumen berita acara tidak dapat dibaca');
      }
      return {
        buffer,
        filename: `${report.number.replace(/\//g, '-')}.${type.extension}`,
        contentType: source.mimeType,
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Gagal membaca dokumen berita acara');
    }
  }

  const [siteDoc, precision] = await Promise.all([
    Site.findById(site).select('name').lean(),
    settingService.getDecimalPrecision(site),
  ]);
  try {
    const html = buildReportHtml(report, { siteName: siteDoc && siteDoc.name, precision, images: embeddedImages(report) });
    // the margin of the other reports
    const buffer = await htmlToPdf(html, { format: 'A4', margin: '10mm' });
    return { buffer, filename: `${report.number.replace(/\//g, '-')}.pdf`, contentType: 'application/pdf' };
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Gagal membuat PDF');
  }
};

/** ProApps' sync field is always a PDF, including when the official uploaded BA is a photo. */
const pdfForProappsSync = async (report, site) => {
  const document = await printAssetReport(report, site);
  if (document.contentType === 'application/pdf') return document.buffer;
  const source = `data:${document.contentType};base64,${document.buffer.toString('base64')}`;
  const html = `<!doctype html><html><head><style>@page{size:A4;margin:10mm}body{margin:0}img{display:block;max-width:100%;max-height:277mm;object-fit:contain;margin:auto}</style></head><body><img src="${source}" alt="Berita acara aset"></body></html>`;
  return htmlToPdf(html, { format: 'A4', margin: '10mm' });
};

module.exports = { buildReportHtml, printAssetReport, pdfForProappsSync };
