/** Normalize raw and populated Mongoose references before building queries or pricing items. */
const idOf = (value) => value && (value._id || (typeof value.toHexString === 'function' ? value : value.id || value));
const uniqueIds = (values) => [...new Set(values.map(idOf).filter(Boolean).map(String))];

const applyTaxRates = (items, taxes) => {
  const taxOf = new Map(taxes.map((tax) => [String(tax._id), tax]));
  return items.map((item) => {
    const tax = idOf(item.tax) || null;
    let ids = [];
    if (item.taxes && item.taxes.length) ids = item.taxes.map(idOf);
    else if (tax) ids = [tax];
    let { taxRules } = item;
    if (!taxRules || !taxRules.length) {
      taxRules = ids
        .map((id) => {
          const setting = taxOf.get(String(id));
          return (
            setting && {
              tax: id,
              name: setting.name,
              account: idOf(setting.purchaseAccount),
              rate: setting.rate,
              dppNumerator: setting.dppNumerator || 1,
              dppDenominator: setting.dppDenominator || 1,
              impact: setting.purchaseImpact || 'add',
            }
          );
        })
        .filter(Boolean);
    }
    return { ...item, tax, taxes: ids, taxRules, taxRate: tax ? taxRules[0]?.rate || 0 : 0 };
  });
};

module.exports = { uniqueIds, applyTaxRates };
