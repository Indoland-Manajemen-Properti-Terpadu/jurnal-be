/** Normalize raw and populated Mongoose references before building queries or pricing items. */
const idOf = (value) => value && (value._id || (typeof value.toHexString === 'function' ? value : value.id || value));
const uniqueIds = (values) => [...new Set(values.map(idOf).filter(Boolean).map(String))];

const applyTaxRates = (items, taxes) => {
  const rateOf = new Map(taxes.map((tax) => [String(tax._id), tax.rate]));
  return items.map((item) => {
    const tax = idOf(item.tax) || null;
    return { ...item, tax, taxRate: tax ? rateOf.get(String(tax)) : 0 };
  });
};

module.exports = { uniqueIds, applyTaxRates };
