/**
 * Pure rules of the asset berita acara (no mongoose, so they can be unit tested).
 */
const { isUnrestricted } = require('../../utils/permissionRights');

/** Super Admin may sign each BA approval level, including a BA they submitted. API tokens never approve. */
const decisionOptions = (actor) => ({ segregation: !(actor && !actor.isApiToken && isUnrestricted(actor)) });

/** `BA/ASET/2026/11/0001`: the running number is per site and month. */
const formatReportNumber = (year, month, seq) =>
  `BA/ASET/${year}/${String(month).padStart(2, '0')}/${String(seq).padStart(4, '0')}`;

/**
 * Why an asset cannot get a berita acara, or null. An active or fully depreciated asset can be written off; one report
 * may wait for approval per asset.
 * @param {Object|null} asset
 * @param {{hasOpenReport?: boolean}} [options]
 * @returns {string|null}
 */
const reportBlocker = (asset, { hasOpenReport = false } = {}) => {
  if (!asset) return 'Aset tidak ditemukan';
  if (!['active', 'fully_depreciated'].includes(asset.status)) {
    return 'Berita acara hanya bisa dibuat untuk aset yang aktif atau habis disusutkan';
  }
  if (hasOpenReport) return 'Aset ini sudah punya berita acara yang menunggu persetujuan';
  return null;
};

/**
 * The problem with the date the incident happened, or null. A closed period may move the journal to a later date.
 * @param {string} incidentDate - YYYY-MM-DD
 * @param {string} acquisitionDate - YYYY-MM-DD
 * @param {string} today - YYYY-MM-DD
 * @returns {string|null}
 */
const incidentDateProblem = (incidentDate, acquisitionDate, today) => {
  if (incidentDate > today) return 'Tanggal kejadian tidak boleh di masa depan';
  if (incidentDate < acquisitionDate) return 'Tanggal kejadian tidak boleh sebelum tanggal perolehan';
  return null;
};

/**
 * What the type of release needs, or null. A sale needs a price; any amount received (price, insurance claim,
 * compensation) needs the account that receives it; "fully depreciated" is only for an asset with nothing left
 * to write off (its book value is at most the residual value).
 * @param {string} type
 * @param {{proceedsAmount?: number, proceedsAccount?: string|null, bookValue?: number, residualValue?: number}} [facts]
 * @returns {string|null}
 */
const typeProblem = (type, { proceedsAmount = 0, proceedsAccount = null, bookValue = 0, residualValue = 0 } = {}) => {
  if (type === 'sold' && !(proceedsAmount > 0)) return 'Harga jual wajib diisi untuk aset yang dijual';
  if (proceedsAmount > 0 && !proceedsAccount) return 'Akun penerimaan wajib diisi bila ada harga jual atau klaim';
  if (type === 'fully_depreciated' && bookValue > residualValue + 0.005) {
    return 'Aset belum habis disusutkan pada tanggal itu, pilih jenis lain';
  }
  return null;
};

/**
 * A lost asset must have a loss report; other evidence is optional.
 * @param {string} type
 * @param {number} fileCount - evidence files uploaded with the report
 * @returns {string|null}
 */
const evidenceProblem = (type, fileCount) =>
  type === 'lost' && fileCount < 1 ? 'Lampirkan laporan kehilangan untuk aset yang hilang atau dicuri' : null;

/** Each BA document mode has a different approval proof. */
const approvalDocumentProblem = (source, { hasSignature = false, verifiedDocument = false } = {}) => {
  if (source === 'UPLOADED') {
    if (hasSignature) return 'Dokumen sendiri tidak perlu tanda tangan ulang di aplikasi';
    if (!verifiedDocument) return 'Periksa tanda tangan dan kecocokan dokumen sebelum menyetujui';
    return null;
  }
  return hasSignature ? null : 'Unggah tanda tangan untuk menyetujui berita acara';
};

module.exports = {
  decisionOptions,
  formatReportNumber,
  reportBlocker,
  incidentDateProblem,
  typeProblem,
  evidenceProblem,
  approvalDocumentProblem,
};
