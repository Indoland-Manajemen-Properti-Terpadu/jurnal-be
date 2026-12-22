/** Read the same filtered list without pagination only for an internal export call. */
const queryList = async (Model, filter, options, all = false) => {
  if (!all) return Model.paginate(filter, options);
  const sort = options.sortBy
    .split(',')
    .map((part) => {
      const [field, direction] = part.split(':');
      return `${direction === 'desc' ? '-' : ''}${field}`;
    })
    .join(' ');
  const stableSort = options.sortBy.split(',').some((part) => part.split(':')[0] === '_id') ? sort : `${sort} _id`;
  const results = await Model.find(filter, {}, { autopopulate: !!options.autopopulate }).sort(stableSort).exec();
  return { results, totalResults: results.length, page: 1, limit: results.length, totalPages: results.length ? 1 : 0 };
};

module.exports = { queryList };
