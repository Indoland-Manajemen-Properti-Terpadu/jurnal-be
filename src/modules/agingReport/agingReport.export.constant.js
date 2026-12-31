const EXPORT_STATUS = { PROCESSING: 'PROCESSING', READY: 'READY', FAILED: 'FAILED' };
const CONTENT_TYPES = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
};

module.exports = {
  EXPORT_STATUS,
  CONTENT_TYPES,
  KEEP_SECONDS: 24 * 60 * 60,
  // a restart loses a running export: after this time it counts as failed
  STALE_MS: 10 * 60 * 1000,
  // a MongoDB document holds 16 MB
  MAX_FILE_BYTES: 15 * 1024 * 1024,
};
