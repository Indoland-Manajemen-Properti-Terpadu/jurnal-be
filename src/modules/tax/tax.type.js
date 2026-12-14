/**
 * Normalize tax types for expense tax selectors while keeping old PPh records usable.
 * New tax settings use only `ppn` and `other`; an old `pph` value maps to `other`.
 * @param {{ taxType?: string, name?: string } | null | undefined} tax
 * @returns {'ppn' | 'other'}
 */
const taxTypeForExpense = (tax) => {
  if (tax && tax.taxType === 'ppn') return 'ppn';
  if (tax && ['other', 'pph'].includes(tax.taxType)) return 'other';
  return /pph/i.test(String(tax && tax.name)) ? 'other' : 'ppn';
};

/** Calculate the rate on the configured tax base; old taxes use the full price. */
const effectiveTaxRate = (tax) =>
  tax ? (Number(tax.rate) * Number(tax.dppNumerator || 1)) / Number(tax.dppDenominator || 1) : 0;

module.exports = { taxTypeForExpense, effectiveTaxRate };
