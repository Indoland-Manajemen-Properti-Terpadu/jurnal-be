const { round } = require('../../utils/math');

const AMOUNT_TYPE = {
  PERCENTAGE: 'percentage',
  NOMINAL: 'nominal',
};

/** Discount or withholding amount from a percentage (of `base`) or a nominal value. */
const amountOf = (type, value, base, precision) => {
  if (!value || value <= 0) return 0;
  if (type === AMOUNT_TYPE.PERCENTAGE) return round(base * (value / 100), precision);
  if (type === AMOUNT_TYPE.NOMINAL) return round(value, precision);
  return 0;
};

/**
 * Share `total` over the `weights` in proportion, in whole units of the precision, so the shares add up to
 * `total` exactly (the largest remainders get the extra units).
 * @param {number} total
 * @param {Array<number>} weights
 * @param {number} precision - decimal places
 * @returns {Array<number>}
 */
const allocate = (total, weights, precision) => {
  const weightSum = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0 || weightSum <= 0) return weights.map(() => 0);

  const unit = 10 ** precision;
  const totalUnits = Math.round(total * unit);
  const raw = weights.map((w) => (totalUnits * w) / weightSum);
  const floors = raw.map(Math.floor);
  let rest = totalUnits - floors.reduce((sum, f) => sum + f, 0);
  const byFraction = raw.map((r, index) => ({ index, fraction: r - Math.floor(r) })).sort((a, b) => b.fraction - a.fraction);
  for (let i = 0; rest > 0; i = (i + 1) % byFraction.length) {
    floors[byFraction[i].index] += 1;
    rest -= 1;
  }
  return floors.map((f) => f / unit);
};

/**
 * Part of `amount` that belongs to `qtySoFar` of `quantity`, worked out on the running total: the full quantity
 * gives `amount` exactly, so receipts or bills in parts always add up to the amount of the PO line.
 * @param {number} amount - amount of the whole line
 * @param {number} quantity - quantity of the whole line
 * @param {number} qtySoFar - quantity received (or billed) so far
 * @param {number} [precision=2]
 * @returns {number}
 */
const proportionalAmount = (amount, quantity, qtySoFar, precision = 2) =>
  round(qtySoFar, 4) >= round(quantity, 4) ? amount : round((amount * qtySoFar) / quantity, precision);

/**
 * Totals of a purchase document. Pure function (no database): the caller gives each item its `taxRate` in
 * percent.
 *
 * The discount is shared over the items in proportion to their amount, and the tax of an item is worked out on
 * its amount after its share of the discount (the tax base, DPP, is the price after discount). The withholding
 * (PPh) is taken from the subtotal after discount. The discount cannot exceed the subtotal and the withholding
 * cannot exceed the total, so a document never ends with a negative amount.
 *
 * Each item gets `amount` (before discount, without tax), `discountAmount` (its share) and `taxAmount`. The
 * totals are the sum of the rounded lines, so a journal made from the lines always balances.
 * @param {Object} data
 * @param {Array<{quantity: number, unitPrice: number, taxRate?: number}>} data.items
 * @param {boolean} [data.isPriceIncludeTax] - unit prices already include the tax
 * @param {string} [data.discountType] - `percentage` | `nominal`
 * @param {number} [data.discountValue]
 * @param {string} [data.withholdingType] - `percentage` | `nominal`
 * @param {number} [data.withholdingValue]
 * @param {number} [data.freightAmount] - freight (ongkir) the vendor charges for the whole document. It is shared over the
 *   items in proportion to their base after discount (DPP), adds to the total (the vendor is owed it) and is not taxed
 * @param {number} [precision=2] - decimal places
 * Each item may carry `retentionAmount` (what its termin holds back): it lowers what is owed now (`finalAmount`) and
 * the base of the withholding, not the tax.
 * @returns {{items: Array, subtotal: number, taxAmount: number, discountAmount: number, freightAmount: number,
 *   total: number, retentionAmount: number, withholdingAmount: number, finalAmount: number}}
 */
