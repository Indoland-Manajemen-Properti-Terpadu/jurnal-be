const { JOURNAL_SOURCE } = require('./asset.constant');

/**
 * Why an asset cannot be deleted, or null. Deleting is for an asset that was entered by mistake, so nothing may have
 * happened to it yet: it is pending, or active with only its purchase journal (that journal is then reversed).
 * An asset with depreciation or disposal journals, or with a berita acara, left a trail and is released instead.
 * Pure (no mongoose), so it can be unit tested.
 * @param {{status: string}} asset
 * @param {{journalSources?: string[], hasReport?: boolean}} [activity] - `sourceType` of the asset's active journals
 * @returns {string|null}
 */
const deletionBlocker = (asset, { journalSources = [], hasReport = false } = {}) => {
  if (!['pending', 'active'].includes(asset.status)) {
    return 'Aset yang sudah dilepas atau habis disusutkan tidak bisa dihapus';
  }
  if (hasReport) return 'Aset ini punya berita acara, jadi tidak bisa dihapus';
  if (journalSources.some((source) => source !== JOURNAL_SOURCE.PURCHASE)) {
    return 'Aset sudah punya jurnal penyusutan atau pelepasan. Gunakan Lepas Aset';
  }
  return null;
};

module.exports = { deletionBlocker };
