const { round } = require('../../utils/math');
const { DISCOUNT_TYPE } = require('./sale.constant');

/**
 * Pure calculation and journal lines of a sale (no mongoose, so it can be unit tested).
 *
 * Order of the calculation (same as the Indonesian invoice):
 *   amount (DPP before discount) = qty x price, or the price without tax when the price includes tax
 *   discount                     = taken from the subtotal and shared over the items by their amount
 *   DPP                          = amount - item discount
 *   PPN                          = DPP x tax rate (the tax follows the discount)
 *   withholding (PPh)            = taken from the DPP after discount and shared over the items by their DPP
 *   total                        = subtotal - discount + PPN
 *   finalAmount                  = total - withholding
 * Everything is worked out in whole units of the precision (cents) so the items always add up to the header.
 */

const cents = (value) => Math.round(value * 100);

/**
 * Share `total` over `weights` (all whole units) so that the shares add up to exactly `total`.
 * The rest left by rounding goes to the shares with the largest fraction.
 * @param {number} total
 * @param {number[]} weights
 * @returns {number[]}
 */
const allocate = (total, weights) => {
  const sum = weights.reduce((acc, w) => acc + w, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const shares = raw.map((r) => Math.floor(r));
  let rest = total - shares.reduce((acc, s) => acc + s, 0);
  raw
    .map((r, index) => ({ index, fraction: r - Math.floor(r) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index)
    .forEach(({ index }) => {
      if (rest > 0) {
        shares[index] += 1;
        rest -= 1;
      }
    });
  return shares;
};

/**
 * @param {Object} params
 * @param {Array<{quantity: number, unitPrice: number, taxRate?: number}>} params.items - `taxRate` as a fraction (0.11)
 * @param {boolean} [params.isPriceIncludeTax]
 * @param {string|null} [params.discountType]
 * @param {number} [params.discountValue]
 * @param {string|null} [params.withholdingType]
 * @param {number} [params.withholdingValue]
 * @param {number} [params.precision]
 * @returns {{items: Array<{amount: number, discountAmount: number, taxAmount: number, withholdingAmount: number}>,
 *   subtotal: number, discountAmount: number, taxAmount: number, total: number, withholdingAmount: number,
 *   finalAmount: number}}
 */
const computeSaleTotals = ({
  items,
  isPriceIncludeTax = false,
  discountType = null,
  discountValue = 0,
  withholdingType = null,
  withholdingValue = 0,
  precision = 2,
}) => {
  const unit = 10 ** precision;
  const toUnits = (value) => Math.round(round(Number(value) || 0, precision) * unit);
  const fromUnits = (units) => round(units / unit, precision);

  const amounts = items.map((item) => {
    const rate = Array.isArray(item.taxes)
      ? item.taxes.filter((tax) => tax.effect === 'add').reduce((sum, tax) => sum + tax.rate, 0)
      : item.taxRate || 0;
    const gross = Number(item.quantity) * Number(item.unitPrice);
    const base = isPriceIncludeTax && rate > 0 ? gross / (1 + rate) : gross;
    return toUnits(base);
  });
  const subtotal = amounts.reduce((acc, a) => acc + a, 0);

  // Discount: never more than the subtotal, so the invoice cannot go negative
  let discount = 0;
  if (discountType === DISCOUNT_TYPE.PERCENTAGE && discountValue > 0) {
    discount = Math.round((subtotal * Math.min(discountValue, 100)) / 100);
  } else if (discountType === DISCOUNT_TYPE.NOMINAL && discountValue > 0) {
    discount = Math.min(toUnits(discountValue), subtotal);
  }
  const discounts = allocate(discount, amounts);

  // PPN is charged on the DPP after discount
  const dpps = amounts.map((a, i) => a - discounts[i]);
  const taxDetails = dpps.map((dpp, i) =>
    Array.isArray(items[i].taxes)
      ? items[i].taxes.map((tax) => ({
          tax: tax.id,
          name: tax.name,
          rate: tax.rate,
          effect: tax.effect,
          amount: Math.round(dpp * tax.rate),
        }))
      : []
  );
  const taxes = dpps.map((dpp, i) =>
    Array.isArray(items[i].taxes)
      ? taxDetails[i].filter((tax) => tax.effect === 'add').reduce((sum, tax) => sum + tax.amount, 0)
      : Math.round(dpp * (items[i].taxRate || 0))
  );
  const tax = taxes.reduce((acc, t) => acc + t, 0);
  const dppTotal = subtotal - discount;
  const total = dppTotal + tax;

  // Withholding is taken from the DPP after discount and never exceeds the total
  let withholding = 0;
  if (withholdingType === DISCOUNT_TYPE.PERCENTAGE && withholdingValue > 0) {
    withholding = Math.round((dppTotal * Math.min(withholdingValue, 100)) / 100);
  } else if (withholdingType === DISCOUNT_TYPE.NOMINAL && withholdingValue > 0) {
    withholding = Math.min(toUnits(withholdingValue), total);
  }
  const legacyWithholdings = allocate(withholding, dppTotal > 0 ? dpps : dpps.map((dpp, i) => dpp + taxes[i]));
  const withholdings = taxDetails.map(
    (details, i) =>
      legacyWithholdings[i] +
      details.filter((detail) => detail.effect === 'deduct').reduce((sum, detail) => sum + detail.amount, 0)
  );
  const totalWithholding = withholdings.reduce((sum, amount) => sum + amount, 0);
  const breakdown = taxDetails.flat().reduce((rows, detail) => {
    const current = rows.find((row) => String(row.tax) === String(detail.tax));
    if (current) current.amount += detail.amount;
    else rows.push({ ...detail });
    return rows;
  }, []);

  return {
    items: amounts.map((amount, i) => ({
      amount: fromUnits(amount),
      discountAmount: fromUnits(discounts[i]),
      taxAmount: fromUnits(taxes[i]),
      withholdingAmount: fromUnits(withholdings[i]),
      ...(Array.isArray(items[i].taxes) && {
        taxBreakdown: taxDetails[i].map((detail) => ({ ...detail, amount: fromUnits(detail.amount) })),
      }),
    })),
    subtotal: fromUnits(subtotal),
    discountAmount: fromUnits(discount),
    taxAmount: fromUnits(tax),
    total: fromUnits(total),
    withholdingAmount: fromUnits(totalWithholding),
    taxBreakdown: breakdown.map((detail) => ({ ...detail, amount: fromUnits(detail.amount) })),
    finalAmount: fromUnits(total - totalWithholding),
  };
};

/**
 * Journal lines of one sale item (one journal per item). Pure function: accounts are already resolved.
 *
 *   Dr accounts receivable   amount - discount + tax - withholding (what the customer pays for this item)
 *   Dr sales discount        discount of the item
 *   Dr withholding           PPh the customer withholds (prepaid tax of the seller)
 *     Cr sales revenue       amount before discount
 *     Cr sales tax payable   PPN
 * @param {Object} params
 * @param {{amount: number, discountAmount?: number, taxAmount?: number, withholdingAmount?: number}} params.item
 * @param {{receivable, revenue, tax, discount, withholding}} params.accounts
 * @param {string} params.label - appended to the line descriptions
 * @returns {Array<{account, description, debit: number, credit: number}>}
 * @throws {Error} when an account is missing or the lines do not balance
 */
const buildSaleItemJournalLines = ({ item, accounts, label }) => {
  const amount = item.amount || 0;
  const discount = item.discountAmount || 0;
  const tax = item.taxAmount || 0;
  const withholding = item.withholdingAmount || 0;
  const receivable = round(amount - discount + tax - withholding, 6);

  const lines = [];
  const add = (account, what, debit, credit, description) => {
    if (!debit && !credit) return;
    if (!account) throw new Error(`Akun ${what} belum ditentukan`);
    lines.push({ account, debit, credit, description: `${description} ${label}` });
  };
  add(accounts.receivable, 'piutang usaha', receivable, 0, 'Auto Journal AR for');
  add(accounts.discount, 'diskon penjualan', discount, 0, 'Auto Journal Discount for');
  const details = item.taxBreakdown || [];
  const lineWithholding = details
    .filter((detail) => detail.effect === 'deduct')
    .reduce((sum, detail) => sum + detail.amount, 0);
  add(
    accounts.withholding,
    'PPh dipotong pelanggan',
    round(withholding - lineWithholding, 6),
    0,
    'Auto Journal Withholding for'
  );
  add(accounts.revenue, 'pendapatan penjualan', 0, amount, 'Auto Journal Sales for');
  if (details.length) {
    details.forEach((detail) => {
      const account = accounts.lineTaxes && accounts.lineTaxes.get(String(detail.tax));
      add(
        account,
        `pajak ${detail.name}`,
        detail.effect === 'deduct' ? detail.amount : 0,
        detail.effect === 'add' ? detail.amount : 0,
        `Auto Journal ${detail.name} for`
      );
    });
  } else {
    add(accounts.tax, 'hutang pajak penjualan', 0, tax, 'Auto Journal Tax for');
  }

  const debit = lines.reduce((sum, l) => sum + l.debit, 0);
  const credit = lines.reduce((sum, l) => sum + l.credit, 0);
  if (cents(debit) !== cents(credit)) {
    throw new Error(`Jurnal penjualan tidak seimbang (debit ${round(debit, 2)}, kredit ${round(credit, 2)})`);
  }
  return lines;
};

module.exports = { allocate, computeSaleTotals, buildSaleItemJournalLines };