const calculatePurchaseTotals = (data, precision = 2) => {
  const { items, isPriceIncludeTax, discountType, discountValue, withholdingType, withholdingValue } = data;
  const freight = Math.max(0, Number(data.freightAmount) || 0);

  const lines = items.map((item) => {
    const taxRules = item.taxRules || (item.taxRate ? [{ rate: item.taxRate, impact: 'add' }] : []);
    const effectiveRate = taxRules.reduce((sum, tax) => {
      const ratio = Number(tax.dppNumerator || 1) / Number(tax.dppDenominator || 1);
      return sum + ((tax.impact === 'deduct' ? -1 : 1) * (Number(tax.rate) || 0) * ratio) / 100;
    }, 0);
    const gross = Number(item.quantity) * Number(item.unitPrice);
    // a price that already holds the tax: take the base amount out of it
    if (isPriceIncludeTax && effectiveRate <= -1) throw new Error('Pajak membuat harga termasuk pajak tidak valid');
    const amount = isPriceIncludeTax && effectiveRate !== 0 ? gross / (1 + effectiveRate) : gross;
    return { item, taxRules, amount: round(amount, precision) };
  });

  const subtotal = round(
    lines.reduce((sum, l) => sum + l.amount, 0),
    precision
  );
  const discountAmount = Math.min(amountOf(discountType, discountValue, subtotal, precision), subtotal);
  const shares = allocate(
    discountAmount,
    lines.map((l) => l.amount),
    precision
  );

  // freight follows the base of each line after its discount (the DPP)
  const freightShares = allocate(
    freight,
    lines.map((l, index) => l.amount - shares[index]),
    precision
  );

  let taxAmount = 0;
  const calculatedItems = lines.map((line, index) => {
    const taxDetails = line.taxRules.map((rule) => {
      const dppNumerator = Number(rule.dppNumerator) || 1;
      const dppDenominator = Number(rule.dppDenominator) || 1;
      const retained = rule.impact === 'deduct' ? Number(line.item.retentionAmount) || 0 : 0;
      const dppAmount = round(
        (Math.max(0, line.amount - shares[index] - retained) * dppNumerator) / dppDenominator,
        precision
      );
      const impact = rule.impact === 'deduct' ? 'deduct' : 'add';
      return {
        name: rule.name || '',
        tax: rule.tax || null,
        account: rule.account || null,
        rate: Number(rule.rate) || 0,
        dppNumerator,
        dppDenominator,
        dppAmount,
        impact,
        amount: round((dppAmount * (Number(rule.rate) || 0) * (impact === 'deduct' ? -1 : 1)) / 100, precision),
      };
    });
    const tax = round(
      taxDetails.reduce((sum, detail) => sum + detail.amount, 0),
      precision
    );
    taxAmount += tax;
    return {
      ...line.item,
      amount: line.amount,
      discountAmount: shares[index],
      freightAmount: freightShares[index],
      taxAmount: tax,
      taxDetails,
      retentionAmount: Math.max(0, Number(line.item.retentionAmount) || 0),
    };
  });
  taxAmount = round(taxAmount, precision);

  const freightAmount = round(freight, precision);
  const total = round(subtotal - discountAmount + taxAmount + freightAmount, precision);
  if (total < 0) throw new Error('Total pembelian tidak boleh negatif setelah pajak');
  // retention (retensi): held back from what is paid now and released later, with its own PPh then. The PPh of this
  // document is worked out on what is left of the base after it.
  const retentionAmount = Math.min(
    round(
      calculatedItems.reduce((sum, i) => sum + i.retentionAmount, 0),
      precision
    ),
    round(subtotal - discountAmount, precision)
  );
  const withholdingBase = round(subtotal - discountAmount - retentionAmount, precision);
  const withholdingAmount = Math.min(
    amountOf(withholdingType, withholdingValue, withholdingBase, precision),
    round(total - retentionAmount, precision)
  );
  const deductedTax = calculatedItems.reduce(
    (sum, item) =>
      sum + item.taxDetails.filter((tax) => tax.impact === 'deduct').reduce((value, tax) => value - tax.amount, 0),
    0
  );
  const grossTotal = round(total + deductedTax, precision);
  const finalAmount = round(total - retentionAmount - withholdingAmount, precision);

  return {
    items: calculatedItems,
    subtotal,
    taxAmount,
    discountAmount,
    freightAmount,
    total,
    retentionAmount,
    withholdingAmount,
    finalAmount,
    grossTotal,
  };
};

module.exports = { AMOUNT_TYPE, allocate, proportionalAmount, calculatePurchaseTotals };
