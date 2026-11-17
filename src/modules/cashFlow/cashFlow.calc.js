/**
 * Pure calculations of the cash flow statement (no database), so they can be unit tested.
 * Indirect method: profit of the period, adjusted for the movement of every balance sheet category, split in operating,
 * investing and financing activities. The cash accounts (category KB) are not part of the activities: their movement is
 * what the activities must add up to, `difference` shows any gap (it is 0 while every journal balances).
 * Amounts come from the own postings of the accounts (a head account has none), so nothing is counted twice.
 */
const { P_AND_L_CATEGORY_IDS } = require('../profitLoss/profitLoss.calc');
const { roundMoney, DEFAULT_PRECISION } = require('../../utils/money');

const CASH_CATEGORY_ID = 'KB';

// order = order of the statement
const GROUPS = [
  { section: 'operating', key: 'depreciation', categoryId: 'DA', label: 'Penyusutan & Amortisasi' },
  { section: 'operating', key: 'receivable', categoryId: 'AR', label: '(Kenaikan) / Penurunan Piutang' },
  { section: 'operating', key: 'inventory', categoryId: 'PSD', label: '(Kenaikan) / Penurunan Persediaan' },
  {
    section: 'operating',
    key: 'otherCurrentAsset',
    categoryId: 'ALL',
    label: '(Kenaikan) / Penurunan Aktiva Lancar Lainnya',
  },
  { section: 'operating', key: 'payable', categoryId: 'AP', label: 'Kenaikan / (Penurunan) Hutang' },
  {
    section: 'operating',
    key: 'otherCurrentLiability',
    categoryId: 'KLL',
    label: 'Kenaikan / (Penurunan) Kewajiban Lancar Lainnya',
  },
  { section: 'investing', key: 'fixedAsset', categoryId: 'AT', label: '(Perolehan) / Pelepasan Aktiva Tetap' },
  { section: 'investing', key: 'otherAsset', categoryId: 'ALN', label: '(Perolehan) / Pelepasan Aktiva Lainnya' },
  {
    section: 'financing',
    key: 'longTermLiability',
    categoryId: 'KJP',
    label: 'Kenaikan / (Penurunan) Kewajiban Jangka Panjang',
  },
  { section: 'financing', key: 'equity', categoryId: 'EKU', label: 'Penambahan / (Pengurangan) Modal' },
];

const categoryIdOf = (account) => `${(account.category && account.category.categoryID) || ''}`.trim().toUpperCase();
const debitNet = (totals) => (totals ? (totals.debit || 0) - (totals.credit || 0) : 0);

/**
 * @param {Object} params
 * @param {Array<Object>} params.accounts accounts of the site with `_id` and `category.categoryID`
 * @param {Map<string, {debit: number, credit: number}>} params.openingById every posting before the period
 * @param {Map<string, {debit: number, credit: number}>} params.periodById postings in the period, without the closing
 *   journal (it only moves the profit into retained earnings, which the profit row already shows)
 * @param {Map<string, {debit: number, credit: number}>} [params.disposalById] the part of `periodById` that comes from
 *   asset disposal journals. Its loss/gain is added back in operating and the proceeds are the investing amount,
 *   instead of the gross movement of the asset and its accumulated depreciation.
 * @param {number} [params.precision=2] decimal places of the amounts (general settings); totals add up the raw amounts
 *   and are rounded at the end
 * @returns {Object}
 */
const buildCashFlow = ({ accounts, openingById, periodById, disposalById = new Map(), precision = DEFAULT_PRECISION }) => {
  const round = (value) => roundMoney(value, precision);
  const sumNet = (categoryIds, byId) =>
    accounts
      .filter((account) => categoryIds.includes(categoryIdOf(account)))
      .reduce((sum, account) => sum + debitNet(byId.get(String(account._id))), 0);
  // postings of the period outside the disposal journals
  const sumNetExDisposal = (categoryIds) => sumNet(categoryIds, periodById) - sumNet(categoryIds, disposalById);

  const netProfit = -sumNet(P_AND_L_CATEGORY_IDS, periodById);
  const raw = {
    operating: { lines: [], total: netProfit },
    investing: { lines: [], total: 0 },
    financing: { lines: [], total: 0 },
  };
  GROUPS.forEach(({ section, key, categoryId, label }) => {
    // cash effect of a balance sheet movement: a debit (asset up, liability down) uses cash, a credit brings it
    const amount = -sumNetExDisposal([categoryId]);
    raw[section].lines.push({ key, label, amount });
    raw[section].total += amount;
  });

  // loss (debit) of a disposal reduced the profit without using cash; the cash received is an investing inflow
  const disposalLoss = sumNet(P_AND_L_CATEGORY_IDS, disposalById);
  const disposalProceeds = sumNet([CASH_CATEGORY_ID], disposalById);
  raw.operating.lines.push({ key: 'disposalLoss', label: 'Rugi / (Laba) Pelepasan Aset', amount: disposalLoss });
  raw.operating.total += disposalLoss;
  raw.investing.lines.push({ key: 'disposalProceeds', label: 'Hasil Pelepasan Aset', amount: disposalProceeds });
  raw.investing.total += disposalProceeds;

  const section = ({ lines, total }) => ({
    lines: lines.map((line) => ({ ...line, amount: round(line.amount) })),
    total: round(total),
  });
  const netChange = raw.operating.total + raw.investing.total + raw.financing.total;
  const opening = sumNet([CASH_CATEGORY_ID], openingById);
  const cashMovement = sumNet([CASH_CATEGORY_ID], periodById);

  return {
    opening: round(opening),
    operating: { netProfit: round(netProfit), ...section(raw.operating) },
    investing: section(raw.investing),
    financing: section(raw.financing),
    netChange: round(netChange),
    closing: round(opening + netChange),
    difference: round(cashMovement - netChange),
  };
};

module.exports = { CASH_CATEGORY_ID, GROUPS, buildCashFlow };
