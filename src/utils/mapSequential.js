/** Execute async work in order; database sessions cannot run operations in parallel. */
const mapSequential = async (items, mapper) => {
  const result = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const item of items) {
    // eslint-disable-next-line no-await-in-loop
    result.push(await mapper(item));
  }
  return result;
};

module.exports = mapSequential;
