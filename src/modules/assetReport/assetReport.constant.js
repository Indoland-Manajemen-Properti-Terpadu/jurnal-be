/** Status of a berita acara (asset write-off report). A rejected report is closed; a new one is made instead. */
const REPORT_STATUS = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
};

/** Source of the official asset release document: generated from report data or uploaded by the submitter. */
const REPORT_DOCUMENT_SOURCE = {
  GENERATED: 'GENERATED',
  UPLOADED: 'UPLOADED',
};

/** Why the asset leaves the books. Every release needs an approved berita acara (same values as `disposalType` of an asset). */
const REPORT_TYPE = {
  SOLD: 'sold',
  SCRAPPED: 'scrapped',
  FULLY_DEPRECIATED: 'fully_depreciated',
  DAMAGED: 'damaged',
  LOST: 'lost',
};

const REPORT_TYPE_LABEL = {
  [REPORT_TYPE.SOLD]: 'Dijual',
  [REPORT_TYPE.SCRAPPED]: 'Dimusnahkan',
  [REPORT_TYPE.FULLY_DEPRECIATED]: 'Habis disusutkan',
  [REPORT_TYPE.DAMAGED]: 'Rusak berat',
  [REPORT_TYPE.LOST]: 'Hilang',
};

/** Title of the document by type. */
const REPORT_DOC_TITLE = {
  [REPORT_TYPE.SOLD]: 'Berita Acara Penjualan Aset',
  [REPORT_TYPE.SCRAPPED]: 'Berita Acara Pelepasan Aset',
  [REPORT_TYPE.FULLY_DEPRECIATED]: 'Berita Acara Pelepasan Aset',
  [REPORT_TYPE.DAMAGED]: 'Berita Acara Penghapusan Aset',
  [REPORT_TYPE.LOST]: 'Berita Acara Penghapusan Aset',
};

/** What happened, as the sentence that opens the document ("Pada tanggal … <this> aset perusahaan …"). */
const REPORT_OCCURRENCE = {
  [REPORT_TYPE.SOLD]: 'dilakukan penjualan atas',
  [REPORT_TYPE.SCRAPPED]: 'dilakukan pembuangan atau pelepasan atas',
  [REPORT_TYPE.FULLY_DEPRECIATED]: 'dilakukan pelepasan atas aset yang sudah habis disusutkan, yaitu',
  [REPORT_TYPE.DAMAGED]: 'terjadi kerusakan berat yang tidak dapat diperbaiki pada',
  [REPORT_TYPE.LOST]: 'terjadi kehilangan pada',
};

/** The approval step of the reports (Settings > Alur Persetujuan), see approval.catalog.js. */
const APPROVAL_STEP = 'ASSET_WRITE_OFF';

/** The most evidence files (photos, a police report) a report can carry. */
const MAX_EVIDENCE = 5;

module.exports = {
  REPORT_STATUS,
  REPORT_DOCUMENT_SOURCE,
  REPORT_TYPE,
  REPORT_TYPE_LABEL,
  REPORT_DOC_TITLE,
  REPORT_OCCURRENCE,
  APPROVAL_STEP,
  MAX_EVIDENCE,
};
