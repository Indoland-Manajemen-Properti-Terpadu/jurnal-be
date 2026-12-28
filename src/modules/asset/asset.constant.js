/** `sourceType` written on the journals this module creates. */
const JOURNAL_SOURCE = {
  PURCHASE: 'ASSET_PURCHASE',
  OPENING: 'ASSET_OPENING',
  DEPRECIATION: 'ASSET_DEPRECIATION',
  DISPOSAL: 'ASSET_DISPOSAL',
};

const DEPRECIATION_METHOD = ['straight_line', 'double_declining', 'none'];

/**
 * `CategoryAccount.categoryID`s an account of the asset form may come from, by `GET /accounts/simple?type=`.
 * fixed_asset: Aktiva Tetap. accumulated_depreciation: Depresiasi & Amortisasi. depreciation_expense: Beban.
 */
/** Why an asset left the books. damaged / lost need an approved berita acara (asset report). */
const DISPOSAL_TYPE = ['sold', 'fully_depreciated', 'scrapped', 'damaged', 'lost'];

const ASSET_ACCOUNT_CATEGORIES = {
  fixed_asset: ['AT'],
  accumulated_depreciation: ['DA'],
  depreciation_expense: ['BOP', 'BLN'],
};

module.exports = { JOURNAL_SOURCE, DEPRECIATION_METHOD, DISPOSAL_TYPE, ASSET_ACCOUNT_CATEGORIES };
