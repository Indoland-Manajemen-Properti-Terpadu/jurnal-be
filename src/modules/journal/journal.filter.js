const moment = require('moment');

const { getModuleFilter } = require('./journal.source');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toDate = (value, edge) => moment(value)[edge === 'end' ? 'endOf' : 'startOf']('day').toDate();

/**
 * Build the Mongo filter for the journal list. Pure (no DB access) so it can be unit tested.
 * Filters that need a lookup first (account, description search) are passed in as resolved ids.
 * @param {Object} params
 * @param {Object|String} params.site
 * @param {String} [params.startDate] - YYYY-MM-DD, inclusive
 * @param {String} [params.endDate] - YYYY-MM-DD, inclusive
 * @param {String|String[]} [params.status] - ACTIVE | VOID | REVERSAL
 * @param {String} [params.transactionType] - one of TRANSACTION_TYPES (journal.constant.js)
 * @param {String} [params.source] - `manual` (sourceType empty) or `system` (created by another module)
 * @param {String|String[]} [params.modules] - one or more of MODULE_KEYS (journal.source.js)
 * @param {String[]} [params.tags]
 * @param {String} [params.search] - matches transaction number and notes
 * @param {Array} [params.detailIds] - journal detail ids that match the account filter
 * @param {Array} [params.searchDetailIds] - journal detail ids whose description matches `search`
 * @returns {Object}
 */
const buildJournalListFilter = ({
  site,
  startDate,
  endDate,
  status,
  transactionType,
  source,
  modules,
  tags,
  untagged,
  search,
  detailIds,
  searchDetailIds,
} = {}) => {
  const filter = { site, deleted: false };
  const and = [];

  if (startDate || endDate) {
    filter.transactionDate = {};
    if (startDate) filter.transactionDate.$gte = toDate(startDate, 'start');
    if (endDate) filter.transactionDate.$lte = toDate(endDate, 'end');
  }

  if (status) filter.status = Array.isArray(status) ? { $in: status } : status;
  if (transactionType) filter.transactionType = transactionType;

  if (source === 'manual') and.push(getModuleFilter('manual'));
  if (source === 'system') and.push({ $or: [{ sourceType: { $nin: [null, ''] } }, { transactionType: 'OPENING_BALANCE' }] });

  const moduleFilters = modules ? [].concat(modules).map(getModuleFilter).filter(Boolean) : [];
  if (moduleFilters.length) and.push({ $or: moduleFilters });

  if (untagged)
    and.push({
      $or: [
        ...(tags && tags.length ? [{ tags: { $in: tags } }] : []),
        { tags: { $size: 0 } },
        { tags: { $exists: false } },
        { tags: null },
      ],
    });
  else if (tags && tags.length) filter.tags = { $in: tags };

  if (detailIds) and.push({ transactionDetail: { $in: detailIds } });

  const keyword = search ? String(search).trim() : '';
  if (keyword) {
    const or = [
      { notes: { $regex: escapeRegex(keyword), $options: 'i' } },
      { referenceNumber: { $regex: escapeRegex(keyword), $options: 'i' } },
    ];
    // `#17050` is how a journal number is shown
    const numberText = keyword.replace(/^#/, '');
    if (/^\d+$/.test(numberText)) or.push({ transactionNumber: Number(numberText) });
    if (searchDetailIds && searchDetailIds.length) or.push({ transactionDetail: { $in: searchDetailIds } });
    and.push({ $or: or });
  }

  if (and.length) filter.$and = and;
  return filter;
};

module.exports = { buildJournalListFilter, escapeRegex };
