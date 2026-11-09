/** `sourceType` written on the journals this module creates. */
const JOURNAL_SOURCE = {
  PURCHASE: 'ASSET_PURCHASE',
  DEPRECIATION: 'ASSET_DEPRECIATION',
  DISPOSAL: 'ASSET_DISPOSAL',
};

const DEPRECIATION_METHOD = ['straight_line', 'double_declining', 'none'];

module.exports = { JOURNAL_SOURCE, DEPRECIATION_METHOD };
