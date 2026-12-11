/**
 * Replace the bare id in `field` of each document with `{ id, transactionNumber }`, so a page can show the number of the
 * linked document without another request. Pure (no mongoose). A document without a link keeps `null`; a link that
 * cannot be found keeps its id with a `null` number.
 * @param {Array<Object>} docs
 * @param {string} field - e.g. `order`, `quote`, `sale`
 * @param {Array<{_id: *, transactionNumber: string}>} linked
 * @returns {Array<Object>}
 */
const attachRefs = (docs, field, linked) => {
  const numberOf = new Map(linked.map((row) => [String(row._id), row.transactionNumber]));
  return docs.map((doc) =>
    doc[field]
      ? { ...doc, [field]: { id: String(doc[field]), transactionNumber: numberOf.get(String(doc[field])) || null } }
      : doc
  );
};

module.exports = { attachRefs };
